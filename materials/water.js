(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { clamp, lerp, mix, ease, random, spriteTone, makeMaterialSample, makeFootprint, drawMaterialSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const size = 64;
  const center = size / 2;
  const radius = 25.6;
  const shapeCount = 8;
  const surface = { opacityBoost: .64 };
  const neutralGround = { base: [221, 217, 211], dx: 0, dy: 0 };
  const reflectionColor = [254, 252, 250];
  const droplets = new Map();
  const shadows = new Map();

  const gaussian = x => Math.exp(-x * x);

  function dropShape(variant) {
    const rotation = random(variant, 0, 941) * Math.PI;
    const spread = .979 + .042 * random(variant, 0, 942);
    const swell = random(variant, 0, 943) - .5;
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const capRadius = 1.51 + .18 * swell;
    const floor = Math.sqrt(capRadius ** 2 - 1);
    const eta = 1 / 1.333;
    const rays = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x + .5 - center) / radius;
        const v = (y + .5 - center) / radius;
        const a = (u * c + v * s) / (1 + .035 * swell);
        const b = (-u * s + v * c) / spread;
        const r = Math.hypot(a, b) * (1 + .09 * swell * (a * a - b * b) * b + .05 * swell * a * b);
        const coverage = clamp((1 - r) * radius + .5);
        if (!coverage) continue;

        // 俯看接近圆形。视线穿过低圆顶折向底面，只取已处理的平滑底色。
        const h = Math.sqrt(capRadius ** 2 - Math.min(r, 1) ** 2);
        const nz = h / capRadius;
        const bend = eta * nz - Math.sqrt(1 - eta ** 2 * (1 - nz ** 2));
        const travel = (h - floor) / (eta - bend * nz);
        const refraction = .72 * (1 + bend * travel / capRadius);
        rays.push({
          offset: (y * size + x) * 4,
          u, v, coverage, refraction,
          rim: ease((r - .66) / .32),
          contact: gaussian((r - .95) / .055),
          tintBand: ease((r - .26) / .57),
        });
      }
    }
    return { rays, swell };
  }

  const shapes = Array.from({ length: shapeCount }, (_, i) => dropShape(i));
  const footprints = shapes.map(({ rays }) => makeFootprint(size, rays));

  function waterSprite(color, variant, { level, bearing }, underpaint = neutralGround) {
    const pigment = spriteTone(color);
    const base = (underpaint.base ?? neutralGround.base).map(channel => Math.min(255, Math.round(channel / 8) * 8));
    const dx = Math.round(underpaint.dx / 4) * 4;
    const dy = Math.round(underpaint.dy / 4) * 4;
    const direction = (bearing + 16) % 16;
    const key = [pigment.join(","), base.join(","), dx, dy, variant, level, direction].join("/");
    if (droplets.has(key)) return droplets.get(key);
    if (droplets.size >= 900) droplets.delete(droplets.keys().next().value);

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(size, size);
    const { rays, swell } = shapes[variant];
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const beam = (level / (LIGHT_SCENE_LEVELS - 1)) ** 1.45;
    const room = ease((luminance(base) - 12) / 84);
    const pigmentWeight = .07 + .77 * ease((luminance(base) - luminance(pigment) - 8) / 99);
    const transmittedColor = mix(pigment, [255, 254, 250], .91 + .085 * beam);
    const reflectionPower = room * (.16 + .63 * beam);
    const transmissionPower = clamp(.32 * room + .70 * beam);

    for (const { offset, u, v, coverage, refraction, rim, contact, tintBand } of rays) {
      const along = u * hx + v * hy;
      const across = -u * hy + v * hx;
      const lee = ease((-.07 - along) / .78);
      const shade = .012 + .029 * rim + .14 * lee * (.18 + .82 * rim)
        + (.13 + .26 * beam) * contact * (.10 + .90 * lee);

      // 窗光只在局部曲面反射。珠底折光偏白，紧挨着的接触暗边把这片光衬出来。
      const arc = .69 - .52 * across ** 2 + .17 * swell * across;
      const softReflection = gaussian((along - arc) / (.14 + .035 * beam))
        * gaussian((across + .12 + .24 * swell) / .34);
      const brightReflection = gaussian((along - arc + .025) / (.053 + .024 * beam))
        * gaussian((across + .14 + .30 * swell) / .24);
      const reflected = (.31 * softReflection + .69 * brightReflection) * reflectionPower;
      const exitArc = -.81 + .76 * (across - .27 * swell) ** 2;
      const transmitted = gaussian((along - exitArc) / (.064 + .083 * beam))
        * gaussian((across - .13) / (.37 + .07 * beam)) * transmissionPower;

      const groundShift = (u * dx + v * dy) * refraction;
      const pigmentMix = pigmentWeight * (.29 + .62 * tintBand * (.42 + .58 * lee));
      for (let ch = 0; ch < 3; ch++) {
        const ground = clamp(base[ch] + groundShift, 0, 255);
        const body = lerp(ground, pigment[ch], pigmentMix) * (1 - shade);
        const lit = lerp(body, transmittedColor[ch], transmitted);
        pixels.data[offset + ch] = lerp(lit, reflectionColor[ch], reflected);
      }
      // 珠心让已合成的底面参与叠色，底图透出仍由编辑器的遮盖层控制。
      const opticalOpacity = clamp(.67 + .20 * rim + .17 * pigmentWeight + .36 * Math.max(reflected, transmitted));
      pixels.data[offset + 3] = 255 * coverage * opticalOpacity;
    }
    ctx.putImageData(pixels, 0, 0);
    droplets.set(key, canvas);
    return canvas;
  }

  function shadowSprite({ level, bearing }) {
    const direction = (bearing + 16) % 16;
    const key = level * 16 + direction;
    if (shadows.has(key)) return shadows.get(key);

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const beam = (level / (LIGHT_SCENE_LEVELS - 1)) ** 1.45;
    ctx.translate(center, center);
    ctx.rotate(DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP);
    ctx.translate(-1.45 - 2.35 * beam, 0);
    ctx.scale(1.045, .97);
    const shadow = ctx.createRadialGradient(0, 0, 18, 0, 0, 29);
    shadow.addColorStop(0, "rgba(32,29,34,0)");
    shadow.addColorStop(.56, `rgba(32,29,34,${.17 + .26 * beam})`);
    shadow.addColorStop(.78, `rgba(32,29,34,${.14 + .20 * beam})`);
    shadow.addColorStop(1, "rgba(32,29,34,0)");
    ctx.fillStyle = shadow;
    ctx.fillRect(-29, -29, 58, 58);
    shadows.set(key, canvas);
    return canvas;
  }

  function drawSprite(ctx, sprite, { col, row, width, height, variation }, footprint) {
    const jitter = .022 + .032 * variation;
    const x = (col + .5 + (random(col, row, 944) - .5) * jitter) * width;
    const y = (row + .5 + (random(col, row, 945) - .5) * jitter) * height;
    const scale = 1.13;
    drawMaterialSprite(ctx, sprite, x - width * scale / 2, y - height * scale / 2,
      width * scale, height * scale, footprint);
  }

  function drawWater(ctx, tile) {
    // 固定每格的细微形变，切换配置和导出时水珠保持原位置和形状。
    const variant = Math.floor(random(tile.col, tile.row, 946) * shapeCount);
    drawSprite(ctx, waterSprite(tile.color, variant, tile.light, tile.underpaint), tile, footprints[variant]);
  }

  function drawShadow(ctx, tile) {
    drawSprite(ctx, shadowSprite(tile.light), tile, null);
  }

  function previewWater(palette) {
    const fallback = [228, 218, 240];
    const backdrop = palette?.[0]?.color;
    const base = backdrop ? mix([232, 230, 228], backdrop, .17) : fallback;
    return makeMaterialSample(tile => {
      const canvas = makeCanvas(size, size);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(shadowSprite(tile.light), 0, 0);
      ctx.drawImage(waterSprite(tile.color, tile.index % shapeCount, tile.light, { base, dx: 0, dy: 0 }), 0, 0);
      return canvas;
    }, palette);
  }

  window.MosaicWaterMaterial = {
    id: "water", label: "水珠", preview: previewWater,
    renderer: { usesUnderpaint: true, chooseSurface: () => surface, drawShadow, drawTile: drawWater },
  };
})();
