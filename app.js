(() => {
  "use strict";

  const { version, makeCanvas, prepare, render, luminance, rgb } = window.BeadMosaic;
  const sliderIds = ["size", "accent", "scatter", "show-through", "brush-size"];
  const byId = id => document.getElementById(id);
  const ui = Object.fromEntries([
    "preview", "stage", "frame", "cursor", "empty", "file", "brush", "erase", "undo", "redo",
    "compare", "clear", "reset", "download", "notice", "photo-name", "photo-size",
    "info-divider", "palette", "app-version", ...sliderIds,
    "export-dialog", "export-hint", "export-preview", "share-image", "save-file",
  ].map(id => [id, byId(id)]));
  const defaultMode = "natural";
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const showExportDialog = appleMobile && typeof ui["export-dialog"].showModal === "function";
  const saveByHolding = "长按下方图片，选择「存储到照片」。";
  let exportPreview = null;
  const state = {
    image: null, name: "", demo: false, scope: "local", mode: defaultMode, brush: "brush",
    original: false, history: [], redo: [], stroke: null, mask: null, maskCtx: null,
    prepared: null, prepareKey: "", renderId: 0, loadId: 0, exportBusy: false, cursor: null,
  };

  function notice(message = "", isError = false) {
    ui.notice.textContent = message;
    ui.notice.classList.toggle("error", isError);
  }

  function fitCanvas() {
    if (!state.image) return;
    const ratio = state.image.naturalWidth / state.image.naturalHeight;
    const padding = ui.stage.clientWidth < 500 ? 28 : 48;
    const width = Math.max(1, Math.min(ui.stage.clientWidth - padding,
      (ui.stage.clientHeight - padding) * ratio));
    ui.frame.style.width = width + "px";
    ui.frame.style.height = width / ratio + "px";
  }

  function scaledSize(limit) {
    const { naturalWidth: width, naturalHeight: height } = state.image;
    const factor = Math.min(1, limit / Math.max(width, height));
    return [Math.max(1, Math.round(width * factor)), Math.max(1, Math.round(height * factor))];
  }

  function demoMask(ctx, width, height) {
    const bands = [
      [.247, .331, .121, .917],
      [.363, .445, .072, .947],
      [.474, .564, .067, .925],
      [.604, .700, .120, .897],
    ];
    for (const [top, bottom, left, right] of bands) {
      ctx.fillRect(left * width, top * height, (right - left) * width, (bottom - top) * height);
    }
  }

  function paintPath(action, first = 0) {
    const { mask: { width, height }, maskCtx: ctx } = state;
    const { radius, erase, points } = action;
    const point = points[first];
    const diameter = radius * Math.max(width, height) * 2;
    ctx.save();
    ctx.globalCompositeOperation = erase ? "destination-out" : "source-over";
    ctx.lineWidth = diameter;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (first === 0) {
      ctx.arc(point.x * width, point.y * height, diameter / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
    }
    ctx.moveTo(point.x * width, point.y * height);
    for (const next of points.slice(first + 1)) {
      ctx.lineTo(next.x * width, next.y * height);
    }
    ctx.stroke();
    ctx.restore();
  }

  function clearMask() {
    state.maskCtx.clearRect(0, 0, state.mask.width, state.mask.height);
  }

  function rebuildMask() {
    clearMask();
    for (const action of state.history) {
      if (action.kind === "clear") clearMask();
      if (action.kind === "demo") demoMask(state.maskCtx, state.mask.width, state.mask.height);
      if (action.kind === "stroke") paintPath(action);
    }
  }

  function selectRadio(group, value) {
    document.querySelector('input[name="' + group + '"][value="' + value + '"]').checked = true;
  }

  function loadImage(url, name, demo = false) {
    const loadId = ++state.loadId;
    const source = new Image();
    source.onload = () => {
      if (loadId !== state.loadId) {
        if (!demo) URL.revokeObjectURL(url);
        return;
      }
      finishStroke();
      state.image = source;
      state.name = name;
      state.demo = demo;
      state.prepared = null;
      state.original = false;
      state.scope = demo ? "local" : "full";
      state.history = demo ? [{ kind: "demo" }] : [];
      state.redo = [];
      state.cursor = null;
      selectRadio("scope", state.scope);

      const [width, height] = scaledSize(1580);
      ui.preview.width = width;
      ui.preview.height = height;
      state.mask = makeCanvas(width, height);
      state.maskCtx = state.mask.getContext("2d");
      rebuildMask();

      ui.empty.hidden = true;
      ui.frame.hidden = false;
      ui["photo-name"].textContent = name;
      ui["photo-name"].title = name;
      ui["photo-size"].textContent = source.naturalWidth + " × " + source.naturalHeight;
      ui["info-divider"].hidden = false;
      fitCanvas();
      refreshButtons();
      scheduleRender();
      notice(demo ? "可在示例上试涂，也可以上传自己的照片。" : "照片已打开，可切换到局部涂抹，只覆盖你画过的位置。");
      if (!demo) URL.revokeObjectURL(url);
    };
    source.onerror = () => {
      if (!demo) URL.revokeObjectURL(url);
      if (loadId === state.loadId) notice("无法打开这张图片，请试试 JPG、PNG 或 WebP。", true);
    };
    source.src = url;
  }

  function openFile(file) {
    if (!file) return;
    if (file.type && !file.type.startsWith("image/")) {
      notice("请选择图片文件，例如 JPG、PNG 或 WebP。", true);
      return;
    }
    loadImage(URL.createObjectURL(file), file.name);
  }

  function getPrepared() {
    const size = Number(ui.size.value);
    const accent = Number(ui.accent.value);
    const scatter = Number(ui.scatter.value);
    const key = [size, state.mode, accent, scatter].join("/");
    if (!state.prepared || state.prepareKey !== key) {
      state.prepared = prepare(state.image, size, state.mode, accent, scatter, state.prepared);
      state.prepareKey = key;
    }
    return state.prepared;
  }

  function updatePalette(palette, usage, focusFrom = palette.length) {
    const limit = 6;
    const ranked = palette.map((color, index) => ({ color, index, count: usage[index] }))
      .sort((a, b) => b.count - a.count);
    const highlights = ranked.filter(entry => entry.count > 0 && entry.index >= focusFrom).slice(0, 2);
    const ordered = ranked.filter(entry => !highlights.includes(entry)).slice(0, limit - highlights.length)
      .concat(highlights)
      .sort((a, b) => luminance(b.color) - luminance(a.color));
    const colors = ordered.map(({ color }) => rgb(color));
    if (ui.palette.dataset.colors === colors.join("|")) return;
    ui.palette.dataset.colors = colors.join("|");
    const swatches = colors.map(color => {
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.setAttribute("role", "listitem");
      swatch.setAttribute("aria-label", color);
      swatch.title = color;
      swatch.style.setProperty("--swatch", color);
      return swatch;
    });
    ui.palette.replaceChildren(...swatches);
  }

  function scheduleRender() {
    if (!state.image || state.renderId) return;
    state.renderId = requestAnimationFrame(() => {
      state.renderId = 0;
      if (state.original) {
        const ctx = ui.preview.getContext("2d");
        ctx.clearRect(0, 0, ui.preview.width, ui.preview.height);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(state.image, 0, 0, ui.preview.width, ui.preview.height);
        return;
      }
      const prepared = getPrepared();
      const usage = render(ui.preview, prepared, state.mask, state.scope === "full",
        Number(ui["show-through"].value));
      updatePalette(prepared.palette, usage, prepared.focusFrom);
    });
  }

  function renderCursor() {
    const position = state.cursor;
    ui.cursor.hidden = !position || !ui.preview.classList.contains("paintable");
    if (ui.cursor.hidden) return;
    const rect = ui.preview.getBoundingClientRect();
    const diameter = Math.max(rect.width, rect.height) * Number(ui["brush-size"].value) / 100;
    ui.cursor.style.width = diameter + "px";
    ui.cursor.style.height = diameter + "px";
    ui.cursor.style.transform = "translate(" +
      (position.x * rect.width - diameter / 2) + "px," +
      (position.y * rect.height - diameter / 2) + "px)";
    ui.cursor.classList.toggle("erasing", state.brush === "erase");
  }

  function refreshButtons() {
    const local = Boolean(state.image) && state.scope === "local";
    const paintable = local && !state.original;
    const allowHistory = local && !state.stroke;
    ui.preview.classList.toggle("paintable", paintable);
    for (const name of ["brush", "erase"]) {
      ui[name].disabled = !paintable;
      ui[name].setAttribute("aria-pressed", state.brush === name);
      ui[name].classList.toggle("selected", paintable && state.brush === name);
    }
    ui["brush-size"].disabled = !local;
    ui.undo.disabled = !allowHistory || state.history.length === 0;
    ui.redo.disabled = !allowHistory || state.redo.length === 0;
    const lastAction = state.history.at(-1);
    ui.clear.disabled = !allowHistory || !lastAction || lastAction.kind === "clear";
    ui.compare.disabled = !state.image;
    ui.compare.setAttribute("aria-pressed", state.original);
    ui.compare.querySelector("span").textContent = state.original ? "看效果" : "看原图";
    ui.download.disabled = !state.image || state.exportBusy;
    renderCursor();
  }

  function commit(action) {
    state.history.push(action);
    state.redo.length = 0;
    refreshButtons();
    scheduleRender();
  }

  function finishStroke() {
    if (!state.stroke) return;
    const action = state.stroke;
    state.stroke = null;
    if (ui.preview.hasPointerCapture(action.pointerId)) {
      ui.preview.releasePointerCapture(action.pointerId);
    }
    commit(action);
  }

  function location(event) {
    const rect = ui.preview.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
  }

  ui.preview.addEventListener("pointerdown", event => {
    if (!ui.preview.classList.contains("paintable") || state.stroke || event.button !== 0) return;
    event.preventDefault();
    state.cursor = location(event);
    state.stroke = {
      kind: "stroke", pointerId: event.pointerId, points: [state.cursor], erase: state.brush === "erase",
      radius: Number(ui["brush-size"].value) / 200,
    };
    ui.preview.setPointerCapture(event.pointerId);
    paintPath(state.stroke);
    refreshButtons();
    scheduleRender();
  });

  ui.preview.addEventListener("pointermove", event => {
    if (state.stroke && state.stroke.pointerId !== event.pointerId) return;
    state.cursor = location(event);
    if (state.stroke) {
      const points = state.stroke.points;
      const start = points.length - 1;
      const events = event.getCoalescedEvents?.() ?? [];
      for (const sample of events) points.push(location(sample));
      if (!events.length) points.push(state.cursor);
      paintPath(state.stroke, start);
      scheduleRender();
    }
    renderCursor();
  });

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    ui.preview.addEventListener(type, event => {
      if (state.stroke?.pointerId === event.pointerId) finishStroke();
      if (event.pointerType !== "mouse" || type === "pointercancel") {
        state.cursor = null;
        renderCursor();
      }
    });
  }
  ui.preview.addEventListener("pointerleave", () => {
    state.cursor = null;
    renderCursor();
  });

  function useBrush(name) {
    if (ui[name].disabled) return;
    state.brush = name;
    refreshButtons();
  }

  ui.brush.addEventListener("click", () => useBrush("brush"));
  ui.erase.addEventListener("click", () => useBrush("erase"));

  ui.undo.addEventListener("click", () => {
    state.redo.push(state.history.pop());
    rebuildMask();
    refreshButtons();
    scheduleRender();
  });

  ui.redo.addEventListener("click", () => {
    state.history.push(state.redo.pop());
    rebuildMask();
    refreshButtons();
    scheduleRender();
  });

  ui.clear.addEventListener("click", () => {
    clearMask();
    commit({ kind: "clear" });
  });

  ui.compare.addEventListener("click", () => {
    finishStroke();
    state.original = !state.original;
    refreshButtons();
    scheduleRender();
  });

  for (const input of document.querySelectorAll("input[type=radio]")) {
    input.addEventListener("change", () => {
      if (input.name === "scope") {
        finishStroke();
        state.scope = input.value;
        state.original = false;
      } else {
        state.mode = input.value;
      }
      refreshButtons();
      scheduleRender();
    });
  }

  function updateSliders() {
    for (const id of sliderIds) {
      const input = ui[id];
      const progress = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min));
      input.style.setProperty("--fill", progress * 100 + "%");
      byId(id + "-value").value = input.value + (id === "size" ? "" : "%");
    }
    renderCursor();
    scheduleRender();
  }

  for (const id of sliderIds) ui[id].addEventListener("input", updateSliders);

  function restoreSettings() {
    for (const id of sliderIds) ui[id].value = ui[id].defaultValue;
    selectRadio("style", defaultMode);
    state.mode = defaultMode;
    updateSliders();
  }
  ui.reset.addEventListener("click", restoreSettings);

  ui.file.addEventListener("change", () => {
    openFile(ui.file.files[0]);
    ui.file.value = "";
  });

  ui.stage.addEventListener("dragover", event => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    ui.stage.classList.add("dragging");
  });
  ui.stage.addEventListener("dragleave", event => {
    if (!ui.stage.contains(event.relatedTarget)) ui.stage.classList.remove("dragging");
  });
  ui.stage.addEventListener("drop", event => {
    event.preventDefault();
    ui.stage.classList.remove("dragging");
    openFile(event.dataTransfer.files[0]);
  });

  function downloadPng(png, filename) {
    const url = URL.createObjectURL(png);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  function openPhotoExport(blob, filename) {
    const file = new File([blob], filename, { type: "image/png" });
    const shareData = { files: [file] };
    const canShareImage = typeof navigator.share === "function" && navigator.canShare?.(shareData);
    const url = URL.createObjectURL(blob);
    exportPreview = { file, shareData, url };
    ui["export-preview"].src = url;
    ui["export-hint"].textContent = canShareImage ? "在系统分享菜单中选择「存储图像」。" + saveByHolding : saveByHolding;
    ui["share-image"].hidden = !canShareImage;
    ui["share-image"].disabled = false;
    ui["export-dialog"].showModal();
  }

  ui["share-image"].addEventListener("click", async () => {
    const preview = exportPreview;
    if (!preview) return;
    ui["share-image"].disabled = true;
    try {
      // Start sharing on this tap, after the PNG has already been encoded.
      await navigator.share(preview.shareData);
    } catch (error) {
      if (exportPreview === preview && error.name !== "AbortError") {
        ui["export-hint"].textContent = "系统分享暂不可用。" + saveByHolding;
        ui["share-image"].hidden = true;
        ui["save-file"].focus();
      }
    } finally {
      if (exportPreview === preview) ui["share-image"].disabled = false;
    }
  });

  ui["save-file"].addEventListener("click", () => {
    if (exportPreview) downloadPng(exportPreview.file, exportPreview.file.name);
  });

  ui["export-dialog"].addEventListener("close", () => {
    if (!exportPreview) return;
    ui["export-preview"].removeAttribute("src");
    URL.revokeObjectURL(exportPreview.url);
    exportPreview = null;
    ui.download.focus();
  });

  ui.download.addEventListener("click", () => {
    const [width, height] = scaledSize(4096);
    const stem = state.demo ? "拼豆示例" : state.name.replace(/\.[^.]+$/, "");
    const filename = stem + "-拼豆.png";
    const exportCanvas = makeCanvas(width, height);
    state.exportBusy = true;
    refreshButtons();
    notice("正在生成 PNG…");

    function done(blob) {
      if (blob) {
        notice("已生成 PNG · " + width + " × " + height);
        if (showExportDialog) openPhotoExport(blob, filename);
        else downloadPng(blob, filename);
      } else {
        notice("PNG 生成失败，请重新导出。", true);
      }
      state.exportBusy = false;
      refreshButtons();
    }

    try {
      render(exportCanvas, getPrepared(), state.mask, state.scope === "full",
        Number(ui["show-through"].value));
      exportCanvas.toBlob(done, "image/png");
    } catch {
      done(null);
    }
  });

  document.addEventListener("keydown", event => {
    if (ui["export-dialog"].open || event.target.matches("input, textarea, [contenteditable]")) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey || event.metaKey) {
      if (key === "z" || key === "y") {
        const action = key === "y" || event.shiftKey ? ui.redo : ui.undo;
        if (!action.disabled) {
          event.preventDefault();
          action.click();
        }
      }
    } else if (!event.altKey) {
      if (key === "b") useBrush("brush");
      if (key === "e") useBrush("erase");
    }
  });

  new ResizeObserver(fitCanvas).observe(ui.stage);
  if (showExportDialog) ui.download.setAttribute("aria-haspopup", "dialog");
  ui["app-version"].textContent = version ? "v" + version : "版本未识别";
  restoreSettings();
  refreshButtons();
  if (window.BeadDemo) loadImage(window.BeadDemo, "窗光下的手写示例", true);
})();
