(() => {
  "use strict";

  const { makeCanvas, luminance, rgb, materialTools } = window.Mosaic;
  const {
    ease, lerp, mix, random, spriteTone, makeMaterialSample, drawCenteredSprite, shadePaleBody,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE,
  } = materialTools;
  const size = 118;
  const center = size / 2;
  const radius = 50;
  const width = Math.sqrt(3) * radius;
  const scale = .988 * size / width;
  const layout = "staggered";
  const variants = 6;
  const sprites = new Map();
  const glazeSurface = { opacityBoost: .94 };
  const warmWhite = [255, 252, 247];

  function roundedHexagon(inset) {
    const corners = Array.from({ length: 6 }, (_, index) => {
      const angle = -Math.PI / 2 + index * Math.PI / 3;
      return [center + radius * inset * Math.cos(angle), center + radius * inset * Math.sin(angle)];
    });
    const path = new Path2D();
    // 尖角朝上，两颗错开半格后斜边相接。用小圆角留出有厚度的砖缝。
    const alongEdge = (from, to) => from.map((coordinate, index) => lerp(coordinate, to[index], .105));
    path.moveTo(...alongEdge(corners[0], corners[5]));
    for (const [i, corner] of corners.entries()) {
      if (i > 0) path.lineTo(...alongEdge(corner, corners[i - 1]));
      path.quadraticCurveTo(...corner, ...alongEdge(corner, corners[(i + 1) % 6]));
    }
    path.closePath();
    return path;
  }

  const outline = roundedHexagon(1);
  const glaze = roundedHexagon(.942);
  const footprint = makeCanvas(size, size);
  footprint.getContext("2d").fill(outline);

  function glazeTexture(ctx, pigment, variant, light) {
    const drift = variant / (variants - 1) - .5;
    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(-.47 + .83 * drift);

    // 釉纹只轻微改变片内深浅，提亮与积釉都从当前片色推导。
    const pool = ctx.createRadialGradient(12 + 7 * drift, 21, 4, 12 + 7 * drift, 21, 41);
    const pooledTone = pigment.map(channel => Math.round(channel * .68)).join(",");
    pool.addColorStop(0, `rgba(${pooledTone}, ${.12 + .08 * light})`);
    pool.addColorStop(.55, `rgba(${pooledTone}, .08)`);
    pool.addColorStop(1, `rgba(${pooledTone}, 0)`);
    ctx.fillStyle = pool;
    ctx.fillRect(-size / 2, -size / 2, size, size);

    const lighterTone = mix(pigment, warmWhite, .46).map(Math.round).join(",");
    const ribbon = ctx.createLinearGradient(-38, 0, 37, 0);
    ribbon.addColorStop(0, `rgba(${lighterTone}, 0)`);
    ribbon.addColorStop(.40, `rgba(${lighterTone}, ${.13 + .10 * light})`);
    ribbon.addColorStop(.74, `rgba(${lighterTone}, .10)`);
    ribbon.addColorStop(1, `rgba(${lighterTone}, 0)`);
    const offset = 5 + 17 * drift;
    ctx.beginPath();
    ctx.moveTo(-37, offset + 6);
    ctx.bezierCurveTo(-17, offset - 9, 6, offset + 4, 35, offset - 12);
    ctx.bezierCurveTo(11, offset + 7, -9, offset - 4, -37, offset + 6);
    ctx.fillStyle = ribbon;
    ctx.fill();
    ctx.restore();
  }

  function windowReflection(ctx, angle, variant, amount, pale) {
    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(angle);
    // 低矮的弧面把窗光拉成一边较宽、两端收尖的反光。
    const drift = variant / (variants - 1) - .5;
    const gloss = amount * (.75 + .23 * pale + .12 * drift);
    const haze = ctx.createRadialGradient(25, 6 * drift, 2, 25, 6 * drift, 27);
    haze.addColorStop(0, `rgba(255, 254, 249, ${gloss * .27})`);
    haze.addColorStop(1, "rgba(255, 254, 249, 0)");
    ctx.fillStyle = haze;
    ctx.fillRect(0, -34, 53, 68);

    const crescent = new Path2D();
    crescent.moveTo(21, -23 + 6 * drift);
    crescent.quadraticCurveTo(39, -14, 35, 7);
    crescent.quadraticCurveTo(30, 17, 22, 23 - 4 * drift);
    crescent.quadraticCurveTo(34, 6, 21, -23 + 6 * drift);
    const lobe = ctx.createLinearGradient(23, -18, 34, 18);
    lobe.addColorStop(0, "rgba(255, 254, 249, 0)");
    lobe.addColorStop(.42, `rgba(255, 254, 249, ${gloss * .85})`);
    lobe.addColorStop(.66, `rgba(255, 254, 249, ${gloss * .63})`);
    lobe.addColorStop(1, "rgba(255, 254, 249, 0)");
    ctx.fillStyle = lobe;
    ctx.fill(crescent);
    ctx.restore();
  }

  function ceramicSprite(color, variant, { level, bearing }) {
    const swatch = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = [swatch.join(","), variant, level, direction].join("/");
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 700) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const direct = ease((light - .16) / .84);
    const pale = ease((luminance(swatch) - 124) / 115);
    const pigment = shadePaleBody(swatch, light);
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const acrossFace = () => ctx.createLinearGradient(center + hx * radius, center + hy * radius,
      center - hx * radius, center - hy * radius);
    const shade = strength => rgb(pigment.map(channel => channel * strength));

    const rim = acrossFace();
    rim.addColorStop(0, rgb(mix(pigment, warmWhite, .21 + .45 * direct)));
    rim.addColorStop(.37, rgb(mix(pigment, warmWhite, .05 + .12 * direct)));
    rim.addColorStop(.72, shade(.72 + .11 * (1 - direct)));
    rim.addColorStop(1, shade(.54 + .12 * (1 - direct)));
    ctx.save();
    ctx.shadowColor = `rgba(31, 29, 33, ${.11 + .11 * direct})`;
    ctx.shadowOffsetX = -hx * (1 + 1.2 * direct);
    ctx.shadowOffsetY = -hy * (1 + 1.2 * direct);
    ctx.shadowBlur = 2.6;
    ctx.fillStyle = rim;
    ctx.fill(outline);
    ctx.restore();

    const body = acrossFace();
    body.addColorStop(0, rgb(mix(pigment, warmWhite, .08 + .17 * direct)));
    body.addColorStop(.42, rgb(mix(pigment, warmWhite, .035 + .06 * direct)));
    body.addColorStop(.78, shade(.94 - .08 * direct));
    body.addColorStop(1, shade(.82 - .10 * direct));
    ctx.fillStyle = body;
    ctx.fill(glaze);
    ctx.save();
    ctx.clip(glaze);
    glazeTexture(ctx, pigment, variant, light);
    windowReflection(ctx, angle, variant, .21 + .70 * direct, pale);
    ctx.restore();

    sprites.set(key, canvas);
    return canvas;
  }

  function drawCeramic(ctx, tile) {
    const { color, light, col, row } = tile;
    const variant = Math.floor(random(col, row, 858) * variants);
    drawCenteredSprite(ctx, ceramicSprite(color, variant, light), tile, scale, footprint);
  }

  function previewCeramic(palette) {
    return makeMaterialSample(({ color, index, light }) => ceramicSprite(color, index % variants, light),
      palette, { layout, scale });
  }

  window.MosaicCeramicMaterial = {
    id: "ceramic", label: "釉面瓷片", preview: previewCeramic,
    renderer: { layout, chooseSurface: () => glazeSurface, drawTile: drawCeramic },
  };
})();
