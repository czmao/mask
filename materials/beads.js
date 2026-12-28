(() => {
  "use strict";

  const { makeCanvas, luminance, rgb, materialTools } = window.Mosaic;
  const {
    clamp, lerp, mix, hsv, spriteTone, ease, random, makeMaterialSample, drawMaterialSprite, shadePaleBody,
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
    const baseTone = whiteTile ? mix([206, 215, 224], [252, 253, 255], .66 + illumination * .34) : pigment;
    const shadedTone = shadePaleBody(baseTone, illumination);
    const tone = pearl ? mix(shadedTone, [249, 251, 252], .06 + beam * .62) : shadedTone;
    const pale = ease((luminance(baseTone) - 152) / 94);
    const edgeContrast = pale * beam;
    const faceTone = mix(tone, [28, 25, 32], (whiteTile ? .024 : .055) * pale * beam);
    const glint = clamp((.34 + variant * .055) * (.76 + illumination * .45) +
      beam * (pearl ? .23 : .10));

    const transmittedShade = mix(tone, [40, 33, 46], .76).map(Math.round).join(",");
    ctx.fillStyle = "rgba(" + transmittedShade + ", " + (.14 + beam * .10) + ")";
    ctx.shadowColor = "rgba(" + transmittedShade + ", " + (.32 + beam * .22) + ")";
    ctx.shadowBlur = lerp(3.4, 2.2, beam);
    const shadowDirection = DEFAULT_LIGHT_ANGLE + angle + Math.PI;
    const shadowLength = lerp(1.65, 2.55, beam);
    ctx.shadowOffsetX = Math.cos(shadowDirection) * shadowLength;
    ctx.shadowOffsetY = Math.sin(shadowDirection) * shadowLength;
    ctx.fill(ring(x, y, outer, inner + 1.05));
    ctx.shadowColor = "transparent";

    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.translate(-x, -y);
    // 明显加厚圆柱侧壁：让拼豆呈现真实的 3D 短圆管厚度感，不再像扁平垫片。
    const side = ctx.createLinearGradient(14, 11, 51, 63);
    side.addColorStop(0, rgb(mix(tone, [255, 255, 255], .22 + illumination * .18)));
    side.addColorStop(.48, rgb(mix(tone, [28, 24, 42], .10)));
    side.addColorStop(1, rgb(mix(tone, [20, 17, 34], whiteTile ? .44 : .38)));
    ctx.fillStyle = side;
    ctx.fill(ring(x, y + 1.45, outer + .30, inner));

    // 外倒角圆润隆起顶面：受光侧提亮、背光侧柔和过渡，并用径向微弧模拟注塑塑料圆润感。
    const faceShape = ring(x, y, outer - .45, inner + 1.85);
    const face = ctx.createLinearGradient(15, 12, 54, 58);
    face.addColorStop(0, rgb(mix(faceTone, [255, 255, 255], .16 + glint * .16 + .10 * edgeContrast)));
    face.addColorStop(.42, rgb(mix(faceTone, [255, 255, 255], .04)));
    face.addColorStop(.68, rgb(mix(faceTone, [24, 21, 39], .05)));
    face.addColorStop(1, rgb(mix(faceTone, [22, 19, 36], .22 + beam * .04 + .07 * edgeContrast + (whiteTile ? .04 : 0))));
    ctx.fillStyle = face;
    ctx.fill(faceShape);

    // 柔和的环面微高光（模拟塑料蜡质漫反射质感）
    const crest = ctx.createRadialGradient(x - 4.5, y - 4.5, inner + 1.5, x, y, outer);
    crest.addColorStop(0, "rgba(255, 255, 255, 0)");
    crest.addColorStop(.45, `rgba(255, 255, 255, ${.10 + .12 * illumination})`);
    crest.addColorStop(.78, `rgba(255, 255, 255, ${.06 + .06 * illumination})`);
    crest.addColorStop(1, "rgba(20, 18, 30, .14)");
    ctx.fillStyle = crest;
    ctx.fill(faceShape);

    // 加深加宽内孔管壁：左上背光深暗、右下受光微亮，一眼看出中空立体纵深。
    const innerEdge = ctx.createLinearGradient(26, 20, 44, 49);
    innerEdge.addColorStop(0, rgb(mix(tone, [18, 14, 28], .62 + beam * .08)));
    innerEdge.addColorStop(.48, rgb(mix(tone, [30, 23, 44], .28)));
    innerEdge.addColorStop(1, rgb(mix(tone, [252, 254, 255], .34 + illumination * .30)));
    ctx.fillStyle = innerEdge;
    ctx.fill(ring(x, y, inner + 2.35, inner - .32));

    // 外倒角与内孔唇边清晰利落的塑料高光弧
    const highlightAngle = DEFAULT_LIGHT_ANGLE + (variant - 3.5) * .04;
    strokeRim(ctx, {
      x, y, radius: outer - 1.65, angle: highlightAngle,
      spread: .76 + illumination * .22 + (variant % 3) * .04,
      width: 1.45 + glint * 1.15 + .46 * edgeContrast,
      color: mix(tone, [255, 254, 250], isAccent ? .86 : .97),
      strength: (.38 + glint * .50 + beam * .24) * (isAccent ? .82 : 1),
    });
    strokeRim(ctx, {
      x, y, radius: inner + 1.05, angle: highlightAngle + Math.PI + .08,
      spread: .66 + illumination * .20,
      width: 1.05 + illumination * .70,
      color: mix(tone, [250, 253, 255], isAccent ? .84 : .96),
      strength: (.30 + glint * .38 + illumination * .26 + (pearl ? beam * .10 : 0)) * (isAccent ? .90 : 1),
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
    // 以侧壁圆心对准方格的落点，孔径和珠光仍按每片原有变化取值。
    drawMaterialSprite(ctx, beadSprite(color, variant, light, surface.finish),
      x, y, spriteSize * scale, spriteSize * scale, beadFootprint(variant, light.bearing));
  }

  function previewBeads(palette) {
    return makeMaterialSample(({ color, index, light, isAccent }) =>
      beadSprite(color, index % 8, light, isAccent ? "pigment" : "pearl"), palette);
  }

  window.MosaicBeadMaterial = {
    id: "beads", label: "拼豆", preview: previewBeads,
    renderer: { chooseSurface: chooseBeadSurface, drawTile: drawBead },
  };
})();
