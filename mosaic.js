(() => {
  "use strict";

  const version = "1.3.66";
  const DETAIL = 10;
  // 圆片错开半格时按相切距离排，正方形转成菱形时只需半格排距。
  const ROW_PITCH = { staggered: Math.sqrt(3) / 2, diagonal: .5 };
  const INK = [
    [230, 226, 212], [214, 215, 207], [180, 183, 198],
    [143, 146, 181], [77, 85, 149], [34, 44, 112],
  ];
  // 这些是色板基准色的偏移量。过渡色承担更多变化，重点色留在较窄的范围内。
  const PIGMENT_VARIANTS = [
    [0, .02, .055], [0, -.03, -.052], [0, .06, .103], [0, -.07, -.106],
    [.10, -.04, .044], [-.10, .035, .048], [.11, .06, -.048], [-.11, -.05, -.050],
    [.17, -.10, .085], [-.17, .07, .079], [.16, .035, -.086], [-.16, -.09, -.090],
    [.22, .015, .028], [-.22, -.015, -.031], [.21, -.075, -.067], [-.21, .065, .067],
    [.06, -.13, .121], [-.06, .105, -.121], [.08, .09, -.024], [-.08, -.105, .027],
    [.13, .10, .119], [-.13, -.105, .110], [.15, -.055, -.122], [-.15, .055, -.126],
  ];
  const ACCENT_VARIANTS = [
    [0, .025, .086], [0, .045, -.075],
    [.13, -.030, .049], [-.13, .035, .053],
    [.12, .075, -.052], [-.12, -.07, -.061],
    [.07, -.095, .098], [-.07, .095, -.096],
  ];
  const PALE_TINTS = [[0, 0, 0], [-7, -1, 11], [9, 1, -8], [-6, 4, 5], [6, -3, 5], [-2, -2, 9]];
  const coverLayers = new WeakMap();
  const coverPixels = new WeakMap();
  const coverTextures = new WeakMap();
  const footprintTargets = new WeakMap();
  const tileSampling = new WeakMap();
  const tileAppearance = new WeakMap();
  const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
  const lerp = (a, b, value) => a + (b - a) * value;
  const mix = (a, b, value) => a.map((channel, index) => lerp(channel, b[index], value));
  const luminance = ([r, g, b]) => .213 * r + .715 * g + .072 * b;
  const rgb = (color) => "rgb(" + color.map(Math.round).join(",") + ")";
  const spriteTone = color => color.map(channel => Math.min(255, Math.round(channel / 4) * 4));
  const toneDistance = (a, b) => .88 * (a[0] - b[0]) ** 2 + 1.30 * (a[1] - b[1]) ** 2 +
    .82 * (a[2] - b[2]) ** 2;

  function shadePaleBody(color, light) {
    // 色板提供体色。浅色材质在弱光下也要承接环境的明暗，反光再由各材质叠上。
    const pale = ease((luminance(color) - 147) / 86);
    const shade = 1 - ease((light - .11) / .66);
    const exposure = 1 - .22 * shade * pale;
    return color.map(channel => channel * exposure);
  }

  function hsv([r, g, b]) {
    const high = Math.max(r, g, b);
    const chroma = high - Math.min(r, g, b);
    let hue = 0;
    if (chroma) {
      if (high === r) hue = (g - b) / chroma;
      else if (high === g) hue = 2 + (b - r) / chroma;
      else hue = 4 + (r - g) / chroma;
    }
    return { hue: (hue + 6) % 6, saturation: high ? chroma / high : 0, value: high / 255, chroma };
  }

  function fromHsv(hue, saturation, value) {
    const chroma = saturation * value;
    return [5, 3, 1].map(offset => {
      const sector = (hue + offset) % 6;
      return 255 * (value - chroma * clamp(Math.min(sector, 4 - sector)));
    });
  }

  function ease(value) {
    const t = clamp(value);
    return t * t * (3 - 2 * t);
  }

  function random(col, row, salt) {
    let hash = Math.imul(col + 1, 0x1f123bb5) ^ Math.imul(row + 1, 0x5f356495) ^ salt;
    hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
    hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  }

  function patchNoise(col, row) {
    const x = col / 3.1;
    const y = row / 2.6;
    const left = Math.floor(x);
    const top = Math.floor(y);
    const tx = ease(x - left);
    const ty = ease(y - top);
    return lerp(
      lerp(random(left, top, 5), random(left + 1, top, 5), tx),
      lerp(random(left, top + 1, 5), random(left + 1, top + 1, 5), tx),
      ty,
    );
  }

  function makeCanvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function makeFootprint(size, samples) {
    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(size, size);
    for (const { offset, coverage } of samples) pixels.data[offset + 3] = coverage * 255;
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  }

  function drawMaterialSprite(ctx, sprite, x, y, width, height, footprint = sprite) {
    const target = footprintTargets.get(ctx);
    if (target && footprint) target.drawImage(footprint, x, y, width, height);
    ctx.drawImage(sprite, x, y, width, height);
  }

  function drawCenteredSprite(ctx, sprite, tile, scale, footprint = sprite) {
    const { col, row, width, height, centerX = (col + .5) * width, centerY = (row + .5) * height } = tile;
    // 把实体尺寸按各自轮廓定标，格点和取色范围保持固定。以较短边为准，避免取整把形状拉长。
    const edge = Math.min(width, height) * scale;
    drawMaterialSprite(ctx, sprite, centerX - edge / 2, centerY - edge / 2, edge, edge, footprint);
  }

  function makeMaterialSample(spriteFor, palette = [], { layout, scale = 35 / 29 } = {}) {
    const canvas = makeCanvas(184, 106);
    const ctx = canvas.getContext("2d");
    const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    const base = palette[0]?.color;
    background.addColorStop(0, base ? rgb(mix([246, 244, 243], base, .12)) : "#ece3f7");
    background.addColorStop(1, base ? rgb(mix([221, 217, 216], base, .20)) : "#d2c1ef");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // 固定落点和光线让材质可直接对比，照片色板就绪前沿用默认配色。
    const fallback = [
      [247, 243, 238], [173, 150, 217], [72, 52, 125], [214, 200, 231], [241, 229, 220], [126, 101, 170],
      [129, 104, 175], [235, 226, 246], [204, 183, 229], [104, 85, 158], [166, 142, 211], [240, 230, 237],
      [221, 201, 233], [104, 77, 151], [240, 233, 250], [181, 162, 222], [243, 231, 232], [191, 172, 218],
    ];
    const pattern = [0, 3, 5, 1, 0, 4, 4, 0, 2, 5, 3, 1, 2, 5, 0, 3, 1, 4];
    const light = { level: 4, bearing: 0 };
    const pitch = 29;
    const rowRatio = ROW_PITCH[layout] ?? 1;
    const grid = { staggered: rowRatio < 1 };
    const rowPitch = pitch * rowRatio;
    const edge = pitch * scale;
    const topCenter = grid.staggered ? canvas.height / 2 - rowPitch : 22.5;
    fallback.forEach((defaultColor, index) => {
      const swatch = palette[Math.round(pattern[index] * (palette.length - 1) / 5)];
      const color = swatch?.color ?? defaultColor;
      const col = index % 6;
      const row = Math.floor(index / 6);
      const isAccent = swatch?.isAccent || luminance(color) < 155;
      const sprite = spriteFor({ color, index, col, row, light, isAccent });
      const centerX = 21.5 + (col + rowShift(grid, row)) * pitch;
      const centerY = topCenter + row * rowPitch;
      ctx.drawImage(sprite, centerX - edge / 2, centerY - edge / 2, edge, edge);
    });
    return canvas;
  }

  function gridFor(image, size, rowRatio = 1) {
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    const pitch = Math.max(width, height) * size / 1060;
    const staggered = rowRatio < 1;
    const rowPitch = pitch * rowRatio;
    const cols = Math.ceil(width / pitch + (staggered ? .5 : 0));
    return { width, height, pitch, rowPitch, cols, rows: Math.ceil(height / rowPitch), staggered };
  }

  function rowShift(grid, row) {
    return grid.staggered && row % 2 ? -.5 : 0;
  }

  function groundSample(pixels, totalAlpha) {
    const histogram = new Map();
    for (const { pixel: [r, g, b], alpha } of pixels) {
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      let bucket = histogram.get(key);
      if (!bucket) histogram.set(key, bucket = [0, 0, 0, 0]);
      bucket[0] += r * alpha;
      bucket[1] += g * alpha;
      bucket[2] += b * alpha;
      bucket[3] += alpha;
    }

    const tones = Array.from(histogram.values(), ([r, g, b, mass]) => ({ color: [r / mass, g / mass, b / mass], mass }));
    if (tones.length === 1) return { color: tones[0].color, share: 1 };
    const candidates = [...tones].sort((a, b) => b.mass - a.mass).slice(0, 4);
    let best;
    for (const { color } of candidates) {
      const sum = [0, 0, 0];
      let support = 0;
      for (const tone of tones) {
        const weight = tone.mass * (1 - ease((toneDistance(color, tone.color) - 150) / 690));
        support += weight;
        for (let ch = 0; ch < 3; ch++) sum[ch] += tone.color[ch] * weight;
      }
      if (!best || support > best.share * totalAlpha) {
        best = { color: sum.map(channel => channel / support), share: support / totalAlpha };
      }
    }
    return best;
  }

  function* sampleImage(image, grid, size) {
    const { width, height, pitch, rowPitch, cols, rows, staggered } = grid;
    // 单元变大时提高单元内采样密度，让细笔画在取色前保留和默认网格接近的清晰度。
    const resolution = Math.max(DETAIL, Math.round(DETAIL * size / 15));
    const detail = staggered ? resolution + resolution % 2 : resolution;
    const padding = staggered ? detail / 2 : 0;
    const canvas = makeCanvas(cols * detail + padding, rows * detail);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, padding, 0, width * detail / pitch, height * detail / rowPitch);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const cells = [];

    for (let row = 0; row < rows; row++) {
      const start = padding + rowShift(grid, row) * detail;
      for (let col = 0; col < cols; col++) {
        if ((row * cols + col) % 16 === 0) yield;
        const pixels = [];
        const average = [0, 0, 0];
        const paper = [0, 0, 0];
        let totalAlpha = 0;
        let paperWeight = 0;

        for (let y = 0; y < detail; y++) {
          for (let x = 0; x < detail; x++) {
            const index = ((row * detail + y) * canvas.width + start + col * detail + x) * 4;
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
        // Normalize pigment evidence for the local exposure without brightening the sampled pigment.
        const exposure = clamp(198 / Math.max(light, 78), 1, 2.25);
        let ink = 0;
        let strongest = null;
        let bestSignal = 0;
        const [paperR, paperG, paperB] = lightTone;
        for (const sample of pixels) {
          const [r, g, b] = sample.pixel;
          const difference = light - sample.light;
          const color = hsv(sample.pixel);
          const reliability = ease((color.chroma - 7) / 11);
          const blue = clamp((Math.max(b - r + 3, b - g - 1) - 1) * exposure / 36);
          ink += blue * clamp((difference - 6) * exposure / 76) * reliability * sample.alpha;
          const opponentChange = Math.max(
            Math.abs((r - g) - (paperR - paperG)),
            Math.abs((b - g) - (paperB - paperG)),
            Math.abs((r - b) - (paperR - paperB)),
          );
          const signal = ease((color.saturation - .21) / .43) *
            ease((color.chroma * exposure - 16) / 52) *
            ease((opponentChange * exposure - 9) / 57) * reliability * sample.alpha;
          sample.hue = color.hue;
          sample.signal = signal;
          if (signal > bestSignal) {
            bestSignal = signal;
            strongest = sample;
          }
        }

        // Group samples near the strongest hue so adjacent warm and cool marks do not average to grey.
        const focus = [0, 0, 0];
        let coverage = 0;
        let focusWeight = 0;
        if (strongest) {
          for (const sample of pixels) {
            const arc = Math.abs(sample.hue - strongest.hue);
            const hueDistance = Math.min(arc, 6 - arc);
            const weight = sample.signal * ease(1 - hueDistance / .78);
            coverage += weight;
            const priority = weight * weight;
            focusWeight += priority;
            for (let c = 0; c < 3; c++) focus[c] += sample.pixel[c] * priority;
          }
        }

        const pigmentCoverage = coverage / totalAlpha;
        const highlightInk = ease((light - 174) / 53) *
          ease((pigmentCoverage - .004) / .023) * ease((bestSignal - .16) / .39);
        cells.push({
          mean, paper: lightTone, exposure, ink: ink / totalAlpha, ground: groundSample(pixels, totalAlpha),
          alpha: Math.min(1, totalAlpha / (detail * detail / 6)),
          coverage: pigmentCoverage, highlightInk,
          focus: focusWeight ? focus.map(value => value / focusWeight) : mean,
        });
      }
    }

    return cells;
  }

  function maskCells(mask, grid) {
    const { width, height, pitch, rowPitch, cols, rows, staggered } = grid;
    // 用两个半格还原错排后笔刷的覆盖位置，选区和照片取色共用同一落点。
    const subdivisions = staggered ? 2 : 1;
    const padding = staggered ? 1 : 0;
    const reduced = makeCanvas(cols * subdivisions + padding, rows);
    const ctx = reduced.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(mask, padding, 0, width * subdivisions / pitch, height / rowPitch);
    const { data } = ctx.getImageData(0, 0, reduced.width, rows);
    const coverage = new Uint8Array(cols * rows);
    for (let row = 0; row < rows; row++) {
      const start = row * reduced.width + padding + rowShift(grid, row) * subdivisions;
      for (let col = 0; col < cols; col++) {
        const offset = (start + col * subdivisions) * 4 + 3;
        coverage[row * cols + col] = staggered ? (data[offset] + data[offset + 4]) / 2 : data[offset];
      }
    }
    return coverage;
  }

  const SMOOTHING_KERNEL = [1, 4, 6, 4, 1];
  const LIGHT_SCENE_LEVELS = 6;
  const LIGHT_ANGLE_STEP = Math.PI / 8;
  const DEFAULT_LIGHT_ANGLE = -3 * Math.PI / 4;

  function smoothGrid(values, { cols, rows }, horizontal) {
    return values.map((value, index) => {
      if (value === null) return null;
      const col = index % cols;
      const row = Math.floor(index / cols);
      let sum = 0;
      let mass = 0;
      for (let offset = -2; offset <= 2; offset++) {
        const x = horizontal ? col + offset : col;
        const y = horizontal ? row : row + offset;
        if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
        const neighbor = values[y * cols + x];
        if (neighbor === null) continue;
        const weight = SMOOTHING_KERNEL[offset + 2];
        sum += neighbor * weight;
        mass += weight;
      }
      return sum / mass;
    });
  }

  function estimateLighting(cells, grid) {
    const { cols, rows } = grid;
    // Use the light background estimate rather than the pigment selected for the ring.
    const surface = cells.map(cell => cell && luminance(cell.paper));
    const soft = smoothGrid(smoothGrid(surface, grid, true), grid, false);
    const ordered = soft.filter(value => value !== null).sort((a, b) => a - b);
    if (!ordered.length) return soft;
    const percentile = fraction => ordered[Math.round((ordered.length - 1) * fraction)];
    const shade = percentile(.18);
    const light = percentile(.88);
    const range = light - shade;
    const splitLight = ease((range - 13) / 56);
    const middle = (light + shade) / 2;

    let momentX = 0;
    let momentY = 0;
    for (let i = 0; i < soft.length; i++) {
      if (soft[i] === null) continue;
      const contrast = clamp((soft[i] - middle) / Math.max(range, 25), -.5, .5);
      const row = Math.floor(i / cols);
      const column = i % cols + .5 + rowShift(grid, row);
      momentX += (2 * column * grid.pitch / grid.width - 1) * contrast;
      momentY += (2 * (row + .5) * grid.rowPitch / grid.height - 1) * contrast;
    }
    const directionalConfidence = splitLight * ease((Math.hypot(momentX, momentY) / ordered.length - .04) / .10);
    const sceneAngle = Math.atan2(momentY, momentX);
    const sceneX = lerp(Math.cos(DEFAULT_LIGHT_ANGLE), Math.cos(sceneAngle), directionalConfidence);
    const sceneY = lerp(Math.sin(DEFAULT_LIGHT_ANGLE), Math.sin(sceneAngle), directionalConfidence);

    return soft.map((value, index) => {
      if (value === null) return null;
      const absolute = ease((value - 66) / 163);
      const relative = ease((value - shade) / Math.max(range, 28));
      const intensity = lerp(.13 + absolute * .59, .24 * absolute + .76 * relative, splitLight * .83);
      const x = index % cols;
      const y = Math.floor(index / cols);
      const left = x > 1 ? soft[index - 2] ?? value : value;
      const right = x < cols - 2 ? soft[index + 2] ?? value : value;
      const above = y > 1 ? soft[index - 2 * cols] ?? value : value;
      const below = y < rows - 2 ? soft[index + 2 * cols] ?? value : value;
      // Let coherent regional gradients turn the highlights gently while keeping a shared direction.
      const angle = Math.atan2(sceneY + clamp((below - above) / 100, -.31, .31),
        sceneX + clamp((right - left) / 100, -.31, .31));
      return {
        level: Math.round(intensity * (LIGHT_SCENE_LEVELS - 1)),
        bearing: Math.round((angle - DEFAULT_LIGHT_ANGLE) / LIGHT_ANGLE_STEP),
      };
    });
  }

  function nearbyCoverColor(cells, { cols, rows }, col, row) {
    const local = cells[row * cols + col].ground;
    const neighbors = [];
    const candidates = new Map();
    let total = 0;
    for (let y = Math.max(0, row - 3); y <= Math.min(rows - 1, row + 3); y++) {
      for (let x = Math.max(0, col - 3); x <= Math.min(cols - 1, col + 3); x++) {
        const cell = cells[y * cols + x];
        if (!cell) continue;
        const { color, share } = cell.ground;
        const distance = (x - col) ** 2 + (y - row) ** 2;
        const weight = share * cell.alpha / (1 + .085 * distance);
        total += weight;
        neighbors.push({ color, weight });
        const key = ((color[0] >> 4) << 8) | ((color[1] >> 4) << 4) | (color[2] >> 4);
        if (weight > (candidates.get(key)?.weight ?? 0)) candidates.set(key, { color, weight });
      }
    }

    // 近邻中按面积合并相似颜色。笔画和小块重点色通常占得少，大块深色或彩色仍可作底。
    let bestScore = -1;
    let dominant = local.color;
    for (const color of [local.color, ...Array.from(candidates.values(), entry => entry.color)]) {
      // 两块大底色相接、支持接近时，保留当前所在一侧，避免底层在交界处来回跳色。
      let score = color === local.color ? total * .06 : 0;
      for (const neighbor of neighbors) {
        score += neighbor.weight * (1 - ease((toneDistance(color, neighbor.color) - 280) / 1480));
      }
      if (score > bestScore) {
        bestScore = score;
        dominant = color;
      }
    }

    const sum = [0, 0, 0];
    let mass = 0;
    for (const neighbor of neighbors) {
      const weight = neighbor.weight * (1 - ease(toneDistance(dominant, neighbor.color) / 1536));
      mass += weight;
      for (let ch = 0; ch < 3; ch++) sum[ch] += neighbor.color[ch] * weight;
    }
    const keepLocal = .76 * local.share * (1 - ease((toneDistance(dominant, local.color) - 300) / 1200));
    return mix(sum.map(value => value / mass), local.color, keepLocal);
  }

  function* prepareCoverTexture(image, cells, grid, cover, colors) {
    const { width, height, pitch, cols, rows } = grid;
    const detail = Math.round(clamp(pitch, 12, 19));
    const texture = makeCanvas(cols * detail, rows * detail);
    const ctx = texture.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, width * detail / pitch, height * detail / pitch);
    const stride = texture.width;
    const original = ctx.getImageData(0, 0, texture.width, texture.height).data;
    const tones = new Uint8Array(texture.width * texture.height);
    const clean = new Uint8Array(cells.length);

    for (let index = 0; index < cells.length; index++) {
      if (index % 24 === 0) yield;
      const cell = cells[index];
      if (!cell) continue;
      const start = (Math.floor(index / cols) * stride + index % cols) * detail;
      const [r, g, b] = cell.ground.color;
      let rejected = 0;
      for (let y = 0; y < detail; y++) {
        for (let x = 0; x < detail; x++) {
          const pixel = start + y * stride + x;
          const at = pixel * 4;
          const dr = original[at] - r;
          const dg = original[at + 1] - g;
          const db = original[at + 2] - b;
          tones[pixel] = Math.round(.213 * original[at] + .715 * original[at + 1] + .072 * original[at + 2]);
          // 只从接近底色的干净小块取纹。墨迹、彩色边界和透明边缘让整块退出供纹候选。
          if (original[at + 3] < 240 || Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) > 21 ||
            Math.max(Math.abs(dr - dg), Math.abs(dg - db), Math.abs(dr - db)) > 13) rejected++;
        }
      }
      clean[index] = rejected === 0 ? 1 : 0;
    }

    ctx.clearRect(0, 0, texture.width, texture.height);
    ctx.drawImage(cover, 0, 0, texture.width, texture.height);
    const background = ctx.getImageData(0, 0, texture.width, texture.height);
    for (let index = 0; index < colors.length; index++) {
      if (index % 24 === 0) yield;
      if (!colors[index]) continue;
      const col = index % cols;
      const row = Math.floor(index / cols);
      let donor = -1;
      let best = Infinity;
      for (let y = Math.max(0, row - 3); y <= Math.min(rows - 1, row + 3); y++) {
        for (let x = Math.max(0, col - 3); x <= Math.min(cols - 1, col + 3); x++) {
          const id = y * cols + x;
          if (!clean[id]) continue;
          const distance = toneDistance(colors[index], cells[id].ground.color);
          if (distance > 2200) continue;
          const score = (x - col) ** 2 + (y - row) ** 2 + distance / 430;
          if (score < best) {
            best = score;
            donor = id;
          }
        }
      }
      if (donor < 0) continue;

      // 搬的是局部细纹的明度起伏。供纹片的整体亮度和颜色不会盖到接收片上。
      const from = (Math.floor(donor / cols) * stride + donor % cols) * detail;
      const to = (row * stride + col) * detail;
      for (let y = 0; y < detail; y++) {
        const sy = clamp(y, 2, detail - 3);
        for (let x = 0; x < detail; x++) {
          const sx = clamp(x, 2, detail - 3);
          const pixel = from + sy * stride + sx;
          const blur = (tones[pixel - 2] + tones[pixel + 2] + tones[pixel - 2 * stride] + tones[pixel + 2 * stride]) * .25;
          const edge = clamp(Math.min(x + .5, y + .5, detail - x - .5, detail - y - .5) / 2, .35);
          const grain = clamp((tones[pixel] - blur) * .94, -12, 12) * edge;
          const at = (to + y * stride + x) * 4;
          for (let ch = 0; ch < 3; ch++) background.data[at + ch] += grain;
        }
      }
    }
    ctx.putImageData(background, 0, 0);
    return texture;
  }

  function* prepareCover(image, cells, grid) {
    const { cols, rows } = grid;
    const cover = makeCanvas(cols, rows);
    const ctx = cover.getContext("2d");
    const pixels = ctx.createImageData(cols, rows);
    const colors = Array(cells.length).fill(null);
    for (let i = 0; i < cells.length; i++) {
      if (i % 16 === 0) yield;
      if (!cells[i]) continue;
      const color = nearbyCoverColor(cells, grid, i % cols, Math.floor(i / cols));
      colors[i] = color;
      pixels.data.set([...color, 255], i * 4);
    }
    ctx.putImageData(pixels, 0, 0);
    coverPixels.set(cover, pixels.data);
    coverTextures.set(cover, yield* prepareCoverTexture(image, cells, grid, cover, colors));
    return cover;
  }

  function sampleCover(cover, col, row, fallback) {
    const { width, height } = cover;
    const data = coverPixels.get(cover);
    const read = (x, y) => {
      const offset = (y * width + x) * 4;
      return data[offset + 3] ? [data[offset], data[offset + 1], data[offset + 2]] : null;
    };
    const sample = (x, y) => {
      const px = clamp(x, 0, width - 1);
      const py = clamp(y, 0, height - 1);
      const left = Math.floor(px);
      const top = Math.floor(py);
      const topLeft = read(left, top);
      if (px === left && py === top) return topLeft;
      const right = Math.ceil(px);
      const bottom = Math.ceil(py);
      const topRight = read(right, top);
      const lowerLeft = read(left, bottom);
      const lowerRight = read(right, bottom);
      const upper = topLeft && topRight ? mix(topLeft, topRight, px - left) : topLeft ?? topRight;
      const lower = lowerLeft && lowerRight ? mix(lowerLeft, lowerRight, px - left) : lowerLeft ?? lowerRight;
      return upper && lower ? mix(upper, lower, py - top) : upper ?? lower;
    };
    const base = sample(col, row) ?? fallback;
    const value = (x, y) => luminance(sample(x, y) ?? base);
    return {
      base,
      dx: (value(col + 1, row) - value(col - 1, row)) / 2,
      dy: (value(col, row + 1) - value(col, row - 1)) / 2,
    };
  }

  function drawCover(ctx, cover, mask, width, height, opacity) {
    if (opacity <= 0) return;
    const texture = coverTextures.get(cover) ?? cover;
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = opacity;
    if (mask) {
      const target = ctx.canvas;
      let layer = coverLayers.get(target);
      if (!layer || layer.width !== target.width || layer.height !== target.height) {
        layer = makeCanvas(target.width, target.height);
        coverLayers.set(target, layer);
      }
      const layerCtx = layer.getContext("2d");
      layerCtx.clearRect(0, 0, layer.width, layer.height);
      layerCtx.imageSmoothingQuality = "high";
      layerCtx.drawImage(texture, 0, 0, width, height);
      layerCtx.globalCompositeOperation = "destination-in";
      layerCtx.drawImage(mask, 0, 0, layer.width, layer.height);
      layerCtx.globalCompositeOperation = "source-over";
      ctx.drawImage(layer, 0, 0);
    } else {
      ctx.drawImage(texture, 0, 0, width, height);
    }
    ctx.restore();
  }

  const NEIGHBORS = [
    [-1, 0, .90], [1, 0, .90], [0, -1, .90], [0, 1, .90],
    [-1, -1, .58], [1, -1, .58], [-1, 1, .58], [1, 1, .58],
    [-2, 0, .34], [2, 0, .34], [0, -2, .34], [0, 2, .34],
  ];

  function arrangeColors(cells, grid, spread, mode) {
    if (!spread) return cells;
    const { cols, rows } = grid;
    const channel = mode === "ink" ? "ink" : "coverage";
    const lightBreak = lerp(1, .015, ease(spread / .78));
    return cells.map((cell, index) => {
      if (!cell) return null;
      const col = index % cols;
      const row = Math.floor(index / cols);
      const surface = luminance(cell.paper);
      const local = cell[channel];
      const cluster = patchNoise(col, row);
      const detail = random(col, row, 18);
      const rhythm = .53 * cluster + .47 * detail;
      let donor = cell;
      let borrowed = 0;

      // Nearby marks can supply a color even outside their original pixel footprint.
      for (const [dx, dy, weight] of NEIGHBORS) {
        const x = col + dx;
        const y = row + dy;
        if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
        const neighbor = cells[y * cols + x];
        if (!neighbor) continue;
        const match = 1 - ease((Math.abs(surface - luminance(neighbor.paper)) - 16) / 56);
        const candidate = neighbor[channel] * weight * match;
        if (candidate > borrowed) {
          borrowed = candidate;
          donor = neighbor;
        }
      }

      const fade = rhythm < .20 + .32 * spread;
      const density = lerp(.24, 1.29, ease((rhythm - .30) / .42));
      const localAmount = local * (fade ? lightBreak : lerp(1, density, spread));
      const spill = ease((rhythm - (.705 - .19 * spread)) / .36);
      const drift = borrowed * spill * spread;
      const anchor = mode === "natural" ? cell.highlightInk : 0;
      const movesColor = anchor < .24 && drift > localAmount * 1.12 && local < borrowed * .83;
      const exposureRatio = movesColor
        ? clamp((surface + 8) / (luminance(donor.paper) + 8), .65, 1.35) : 1;
      return {
        ...cell,
        [channel]: movesColor ? drift : localAmount,
        focus: movesColor ? donor.focus.map(value => clamp(value * exposureRatio, 0, 255)) : cell.focus,
        highlightInk: movesColor ? 0 : anchor,
        faintPigment: fade && !movesColor && rhythm > .14 ? ease((local - .012) / .070) * spread : 0,
        finish: random(col, row, 51),
      };
    });
  }

  function pearlTone(color, spread, finish) {
    if (!spread) return color;
    if (finish < .18) return mix(color, [137, 145, 152], spread * .18);
    if (finish < .50) return mix(color, [249, 243, 221], spread * .20);
    if (finish < .82) return mix(color, [222, 233, 247], spread * .27);
    return mix(color, [255, 251, 242], spread * .47);
  }

  function inkAppearance(cell, strength, index) {
    const signal = cell.ink * (3.5 + 10.9 * strength);
    const noise = (((Math.imul(index + 1, 1597334677) >>> 16) & 255) / 255 - .5) * .38;
    const score = signal + noise * Math.min(1, signal * 2);
    const paperSat = Math.max(...cell.paper) - Math.min(...cell.paper);
    const dark = luminance(cell.paper) < 115;
    const level = score > 1.41 ? 5 : score > 1.02 ? 4 : score > .48 ? 3 : score > .18 ? 2
      : (paperSat > 33 || luminance(cell.paper) < 192) ? 1 : 0;
    let color;
    if (dark && level < 2) {
      color = mix(cell.mean, [161, 162, 164], .28);
    } else {
      const tint = level < 2 ? .62 : level < 4 ? .24 : .05;
      color = mix(INK[level], cell.paper, tint);
    }
    if (level >= 2) {
      const shade = 1 - .24 * ease((cell.exposure - 1) / 1.25);
      color = color.map(channel => channel * shade);
    }
    return { color, index: level, opacity: level < 2 ? .83 : .97 };
  }

  function naturalColor(cell, strength, spread) {
    const base = hsv(cell.mean);
    const focus = hsv(cell.focus);
    const evidence = cell.coverage * (.76 + .60 * strength);
    const amount = clamp(Math.max(ease((evidence - .006) / .063) * 1.62,
      (cell.faintPigment ?? 0) * .42, cell.highlightInk * .86) * strength);
    const baseStrength = strength * ease((base.saturation - .27) / .42) *
      ease((base.chroma * cell.exposure - 24) / 46);
    const baseSaturation = base.saturation + (1 - base.saturation) * baseStrength * .16;
    const baseValue = base.value + (1 - base.value) * (.025 + baseStrength * .11);
    const liftedSaturation = focus.saturation + (1 - focus.saturation) * strength * .39;
    const liftedValue = focus.value + (1 - focus.value) * strength * (.22 / Math.sqrt(cell.exposure));
    const color = amount > .10
      ? fromHsv(focus.hue, lerp(baseSaturation, liftedSaturation, Math.pow(amount, .66)),
        lerp(baseValue, liftedValue, Math.pow(amount, .74)))
      : fromHsv(base.hue, baseSaturation, baseValue);
    const result = hsv(color);
    const isAccent = result.saturation > .33 && result.chroma > 13 && result.chroma * cell.exposure > 31;
    if (!spread) return { color, isAccent };
    if (!isAccent) return { color: pearlTone(color, spread, cell.finish), isAccent };
    const swing = (cell.finish - .5) * spread;
    const varied = fromHsv((result.hue + swing * .34 + 6) % 6,
      clamp(result.saturation - swing * .22), clamp(result.value + swing * .17));
    return { color: varied, isAccent };
  }

  const STROKE_OFFSETS = [
    [0, -1], [1, -1], [-1, -1], [0, 1], [1, 1], [-1, 1], [-1, 0], [1, 0],
  ];
  const EDGE_NEIGHBORS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const STAGGERED_EDGES = [
    [...EDGE_NEIGHBORS, [1, -1], [1, 1]],
    [...EDGE_NEIGHBORS, [-1, -1], [-1, 1]],
  ];

  function touchingOffsets(grid, row) {
    return grid.staggered ? STAGGERED_EDGES[row % 2] : EDGE_NEIGHBORS;
  }

  function breakColorPatterns(appearance, { cols, rows }, spacing) {
    // 有明显周期时才交换一对邻片，保留这一带的主色比例，同时打断规则落点。
    const result = appearance.slice();
    const moved = new Uint8Array(appearance.length);
    const toneAt = (x, y) => x >= 0 && x < cols && y >= 0 && y < rows
      ? appearance[y * cols + x]?.color : null;
    const sameFamily = (a, b) => a && b && toneDistance(a, b) < 676;

    for (let index = 0; index < appearance.length; index++) {
      const tile = appearance[index];
      if (!tile || moved[index]) continue;
      const col = index % cols;
      const row = Math.floor(index / cols);
      if (random(col, row, 255) >= .46 * spacing) continue;
      const start = Math.floor(random(col, row, 256) * EDGE_NEIGHBORS.length);

      for (let i = 0; i < EDGE_NEIGHBORS.length; i++) {
        const [dx, dy] = EDGE_NEIGHBORS[(start + i) % EDGE_NEIGHBORS.length];
        const x = col + dx;
        const y = row + dy;
        const other = toneAt(x, y);
        const target = y * cols + x;
        if (!other || moved[target] || toneDistance(tile.color, other) < 2116) continue;
        const repeatsAcross = sameFamily(tile.color, toneAt(col + 2 * dx, row + 2 * dy)) &&
          sameFamily(other, toneAt(col + 3 * dx, row + 3 * dy));
        const repeatsDiagonally = [-1, 1].some(side =>
          sameFamily(other, toneAt(col + side * dy, row + side * dx)) &&
          sameFamily(tile.color, toneAt(x + side * dy, y + side * dx)));
        if (!repeatsAcross && !repeatsDiagonally) continue;
        result[index] = appearance[target];
        result[target] = tile;
        moved[index] = moved[target] = 1;
        break;
      }
    }
    return result;
  }

  function scatterStrokeAccents(appearance, cells, { cols, rows }, spacing) {
    const result = appearance.slice();
    const moved = new Uint8Array(appearance.length);
    const ground = cells.map(cell => cell && luminance(cell.paper));

    for (let index = 0; index < appearance.length; index++) {
      const tile = appearance[index];
      if (!tile?.isAccent || moved[index] || ground[index] - luminance(tile.color) < 43) continue;
      const col = index % cols;
      const row = Math.floor(index / cols);
      const sunlit = ease((ground[index] - 145) / 75);
      if (random(col, row, 249) >= (.27 + .11 * sunlit) * spacing) continue;

      const neighbors = STROKE_OFFSETS.map(([dx, dy]) => {
        const x = col + dx;
        const y = row + dy;
        return x >= 0 && x < cols && y >= 0 && y < rows ? y * cols + x : -1;
      });
      if (!neighbors.some(neighbor => appearance[neighbor]?.isAccent)) continue;

      const start = Math.floor(random(col, row, 250) * 6);
      for (let i = 0; i < neighbors.length; i++) {
        const direction = i < 6 ? (start + i) % 6 : i;
        const destination = neighbors[direction];
        const next = appearance[destination];
        if (!next || next.isAccent || moved[destination] || cells[destination].alpha < .5 ||
          Math.abs(ground[index] - ground[destination]) > 28) continue;
        const exposure = clamp((ground[destination] + 12) / (ground[index] + 12), .92, 1.08);
        result[destination] = { ...tile, color: tile.color.map(value => clamp(value * exposure, 0, 255)) };
        result[index] = next;
        moved[index] = moved[destination] = 1;
        break;
      }
    }
    return result;
  }

  function spaceAccents(appearance, cells, grid, spread) {
    const spacing = ease((spread - .12) / .72);
    if (!spacing) return appearance;
    const { cols, rows } = grid;
    const layout = scatterStrokeAccents(breakColorPatterns(appearance, grid, spacing), cells, grid, spacing);

    // Strong local contrast identifies ink strokes while leaving solid colored surfaces intact.
    const marked = layout.map((tile, index) => {
      if (!tile?.isAccent) return null;
      const paper = cells[index].paper;
      const paperLight = luminance(paper);
      if (paperLight - luminance(tile.color) < 43) return null;
      const col = index % cols;
      const row = Math.floor(index / cols);
      const pigment = hsv(tile.color);
      const surface = hsv(paper);
      const priority = .77 * random(col, row, 244) +
        .23 * ease(cells[index].coverage / .14);
      return { index, col, row, pigment, surface, paperLight, priority };
    });
    const candidates = marked.filter(Boolean).sort((a, b) => b.priority - a.priority);
    const selected = new Uint8Array(appearance.length);
    const result = layout.slice();

    for (const { index, col, row, pigment, surface, paperLight } of candidates) {
      const adjacent = [];
      for (const [dx, dy] of touchingOffsets(grid, row)) {
        const x = col + dx;
        const y = row + dy;
        if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
        const other = marked[y * cols + x];
        if (!other || !selected[other.index]) continue;
        const difference = Math.abs(pigment.hue - other.pigment.hue);
        if (Math.min(difference, 6 - difference) < .70) adjacent.push(other.index);
      }

      if (!adjacent.length) {
        selected[index] = 1;
        continue;
      }

      const sunlit = ease((paperLight - 147) / 76);
      const pairChance = 1 - spacing * (.48 + .41 * sunlit);
      if (adjacent.length === 1 && selected[adjacent[0]] === 1 &&
        random(col, row, 245) < pairChance) {
        selected[adjacent[0]] = selected[index] = 2;
        continue;
      }

      // Keep the interrupted placements in the pigment family, with both pale and medium tones.
      const finish = random(col, row, 246);
      const clearTint = sunlit * ease((finish - .56) / .44);
      const amount = spacing * (.45 + .26 * finish + .10 * sunlit + .15 * clearTint);
      const saturation = lerp(pigment.saturation, Math.min(.23 - .10 * clearTint, pigment.saturation), amount);
      const value = lerp(pigment.value, Math.max(pigment.value, surface.value), amount);
      const hue = (pigment.hue + (random(col, row, 247) - .5) * spacing * .32 + 6) % 6;
      const lifted = fromHsv(hue, saturation, value);
      const targetLight = lerp(luminance(layout[index].color), paperLight, amount);
      const scale = targetLight / Math.max(1, luminance(lifted));
      const color = lifted.map(channel => clamp(channel * scale, 0, 255));
      result[index] = { ...layout[index], color };
    }
    return result;
  }

  function naturalPalette(colors, limit) {
    // 基准色板由照片样本生成。分箱聚合相近色，分组时保留有辨识度的小面积颜色。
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
    if (!points.length) return [];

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
      return { group, axis, count, priority: ranges[axis] * Math.pow(count, .29) };
    }

    const groups = [describe(points)];
    while (groups.length < limit) {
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

  function separateNeighborTone(color, placed, grid, spread, level, col, row, primary) {
    const { cols, staggered } = grid;
    const index = row * cols + col;
    const left = col > 0 ? placed[index - 1] : null;
    const above = placed[index - cols];
    const leftTwo = col > 1 ? placed[index - 2] : null;
    const aboveTwo = placed[index - 2 * cols];
    const upperLeft = col > 0 ? placed[index - cols - 1] : null;
    const upperRight = col + 1 < cols ? placed[index - cols + 1] : null;
    const offsetNeighbor = staggered ? (row % 2 ? upperLeft : upperRight) : null;
    const verticalNeighbor = grid.rowPitch === grid.pitch / 2 ? aboveTwo : null;
    if (!left && !above && !leftTwo && !aboveTwo && !upperLeft && !upperRight) return color;

    const shade = 1 - level / (LIGHT_SCENE_LEVELS - 1);
    const minimum = ((24 + 6 * shade) * spread) ** 2;
    const similarity = (a, b) => a && b ? Math.max(0, 1 - toneDistance(a, b) / minimum) : 0;
    const horizontalCycle = similarity(left, col > 2 ? placed[index - 3] : null) *
      (1 - similarity(left, leftTwo));
    const verticalCycle = similarity(above, placed[index - 3 * cols]) *
      (1 - similarity(above, aboveTwo));
    const checker = similarity(left, above) * (1 - similarity(left, upperLeft));
    const base = spriteTone(color);

    function repetitionCost(candidate) {
      // 相邻同色的代价最高。相隔一格和对角的相似度用于识别交替与棋盘式重复。
      // 用软评分挑选落点，让相同色仍可自然出现，避免硬约束生成另一种规则花纹。
      const shown = spriteTone(candidate);
      const leftMatch = similarity(shown, left);
      const aboveMatch = similarity(shown, above);
      const offsetMatch = similarity(shown, offsetNeighbor);
      const verticalMatch = similarity(shown, verticalNeighbor);
      const direct = 2.6 * (leftMatch + aboveMatch + offsetMatch) + 1.5 * verticalMatch +
        (Math.max(leftMatch, aboveMatch, offsetMatch, verticalMatch) === 1 ? 6 : 0);
      const twoSteps = (.40 + 2.1 * horizontalCycle) * similarity(shown, leftTwo) +
        (.40 + 2.1 * verticalCycle) * similarity(shown, aboveTwo);
      const diagonal = (.34 + 1.8 * checker) * similarity(shown, upperLeft) +
        .34 * similarity(shown, upperRight);
      return direct + twoSteps + diagonal + .045 * (toneDistance(shown, base) / minimum);
    }

    let best = color;
    let bestCost = repetitionCost(color);
    if (bestCost === 0) return color;

    const { hue, saturation, value, chroma } = hsv(color);
    const lightness = luminance(color);
    const lightFloor = lightness < 112 ? 0 : lightness < 184 ? 112 : 184;
    const lightCeiling = lightness < 112 ? 112 : lightness < 184 ? 184 : 255;
    const colorShift = spread * ease(chroma / 48);
    const tintShift = colorShift * (1 + .34 * shade);
    const valueShift = spread * (1 + .26 * shade);
    const options = primary ? ACCENT_VARIANTS : PIGMENT_VARIANTS;
    const paleTint = primary ? 0 : spread * (1 - ease((chroma - 8) / 34));
    const start = Math.floor(random(col, row, 141) * options.length);
    const tintStart = Math.floor(random(col, row, 142) * PALE_TINTS.length);
    for (let i = 0; i < options.length; i++) {
      const [h, s, v] = options[(start + i) % options.length];
      const shifted = fromHsv((hue + h * tintShift + 6) % 6,
        clamp(saturation + s * tintShift), clamp(value + v * valueShift));
      if (paleTint) {
        const tint = PALE_TINTS[(tintStart + i) % PALE_TINTS.length];
        for (let channel = 0; channel < 3; channel++) {
          shifted[channel] = clamp(shifted[channel] + tint[channel] * paleTint, 0, 255);
        }
      }
      const shiftedLight = luminance(shifted);
      const allowedLight = clamp(shiftedLight, lightFloor, lightCeiling);
      const candidate = shiftedLight === allowedLight ? shifted
        : mix(color, shifted, (allowedLight - lightness) / (shiftedLight - lightness));
      const cost = repetitionCost(candidate);
      if (cost < bestCost) {
        best = candidate;
        bestCost = cost;
      }
    }
    return best;
  }

  function inkTiles(arranged, cells, grid, strength, spread) {
    const appearance = arranged.map((cell, index) => {
      if (!cell) return null;
      const spot = inkAppearance(cell, strength, index);
      if (spot.index < 2) spot.color = pearlTone(spot.color, spread, cell.finish);
      spot.isAccent = spot.index >= 2;
      return spot;
    });
    return spaceAccents(appearance, cells, grid, spread);
  }

  function naturalTiles(colors, cells, arranged, grid, spread, palette, focusFrom) {
    const bases = palette.slice(0, focusFrom);
    const accents = palette.slice(focusFrom);
    const appearance = colors.map((entry, cellIndex) => {
      if (!entry) return null;
      const useAccent = accents.length && (entry.isAccent || !bases.length);
      const index = useAccent
        ? focusFrom + closestColor(entry.color, accents)
        : closestColor(entry.color, bases);
      const exposure = cells[cellIndex].exposure;
      const pigmentWeight = Math.max(.29 * ease((exposure - 1) / .85), .22 * arranged[cellIndex].highlightInk);
      const swatch = palette[index] ?? entry.color;
      const color = entry.isAccent ? mix(swatch, entry.color, pigmentWeight) : swatch;
      const opacity = entry.isAccent ? .99 : lerp(.88, .73 + arranged[cellIndex].finish * .22, spread);
      return { index, color, opacity, isAccent: entry.isAccent };
    });
    return spaceAccents(appearance, cells, grid, spread);
  }

  function* prepareSteps(image, size, mode, accent, scatter, previous) {
    const grid = gridFor(image, size);
    const sameSampling = previous?.image === image && previous.size === size;
    const cells = sameSampling ? previous.cells : yield* sampleImage(image, grid, size);
    const lighting = sameSampling ? previous.lighting : estimateLighting(cells, grid);
    const cover = sameSampling ? previous.cover : yield* prepareCover(image, cells, grid);
    yield;
    const strength = accent / 100;
    const spread = scatter / 100;
    const arranged = sameSampling && previous.mode === mode && previous.scatter === scatter
      ? previous.arranged : arrangeColors(cells, grid, spread, mode);
    yield;
    const common = { image, size, mode, accent, scatter, grid, cells, arranged, lighting, cover };
    if (mode === "ink") {
      return { ...common, palette: INK, appearance: inkTiles(arranged, cells, grid, strength, spread) };
    }
    const colors = arranged.map(cell => cell && naturalColor(cell, strength, spread));
    // 原照提供大致走势和主色。先建立底色、重点色的基准色板，再美化每片的落点与色值。
    const baseColors = [];
    const accentColors = [];
    for (const entry of colors) {
      if (!entry) continue;
      (entry.isAccent ? accentColors : baseColors).push(entry.color);
    }
    const bases = naturalPalette(baseColors, accentColors.length ? 8 : 15);
    const accents = naturalPalette(accentColors, baseColors.length ? 13 : 18);
    const palette = [...bases, ...accents];
    yield;
    const appearance = naturalTiles(colors, cells, arranged, grid, spread, palette, bases.length);
    return { ...common, palette, appearance, focusFrom: bases.length };
  }

  function* tilesForLayout(prepared, rowRatio, pitchScale) {
    const key = [rowRatio, pitchScale].join("/");
    let appearances = tileAppearance.get(prepared);
    if (!appearances) tileAppearance.set(prepared, appearances = new Map());
    if (appearances.has(key)) return appearances.get(key);
    let sampling = tileSampling.get(prepared.cells);
    if (!sampling) tileSampling.set(prepared.cells, sampling = new Map());
    const { image, size, mode, accent, scatter, palette, focusFrom } = prepared;
    if (!sampling.has(key)) {
      // 色板与遮盖纹理继续共用。排距改变后在每片实际落点取色和估算受光。
      const cellSize = size * pitchScale;
      const grid = gridFor(image, cellSize, rowRatio);
      const cells = yield* sampleImage(image, grid, cellSize);
      sampling.set(key, { grid, cells, lighting: estimateLighting(cells, grid) });
    }
    const sampled = sampling.get(key);
    const { grid, cells } = sampled;
    const strength = accent / 100;
    const spread = scatter / 100;
    const arranged = arrangeColors(cells, grid, spread, mode);
    yield;
    const appearance = mode === "ink"
      ? inkTiles(arranged, cells, grid, strength, spread)
      : naturalTiles(arranged.map(cell => cell && naturalColor(cell, strength, spread)),
        cells, arranged, grid, spread, palette, focusFrom);
    const layout = { ...sampled, appearance };
    appearances.set(key, layout);
    return layout;
  }

  function* renderSteps(target, prepared, mask, full, showThrough, renderer) {
    const { image, palette, scatter, cover } = prepared;
    const rowRatio = ROW_PITCH[renderer.layout] ?? 1;
    const pitchScale = renderer.pitchScale ?? 1;
    const layout = rowRatio === 1 && pitchScale === 1
      ? prepared : yield* tilesForLayout(prepared, rowRatio, pitchScale);
    const { grid, cells, appearance, lighting } = layout;
    const { width, height, pitch, cols, rows } = grid;
    const ctx = target.getContext("2d");
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, target.width, target.height);
    const coverage = full ? null : maskCells(mask, grid);
    const dx = pitch * target.width / width;
    const dy = pitch * target.height / height;
    const usage = Array(palette.length).fill(0);
    const placed = Array(appearance.length).fill(null);
    const variants = renderer.tileVariants?.(grid, image);
    const variation = scatter / 100;
    const transparency = showThrough / 100;
    const elevatedTiles = renderer.drawShadow ? [] : null;
    const coverWidth = prepared.grid.cols * prepared.grid.pitch * target.width / width;
    const coverHeight = prepared.grid.rows * prepared.grid.pitch * target.height / height;
    drawCover(ctx, cover, full ? null : mask, coverWidth, coverHeight, 1 - transparency);

    // 表面和实体轮廓分层。透出滑块只调孔和缝的底层，水珠等材质自身的透光仍通过干净底色表现。
    const needsFootprint = !full || transparency > 0;
    const material = needsFootprint ? makeCanvas(target.width, target.height) : target;
    const paint = material.getContext("2d");
    paint.imageSmoothingQuality = "high";
    const footprint = needsFootprint ? makeCanvas(target.width, target.height) : null;
    if (footprint) {
      const coverageCtx = footprint.getContext("2d");
      coverageCtx.imageSmoothingQuality = "high";
      footprintTargets.set(paint, coverageCtx);
    }

    for (let row = 0; row < rows; row++) {
      const shift = rowShift(grid, row);
      const neighbors = touchingOffsets(grid, row);
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        if (index % 8 === 0) yield;
        const tile = appearance[index];
        if (!tile || (!full && coverage[index] < 54)) continue;

        const color = tile.color;
        const light = lighting[index];
        const nearPigment = neighbors.some(([offsetX, offsetY]) => {
          const x = col + offsetX;
          return x >= 0 && x < cols && appearance[index + offsetY * cols + offsetX]?.isAccent;
        });
        const surface = renderer.chooseSurface?.({ color, isAccent: tile.isAccent, light, variation, nearPigment, col, row });
        const fixedTone = surface?.lockTone || (Math.min(...color) >= 235 && Math.max(...color) - Math.min(...color) <= 11);
        // 重点片用较窄的候选范围。材质可保留自己的纯白高光片。
        const primary = tile.isAccent && luminance(cells[index].paper) - luminance(color) >= 75;
        const tone = !fixedTone && variation
          ? separateNeighborTone(color, placed, grid, variation, light.level, col, row, primary)
          : color;
        placed[index] = fixedTone ? null : spriteTone(tone);
        const opacity = lerp(tile.opacity, 1, surface?.opacityBoost ?? 0);
        paint.globalAlpha = opacity * cells[index].alpha;
        const x = col + .5 + shift;
        const y = (row + .5) * rowRatio;
        const tileData = {
          color: tone, surface, light, col, row, width: dx, height: dy, variation,
          centerX: x * dx, centerY: y * dy, variant: variants?.[index],
        };
        if (renderer.usesUnderpaint) {
          tileData.underpaint = sampleCover(cover, x * pitchScale - .5, y * pitchScale - .5, cells[index].ground.color);
        }
        if (elevatedTiles) {
          renderer.drawShadow(paint, tileData);
          elevatedTiles.push({ tileData, alpha: paint.globalAlpha });
        } else {
          renderer.drawTile(paint, tileData);
        }
        if (usage[tile.index] !== undefined) usage[tile.index]++;
      }
    }

    // 立体材质的投影先铺完，再叠材质本身，避免阴影落在相邻材质表面。
    if (elevatedTiles) {
      for (const [index, { tileData, alpha }] of elevatedTiles.entries()) {
        if (index % 8 === 0) yield;
        paint.globalAlpha = alpha;
        renderer.drawTile(paint, tileData);
      }
    }
    paint.globalAlpha = 1;

    if (footprint) {
      const coverageCtx = footprintTargets.get(paint);
      footprintTargets.delete(paint);
      coverageCtx.globalCompositeOperation = "source-in";
      coverageCtx.drawImage(coverTextures.get(cover) ?? cover, 0, 0, coverWidth, coverHeight);
      ctx.save();
      ctx.globalCompositeOperation = "source-atop";
      ctx.drawImage(footprint, 0, 0);
      ctx.restore();
      ctx.drawImage(material, 0, 0);
      footprint.width = 0;
      material.width = 0;
    }
    return usage;
  }

  function finishSteps(work) {
    let step = work.next();
    while (!step.done) step = work.next();
    return step.value;
  }

  function prepare(...args) {
    return finishSteps(prepareSteps(...args));
  }

  function render(...args) {
    return finishSteps(renderSteps(...args));
  }

  window.Mosaic = {
    version, makeCanvas, prepare, render, prepareSteps, renderSteps, luminance, rgb,
    materialTools: {
      clamp, lerp, mix, hsv, fromHsv, spriteTone, ease, random, makeMaterialSample, shadePaleBody,
      makeFootprint, drawMaterialSprite, drawCenteredSprite,
      LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE,
    },
  };
})();
