(() => {
  "use strict";

  const DETAIL = 10;
  const INK = [
    [230, 226, 212], [214, 215, 207], [180, 183, 198],
    [143, 146, 181], [77, 85, 149], [34, 44, 112],
  ];
  const sprites = new Map();
  const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
  const lerp = (a, b, value) => a + (b - a) * value;
  const mix = (a, b, value) => a.map((channel, index) => lerp(channel, b[index], value));
  const luminance = ([r, g, b]) => .213 * r + .715 * g + .072 * b;
  const rgb = (color) => "rgb(" + color.map(Math.round).join(",") + ")";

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
        let ink = 0;
        let strongest = null;
        let bestSignal = 0;
        const [paperR, paperG, paperB] = lightTone;
        for (const sample of pixels) {
          const [r, g, b] = sample.pixel;
          const difference = light - sample.light;
          const blue = clamp((Math.max(b - r + 3, b - g - 1) - 1) / 36);
          ink += blue * clamp((difference - 6) / 76) * sample.alpha;
          const color = hsv(sample.pixel);
          const opponentChange = Math.max(
            Math.abs((r - g) - (paperR - paperG)),
            Math.abs((b - g) - (paperB - paperG)),
            Math.abs((r - b) - (paperR - paperB)),
          );
          const signal = ease((color.saturation - .21) / .43) *
            ease((color.chroma - 16) / 52) * ease((opponentChange - 9) / 57) * sample.alpha;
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

        cells.push({
          mean, paper: lightTone, ink: ink / totalAlpha,
          alpha: Math.min(1, totalAlpha / (DETAIL * DETAIL / 6)),
          coverage: coverage / totalAlpha,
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
      const movesColor = drift > localAmount * 1.12 && local < borrowed * .83;
      return {
        ...cell,
        [channel]: movesColor ? drift : localAmount,
        focus: movesColor ? donor.focus : cell.focus,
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
    const base = level < 2 ? mix(cell.paper, color, .28) : mix(cell.paper, color, .20 + level * .033);
    return { color, base, index: level, opacity: level < 2 ? .83 : .97 };
  }

  function naturalColor(cell, strength, spread) {
    const base = hsv(cell.mean);
    const focus = hsv(cell.focus);
    const evidence = cell.coverage * (.76 + .60 * strength);
    const amount = clamp(ease((evidence - .006) / .063) * strength * 1.62);
    const baseStrength = strength * ease((base.saturation - .27) / .42) * ease((base.chroma - 24) / 46);
    const baseSaturation = base.saturation + (1 - base.saturation) * baseStrength * .16;
    const baseValue = base.value + (1 - base.value) * (.025 + baseStrength * .11);
    const liftedSaturation = focus.saturation + (1 - focus.saturation) * strength * .39;
    const liftedValue = focus.value + (1 - focus.value) * strength * .22;
    const color = amount > .10
      ? fromHsv(focus.hue, lerp(baseSaturation, liftedSaturation, Math.pow(amount, .76)),
        lerp(baseValue, liftedValue, amount))
      : fromHsv(base.hue, baseSaturation, baseValue);
    const result = hsv(color);
    const isAccent = result.saturation > .33 && result.chroma > 31;
    if (!spread) return { color, isAccent };
    if (!isAccent) return { color: pearlTone(color, spread, cell.finish), isAccent };
    const swing = (cell.finish - .5) * spread;
    const varied = fromHsv((result.hue + swing * .34 + 6) % 6,
      clamp(result.saturation - swing * .22), clamp(result.value + swing * .17));
    return { color: varied, isAccent };
  }

  function naturalPalette(colors, limit) {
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

  function prepare(image, size, mode, accent, scatter, previous) {
    const grid = gridFor(image, size);
    const sameSampling = previous?.image === image && previous.size === size;
    const cells = sameSampling ? previous.cells : sampleImage(image, grid);
    const strength = accent / 100;
    const spread = scatter / 100;
    const arranged = sameSampling && previous.mode === mode && previous.scatter === scatter
      ? previous.arranged : arrangeColors(cells, grid, spread, mode);
    const common = { image, size, mode, scatter, grid, cells, arranged };
    if (mode === "ink") {
      return { ...common, palette: INK, appearance: arranged.map((cell, index) => {
        if (!cell) return null;
        const spot = inkAppearance(cell, strength, index);
        if (spot.index < 2) spot.color = pearlTone(spot.color, spread, cell.finish);
        return spot;
      }) };
    }
    const colors = arranged.map(cell => cell && naturalColor(cell, strength, spread));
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
      const color = palette[index];
      const cell = cells[cellIndex];
      const opacity = entry.isAccent ? .99 : lerp(.88, .73 + arranged[cellIndex].finish * .22, spread);
      return { index, color, opacity, base: mix(cell.paper, cell.mean, .57 - spread * .37) };
    });
    return { ...common, palette, appearance, focusFrom: bases.length };
  }

  function beadSprite(color, variant) {
    const tone = color.map(channel => Math.min(255, Math.round(channel / 4) * 4));
    const key = tone.join(",") + "/" + variant;
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 950) sprites.clear();

    const canvas = makeCanvas(72, 72);
    const ctx = canvas.getContext("2d");
    const x = 35;
    const y = 35.2;
    const outer = 26.5;
    const inner = 10.2 + (variant % 4) * .41;
    const glint = [.34, .39, .45, .50, .56, .61, .67, .73][variant];

    function ring(centerX, centerY, outside, inside) {
      const path = new Path2D();
      path.arc(centerX, centerY, outside, 0, Math.PI * 2);
      path.moveTo(centerX + inside, centerY);
      path.arc(centerX, centerY, inside, 0, Math.PI * 2, true);
      return path;
    }

    ctx.fillStyle = "#2117252d";
    ctx.shadowColor = "#2d203c60";
    ctx.shadowBlur = 2.8;
    ctx.shadowOffsetX = .65;
    ctx.shadowOffsetY = 1.45;
    ctx.fill(ring(x, y + .45, outer, inner + 1.05));
    ctx.shadowColor = "transparent";

    const side = ctx.createLinearGradient(15, 12, 50, 61);
    side.addColorStop(0, rgb(mix(tone, [255, 255, 255], .20)));
    side.addColorStop(1, rgb(mix(tone, [24, 21, 39], .28)));
    ctx.fillStyle = side;
    ctx.fill(ring(x, y + .65, outer + .25, inner));

    const faceShape = ring(x, y, outer - .55, inner + 1.18);
    const face = ctx.createLinearGradient(16, 13, 53, 57);
    face.addColorStop(0, rgb(mix(tone, [250, 253, 255], .07 + glint * .065)));
    face.addColorStop(.53, rgb(tone));
    face.addColorStop(1, rgb(mix(tone, [24, 21, 39], .12)));
    ctx.fillStyle = face;
    ctx.fill(faceShape);

    ctx.save();
    ctx.clip(faceShape);
    ctx.translate(23.5 + variant * 1.36, 18 + (variant % 3) * 1.5);
    ctx.rotate(-.79 + (variant % 5) * .13);
    ctx.scale(1, .27 + (variant % 3) * .06);
    const reflection = ctx.createRadialGradient(0, 0, 0, 0, 0, 24);
    const reflectedLight = variant % 3 === 0 ? "235, 245, 255" : "255, 253, 245";
    reflection.addColorStop(0, "rgba(" + reflectedLight + ", " + glint + ")");
    reflection.addColorStop(.34, "rgba(" + reflectedLight + ", " + glint * .72 + ")");
    reflection.addColorStop(.73, "rgba(" + reflectedLight + ", " + glint * .30 + ")");
    reflection.addColorStop(1, "rgba(" + reflectedLight + ", 0)");
    ctx.fillStyle = reflection;
    ctx.fillRect(-24, -24, 48, 48);
    ctx.restore();

    const innerEdge = ctx.createLinearGradient(28, 22, 42, 47);
    innerEdge.addColorStop(0, rgb(mix(tone, [24, 19, 34], .45)));
    innerEdge.addColorStop(.54, rgb(mix(tone, [35, 27, 48], .18)));
    innerEdge.addColorStop(1, rgb(mix(tone, [255, 255, 255], .40)));
    ctx.fillStyle = innerEdge;
    ctx.fill(ring(x, y, inner + 1.45, inner - .28));

    const edgeLight = ctx.createLinearGradient(13, 29, 36, 9);
    edgeLight.addColorStop(0, "#fffdf819");
    edgeLight.addColorStop(.58, "rgba(255, 253, 248, " + (.28 + glint * .69) + ")");
    edgeLight.addColorStop(1, "#fffdf82c");
    ctx.beginPath();
    ctx.arc(x, y, outer - 1.75, 3.44 + .075 * variant, 4.62 + .09 * variant);
    ctx.strokeStyle = edgeLight;
    ctx.lineCap = "round";
    ctx.lineWidth = .92 + glint * .70;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, inner + .96, .48, 1.64);
    ctx.strokeStyle = "#fffdf87a";
    ctx.lineWidth = .82;
    ctx.stroke();

    sprites.set(key, canvas);
    return canvas;
  }

  function render(target, prepared, mask, full, showThrough) {
    const { image, grid, cells, appearance, palette, scatter } = prepared;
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
    const variation = scatter / 100;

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
      const col = index % cols;
      const row = Math.floor(index / cols);
      const jitter = (random(col, row, 92) * 4294967296) >>> 0;
      const offsetX = ((jitter & 15) / 15 - .5) * (.045 + variation * .072);
      const offsetY = (((jitter >>> 4) & 15) / 15 - .5) * (.045 + variation * .06);
      const size = 1.215 + ((jitter >>> 8) & 7) * .012;
      const tilt = 1 - ((jitter >>> 17) & 7) / 7 * .048;
      ctx.globalAlpha = material.opacity * cells[index].alpha;
      ctx.drawImage(beadSprite(material.color, (jitter >>> 14) % 8),
        x + (.5 + offsetX - size * .5) * dx, y + (.5 + offsetY - size * tilt * .5) * dy,
        dx * size, dy * size * tilt);
    }

    ctx.globalAlpha = 1;
    return usage;
  }

  window.BeadMosaic = { makeCanvas, prepare, render, luminance, rgb };
})();
