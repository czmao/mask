(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { clamp, lerp, ease, spriteTone, makeMaterialSample, makeFootprint, drawMaterialSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const template = window.MosaicOrigamiPaper;
  const size = template.size;
  const middle = size / 2;
  const sprites = new Map();
  const surface = { opacityBoost: .46 };
  const paperWhite = [255, 252, 249];

  function readPaper() {
    const rows = atob(template.rows);
    const samples = [];
    let cursor = 0;
    for (let y = 0; y < size; y++) {
      const start = rows.charCodeAt(cursor++);
      const width = rows.charCodeAt(cursor++);
      for (let x = start; x < start + width; x++) {
        const alpha = rows.charCodeAt(cursor++);
        const tone = rows.charCodeAt(cursor++);
        if (!alpha) continue;
        samples.push({
          offset: (y * size + x) * 4,
          u: (x + .5 - middle) / middle,
          v: (y + .5 - middle) / middle,
          coverage: alpha / 255,
          relief: (tone / 165) ** 1.16,
          brightPaper: ease((tone - 160) / 24),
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
    const direct = ease((light - .22) / .78);
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const pale = ease((luminance(pigment) - 112) / 101);
    const pigmentExposure = .79 + .18 * light;
    const sheet = makeCanvas(size, size);
    const sheetCtx = sheet.getContext("2d");
    const pixels = sheetCtx.createImageData(size, size);

    for (const { offset, u, v, coverage, relief, brightPaper } of paper) {
      const facing = clamp(.54 + (u * hx + v * hy) * .51);
      // 灰度取自参考图的折面、纸纹和层间暗影，体色沿用照片色板。
      const exposure = relief * (pigmentExposure + (facing - .5) * (.045 + .12 * direct));
      // 参考图已有的浅色折面额外向纸白过渡，光越强越明显，边缝的暗部仍保持分离。
      const whitening = brightPaper * (.055 + direct * (.34 + .19 * pale + .26 * facing));
      for (let ch = 0; ch < 3; ch++) {
        pixels.data[offset + ch] = lerp(clamp(pigment[ch] * exposure, 0, 255), paperWhite[ch], whitening);
      }
      pixels.data[offset + 3] = coverage * 255;
    }
    sheetCtx.putImageData(pixels, 0, 0);

    const sprite = makeCanvas(size, size);
    const ctx = sprite.getContext("2d");
    ctx.shadowColor = `rgba(39, 33, 43, ${.23 + .09 * pale + .13 * direct})`;
    ctx.shadowBlur = 2.30 + 1.20 * direct;
    ctx.shadowOffsetX = -hx * (1.65 + 1.30 * direct);
    ctx.shadowOffsetY = -hy * (1.65 + 1.30 * direct);
    ctx.drawImage(sheet, 0, 0);
    sprites.set(key, sprite);
    return sprite;
  }

  function drawFlower(ctx, { color, light, col, row, width, height }) {
    // 所有花瓣和切口按参考图的原方向放置，位置固定在对应网格中心。
    const edge = Math.min(width, height) * 1.11;
    const x = (col + .5) * width;
    const y = (row + .5) * height;
    drawMaterialSprite(ctx, flowerSprite(color, light), x - edge / 2, y - edge / 2, edge, edge, footprint);
  }

  function previewFlowers(palette) {
    return makeMaterialSample(tile => flowerSprite(tile.color, tile.light), palette);
  }

  window.MosaicFlowerMaterial = {
    id: "flower", label: "折纸花", preview: previewFlowers,
    renderer: { chooseSurface: () => surface, drawTile: drawFlower },
  };
})();
