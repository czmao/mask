(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { lerp, ease, hsv, fromHsv, random, makeMaterialSample, drawCenteredSprite, LIGHT_SCENE_LEVELS,
    LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const { cellSize, count, columns, url } = window.MosaicCartoonAtlas;
  const layout = "staggered";
  const surface = { opacityBoost: .94 };
  const heads = [];
  const sprites = new Map();
  const shadows = new Map();
  const arrangements = new WeakMap();
  const repeatRadius = count > 30 ? 4 : count > 18 ? 3 : count > 9 ? 2 : count > 3 ? 1 : 0;
  const image = new Image();
  image.src = url;
  const ready = image.decode().then(() => {
    for (let index = 0; index < count; index++) {
      const canvas = makeCanvas(cellSize, cellSize);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const x = index % columns * cellSize;
      const y = Math.floor(index / columns) * cellSize;
      ctx.drawImage(image, x, y, cellSize, cellSize, 0, 0, cellSize, cellSize);
      heads.push({ canvas, pixels: ctx.getImageData(0, 0, cellSize, cellSize) });
    }
  });

  function shadeHead(index, color, light, ground, variation) {
    // 采用画布这一格已经完成跳色的颜色，附近的底色亮度单独进入受光计算。
    const swatch = color.map(Math.round);
    const groundLight = Math.round(luminance(ground) / 8) * 8;
    const paperChroma = Math.max(...ground) - Math.min(...ground);
    const groundTint = Math.round(4 * ease((paperChroma - 9) / 45)) / 4;
    const { level, bearing } = light;
    const key = [index, ...swatch, level, bearing, groundTint, groundLight, variation].join("/");
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 720) sprites.delete(sprites.keys().next().value);

    const { pixels: source } = heads[index];
    const canvas = makeCanvas(cellSize, cellSize);
    const ctx = canvas.getContext("2d");
    const output = ctx.createImageData(cellSize, cellSize);
    const illumination = level / (LIGHT_SCENE_LEVELS - 1);
    const illuminationAngle = DEFAULT_LIGHT_ANGLE + bearing * LIGHT_ANGLE_STEP;
    const hx = Math.cos(illuminationAngle);
    const hy = Math.sin(illuminationAngle);
    const luminanceTarget = luminance(swatch);
    const target = hsv(swatch);
    // 中性底色保留玩具原色。白纸落入阴影时亮度会降低，仍属于同一类。
    const tint = groundTint * (.25 + .35 * variation);
    const ambient = .80 + .20 * ease((groundLight - 36) / 191);
    const swatchShade = .20 * ease((209 - luminanceTarget) / 155) * (.45 + .55 * variation);
    const exposure = (.75 + .25 * illumination - swatchShade) * ambient;
    const faceRelief = .04 + .08 * illumination;
    for (let i = 0; i < source.data.length; i += 4) {
      const alpha = source.data[i + 3];
      if (!alpha) continue;
      const r = source.data[i], g = source.data[i + 1], b = source.data[i + 2];
      const pixelLight = .213 * r + .715 * g + .072 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const faceColor = ease((pixelLight - 33) / 68) * (.20 + .80 * ease((chroma - 7) / 55));
      const x = (i / 4 % cellSize + .5) / cellSize - .5;
      const y = (Math.floor(i / 4 / cellSize) + .5) / cellSize - .5;
      // 保留原图的轮廓和软胶光泽。叠加照片光向时只做低幅度的明暗变化。
      const lighting = exposure + (x * hx + y * hy) * faceRelief;
      const mixAmount = tint * faceColor;
      if (mixAmount > .01) {
        const sourceColor = hsv([r, g, b]);
        const turn = (target.hue - sourceColor.hue + 9) % 6 - 3;
        const hueMix = mixAmount * ease((target.chroma - 10) / 56);
        // 有色脸部沿色相环混色，避免原色和色板色直接叠成灰泥色。
        const paletteHue = chroma < 12 && hueMix > .01 ? target.hue : (sourceColor.hue + turn * hueMix + 6) % 6;
        const saturation = lerp(sourceColor.saturation, Math.max(target.saturation, sourceColor.saturation * .64), mixAmount);
        const value = lerp(sourceColor.value, target.value * (.72 + .27 * sourceColor.value), mixAmount * .50);
        const shadedColor = fromHsv(paletteHue, saturation, value);
        for (let channel = 0; channel < 3; channel++) output.data[i + channel] = shadedColor[channel] * lighting;
      } else {
        output.data[i] = r * lighting;
        output.data[i + 1] = g * lighting;
        output.data[i + 2] = b * lighting;
      }
      output.data[i + 3] = alpha;
    }
    ctx.putImageData(output, 0, 0);
    sprites.set(key, canvas);
    return canvas;
  }

  function shadowSprite(index, { level, bearing }) {
    const key = [index, level, bearing].join("/");
    if (shadows.has(key)) return shadows.get(key);
    if (shadows.size >= 260) shadows.delete(shadows.keys().next().value);
    const canvas = makeCanvas(cellSize, cellSize);
    const ctx = canvas.getContext("2d");
    const angle = DEFAULT_LIGHT_ANGLE + bearing * LIGHT_ANGLE_STEP;
    const illumination = level / (LIGHT_SCENE_LEVELS - 1);
    const length = 1.5 + 2.1 * illumination;
    ctx.shadowBlur = 3.8 + 1.0 * illumination;
    ctx.shadowColor = `rgba(29, 24, 35, ${.21 + .15 * illumination})`;
    // 把本体移出画布，只留下朝背光侧偏移的接触阴影。
    ctx.shadowOffsetX = cellSize - Math.cos(angle) * length;
    ctx.shadowOffsetY = -Math.sin(angle) * length;
    ctx.drawImage(heads[index].canvas, -cellSize, 0);
    shadows.set(key, canvas);
    return canvas;
  }

  function arrangeHeads(grid) {
    if (arrangements.has(grid)) return arrangements.get(grid);
    const { cols, rows } = grid;
    const placed = new Uint16Array(cols * rows);
    const blocked = new Uint32Array(count);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const location = row * cols + col;
        const visit = location + 1;
        const axialColumn = col - Math.ceil(row / 2);
        let available = count;
        // 先排完整网格，遮罩只选画哪些格子。按六角网格的距离查找已放置的头像。
        for (let step = 0; step <= Math.min(row, repeatRadius); step++) {
          const earlierRow = row - step;
          const anchor = axialColumn + Math.ceil(earlierRow / 2);
          const start = Math.max(0, anchor + step - repeatRadius);
          const end = step ? Math.min(cols - 1, anchor + repeatRadius) : col - 1;
          for (let otherCol = start; otherCol <= end; otherCol++) {
            const other = placed[earlierRow * cols + otherCol];
            if (blocked[other] === visit) continue;
            blocked[other] = visit;
            available--;
          }
        }
        let remaining = Math.floor(random(col, row, 812) * available);
        for (let head = 0; head < count; head++) {
          if (blocked[head] === visit) continue;
          if (remaining === 0) {
            placed[location] = head;
            break;
          }
          remaining--;
        }
      }
    }
    arrangements.set(grid, placed);
    return placed;
  }

  function headIndex({ variant, col, row }) {
    return variant ?? Math.floor(random(col, row, 812) * heads.length);
  }

  function drawHead(ctx, tile) {
    const index = headIndex(tile);
    const sprite = shadeHead(index, tile.color, tile.light, tile.underpaint.base, tile.variation);
    drawCenteredSprite(ctx, sprite, tile, 1, heads[index].canvas);
  }

  function drawShadow(ctx, tile) {
    const index = headIndex(tile);
    drawCenteredSprite(ctx, shadowSprite(index, tile.light), tile, 1, null);
  }

  function preview(palette) {
    const ground = palette?.[0]?.color ?? [246, 244, 239];
    return makeMaterialSample(({ color, index, light }) =>
      shadeHead(Math.floor(index * heads.length / 18), color, light, ground, .88), palette, { layout, scale: 1 });
  }

  window.MosaicCartoonMaterial = {
    id: "cartoon-heads", label: "卡通头像", ready, preview,
    renderer: {
      layout, usesUnderpaint: true, tileVariants: arrangeHeads,
      chooseSurface: () => surface, drawShadow, drawTile: drawHead,
    },
  };
})();
