(() => {
  "use strict";

  const { makeCanvas, rgb, materialTools } = window.Mosaic;
  const {
    mix, ease, random, spriteTone, makeMaterialSample, drawCenteredSprite, shadePaleBody,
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
  const tilts = [.02, .05, .03, .08, .04, .10, .05, .03];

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
    // 统一主光方向的金属反射响应：去掉杂乱的灰蓝色补光框，让相邻亮片反光整齐闪亮。
    const factor = 2 / (1 + normalX ** 2 + normalY ** 2);
    const reflectedX = normalX * factor;
    const reflectedY = normalY * factor;
    const along = reflectedX * hx + reflectedY * hy;
    const across = reflectedY * hx - reflectedX * hy;
    const key = (1 - ease((Math.abs(along - .46) - .18) / .28)) *
      (1 - ease((Math.abs(across) - .36) / .38));
    const fill = ease((along + .55) / 1.1) * .45;
    return { key, fill };
  }

  function reflectedTone(pigment, foilTint, { key, fill }, direct, reflectivity) {
    // 暗面保留饱满的金属体色（不再压到死灰黑，避免浅色亮片变泥色）。
    const avg = (pigment[0] + pigment[1] + pigment[2]) / 3;
    const metalDark = pigment.map(channel => Math.max(0, Math.min(255, channel * .68 + Math.max(0, channel - avg) * .16)));
    const shade = (.08 + .26 * direct) * (1 - Math.max(key, fill * .70));
    const base = mix(pigment, metalDark, shade);
    const sheen = mix(base, foilTint, fill * (.32 + .24 * reflectivity) * (.25 + .55 * direct));
    const highlight = mix(foilTint, [255, 255, 252], .78 + .18 * key * direct);
    const reflection = mix(sheen, highlight, key * (.62 + .38 * reflectivity) * (.20 + .80 * direct));
    // 只给能正好反到光箱的折面一点接近白色的峰值，保留其余折面的体色。
    const glint = ease((key - .69) / .31) * direct * (.18 + .13 * reflectivity);
    return mix(reflection, [255, 255, 253], glint);
  }

  function drawStarGlint(ctx, x, y, radius, alpha) {
    ctx.save();
    ctx.translate(x, y);
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * .85);
    glow.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
    glow.addColorStop(.35, `rgba(255, 254, 248, ${alpha * .52})`);
    glow.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, radius * .85, 0, Math.PI * 2);
    ctx.fill();

    // 细利十字星芒：只点缀在强光亮片最亮棱角上，营造真实“闪亮”感。
    const inner = radius * .14;
    ctx.beginPath();
    ctx.moveTo(0, -radius);
    ctx.lineTo(inner, -inner);
    ctx.lineTo(radius, 0);
    ctx.lineTo(inner, inner);
    ctx.lineTo(0, radius);
    ctx.lineTo(-inner, inner);
    ctx.lineTo(-radius, 0);
    ctx.lineTo(-inner, -inner);
    ctx.closePath();
    ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(1, alpha * 1.15)})`;
    ctx.fill();
    ctx.restore();
  }

  function drawFacetFlash(ctx, { path, inner, outer, key }, direct, reflectivity, variant) {
    // 窄条白色光箱只映在一个最亮的折面内，保留附近原有的有色反光。
    const strength = ease((key - .64) / .34) * direct * (.80 + .20 * reflectivity);
    if (strength < .05) return;
    const [x, y] = mix(inner, outer, .67);
    const slope = Math.atan2(outer[1] - inner[1], outer[0] - inner[0]);
    const length = 12 + (variant % 3) * 1.4;
    ctx.save();
    ctx.clip(path);
    ctx.translate(x, y);
    ctx.rotate(slope);
    const reflection = ctx.createLinearGradient(0, -length, 0, length);
    reflection.addColorStop(0, "rgba(255, 255, 252, 0)");
    reflection.addColorStop(.25, `rgba(255, 255, 252, ${strength * .72})`);
    reflection.addColorStop(.49, `rgba(255, 255, 252, ${strength})`);
    reflection.addColorStop(.76, `rgba(255, 255, 252, ${strength * .72})`);
    reflection.addColorStop(1, "rgba(255, 255, 252, 0)");
    ctx.fillStyle = reflection;
    ctx.beginPath();
    ctx.moveTo(-.7, -length);
    ctx.bezierCurveTo(2.8, -length * .49, 2.8, length * .34, .7, length);
    ctx.bezierCurveTo(-1.7, length * .63, -2.1, -length * .37, -.7, -length);
    ctx.fill();
    ctx.restore();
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
    const body = shadePaleBody(pigment, light);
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
    ctx.fillStyle = rgb(mix(body, [27, 30, 46], .36));
    ctx.fill(rim);
    ctx.restore();

    const litCreases = [];
    let strongestFacet;
    for (const { path, crease, normalX, normalY, inner, outer } of facets) {
      const studio = sampleStudio(normalX, normalY, hx, hy);
      const tone = reflectedTone(body, foilTint, studio, direct, reflectivity);
      const facet = ctx.createLinearGradient(...outer, ...inner);
      const rimTint = mix(tone, foilTint, .03 + .10 * studio.key * direct);
      const flash = ease((studio.key - .51) / .49) * direct * (.36 + .18 * reflectivity);
      facet.addColorStop(0, rgb(mix(rimTint, [255, 255, 253], flash * .58)));
      if (flash > 0) {
        // 靠近外唇的一小段镜面反光更亮，顺斜面方向很快收回到原色。
        facet.addColorStop(.12, rgb(mix(mix(rimTint, tone, .12 / .63), [255, 255, 253], flash)));
        facet.addColorStop(.35, rgb(mix(mix(rimTint, tone, .35 / .63), [255, 255, 253], flash * .10)));
      }
      facet.addColorStop(.63, rgb(tone));
      facet.addColorStop(1, rgb(mix(tone, [28, 31, 47], .075)));
      ctx.fillStyle = facet;
      ctx.fill(path);
      if (studio.key > .40) litCreases.push({ crease, light: studio.key * direct });
      if (studio.key > (strongestFacet?.key ?? .64)) strongestFacet = { path, inner, outer, key: studio.key };
    }

    // 浅底也按自己的法线取光。略有倾斜的片子可以让整块六边形接到光箱。
    const floorStudio = sampleStudio(tiltX, tiltY, hx, hy);
    const bottomTone = reflectedTone(body, foilTint, floorStudio, direct, reflectivity);
    const floor = ctx.createLinearGradient(center + 20 * hx, center + 20 * hy,
      center - 20 * hx, center - 20 * hy);
    floor.addColorStop(0, rgb(mix(bottomTone, foilTint, .05 + .12 * floorStudio.fill)));
    floor.addColorStop(.46, rgb(bottomTone));
    floor.addColorStop(1, rgb(mix(bottomTone, [29, 31, 44], .05)));
    ctx.fillStyle = floor;
    ctx.fill(bottom);

    ctx.lineWidth = .92;
    ctx.strokeStyle = rgb(mix(foilTint, [255, 254, 250], .84));
    for (const { crease, light: reflect } of litCreases) {
      ctx.globalAlpha = reflect * (.62 + .17 * reflect);
      ctx.stroke(crease);
    }
    ctx.globalAlpha = 1;

    const edge = ctx.createLinearGradient(center + rimRadius * hx, center + rimRadius * hy,
      center - rimRadius * hx, center - rimRadius * hy);
    edge.addColorStop(0, `rgba(255, 255, 250, ${.42 + .52 * direct * reflectivity})`);
    edge.addColorStop(.45, "rgba(252, 252, 255, .14)");
    edge.addColorStop(1, `rgba(38, 36, 52, ${.16 + .08 * direct})`);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1.05;
    ctx.stroke(rim);
    if (strongestFacet) drawFacetFlash(ctx, strongestFacet, direct, reflectivity, variant);

    // 穿线孔只有很窄的孔壁，孔心透出贴片下面的底色。
    const lip = ctx.createLinearGradient(center + 4 * hx, center + 4 * hy, center - 4 * hx, center - 4 * hy);
    lip.addColorStop(0, rgb(mix(bottomTone, [27, 30, 46], .58)));
    lip.addColorStop(1, rgb(mix(bottomTone, [255, 255, 252], .32 + .42 * direct)));
    ctx.strokeStyle = lip;
    ctx.lineWidth = 2.15;
    ctx.stroke(hole);
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    ctx.fill(hole);
    ctx.globalCompositeOperation = "source-over";

    // 高反光亮片在强光下点缀干净的星芒闪光（错落分布在部分片角，不花不乱）
    if (reflectivity >= .9 && direct > .25 && variant % 2 === 0) {
      drawStarGlint(ctx, center + hx * 19, center + hy * 19, 10 + 7 * direct, .62 + .34 * direct);
    }

    sprites.set(key, canvas);
    return canvas;
  }

  function drawSequin(ctx, tile) {
    const { color, surface, light, col, row } = tile;
    const variant = Math.floor(random(col, row, 511) * geometry.length);
    drawCenteredSprite(ctx, sequinSprite(color, variant, light, surface), tile,
      .995 * center / rimRadius, footprints[variant]);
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
