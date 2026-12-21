(() => {
  "use strict";

  const { makeCanvas, rgb, materialTools } = window.Mosaic;
  const {
    mix, ease, random, spriteTone, makeMaterialSample, drawMaterialSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE,
  } = materialTools;
  const sprites = new Map();
  const foil = { reflectivity: 1, opacityBoost: .22 };
  const satin = { reflectivity: .67, opacityBoost: .16 };
  const colored = { reflectivity: .57, opacityBoost: .14 };
  const center = 44;
  const rimRadius = 34;
  const facetCount = 6;
  const facetStep = 2 * Math.PI / facetCount;
  const cupDepth = 3.15;
  const bottomAreaScale = 2 / 3;
  const tilts = [.06, .17, .09, .23, .10, .29, .15, .12];

  function chooseSurface({ isAccent, col, row }) {
    if (isAccent) return colored;
    return random(col, row, 510) < .28 ? foil : satin;
  }

  function cupGeometry(variant) {
    const rotation = -Math.PI / 6 + variant * facetStep / tilts.length;
    const bottomRadius = (25 + (variant % 3 - 1) * .38) * Math.sqrt(bottomAreaScale);
    const slope = cupDepth / ((rimRadius - bottomRadius) * Math.cos(facetStep / 2));
    const tiltAngle = variant * 2.39996;
    const tiltX = tilts[variant] * Math.cos(tiltAngle);
    const tiltY = tilts[variant] * Math.sin(tiltAngle);
    const point = (radius, angle) => [center + radius * Math.cos(angle), center + radius * Math.sin(angle)];
    const bottom = new Path2D();
    const rim = new Path2D();
    const facets = [];

    // 浅底面积调为上一版的三分之二，外沿保留六个角。外边微弧来自薄片冲压的轮廓。
    bottom.moveTo(...point(bottomRadius, rotation));
    rim.moveTo(...point(rimRadius, rotation));
    for (let index = 0; index < facetCount; index++) {
      const start = rotation + index * facetStep;
      const end = start + facetStep;
      const middle = (start + end) / 2;
      const innerStart = point(bottomRadius, start);
      const innerEnd = point(bottomRadius, end);
      const outerEnd = point(rimRadius, end);
      const bowedEdge = point(rimRadius - .7, middle);
      bottom.lineTo(...innerEnd);
      rim.quadraticCurveTo(...bowedEdge, ...outerEnd);
      const path = new Path2D();
      path.moveTo(...innerStart);
      path.lineTo(...point(rimRadius, start));
      path.quadraticCurveTo(...bowedEdge, ...outerEnd);
      path.lineTo(...innerEnd);
      path.closePath();
      const crease = new Path2D();
      crease.moveTo(...innerStart);
      crease.lineTo(...innerEnd);
      facets.push({ path, crease, inner: point(bottomRadius, middle), outer: point(rimRadius, middle),
        normalX: tiltX - slope * Math.cos(middle), normalY: tiltY - slope * Math.sin(middle) });
    }
    bottom.closePath();
    rim.closePath();
    return { bottom, rim, facets, tiltX, tiltY };
  }

  const geometry = tilts.map((_, variant) => cupGeometry(variant));
  const hole = new Path2D();
  hole.arc(center, center, 4.05, 0, Math.PI * 2);
  const footprints = geometry.map(({ rim }) => {
    const canvas = makeCanvas(88, 88);
    const solid = new Path2D(rim);
    solid.addPath(hole);
    canvas.getContext("2d").fill(solid, "evenodd");
    return canvas;
  });

  function sampleStudio(normalX, normalY, hx, hy) {
    // 视线沿 +Z。把视线围绕归一化面法线反射，再把光线投影到光源的两个轴上。
    const factor = 2 / (1 + normalX ** 2 + normalY ** 2);
    const reflectedX = normalX * factor;
    const reflectedY = normalY * factor;
    const along = reflectedX * hx + reflectedY * hy;
    const across = reflectedY * hx - reflectedX * hy;
    // 矩形柔光箱有一段亮度平台和柔边。斜面反到光箱时整块亮起来，折线处分界。
    const key = (1 - ease((Math.abs(along - .53) - .18) / .17)) *
      (1 - ease((Math.abs(across) - .30) / .24));
    const fill = (1 - ease((Math.abs(along + .37) - .12) / .24)) *
      (1 - ease((Math.abs(across) - .42) / .30));
    return { key, fill };
  }

  function reflectedTone(pigment, foilTint, { key, fill }, direct, reflectivity) {
    // 金属暗面反到摄影棚暗区，光箱映到的面才接近银白。彩色镀膜在亮处仍带原来的色相。
    const shade = (.18 + .55 * direct) * (1 - Math.max(key, fill * .58));
    const base = mix(pigment, [19, 20, 34], shade);
    const bounceTint = mix(foilTint, [205, 221, 241], .54);
    const bounce = mix(base, bounceTint, fill * (.68 + .32 * reflectivity) * (.12 + .45 * direct));
    const highlight = mix(foilTint, [255, 252, 244], .65 + .18 * key * direct);
    return mix(bounce, highlight, key * (.56 + .44 * reflectivity) * (.13 + .85 * direct));
  }

  function sequinSprite(color, variant, { level, bearing }, { reflectivity }) {
    const pigment = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = pigment.join(",") + "/" + variant + "/" + level + "/" + direction + "/" + reflectivity;
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 1200) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(88, 88);
    const ctx = canvas.getContext("2d");
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const direct = ease((light - .28) / .72);
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const peak = Math.max(1, ...pigment);
    const foilTint = pigment.map(channel => 255 * (channel / peak) ** .74);
    const { bottom, rim, facets, tiltX, tiltY } = geometry[variant];

    ctx.save();
    ctx.shadowColor = `rgba(30, 28, 39, ${.20 + .17 * direct})`;
    ctx.shadowOffsetX = -hx * (1.05 + .70 * direct);
    ctx.shadowOffsetY = -hy * (1.05 + .70 * direct);
    ctx.shadowBlur = 2.65;
    ctx.fillStyle = rgb(mix(pigment, [27, 30, 46], .36));
    ctx.fill(rim);
    ctx.restore();

    const litCreases = [];
    for (const { path, crease, normalX, normalY, inner, outer } of facets) {
      const studio = sampleStudio(normalX, normalY, hx, hy);
      const tone = reflectedTone(pigment, foilTint, studio, direct, reflectivity);
      const facet = ctx.createLinearGradient(...outer, ...inner);
      facet.addColorStop(0, rgb(mix(tone, foilTint, .03 + .10 * studio.key * direct)));
      facet.addColorStop(.63, rgb(tone));
      facet.addColorStop(1, rgb(mix(tone, [28, 31, 47], .075)));
      ctx.fillStyle = facet;
      ctx.fill(path);
      if (studio.key > .40) litCreases.push({ crease, light: studio.key * direct });
    }

    // 浅底也按自己的法线取光。略有倾斜的片子可以让整块六边形接到光箱。
    const floorStudio = sampleStudio(tiltX, tiltY, hx, hy);
    const bottomTone = reflectedTone(pigment, foilTint, floorStudio, direct, reflectivity);
    const floor = ctx.createLinearGradient(center + 20 * hx, center + 20 * hy,
      center - 20 * hx, center - 20 * hy);
    floor.addColorStop(0, rgb(mix(bottomTone, foilTint, .05 + .12 * floorStudio.fill)));
    floor.addColorStop(.46, rgb(bottomTone));
    floor.addColorStop(1, rgb(mix(bottomTone, [29, 31, 44], .05)));
    ctx.fillStyle = floor;
    ctx.fill(bottom);

    ctx.lineWidth = .83;
    ctx.strokeStyle = rgb(mix(foilTint, [255, 253, 248], .73));
    for (const { crease, light: reflect } of litCreases) {
      ctx.globalAlpha = reflect * .43;
      ctx.stroke(crease);
    }
    ctx.globalAlpha = 1;

    const edge = ctx.createLinearGradient(center + rimRadius * hx, center + rimRadius * hy,
      center - rimRadius * hx, center - rimRadius * hy);
    edge.addColorStop(0, `rgba(255, 253, 245, ${.27 + .43 * direct * reflectivity})`);
    edge.addColorStop(.47, "rgba(248, 247, 252, .06)");
    edge.addColorStop(1, `rgba(28, 28, 39, ${.19 + .12 * direct})`);
    ctx.strokeStyle = edge;
    ctx.lineWidth = .94;
    ctx.stroke(rim);

    // 穿线孔只有很窄的孔壁，孔心透出贴片下面的底色。
    const lip = ctx.createLinearGradient(center + 4 * hx, center + 4 * hy, center - 4 * hx, center - 4 * hy);
    lip.addColorStop(0, rgb(mix(bottomTone, [27, 30, 46], .64)));
    lip.addColorStop(1, rgb(mix(bottomTone, [251, 251, 249], .25 + .37 * direct)));
    ctx.strokeStyle = lip;
    ctx.lineWidth = 2.25;
    ctx.stroke(hole);
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    ctx.fill(hole);

    sprites.set(key, canvas);
    return canvas;
  }

  function drawSequin(ctx, { color, surface, light, col, row, width, height, variation }) {
    const variant = Math.floor(random(col, row, 511) * geometry.length);
    const offsetX = (random(col, row, 512) - .5) * (.042 + variation * .048);
    const offsetY = (random(col, row, 513) - .5) * (.042 + variation * .048);
    const spriteWidth = width * 1.22;
    const spriteHeight = height * (1.21 - (variant % 4) * .015);
    drawMaterialSprite(ctx, sequinSprite(color, variant, light, surface),
      (col + .5 + offsetX) * width - spriteWidth / 2, (row + .5 + offsetY) * height - spriteHeight / 2,
      spriteWidth, spriteHeight, footprints[variant]);
  }

  function previewSequins(palette) {
    return makeMaterialSample(tile => sequinSprite(tile.color, tile.index % geometry.length,
      tile.light, chooseSurface(tile)), palette);
  }

  window.MosaicSequinMaterial = {
    id: "sequins", label: "亮片", preview: previewSequins,
    renderer: { chooseSurface, drawTile: drawSequin },
  };
})();
