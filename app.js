(() => {
  "use strict";

  const { version, makeCanvas, prepareSteps, renderSteps, luminance, rgb } = window.Mosaic;
  const materials = window.MosaicMaterials;
  const defaultMaterial = materials.find(material => material.id === "beads" && material.renderer) ??
    materials.find(material => material.renderer);
  const sliderIds = ["size", "accent", "scatter", "show-through", "brush-size"];
  const byId = id => document.getElementById(id);
  const ui = Object.fromEntries([
    "preview", "stage", "frame", "cursor", "preview-progress", "empty", "file", "brush", "erase", "undo", "redo",
    "compare", "clear", "reset", "fullscreen", "download", "notice", "photo-name", "photo-size",
    "info-divider", "palette", "app-version", ...sliderIds,
    "material-selectors",
    "fullscreen-dialog", "fullscreen-image", "export-dialog", "export-hint", "export-preview", "share-image", "save-file",
  ].map(id => [id, byId(id)]));
  const outputButtons = [ui.fullscreen, ui.download];
  const defaultScope = "local";
  const defaultMode = "natural";
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const showExportDialog = appleMobile && typeof ui["export-dialog"].showModal === "function";
  const saveByHolding = "长按下方图片，选择「存储到照片」。";
  const previewCacheLimit = 2;
  const sliderSettleMs = 130;
  const brushSettleMs = 45;
  const workBudgetMs = 10;
  const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
  let exportPreview = null;
  const state = {
    image: null, name: "", demo: false, scope: defaultScope, mode: defaultMode, brush: "brush",
    material: defaultMaterial,
    original: false, history: [], redo: [], stroke: null, mask: null, maskCtx: null,
    maskRevision: 0, previewCache: new Map(),
    prepared: null, prepareKey: "", previewBuffer: null, previewRevision: 0, pendingPreview: null,
    previewTimer: 0, loadId: 0, outputAction: "", cursor: null,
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
    state.maskRevision++;
  }

  function clearMask() {
    state.maskCtx.clearRect(0, 0, state.mask.width, state.mask.height);
    state.maskRevision++;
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
      state.previewCache.clear();
      state.previewBuffer = null;
      state.pendingPreview = null;
      updatePalette([], []);
      state.maskRevision = 0;
      state.original = false;
      state.scope = defaultScope;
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
      notice(demo ? "可在示例上试涂，也可以上传自己的照片。" : "照片已打开。在要覆盖的位置涂抹。");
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

  function effectSettings() {
    const size = Number(ui.size.value);
    const accent = Number(ui.accent.value);
    const scatter = Number(ui.scatter.value);
    const showThrough = Number(ui["show-through"].value);
    const { mode, material } = state;
    const full = state.scope === "full";
    // 整图渲染不读涂抹蒙版，局部编辑不必让整图缓存失效。
    const key = [material.id, size, mode, accent, scatter, showThrough, full ? "full" : state.maskRevision].join("/");
    return { size, mode, accent, scatter, showThrough, full, key };
  }

  function* prepareEffect({ size, mode, accent, scatter }, image = state.image) {
    // 切换材质和覆盖范围时，共用这组照片取色和排布。
    const key = [size, mode, accent, scatter].join("/");
    if (state.prepared?.image === image && state.prepareKey === key) return state.prepared;
    const prepared = yield* prepareSteps(image, size, mode, accent, scatter, state.prepared);
    if (state.image === image) {
      state.prepared = prepared;
      state.prepareKey = key;
    }
    return prepared;
  }

  async function runWork(work, isCurrent = () => true) {
    // 计算一小段就交还主线程，浏览器可以继续绘制控件、处理输入和播放等待动画。
    while (isCurrent()) {
      const until = performance.now() + workBudgetMs;
      do {
        const step = work.next();
        if (step.done) return step.value;
      } while (performance.now() < until);
      await nextFrame();
    }
  }

  function setupMaterials() {
    const groups = new Map();
    for (const material of materials) {
      if (!groups.has(material.category)) groups.set(material.category, []);
      groups.get(material.category).push(material);
    }

    const panels = [];
    const options = [];
    const samples = new Map();
    let sampleKey = "";
    let currentPalette = [];

    function labelSample(canvas) {
      canvas.className = "material-sample";
      canvas.setAttribute("aria-hidden", "true");
      return canvas;
    }

    function updateSamples(palette) {
      // 预览和菜单共用画布的色板。只在色值或重点色身份变化时重画小样。
      const key = palette.map(({ color, isAccent }) => `${rgb(color)}/${Number(isAccent)}`).join("|");
      if (key === sampleKey) return;
      sampleKey = key;
      currentPalette = palette;
      for (const sample of samples.values()) {
        const canvas = palette.length ? labelSample(sample.material.preview(palette)) : sample.fallback;
        sample.canvas.replaceWith(canvas);
        sample.canvas = canvas;
      }
      syncSelection();
    }

    function positionOpenMenu() {
      const open = panels.find(({ panel }) => panel.open);
      if (!open) return;
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const trigger = open.summary.getBoundingClientRect();
      const above = trigger.top - top - 10;
      const below = bottom - trigger.bottom - 10;
      const desired = Math.min(285, open.list.scrollHeight + 2);
      const upward = below < desired && above > below;
      // 菜单独立于材质栏布局。按可见空间限制高度，避免把画布向下推。
      open.panel.classList.toggle("opens-upward", upward);
      open.panel.style.setProperty("--material-menu-space", Math.max(0, upward ? above : below) + "px");
    }

    function syncSelection() {
      for (const { category, current, panel } of panels) {
        const selected = state.material.category === category;
        current.replaceChildren();
        if (selected) {
          const sample = samples.get(state.material.id)?.canvas;
          if (sample) {
            const thumbnail = labelSample(makeCanvas(sample.width, sample.height));
            thumbnail.getContext("2d").drawImage(sample, 0, 0);
            current.append(thumbnail);
          }
          const name = document.createElement("span");
          name.textContent = state.material.label;
          current.append(name);
        }
        panel.classList.toggle("selected-material", selected);
      }
      for (const { material, button } of options) {
        button.setAttribute("aria-pressed", String(material === state.material));
      }
    }

    for (const [category, entries] of groups) {
      const panel = document.createElement("details");
      panel.className = "material-dropdown";
      const summary = document.createElement("summary");
      summary.className = "material-toggle";
      const title = document.createElement("span");
      title.className = "material-category-name";
      title.textContent = category;
      const current = document.createElement("span");
      current.className = "material-selection";
      summary.append(title, current);
      const list = document.createElement("div");
      list.className = "material-menu";
      for (const material of entries) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "material-choice";
        button.disabled = !material.renderer || Boolean(material.ready);
        function addSample() {
          if (!material.renderer || !material.preview) return;
          const fallback = labelSample(material.preview());
          const canvas = currentPalette.length ? labelSample(material.preview(currentPalette)) : fallback;
          button.prepend(canvas);
          samples.set(material.id, { material, canvas, fallback });
        }
        if (material.ready) {
          material.ready.then(() => {
            addSample();
            button.disabled = !material.renderer;
          }).catch(() => {
            button.title = "材质资源加载失败";
          });
        } else addSample();
        const name = document.createElement("span");
        name.textContent = material.label;
        button.append(name);
        button.addEventListener("click", () => {
          finishStroke();
          state.material = material;
          state.original = false;
          syncSelection();
          panel.open = false;
          summary.focus({ preventScroll: true });
          refreshButtons();
          scheduleRender();
        });
        list.append(button);
        options.push({ material, button });
      }
      panel.append(summary, list);
      panel.addEventListener("toggle", () => {
        if (!panel.open) return;
        for (const { panel: other } of panels) {
          if (other !== panel) other.open = false;
        }
        positionOpenMenu();
      });
      ui["material-selectors"].append(panel);
      panels.push({ category, current, panel, summary, list });
    }
    syncSelection();

    const selectors = ui["material-selectors"];
    document.addEventListener("pointerdown", event => {
      if (selectors.contains(event.target)) return;
      for (const { panel } of panels) panel.open = false;
    });
    selectors.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      const panel = event.target.closest(".material-dropdown[open]");
      if (!panel) return;
      panel.open = false;
      panel.querySelector("summary").focus({ preventScroll: true });
      event.preventDefault();
    });
    window.addEventListener("resize", positionOpenMenu);
    window.addEventListener("scroll", positionOpenMenu, { passive: true });
    window.visualViewport?.addEventListener("resize", positionOpenMenu);
    return { updateSamples };
  }

  function updatePalette(palette, usage, focusFrom = palette.length) {
    const limit = 6;
    const ranked = palette.map((color, index) => ({ color, index, count: usage[index] }))
      .sort((a, b) => b.count - a.count);
    const highlights = ranked.filter(entry => entry.count > 0 && entry.index >= focusFrom).slice(0, 2);
    const ordered = ranked.filter(entry => !highlights.includes(entry)).slice(0, limit - highlights.length)
      .concat(highlights)
      .sort((a, b) => luminance(b.color) - luminance(a.color));
    const visiblePalette = ordered.map(({ color, index }) => ({ color: color.map(Math.round), isAccent: index >= focusFrom }));
    materialPicker.updateSamples(visiblePalette);
    const colors = visiblePalette.map(({ color }) => rgb(color));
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

  function* effectFrame(settings) {
    const cache = state.previewCache;
    const hit = cache.get(settings.key);
    if (hit) {
      cache.delete(settings.key);
      cache.set(settings.key, hit);
      return hit;
    }

    const prepared = yield* prepareEffect(settings);
    const canvas = state.previewBuffer ??= makeCanvas(ui.preview.width, ui.preview.height);
    const usage = yield* renderSteps(canvas, prepared, state.mask, settings.full,
      settings.showThrough, state.material.renderer);
    const frame = { canvas, palette: prepared.palette, usage, focusFrom: prepared.focusFrom };
    // 新图完成后才替换缓存，取消中途任务时仍能复用上一帧和工作画布。
    if (cache.size >= previewCacheLimit) {
      const [oldestKey, oldest] = cache.entries().next().value;
      cache.delete(oldestKey);
      state.previewBuffer = oldest.canvas;
    } else {
      state.previewBuffer = null;
    }
    cache.set(settings.key, frame);
    return frame;
  }

  function showPreviewProgress(busy) {
    ui["preview-progress"].hidden = !busy;
    if (busy) ui.preview.setAttribute("aria-busy", "true");
    else ui.preview.removeAttribute("aria-busy");
  }

  async function renderPreview(revision) {
    const isCurrent = () => revision === state.previewRevision;
    if (!isCurrent()) return;
    try {
      const frame = state.original ? null : await runWork(effectFrame(effectSettings()), isCurrent);
      if (!isCurrent()) return;
      const { width, height } = ui.preview;
      const ctx = ui.preview.getContext("2d");
      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(frame?.canvas ?? state.image, 0, 0, width, height);
      if (frame) updatePalette(frame.palette, frame.usage, frame.focusFrom);
    } catch {
      if (isCurrent()) notice("预览生成失败，请调整设置后重试。", true);
    } finally {
      if (isCurrent()) {
        state.pendingPreview = null;
        showPreviewProgress(false);
      }
    }
  }

  function scheduleRender(delay = 0) {
    if (!state.image) return;
    const key = state.original ? "original" : effectSettings().key;
    if (key === state.pendingPreview && (!state.previewTimer || delay)) return;
    const revision = ++state.previewRevision;
    state.pendingPreview = key;
    clearTimeout(state.previewTimer);
    state.previewTimer = 0;
    const busy = !state.original && !state.previewCache.has(key);
    showPreviewProgress(busy);

    const start = async () => {
      state.previewTimer = 0;
      await nextFrame();
      // 未缓存的效果先显示控件和等待标记，再计算当前配置。过期结果不会替换画布。
      if (busy) await nextFrame();
      await renderPreview(revision);
    };
    if (busy && delay) state.previewTimer = setTimeout(start, delay);
    else start();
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
    const compareLabel = state.original ? "看效果" : "看原图";
    ui.compare.setAttribute("aria-label", compareLabel);
    ui.compare.title = compareLabel;
    ui.compare.querySelector("use").setAttribute("href", state.original ? "#i-eye-off" : "#i-eye");
    for (const button of outputButtons) {
      button.disabled = !state.image || Boolean(state.outputAction);
      if (state.outputAction === button.id) button.setAttribute("aria-busy", "true");
      else button.removeAttribute("aria-busy");
    }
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
      scheduleRender(brushSettleMs);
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
      if (!state.original) scheduleRender();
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
  }

  for (const id of sliderIds) {
    ui[id].addEventListener("input", () => {
      updateSliders();
      if (id !== "brush-size" && !state.original) scheduleRender(sliderSettleMs);
    });
  }

  function restoreSettings() {
    for (const id of sliderIds) ui[id].value = ui[id].defaultValue;
    selectRadio("style", defaultMode);
    state.mode = defaultMode;
    updateSliders();
    if (!state.original) scheduleRender();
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

  const fullscreenDialog = ui["fullscreen-dialog"];
  const fullscreenImage = ui["fullscreen-image"];
  const canShowFullscreen = typeof fullscreenDialog.showModal === "function";
  if (!canShowFullscreen) ui.fullscreen.hidden = true;

  fullscreenDialog.addEventListener("close", () => {
    URL.revokeObjectURL(fullscreenImage.src);
    fullscreenImage.removeAttribute("src");
    ui.fullscreen.focus({ preventScroll: true });
  });

  async function renderPng(original = false) {
    const [width, height] = scaledSize(4096);
    const { image, material: { renderer } } = state;
    const settings = effectSettings();
    const cached = original ? null : state.previewCache.get(settings.key)?.canvas;
    let canvas = cached;
    if (cached?.width !== width || cached?.height !== height) {
      canvas = makeCanvas(width, height);
      if (original) {
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, 0, 0, width, height);
      } else {
        // 只读取点按时的照片、设置和涂抹，后续编辑不会改动这次输出。
        const mask = settings.full ? null : makeCanvas(state.mask.width, state.mask.height);
        if (mask) mask.getContext("2d").drawImage(state.mask, 0, 0);
        await nextFrame();
        await nextFrame();
        const prepared = await runWork(prepareEffect(settings, image));
        await runWork(renderSteps(canvas, prepared, mask, settings.full, settings.showThrough, renderer));
      }
    }
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("PNG encoding failed");
    return { blob, width, height };
  }

  async function showOutput(action) {
    if (!state.image || state.outputAction) return;
    const fullscreen = action === ui.fullscreen;
    const stem = state.demo ? "示例" : state.name.replace(/\.[^.]+$/, "");
    const filename = stem + "-马赛克.png";
    state.outputAction = action.id;
    refreshButtons();
    notice(fullscreen ? "正在准备全屏预览…" : "正在生成 PNG…");
    try {
      const { blob, width, height } = await renderPng(fullscreen && state.original);
      if (fullscreen) {
        fullscreenImage.src = URL.createObjectURL(blob);
        fullscreenDialog.showModal();
        notice("");
      } else {
        notice("已生成 PNG · " + width + " × " + height);
        if (showExportDialog) openPhotoExport(blob, filename);
        else downloadPng(blob, filename);
      }
    } catch {
      notice(fullscreen ? "全屏预览失败，请重试。" : "PNG 生成失败，请重新导出。", true);
    } finally {
      state.outputAction = "";
      refreshButtons();
    }
  }

  for (const button of outputButtons) {
    button.addEventListener("click", () => showOutput(button));
  }

  document.addEventListener("keydown", event => {
    if (fullscreenDialog.open || ui["export-dialog"].open || event.target.matches("input, select, textarea, [contenteditable]")) return;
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
  const materialPicker = setupMaterials();
  restoreSettings();
  refreshButtons();
  if (window.BeadDemo) loadImage(window.BeadDemo, "窗光下的手写示例", true);
})();
