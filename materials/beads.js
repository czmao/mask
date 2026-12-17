(() => {
  "use strict";

  const { makeCanvas, luminance, rgb, materialTools } = window.Mosaic;
  const {
    clamp, lerp, mix, hsv, spriteTone, ease, random,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE,
  } = materialTools;
  const sprites = new Map();

  function beadSprite(color, variant, { level, bearing }, finish) {
    const pigment = spriteTone(color);
    const pearl = finish === "pearl";
    const isAccent = finish === "pigment";
    const whiteTile = finish === "white";
    const direction = (bearing + 16) % 16;
    const key = pigment.join(",") + "/" + variant + "/" + level + "/" + direction + "/" + finish;
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 1200) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(72, 72);
    const ctx = canvas.getContext("2d");
    const x = 35;
    const y = 35.2;
    const outer = 26.5;
    const inner = 10.2 + (variant % 4) * .41;
    const illumination = level / (LIGHT_SCENE_LEVELS - 1);
    const angle = direction * LIGHT_ANGLE_STEP;
    const beam = ease((illumination - .34) / .66);
    const pearlTint = pearl ? mix(pigment, [249, 251, 252], .09 + beam * .59) : pigment;
    const tone = whiteTile ? mix([206, 215, 224], [252, 253, 255], .66 + illumination * .34) : pearlTint;
    const pale = ease((luminance(tone) - 152) / 94);
    const faceTone = mix(tone, [28, 25, 32], (whiteTile ? .024 : .055) * pale * beam);
    const glint = clamp((.34 + variant * .055) * (.76 + illumination * .45) +
      beam * (pearl ? .23 : .10));

    function ring(centerX, centerY, outside, inside) {
      const path = new Path2D();
      path.arc(centerX, centerY, outside, 0, Math.PI * 2);
      path.moveTo(centerX + inside, centerY);
      path.arc(centerX, centerY, inside, 0, Math.PI * 2, true);
      return path;
    }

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

    ctx.save();
    ctx.clip(faceShape);
    ctx.translate(23.5 + variant * 1.36, 18 + (variant % 3) * 1.5);
    ctx.rotate(-.79 + (variant % 5) * .13);
    ctx.scale(1, .27 + (variant % 3) * .06);
    const reflection = ctx.createRadialGradient(0, 0, 0, 0, 0, 24);
    const reflectedLight = variant % 3 === 0 ? "235, 245, 255" : "255, 253, 245";
    const faceGlint = glint * (isAccent ? .84 : 1);
    reflection.addColorStop(0, "rgba(" + reflectedLight + ", " + faceGlint + ")");
    reflection.addColorStop(.34, "rgba(" + reflectedLight + ", " + faceGlint * .72 + ")");
    reflection.addColorStop(.73, "rgba(" + reflectedLight + ", " + faceGlint * .30 + ")");
    reflection.addColorStop(1, "rgba(" + reflectedLight + ", 0)");
    ctx.fillStyle = reflection;
    ctx.fillRect(-24, -24, 48, 48);
    ctx.restore();

    const innerEdge = ctx.createLinearGradient(28, 22, 42, 47);
    innerEdge.addColorStop(0, rgb(mix(tone, [24, 19, 34], .45 + beam * .055)));
    innerEdge.addColorStop(.54, rgb(mix(tone, [35, 27, 48], .18)));
    innerEdge.addColorStop(1, rgb(mix(tone, [248, 252, 255], .25 + illumination * .26)));
    ctx.fillStyle = innerEdge;
    ctx.fill(ring(x, y, inner + 1.45, inner - .28));

    const edgeLight = ctx.createLinearGradient(13, 29, 36, 9);
    edgeLight.addColorStop(0, "#fffdf819");
    edgeLight.addColorStop(.58, "rgba(255, 253, 248, " + clamp(.20 + glint * .56 + illumination * .21) + ")");
    edgeLight.addColorStop(1, "#fffdf82c");
    ctx.beginPath();
    ctx.arc(x, y, outer - 1.75, 3.44 + .075 * variant, 4.62 + .09 * variant);
    ctx.strokeStyle = edgeLight;
    ctx.lineCap = "round";
    ctx.lineWidth = .89 + glint * .75;
    ctx.stroke();

    // The inward-facing lip catches light across the hole from the outer rim.
    const lipLight = ctx.createLinearGradient(46, 38, 36, 48);
    lipLight.addColorStop(0, "rgba(248, 252, 255, " + (.10 + illumination * .14) + ")");
    lipLight.addColorStop(.53, "rgba(248, 252, 255, " + (.29 + illumination * .37 + (pearl ? beam * .24 : 0)) + ")");
    lipLight.addColorStop(1, "rgba(248, 252, 255, .16)");
    ctx.beginPath();
    ctx.arc(x, y, inner + .96, .32, 1.78);
    ctx.strokeStyle = lipLight;
    ctx.lineWidth = .73 + illumination * .48;
    ctx.stroke();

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

  function drawBead(ctx, { color, surface, light, col, row, width, height, variation }) {
    const jitter = (random(col, row, 92) * 4294967296) >>> 0;
    const offsetX = ((jitter & 15) / 15 - .5) * (.045 + variation * .072);
    const offsetY = (((jitter >>> 4) & 15) / 15 - .5) * (.045 + variation * .06);
    const size = 1.215 + ((jitter >>> 8) & 7) * .012;
    const tilt = 1 - ((jitter >>> 17) & 7) / 7 * .048;
    ctx.drawImage(beadSprite(color, (jitter >>> 14) % 8, light, surface.finish),
      (col + .5 + offsetX - size * .5) * width, (row + .5 + offsetY - size * tilt * .5) * height,
      width * size, height * size * tilt);
  }

  function previewBeads() {
    const preview = makeCanvas(184, 106);
    const ctx = preview.getContext("2d");
    const background = ctx.createLinearGradient(0, 0, preview.width, preview.height);
    background.addColorStop(0, "#ece3f7");
    background.addColorStop(1, "#d2c1ef");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, preview.width, preview.height);
    const swatches = [
      [247, 243, 238], [173, 150, 217], [72, 52, 125], [214, 200, 231], [241, 229, 220], [126, 101, 170],
      [129, 104, 175], [235, 226, 246], [204, 183, 229], [104, 85, 158], [166, 142, 211], [240, 230, 237],
      [221, 201, 233], [104, 77, 151], [240, 233, 250], [181, 162, 222], [243, 231, 232], [191, 172, 218],
    ];
    const light = { level: 4, bearing: 0 };
    swatches.forEach((color, index) => {
      const col = index % 6;
      const row = Math.floor(index / 6);
      const finish = luminance(color) < 155 ? "pigment" : "pearl";
      ctx.drawImage(beadSprite(color, index % 8, light, finish), col * 29 + 4, row * 29 + 5, 35, 35);
    });
    return preview;
  }

  window.MosaicBeadMaterial = {
    id: "beads", label: "拼豆", preview: previewBeads,
    renderer: { chooseSurface: chooseBeadSurface, drawTile: drawBead },
  };
})();
