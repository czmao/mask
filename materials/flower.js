(() => {
  "use strict";

  const { makeCanvas, luminance, rgb, materialTools } = window.Mosaic;
  const { clamp, lerp, mix, ease, random, spriteTone, makeMaterialSample,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const size = 96;
  const center = size / 2;
  const variants = 10;
  const sprites = new Map();
  const surface = { opacityBoost: .46 };

  function makePetal(fold, shoulder) {
    const notch = 36.5 + fold * 3.1;
    const tilt = (shoulder - .5) * 4;
    const petal = new Path2D();
    petal.moveTo(0, .2);
    petal.bezierCurveTo(5, -4, 10, -9, 17, -13);
    petal.bezierCurveTo(23, -16 - tilt, 27, -16.8 + tilt, 31, -15.5 - fold);
    petal.bezierCurveTo(36, -16 - tilt, 41.5, -11 - tilt, 41.5, -6);
    petal.bezierCurveTo(41.8, -2.8, notch, -2.5 + tilt, notch, tilt);
    petal.bezierCurveTo(notch, 2.2 + tilt, 41.6, 1.8 + tilt, 41.1, 6.4);
    petal.bezierCurveTo(40.5, 11.2 + tilt, 35.4, 15.3 + tilt, 31, 15.1);
    petal.bezierCurveTo(26.8, 17.5 - tilt, 21.4, 15.2 + fold, 16.8, 13.5);
    petal.bezierCurveTo(9.3, 9.8, 5.3, 4.4, 0, .2);
    petal.closePath();
    return petal;
  }

  function blossom(variant) {
    const outline = new Path2D();
    const angles = [];
    const turn = random(variant, 0, 730) * Math.PI * 2;
    for (let index = 0; index < 5; index++) {
      const angle = turn + index * Math.PI * 2 / 5 + (random(variant, index, 731) - .5) * .125;
      const width = .94 + .12 * random(variant, index, 732);
      const length = .96 + .05 * random(variant, index, 733);
      const fold = random(variant, index, 739);
      const shoulder = random(variant, index, 740);
      const petal = makePetal(fold, shoulder);
      outline.addPath(petal, new DOMMatrix().translate(center, center).rotate(angle * 180 / Math.PI).scale(length, width));
      angles.push({ angle, width, length, fold, shoulder, petal });
    }
    outline.moveTo(center + 5.6, center);
    outline.arc(center, center, 5.6, 0, Math.PI * 2);
    return { outline, petals: angles.sort((a, b) => Math.sin(a.angle) - Math.sin(b.angle)) };
  }

  const blooms = Array.from({ length: variants }, (_, variant) => blossom(variant));

  // 极浅的瓣面微粒只在放大时可见，单元缩小后自然融进柔光里。
  const tissueGrain = makeCanvas(44, 38);
  const grainCtx = tissueGrain.getContext("2d");
  const grain = grainCtx.createImageData(44, 38);
  for (let y = 0; y < grain.height; y++) {
    for (let x = 0; x < grain.width; x++) {
      const noise = random(x, y, 741) - .5;
      const offset = (y * grain.width + x) * 4;
      const shade = noise > 0 ? 255 : 86;
      grain.data.set([shade, shade, shade, Math.round(Math.abs(noise) * 23)], offset);
    }
  }
  grainCtx.putImageData(grain, 0, 0);

  function glaze(ctx, x, y, rx, ry, tilt, color, opacity) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.scale(rx, ry);
    const tint = color.map(Math.round).join(",");
    const wash = ctx.createRadialGradient(-.16, -.12, 0, 0, 0, 1);
    wash.addColorStop(0, `rgba(${tint}, ${opacity})`);
    wash.addColorStop(.48, `rgba(${tint}, ${opacity * .58})`);
    wash.addColorStop(1, `rgba(${tint}, 0)`);
    ctx.fillStyle = wash;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function paintPetal(ctx, shape, pigment, light, direct, lightAngle, pale) {
    const { angle, width, length, fold, shoulder, petal } = shape;
    const facing = Math.cos(lightAngle - angle);
    const lateral = Math.sin(lightAngle - angle);
    const lit = .23 + .24 * light + .07 * facing;
    const through = direct * ease((.28 - facing) / 1.16);
    const inLight = pigment.map(channel => channel * (.86 + .14 * light));
    const root = inLight.map(channel => channel * (.91 - .05 * pale));
    const middle = mix(inLight, [253, 244, 247], lit * (.42 + .47 * pale));
    const tip = mix(middle, [255, 248, 250], .04 + .06 * light + .08 * through + .08 * pale);

    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(angle);
    ctx.scale(length, width);

    // 实拍里的瓣根颜色向整片瓣面晕开，薄边的亮度再由来光方向决定。
    const tissue = ctx.createRadialGradient(2, 0, 1, 5, 0, 34);
    tissue.addColorStop(0, rgb(root));
    tissue.addColorStop(.31, rgb(mix(middle, root, .35)));
    tissue.addColorStop(.70, rgb(middle));
    tissue.addColorStop(1, rgb(tip));
    ctx.fillStyle = tissue;
    ctx.fill(petal);
    ctx.clip(petal);

    // 瓣面像浅碟：低处留同色柔影，抬起的内侧边缘朝向来光时形成局部亮面。
    const foldSide = shoulder * 2 - 1;
    // 受直射光的薄瓣会透进一部分光，软化凹处的阴影而保留边缘与瓣面的高低差。
    const basin = mix(root.map(channel => channel * (.75 + .12 * pale)), middle, .46 * direct);
    glaze(ctx, 19 + 5 * fold, 2.4 * lateral + 2 * foldSide, 16 + 3 * fold, 8.5 + shoulder * 2.5,
      .17 * foldSide, basin, .28 + .15 * light + .06 * fold - .09 * direct);

    const litSide = -11 * lateral + 2 * foldSide;
    const lipX = 32 - 5.5 * facing + 2 * fold;
    glaze(ctx, lipX, litSide, 13 - 3 * Math.abs(facing), 6 + 3 * Math.abs(facing),
      .28 * lateral, [255, 249, 251], (.19 + .17 * light + .24 * through) * (.68 + .32 * pale));
    ctx.drawImage(tissueGrain, 0, -19);

    const rimX = lipX + 1.5;
    const rimY = litSide * 1.33;
    const rim = ctx.createRadialGradient(rimX, rimY, 0, rimX, rimY, 19);
    rim.addColorStop(0, `rgba(255, 250, 252, ${.26 + .18 * light + .33 * through})`);
    rim.addColorStop(1, "rgba(255, 250, 252, 0)");
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.30;
    ctx.stroke(petal);
    ctx.restore();
  }

  function paintStamens(ctx, pigment, light, variant) {
    ctx.save();
    ctx.translate(center, center);
    // 花心用对应的花瓣色压深，渐隐到瓣根，避免沿中心叠一圈固定色相。
    const centerTint = pigment.map(channel => Math.round(channel * (.76 + .11 * light)));
    const edgeTint = pigment.map(channel => Math.round(channel * (.83 + .09 * light)));
    const core = ctx.createRadialGradient(0, 0, .6, 0, 0, 10);
    core.addColorStop(0, rgb(centerTint));
    core.addColorStop(.5, `rgba(${edgeTint.join(",")}, .63)`);
    core.addColorStop(1, `rgba(${edgeTint.join(",")}, 0)`);
    ctx.fillStyle = core;
    ctx.fillRect(-10, -10, 20, 20);

    // 花丝固定为白色，花药固定为嫩黄。受光只改变它们的明暗，花瓣色板不会染到雄蕊。
    const filament = rgb(mix([230, 231, 231], [255, 255, 253], light));
    const anther = rgb(mix([230, 205, 126], [255, 241, 174], light));
    ctx.lineWidth = .69;
    ctx.lineCap = "round";
    ctx.strokeStyle = filament;
    ctx.fillStyle = anther;
    for (let i = 0; i < 15; i++) {
      const angle = i * 2.39996 + variant * .37;
      const reach = 4.2 + 9.8 * ((i + .5) / 15) ** .66 + 1.7 * (random(variant, i, 734) - .5);
      const x = Math.cos(angle) * reach;
      const y = Math.sin(angle) * reach;
      ctx.beginPath();
      ctx.moveTo(x * .15, y * .15);
      ctx.quadraticCurveTo(x * .48 - y * .11, y * .54 + x * .10, x, y);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(x, y, .78 + .23 * random(variant, i, 735), .62, angle + .8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function flowerSprite(color, variant, { level, bearing }) {
    const pigment = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = [pigment.join(","), variant, level, direction].join("/");
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 850) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const { outline, petals } = blooms[variant];
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const direct = ease((light - .22) / .78);
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const pale = ease((luminance(pigment) - 112) / 101);

    ctx.save();
    ctx.fillStyle = rgb(mix(pigment, [103, 64, 87], .21));
    // 薄瓣贴近底面，阴影靠边收紧，暗处的浅色花瓣也能从纸色中分出来。
    ctx.shadowColor = `rgba(43, 35, 44, ${.22 + .12 * pale + .11 * direct})`;
    ctx.shadowBlur = 1.85 + .72 * direct;
    ctx.shadowOffsetX = -Math.cos(angle) * (1.52 + .68 * direct);
    ctx.shadowOffsetY = -Math.sin(angle) * (1.52 + .68 * direct);
    ctx.fill(outline);
    ctx.restore();
    for (const shape of petals) paintPetal(ctx, shape, pigment, light, direct, angle, pale);
    paintStamens(ctx, pigment, light, variant);
    sprites.set(key, canvas);
    return canvas;
  }

  function drawFlower(ctx, { color, light, col, row, width, height, variation }) {
    const variant = Math.floor(random(col, row, 736) * variants);
    const x = (col + .5 + (random(col, row, 737) - .5) * (.032 + .058 * variation)) * width;
    const y = (row + .5 + (random(col, row, 738) - .5) * (.032 + .058 * variation)) * height;
    const scale = 1.15;
    ctx.drawImage(flowerSprite(color, variant, light), x - width * scale / 2, y - height * scale / 2,
      width * scale, height * scale);
  }

  function previewFlowers(palette) {
    return makeMaterialSample(tile => flowerSprite(tile.color, tile.index % variants, tile.light), palette);
  }

  window.MosaicFlowerMaterial = {
    id: "flower", label: "花朵", preview: previewFlowers,
    renderer: { chooseSurface: () => surface, drawTile: drawFlower },
  };
})();
