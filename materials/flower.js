(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { clamp, lerp, ease, spriteTone, makeMaterialSample, makeFootprint, drawCenteredSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const template = window.MosaicOrigamiPaper;
  const size = template.size;
  const middle = size / 2;
  const sprites = new Map();
  const surface = { opacityBoost: .46 };
  const paperWhite = [255, 252, 249];

  function bilateralSmooth(src, alphaGrid, radius, sigmaSpace, sigmaRange) {
    const dst = new Float32Array(size * size);
    const invSpace = -1 / (2 * sigmaSpace * sigmaSpace);
    const invRange = -1 / (2 * sigmaRange * sigmaRange);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        if (!alphaGrid[idx]) continue;
        const center = src[idx];
        let sum = 0;
        let mass = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= size) continue;
          for (let dx = -radius; dx <= radius; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= size) continue;
            const nIdx = ny * size + nx;
            if (!alphaGrid[nIdx]) continue;
            const value = src[nIdx];
            const diff = value - center;
            const weight = Math.exp((dx * dx + dy * dy) * invSpace + diff * diff * invRange);
            sum += value * weight;
            mass += weight;
          }
        }
        dst[idx] = mass ? sum / mass : center;
      }
    }
    return dst;
  }

  function readPaper() {
    const rows = atob(template.rows);
    const alphaGrid = new Uint8Array(size * size);
    const rawTone = new Float32Array(size * size);
    let cursor = 0;
    for (let y = 0; y < size; y++) {
      const start = rows.charCodeAt(cursor++);
      const width = rows.charCodeAt(cursor++);
      for (let x = start; x < start + width; x++) {
        const idx = y * size + x;
        alphaGrid[idx] = rows.charCodeAt(cursor++);
        rawTone[idx] = rows.charCodeAt(cursor++);
      }
    }

    // 双边保边降噪：抹平底图 128×128 的照片噪点与颗粒，同时保留清晰的花瓣层间折痕和阴影边界。
    const pass1 = bilateralSmooth(rawTone, alphaGrid, 3, 2.6, 12);
    const toneGrid = bilateralSmooth(pass1, alphaGrid, 3, 2.6, 10);

    const samples = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const alpha = alphaGrid[idx];
        if (!alpha) continue;
        const tone = toneGrid[idx];
        const norm = clamp((tone - 130) / 48, 0, 1.15);

        samples.push({
          offset: idx * 4,
          u: (x + .5 - middle) / middle,
          v: (y + .5 - middle) / middle,
          coverage: alpha / 255,
          // 柔和提亮曲线：让平展折面保持高明度通透色感，只在真正压叠暗缝处收暗。
          relief: .68 + .36 * (norm ** .82),
          occlusion: ease((145 - tone) / 22),
          brightPaper: ease((tone - 161) / 20),
        });
      }
    }
    return samples;
  }

  const paper = readPaper();
  const footprint = makeFootprint(size, paper);

  function flowerSprite(color, { level, bearing }) {
    const pigment = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = [pigment.join(","), level, direction].join("/");
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 580) sprites.delete(sprites.keys().next().value);

    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const direct = ease((light - .18) / .82);
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const pale = ease((luminance(pigment) - 112) / 101);
    const pigmentExposure = .94 + .14 * light;
    const sheet = makeCanvas(size, size);
    const sheetCtx = sheet.getContext("2d");
    const pixels = sheetCtx.createImageData(size, size);

    // 暗部只在压叠缝内生效，略保留体色饱和度，避免发灰发闷。
    const avgPigment = (pigment[0] + pigment[1] + pigment[2]) / 3;
    const shadowTint = [
      clamp(pigment[0] * .64 + (pigment[0] - avgPigment) * .14, 0, 255),
      clamp(pigment[1] * .58 + (pigment[1] - avgPigment) * .12, 0, 255),
      clamp(pigment[2] * .62 + (pigment[2] - avgPigment) * .14, 0, 255),
    ];

    for (const { offset, u, v, coverage, occlusion, relief, brightPaper } of paper) {
      const facing = clamp(.54 + (u * hx + v * hy) * .38);
      const exposure = relief * (pigmentExposure + (facing - .5) * (.04 + .10 * direct));
      const whitening = clamp(brightPaper * (.04 + direct * (.20 + .08 * pale + .10 * facing)), 0, .36);
      const shadowMix = occlusion * (.40 + .10 * (1 - facing)) * (1 - .14 * direct);

      for (let ch = 0; ch < 3; ch++) {
        const lit = clamp(pigment[ch] * exposure, 0, 255);
        const shaded = lerp(lit, shadowTint[ch], shadowMix);
        pixels.data[offset + ch] = lerp(shaded, paperWhite[ch], whitening);
      }
      pixels.data[offset + 3] = coverage * 255;
    }
    sheetCtx.putImageData(pixels, 0, 0);

    const sprite = makeCanvas(size, size);
    const ctx = sprite.getContext("2d");
    ctx.shadowColor = `rgba(38, 32, 42, ${.22 + .08 * pale + .12 * direct})`;
    ctx.shadowBlur = 2.1 + 1.15 * direct;
    ctx.shadowOffsetX = -hx * (1.6 + 1.25 * direct);
    ctx.shadowOffsetY = -hy * (1.6 + 1.25 * direct);
    ctx.drawImage(sheet, 0, 0);
    sprites.set(key, sprite);
    return sprite;
  }

  function drawFlower(ctx, tile) {
    // 原方向的瓣尖在半格错排里避开相邻花瓣，保留纸片的凹口和轮廓。
    drawCenteredSprite(ctx, flowerSprite(tile.color, tile.light), tile, size / 104.5, footprint);
  }

  function previewFlowers(palette) {
    return makeMaterialSample(tile => flowerSprite(tile.color, tile.light), palette);
  }

  window.MosaicFlowerMaterial = {
    id: "flower", label: "折纸花", preview: previewFlowers,
    renderer: { layout: "staggered", chooseSurface: () => surface, drawTile: drawFlower },
  };
})();
