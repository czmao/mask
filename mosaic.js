(() => {
  "use strict";

  const version = "1.1.9";
  const DETAIL = 10;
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
  const sprites = new Map();
  const coverLayers = new WeakMap();
  const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
  const lerp = (a, b, value) => a + (b - a) * value;
  const mix = (a, b, value) => a.map((channel, index) => lerp(channel, b[index], value));
  const luminance = ([r, g, b]) => .213 * r + .715 * g + .072 * b;
  const rgb = (color) => "rgb(" + color.map(Math.round).join(",") + ")";
  const spriteTone = color => color.map(channel => Math.min(255, Math.round(channel / 4) * 4));
  const toneDistance = (a, b) => .88 * (a[0] - b[0]) ** 2 + 1.30 * (a[1] - b[1]) ** 2 +
    .82 * (a[2] - b[2]) ** 2;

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
          mean, paper: lightTone, exposure, ink: ink / totalAlpha,
          alpha: Math.min(1, totalAlpha / (DETAIL * DETAIL / 6)),
          coverage: pigmentCoverage, highlightInk,
          focus: focusWeight ? focus.map(value => value / focusWeight) : mean,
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
      momentX += (2 * (i % cols + .5) / cols - 1) * contrast;
      momentY += (2 * (Math.floor(i / cols) + .5) / rows - 1) * contrast;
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

  function prepareCover(cells, grid) {
    const cover = makeCanvas(grid.cols, grid.rows);
    const ctx = cover.getContext("2d");
    const pixels = ctx.createImageData(grid.cols, grid.rows);
    for (let channel = 0; channel < 3; channel++) {
      // Estimate the surface color from the lighter samples, then suppress detail across cells.
      const colors = cells.map(cell => cell ? cell.paper[channel] : null);
      const smoothed = smoothGrid(smoothGrid(colors, grid, true), grid, false);
      for (let i = 0; i < cells.length; i++) {
        if (smoothed[i] === null) continue;
        pixels.data[i * 4 + channel] = smoothed[i];
        pixels.data[i * 4 + 3] = 255;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return cover;
  }

  function drawCover(ctx, cover, mask, width, height, opacity) {
    if (opacity <= 0) return;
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
      layerCtx.drawImage(cover, 0, 0, width, height);
      layerCtx.globalCompositeOperation = "destination-in";
      layerCtx.drawImage(mask, 0, 0, layer.width, layer.height);
      layerCtx.globalCompositeOperation = "source-over";
      ctx.drawImage(layer, 0, 0);
    } else {
      ctx.drawImage(cover, 0, 0, width, height);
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
      for (const [dx, dy] of EDGE_NEIGHBORS) {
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

  function separateNeighborTone(color, placed, cols, spread, level, col, row, primary) {
    const index = row * cols + col;
    const left = col > 0 ? placed[index - 1] : null;
    const above = placed[index - cols];
    const leftTwo = col > 1 ? placed[index - 2] : null;
    const aboveTwo = placed[index - 2 * cols];
    const upperLeft = col > 0 ? placed[index - cols - 1] : null;
    const upperRight = col + 1 < cols ? placed[index - cols + 1] : null;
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
      const direct = 2.6 * (leftMatch + aboveMatch) +
        (leftMatch === 1 || aboveMatch === 1 ? 6 : 0);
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

  function prepare(image, size, mode, accent, scatter, previous) {
    const grid = gridFor(image, size);
    const sameSampling = previous?.image === image && previous.size === size;
    const cells = sameSampling ? previous.cells : sampleImage(image, grid);
    const lighting = sameSampling ? previous.lighting : estimateLighting(cells, grid);
    const cover = sameSampling ? previous.cover : prepareCover(cells, grid);
    const strength = accent / 100;
    const spread = scatter / 100;
    const arranged = sameSampling && previous.mode === mode && previous.scatter === scatter
      ? previous.arranged : arrangeColors(cells, grid, spread, mode);
    const common = { image, size, mode, scatter, grid, cells, arranged, lighting, cover };
    if (mode === "ink") {
      const appearance = arranged.map((cell, index) => {
        if (!cell) return null;
        const spot = inkAppearance(cell, strength, index);
        if (spot.index < 2) spot.color = pearlTone(spot.color, spread, cell.finish);
        spot.isAccent = spot.index >= 2;
        return spot;
      });
      return { ...common, palette: INK, appearance: spaceAccents(appearance, cells, grid, spread) };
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
    const appearance = colors.map((entry, cellIndex) => {
      if (!entry) return null;
      const index = entry.isAccent
        ? bases.length + closestColor(entry.color, accents)
        : closestColor(entry.color, bases);
      const exposure = cells[cellIndex].exposure;
      const pigmentWeight = Math.max(.29 * ease((exposure - 1) / .85), .22 * arranged[cellIndex].highlightInk);
      const color = entry.isAccent
        ? mix(palette[index], entry.color, pigmentWeight) : palette[index];
      const opacity = entry.isAccent ? .99 : lerp(.88, .73 + arranged[cellIndex].finish * .22, spread);
      return { index, color, opacity, isAccent: entry.isAccent };
    });
    return { ...common, palette, appearance: spaceAccents(appearance, cells, grid, spread), focusFrom: bases.length };
  }

  function beadSprite(color, variant, { level, bearing }, finish) {
    const pigment = spriteTone(color);
    const pearl = finish === "pearl";
    const isAccent = finish === "pigment";
    const whiteTile = finish === "white";
    const direction = (bearing + 16) % 16;
    const key = pigment.join(",") + "/" + variant + "/" + level + "/" + direction + "/" + finish;
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 1200) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(72, 72);
    const ctx = canvas.getContext("2d");
    const x = 35;
    const y = 35.2;
    const outer = 26.5;
    const inner = 10.2 + (variant % 4) * .41;
    const illumination = level / (LIGHT_SCENE_LEVELS - 1);
    const angle = direction * LIGHT_ANGLE_STEP;
    const beam = ease((illumination - .34) / .66);
    const pearlTint = pearl ? mix(pigment, [249, 251, 252], .09 + beam * .59) : pigment;
    const tone = whiteTile ? mix([206, 215, 224], [252, 253, 255], .66 + illumination * .34) : pearlTint;
    const pale = ease((luminance(tone) - 152) / 94);
    const faceTone = mix(tone, [28, 25, 32], (whiteTile ? .024 : .055) * pale * beam);
    const glint = clamp((.34 + variant * .055) * (.76 + illumination * .45) +
      beam * (pearl ? .23 : .10));

    function ring(centerX, centerY, outside, inside) {
      const path = new Path2D();
      path.arc(centerX, centerY, outside, 0, Math.PI * 2);
      path.moveTo(centerX + inside, centerY);
      path.arc(centerX, centerY, inside, 0, Math.PI * 2, true);
      return path;
    }

    const transmittedShade = mix(tone, [46, 39, 49], .78).map(Math.round).join(",");
    ctx.fillStyle = "rgba(" + transmittedShade + ", " + (.12 + beam * .09) + ")";
    ctx.shadowColor = "rgba(" + transmittedShade + ", " + (.27 + beam * .20) + ")";
    ctx.shadowBlur = lerp(2.9, 2.0, beam);
    const shadowDirection = DEFAULT_LIGHT_ANGLE + angle + Math.PI;
    const shadowLength = lerp(1.25, 1.90, beam);
    ctx.shadowOffsetX = Math.cos(shadowDirection) * shadowLength;
    ctx.shadowOffsetY = Math.sin(shadowDirection) * shadowLength;
    ctx.fill(ring(x, y, outer, inner + 1.05));
    ctx.shadowColor = "transparent";

    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.translate(-x, -y);
    const side = ctx.createLinearGradient(15, 12, 50, 61);
    side.addColorStop(0, rgb(mix(tone, [255, 255, 255], .14 + illumination * .15)));
    side.addColorStop(1, rgb(mix(tone, [24, 21, 39], whiteTile ? .37 : .28)));
    ctx.fillStyle = side;
    ctx.fill(ring(x, y + .65, outer + .25, inner));

    const faceShape = ring(x, y, outer - .55, inner + 1.18);
    const face = ctx.createLinearGradient(16, 13, 53, 57);
    face.addColorStop(0, rgb(mix(faceTone, [250, 253, 255], .055 + glint * .10)));
    face.addColorStop(.53, rgb(faceTone));
    face.addColorStop(1, rgb(mix(faceTone, [24, 21, 39], .12 + beam * .025 + (whiteTile ? .04 : 0))));
    ctx.fillStyle = face;
    ctx.fill(faceShape);

    ctx.save();
    ctx.clip(faceShape);
    ctx.translate(23.5 + variant * 1.36, 18 + (variant % 3) * 1.5);
    ctx.rotate(-.79 + (variant % 5) * .13);
    ctx.scale(1, .27 + (variant % 3) * .06);
    const reflection = ctx.createRadialGradient(0, 0, 0, 0, 0, 24);
    const reflectedLight = variant % 3 === 0 ? "235, 245, 255" : "255, 253, 245";
    const faceGlint = glint * (isAccent ? .84 : 1);
    reflection.addColorStop(0, "rgba(" + reflectedLight + ", " + faceGlint + ")");
    reflection.addColorStop(.34, "rgba(" + reflectedLight + ", " + faceGlint * .72 + ")");
    reflection.addColorStop(.73, "rgba(" + reflectedLight + ", " + faceGlint * .30 + ")");
    reflection.addColorStop(1, "rgba(" + reflectedLight + ", 0)");
    ctx.fillStyle = reflection;
    ctx.fillRect(-24, -24, 48, 48);
    ctx.restore();

    const innerEdge = ctx.createLinearGradient(28, 22, 42, 47);
    innerEdge.addColorStop(0, rgb(mix(tone, [24, 19, 34], .45 + beam * .055)));
    innerEdge.addColorStop(.54, rgb(mix(tone, [35, 27, 48], .18)));
    innerEdge.addColorStop(1, rgb(mix(tone, [248, 252, 255], .25 + illumination * .26)));
    ctx.fillStyle = innerEdge;
    ctx.fill(ring(x, y, inner + 1.45, inner - .28));

    const edgeLight = ctx.createLinearGradient(13, 29, 36, 9);
    edgeLight.addColorStop(0, "#fffdf819");
    edgeLight.addColorStop(.58, "rgba(255, 253, 248, " + clamp(.20 + glint * .56 + illumination * .21) + ")");
    edgeLight.addColorStop(1, "#fffdf82c");
    ctx.beginPath();
    ctx.arc(x, y, outer - 1.75, 3.44 + .075 * variant, 4.62 + .09 * variant);
    ctx.strokeStyle = edgeLight;
    ctx.lineCap = "round";
    ctx.lineWidth = .89 + glint * .75;
    ctx.stroke();

    // The inward-facing lip catches light across the hole from the outer rim.
    const lipLight = ctx.createLinearGradient(46, 38, 36, 48);
    lipLight.addColorStop(0, "rgba(248, 252, 255, " + (.10 + illumination * .14) + ")");
    lipLight.addColorStop(.53, "rgba(248, 252, 255, " + (.29 + illumination * .37 + (pearl ? beam * .24 : 0)) + ")");
    lipLight.addColorStop(1, "rgba(248, 252, 255, .16)");
    ctx.beginPath();
    ctx.arc(x, y, inner + .96, .32, 1.78);
    ctx.strokeStyle = lipLight;
    ctx.lineWidth = .73 + illumination * .48;
    ctx.stroke();

    sprites.set(key, canvas);
    return canvas;
  }

  function beadFinish(tone, isAccent, level, spread, nearPigment, col, row) {
    if (isAccent) return "pigment";
    const pigment = hsv(tone);
    if (pigment.saturation >= .32 || pigment.value <= .57) return "neutral";

    const illumination = level / (LIGHT_SCENE_LEVELS - 1);
    const directLight = ease((illumination - .47) / .53);
    const whiteChance = (.025 + .125 * spread) * directLight * (nearPigment ? 1.32 : .75);
    if (pigment.saturation < .25 && random(col, row, 194) < whiteChance) return "white";
    return random(col, row, 195) < .04 + .08 * illumination ? "pearl" : "neutral";
  }

  function render(target, prepared, mask, full, showThrough) {
    const { image, grid, cells, appearance, palette, scatter, lighting, cover } = prepared;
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
    const variation = scatter / 100;
    const transparency = showThrough / 100;
    const faceOpacity = 1 - .59 * transparency;
    drawCover(ctx, cover, full ? null : mask, cols * dx, rows * dy, 1 - transparency);

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        const material = appearance[index];
        if (!material || (!full && coverage[index * 4 + 3] < 54)) continue;

        const color = material.color;
        const light = lighting[index];
        const nearPigment = (col > 0 && appearance[index - 1]?.isAccent) ||
          (col + 1 < cols && appearance[index + 1]?.isAccent) ||
          appearance[index - cols]?.isAccent || appearance[index + cols]?.isAccent;
        const finish = beadFinish(color, material.isAccent, light.level, variation, nearPigment, col, row);
        const pureWhite = finish === "white" || (Math.min(...color) >= 235 && Math.max(...color) - Math.min(...color) <= 11);
        // 少量白亮片由受光决定，强对比重点片用较窄的候选范围，层次主要由过渡色承担。
        const primary = material.isAccent && luminance(cells[index].paper) - luminance(color) >= 75;
        const tone = !pureWhite && variation
          ? separateNeighborTone(color, placed, cols, variation, light.level, col, row, primary)
          : color;
        placed[index] = pureWhite ? null : spriteTone(tone);
        const jitter = (random(col, row, 92) * 4294967296) >>> 0;
        const offsetX = ((jitter & 15) / 15 - .5) * (.045 + variation * .072);
        const offsetY = (((jitter >>> 4) & 15) / 15 - .5) * (.045 + variation * .06);
        const size = 1.215 + ((jitter >>> 8) & 7) * .012;
        const tilt = 1 - ((jitter >>> 17) & 7) / 7 * .048;
        const opacity = finish === "white" ? lerp(material.opacity, 1, .72) : material.opacity;
        ctx.globalAlpha = opacity * cells[index].alpha * faceOpacity;
        ctx.drawImage(beadSprite(tone, (jitter >>> 14) % 8, light, finish),
          (col + .5 + offsetX - size * .5) * dx, (row + .5 + offsetY - size * tilt * .5) * dy,
          dx * size, dy * size * tilt);
        usage[material.index]++;
      }
    }

    ctx.globalAlpha = 1;
    return usage;
  }

  window.BeadMosaic = { version, makeCanvas, prepare, render, luminance, rgb };
})();
