(() => {
  "use strict";

  const DETAIL = 6;
  const INK = [
    [230, 226, 212], [214, 215, 207], [180, 183, 198],
    [136, 142, 179], [81, 91, 149], [39, 50, 118],
  ];
  const sprites = new Map();
  const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
  const lerp = (a, b, value) => a + (b - a) * value;
  const mix = (a, b, value) => a.map((channel, index) => lerp(channel, b[index], value));
  const luminance = ([r, g, b]) => .213 * r + .715 * g + .072 * b;
  const rgb = (color) => "rgb(" + color.map(Math.round).join(",") + ")";

  function makeCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function gridFor(image, size) {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const pitch = Math.max(width, height) * size / 1060;
    return { width, height, pitch, cols: Math.ceil(width / pitch), rows: Math.ceil(height / pitch) };
  }

  function sampleImage(image, grid) {
    const { width, height, pitch, cols, rows } = grid;
    const canvas = makeCanvas(cols * DETAIL, rows * DETAIL);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width * DETAIL / pitch, height * DETAIL / pitch);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const cells = [];

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const pixels = [];
        const average = [0, 0, 0];
        const paper = [0, 0, 0];
        let totalAlpha = 0;
        let paperWeight = 0;

        for (let y = 0; y < DETAIL; y++) {
          for (let x = 0; x < DETAIL; x++) {
            const index = ((row * DETAIL + y) * canvas.width + col * DETAIL + x) * 4;
            const alpha = data[index + 3] / 255;
            if (!alpha) continue;

            const pixel = [data[index], data[index + 1], data[index + 2]];
            const light = luminance(pixel);
            const weight = Math.pow((light + 45) / 300, 5) * alpha;
            for (let c = 0; c < 3; c++) {
              average[c] += pixel[c] * alpha;
              paper[c] += pixel[c] * weight;
            }
            totalAlpha += alpha;
            paperWeight += weight;
            pixels.push({ pixel, light, alpha });
          }
        }

        if (!totalAlpha) {
          cells.push(null);
          continue;
        }

        const mean = average.map(value => value / totalAlpha);
        const lightTone = paper.map(value => value / paperWeight);
        const light = luminance(lightTone);
        const detail = [0, 0, 0];
        let ink = 0;
        let totalContrast = 0;
        for (const sample of pixels) {
          const [r, g, b] = sample.pixel;
          const difference = light - sample.light;
          const blue = clamp((Math.max(b - r + 3, b - g - 1) - 1) / 36);
          ink += blue * clamp((difference - 6) / 76) * sample.alpha;
          const contrast = clamp((difference - 9) / 77) * sample.alpha;
          for (let c = 0; c < 3; c++) detail[c] += sample.pixel[c] * contrast;
          totalContrast += contrast;
        }
        cells.push({
          mean, paper: lightTone, ink: ink / totalAlpha, alpha: Math.min(1, totalAlpha / 6),
          contrast: totalContrast / totalAlpha,
          detail: totalContrast > 0 ? detail.map(value => value / totalContrast) : mean,
        });
      }
    }

    return cells;
  }

  function maskCells(mask, grid) {
    const { width, height, pitch, cols, rows } = grid;
    const reduced = makeCanvas(cols, rows);
    const ctx = reduced.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(mask, 0, 0, width / pitch, height / pitch);
    return ctx.getImageData(0, 0, cols, rows).data;
  }

  function inkAppearance(cell, strength) {
    const score = cell.ink * (4.2 + 11.2 * strength);
    const paperSat = Math.max(...cell.paper) - Math.min(...cell.paper);
    const dark = luminance(cell.paper) < 115;
    const level = score > .88 ? 5 : score > .59 ? 4 : score > .33 ? 3 : score > .15 ? 2
      : (paperSat > 33 || luminance(cell.paper) < 192) ? 1 : 0;
    let color;
    if (dark && level < 2) {
      color = mix(cell.mean, [161, 162, 164], .28);
    } else {
      const tint = level < 2 ? .62 : level < 4 ? .24 : .05;
      color = mix(INK[level], cell.paper, tint);
    }
    const base = level < 2 ? mix(cell.paper, color, .28) : mix(cell.paper, color, .30 + level * .045);
    return { color, base, index: level, opacity: level < 2 ? .83 : .97 };
  }

  function naturalColor(cell, strength) {
    const amount = clamp(cell.contrast * strength * 3.8, 0, .78);
    const color = mix(cell.mean, cell.detail, amount);
    return mix([luminance(color), luminance(color), luminance(color)], color, .89 + strength * .27)
      .map(channel => clamp(channel, 0, 255));
  }

  function naturalPalette(colors) {
    const bins = new Map();
    for (const color of colors) {
      if (!color) continue;
      const key = color.map(channel => Math.floor(channel / 16)).join(",");
      const bin = bins.get(key) ?? { total: [0, 0, 0], count: 0 };
      bin.count++;
      color.forEach((channel, index) => { bin.total[index] += channel; });
      bins.set(key, bin);
    }

    const points = Array.from(bins.values(), ({ total, count }) => ({
      color: total.map(channel => channel / count), count,
    }));
    if (!points.length) return [[230, 226, 212]];

    function describe(group) {
      const min = [255, 255, 255];
      const max = [0, 0, 0];
      let count = 0;
      for (const point of group) {
        count += point.count;
        point.color.forEach((channel, i) => {
          min[i] = Math.min(min[i], channel);
          max[i] = Math.max(max[i], channel);
        });
      }
      const ranges = max.map((value, i) => value - min[i]);
      const axis = ranges.indexOf(Math.max(...ranges));
      return { group, axis, count, priority: ranges[axis] * Math.sqrt(count) };
    }

    const groups = [describe(points)];
    while (groups.length < 15) {
      groups.sort((a, b) => b.priority - a.priority);
      const next = groups[0];
      if (next.group.length < 2) break;
      const { group, axis, count } = next;
      group.sort((a, b) => a.color[axis] - b.color[axis]);
      let midpoint = 1;
      let weight = group[0].count;
      while (midpoint < group.length - 1 && weight < count / 2) {
        weight += group[midpoint++].count;
      }
      groups.splice(0, 1, describe(group.slice(0, midpoint)), describe(group.slice(midpoint)));
    }

    return groups.map(({ group, count }) => [0, 1, 2].map(index =>
      group.reduce((sum, point) => sum + point.color[index] * point.count, 0) / count
    ));
  }

  function closestColor(color, palette) {
    let bestIndex = 0;
    let bestDistance = Infinity;
    palette.forEach((candidate, index) => {
      const meanRed = (color[0] + candidate[0]) / 2;
      const [r, g, b] = color.map((channel, i) => channel - candidate[i]);
      const distance = (2 + meanRed / 256) * r * r + 4 * g * g + (3 - meanRed / 256) * b * b;
      if (distance < bestDistance) {
        bestIndex = index;
        bestDistance = distance;
      }
    });
    return bestIndex;
  }

  function prepare(image, size, mode, accent, previous) {
    const grid = gridFor(image, size);
    const sameSampling = previous?.image === image && previous.size === size;
    const cells = sameSampling ? previous.cells : sampleImage(image, grid);
    const strength = accent / 100;
    if (mode === "ink") {
      return { image, size, grid, cells, palette: INK,
        appearance: cells.map(cell => cell && inkAppearance(cell, strength)) };
    }
    const colors = cells.map(cell => cell && naturalColor(cell, strength));
    const palette = naturalPalette(colors);
    const appearance = colors.map((value, cellIndex) => {
      if (!value) return null;
      const index = closestColor(value, palette);
      const color = palette[index];
      return { index, color, opacity: .96, base: mix(cells[cellIndex].mean, color, .48) };
    });
    return { image, size, grid, cells, palette, appearance };
  }

  function beadSprite(color, variant) {
    const tone = color.map(channel => Math.round(channel / 6) * 6);
    const key = tone.join(",") + "/" + variant;
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 950) sprites.clear();

    const canvas = makeCanvas(72, 72);
    const ctx = canvas.getContext("2d");
    const x = 35;
    const y = 34.6;
    const outer = 26.5;
    const inner = 9.6 + variant * .32;

    function ring(centerX, centerY, outside, inside) {
      const path = new Path2D();
      path.arc(centerX, centerY, outside, 0, Math.PI * 2);
      path.moveTo(centerX + inside, centerY);
      path.arc(centerX, centerY, inside, 0, Math.PI * 2, true);
      return path;
    }

    ctx.fillStyle = "#21172542";
    ctx.shadowColor = "#2d203c70";
    ctx.shadowBlur = 3.7;
    ctx.shadowOffsetX = 1.8;
    ctx.shadowOffsetY = 3.7;
    ctx.fill(ring(x, y + 1.2, outer, inner + 1.25));
    ctx.shadowColor = "transparent";

    const side = ctx.createLinearGradient(15, 12, 50, 61);
    side.addColorStop(0, rgb(mix(tone, [255, 255, 255], .33)));
    side.addColorStop(1, rgb(mix(tone, [34, 28, 49], .38)));
    ctx.fillStyle = side;
    ctx.fill(ring(x, y + 1.6, outer + .6, inner));

    const face = ctx.createLinearGradient(17, 13, 52, 56);
    face.addColorStop(0, rgb(mix(tone, [255, 255, 255], .39)));
    face.addColorStop(.37, rgb(mix(tone, [255, 255, 255], .13)));
    face.addColorStop(.7, rgb(tone));
    face.addColorStop(1, rgb(mix(tone, [56, 45, 64], .17)));
    ctx.fillStyle = face;
    ctx.fill(ring(x, y - .4, outer - .9, inner + 2.15));

    const well = ctx.createLinearGradient(28, 23, 44, 48);
    well.addColorStop(0, rgb(mix(tone, [25, 18, 36], .62)));
    well.addColorStop(.55, rgb(mix(tone, [44, 35, 60], .34)));
    well.addColorStop(1, rgb(mix(tone, [255, 255, 255], .51)));
    ctx.fillStyle = well;
    ctx.fill(ring(x, y - .2, inner + 2.55, inner - .4));

    ctx.beginPath();
    ctx.arc(x, y - .4, outer - 3, 3.56, 5.01);
    ctx.strokeStyle = "#fff9ee91";
    ctx.lineCap = "round";
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y - .2, inner + 4.4, .32, 1.97);
    ctx.strokeStyle = "#fff6e953";
    ctx.lineWidth = .9;
    ctx.stroke();

    sprites.set(key, canvas);
    return canvas;
  }

  function render(target, prepared, mask, full, showThrough) {
    const { image, grid, cells, appearance, palette } = prepared;
    const { width, height, pitch, cols, rows } = grid;
    const ctx = target.getContext("2d");
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, target.width, target.height);
    const coverage = full ? null : maskCells(mask, grid);
    const scaleX = target.width / width;
    const scaleY = target.height / height;
    const active = [];
    const usage = Array(palette.length).fill(0);

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        const material = appearance[index];
        if (!material || (!full && coverage[index * 4 + 3] < 54)) continue;
        const x = col * pitch * scaleX;
        const y = row * pitch * scaleY;
        const dx = pitch * scaleX;
        const dy = pitch * scaleY;
        ctx.globalAlpha = (1 - .87 * showThrough / 100) * cells[index].alpha;
        ctx.fillStyle = rgb(material.base);
        ctx.fillRect(Math.round(x), Math.round(y), Math.round(x + dx) - Math.round(x),
          Math.round(y + dy) - Math.round(y));
        active.push({ index, x, y, dx, dy, material });
        usage[material.index]++;
      }
    }

    for (const { index, x, y, dx, dy, material } of active) {
      const jitter = Math.imul(index + 1, 2654435761) >>> 0;
      const offsetX = ((jitter & 15) / 15 - .5) * .07;
      const offsetY = (((jitter >>> 4) & 15) / 15 - .5) * .07;
      const size = 1.22 + ((jitter >>> 8) & 7) * .008;
      ctx.globalAlpha = material.opacity * cells[index].alpha;
      ctx.drawImage(beadSprite(material.color, jitter % 4),
        x + (.5 + offsetX - size * .5) * dx, y + (.5 + offsetY - size * .5) * dy,
        dx * size, dy * size);
    }

    ctx.globalAlpha = 1;
    return usage;
  }

  window.BeadMosaic = { makeCanvas, prepare, render, luminance, rgb };
})();
