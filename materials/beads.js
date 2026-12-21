(() => {
  "use strict";

  const { makeCanvas, luminance, rgb, materialTools } = window.Mosaic;
  const {
    clamp, lerp, mix, hsv, spriteTone, ease, random, makeMaterialSample, drawMaterialSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE,
  } = materialTools;
  const sprites = new Map();
  const footprints = new Map();
  const spriteSize = 72;
  const beadX = 35;
  const beadY = 35.2;
  const beadRadius = 26.5;
  const holeRadius = variant => 10.2 + (variant % 4) * .41;

  function ring(x, y, outside, inside) {
    const path = new Path2D();
    path.arc(x, y, outside, 0, Math.PI * 2);
    path.moveTo(x + inside, y);
    path.arc(x, y, inside, 0, Math.PI * 2, true);
    return path;
  }

  function beadFootprint(variant, bearing) {
    const direction = (bearing + 16) % 16;
    const key = (variant % 4) * 16 + direction;
    if (!footprints.has(key)) {
      const canvas = makeCanvas(spriteSize, spriteSize);
      const ctx = canvas.getContext("2d");
      const inner = holeRadius(variant);
      ctx.translate(beadX, beadY);
      ctx.rotate(direction * LIGHT_ANGLE_STEP);
      // 圆环实体由带厚度的侧壁和内缘组成；投影和空心都不计入遮盖轮廓。
      ctx.fill(ring(0, .65, beadRadius + .25, inner));
      ctx.fill(ring(0, 0, inner + 1.45, inner - .28));
      footprints.set(key, canvas);
    }
    return footprints.get(key);
  }

  function strokeRim(ctx, { x, y, radius, angle, spread, width, color, strength }) {
    const start = angle - spread;
    const end = angle + spread;
    const sheen = ctx.createLinearGradient(
      x + Math.cos(start) * radius, y + Math.sin(start) * radius,
      x + Math.cos(end) * radius, y + Math.sin(end) * radius);
    const tint = color.map(Math.round).join(", ");
    sheen.addColorStop(0, `rgba(${tint}, 0)`);
    sheen.addColorStop(.24, `rgba(${tint}, ${strength * .53})`);
    sheen.addColorStop(.52, `rgba(${tint}, ${strength})`);
    sheen.addColorStop(.79, `rgba(${tint}, ${strength * .44})`);
    sheen.addColorStop(1, `rgba(${tint}, 0)`);

    ctx.beginPath();
    ctx.arc(x, y, radius, start, end);
    ctx.strokeStyle = sheen;
    ctx.lineCap = "round";
    // 细亮弧外留一点柔光，两道笔触走同一条圆周，避免出现横跨片面的光纹。
    ctx.lineWidth = width + 1.1;
    ctx.globalAlpha = .31;
    ctx.stroke();
    ctx.lineWidth = width;
    ctx.globalAlpha = 1;
    ctx.stroke();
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

    const canvas = makeCanvas(spriteSize, spriteSize);
    const ctx = canvas.getContext("2d");
    const x = beadX;
    const y = beadY;
    const outer = beadRadius;
    const inner = holeRadius(variant);
    const illumination = level / (LIGHT_SCENE_LEVELS - 1);
    const angle = direction * LIGHT_ANGLE_STEP;
    const beam = ease((illumination - .34) / .66);
    const pearlTint = pearl ? mix(pigment, [249, 251, 252], .09 + beam * .59) : pigment;
    const tone = whiteTile ? mix([206, 215, 224], [252, 253, 255], .66 + illumination * .34) : pearlTint;
    const pale = ease((luminance(tone) - 152) / 94);
    const faceTone = mix(tone, [28, 25, 32], (whiteTile ? .024 : .055) * pale * beam);
    const glint = clamp((.34 + variant * .055) * (.76 + illumination * .45) +
      beam * (pearl ? .23 : .10));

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

    const innerEdge = ctx.createLinearGradient(28, 22, 42, 47);
    innerEdge.addColorStop(0, rgb(mix(tone, [24, 19, 34], .45 + beam * .055)));
    innerEdge.addColorStop(.54, rgb(mix(tone, [35, 27, 48], .18)));
    innerEdge.addColorStop(1, rgb(mix(tone, [248, 252, 255], .25 + illumination * .26)));
    ctx.fillStyle = innerEdge;
    ctx.fill(ring(x, y, inner + 1.45, inner - .28));

    // 外倒角朝外，孔壁朝内，所以同一束光分别在圆片两侧留下亮弧。
    // 上方已按照片的光源方向旋转，这里只保留小幅材质差异。
    const highlightAngle = DEFAULT_LIGHT_ANGLE + (variant - 3.5) * .04;
    strokeRim(ctx, {
      x, y, radius: outer - 1.15, angle: highlightAngle,
      spread: .69 + illumination * .21 + (variant % 3) * .04,
      width: .95 + glint * .72,
      color: mix(tone, [255, 253, 248], isAccent ? .74 : .95),
      strength: (.23 + glint * .45 + beam * .22) * (isAccent ? .72 : 1),
    });
    strokeRim(ctx, {
      x, y, radius: inner + .70, angle: highlightAngle + Math.PI + .09,
      spread: .60 + illumination * .18,
      width: .77 + illumination * .54,
      color: mix(tone, [248, 252, 255], isAccent ? .78 : .95),
      strength: (.19 + glint * .34 + illumination * .24 + (pearl ? beam * .08 : 0)) * (isAccent ? .85 : 1),
    });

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

  const surfaces = {
    pigment: { finish: "pigment" },
    neutral: { finish: "neutral" },
    pearl: { finish: "pearl" },
    white: { finish: "white", lockTone: true, opacityBoost: .72 },
  };

  function chooseBeadSurface({ color, isAccent, light, variation, nearPigment, col, row }) {
    return surfaces[beadFinish(color, isAccent, light.level, variation, nearPigment, col, row)];
  }

  function drawBead(ctx, tile) {
    const { color, surface, light, col, row, width, height,
      centerX = (col + .5) * width, centerY = (row + .5) * height } = tile;
    const seed = (random(col, row, 92) * 4294967296) >>> 0;
    const variant = (seed >>> 14) % 8;
    const turn = light.bearing * LIGHT_ANGLE_STEP;
    const diameter = 2 * (beadRadius + .25);
    const scale = Math.min(width, height) * .994 / diameter;
    const x = centerX - (beadX - .65 * Math.sin(turn)) * scale;
    const y = centerY - (beadY + .65 * Math.cos(turn)) * scale;
    // 以侧壁圆心对准错排的落点，孔径和珠光仍按每片原有变化取值。
    drawMaterialSprite(ctx, beadSprite(color, variant, light, surface.finish),
      x, y, spriteSize * scale, spriteSize * scale, beadFootprint(variant, light.bearing));
  }

  function previewBeads(palette) {
    return makeMaterialSample(({ color, index, light, isAccent }) =>
      beadSprite(color, index % 8, light, isAccent ? "pigment" : "pearl"), palette);
  }

  window.MosaicBeadMaterial = {
    id: "beads", label: "拼豆", preview: previewBeads,
    renderer: { layout: "staggered", chooseSurface: chooseBeadSurface, drawTile: drawBead },
  };
})();
