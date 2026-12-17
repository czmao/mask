(() => {
  "use strict";

  const { makeCanvas, luminance, rgb, materialTools } = window.Mosaic;
  const {
    clamp, lerp, mix, ease, random, spriteTone,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE,
  } = materialTools;
  const sprites = new Map();
  const glazed = { sheen: 1, opacityBoost: .18 };
  const satin = { sheen: .7, opacityBoost: .13 };
  const colored = { sheen: .47, opacityBoost: .09 };

  function chooseSurface({ isAccent, col, row }) {
    if (isAccent) return colored;
    return random(col, row, 421) < .26 ? glazed : satin;
  }

  function shellOutline(inset, variant) {
    const path = new Path2D();
    const center = 44;
    const point = (x, y) => [lerp(center, x, inset), lerp(center, y, inset)];
    const dip = (variant % 4 - 1.5) * .6;
    // 等大的圆角小方片。边中段只有轻微外弧，材质层纹承担主要变化。
    path.moveTo(...point(24, 12));
    path.quadraticCurveTo(...point(43, 10 + dip), ...point(64, 12));
    path.quadraticCurveTo(...point(75, 12), ...point(76, 23));
    path.quadraticCurveTo(...point(78 + dip, 44), ...point(76, 64));
    path.quadraticCurveTo(...point(75, 76), ...point(64, 76));
    path.quadraticCurveTo(...point(45, 78 - dip), ...point(24, 76));
    path.quadraticCurveTo(...point(12, 75), ...point(12, 64));
    path.quadraticCurveTo(...point(10 - dip, 45), ...point(12, 24));
    path.quadraticCurveTo(...point(13, 13), ...point(24, 12));
    path.closePath();
    return path;
  }

  function shellSprite(color, variant, { level, bearing }, { sheen }) {
    const pigment = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = pigment.join(",") + "/" + variant + "/" + level + "/" + direction + "/" + sheen;
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 1200) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(88, 88);
    const ctx = canvas.getContext("2d");
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const shine = sheen * (.40 + .60 * light);
    const beam = ease((light - .30) / .70);
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const outer = shellOutline(1, variant);
    const face = shellOutline(.943, variant);
    const litGradient = () => ctx.createLinearGradient(44 + 42 * hx, 44 + 42 * hy, 44 - 41 * hx, 44 - 41 * hy);

    // 台面投影很短。底色和弧边显示薄片厚度，避免像立方颗粒。
    ctx.save();
    const shadow = mix(pigment, [31, 32, 44], .80).map(Math.round).join(",");
    ctx.shadowColor = "rgba(" + shadow + ", " + (.30 + .19 * beam) + ")";
    ctx.shadowOffsetX = -hx * (1.8 + 1.5 * beam);
    ctx.shadowOffsetY = -hy * (1.8 + 1.5 * beam);
    ctx.shadowBlur = 3.5 - beam;
    ctx.fillStyle = "rgba(" + shadow + ", .39)";
    ctx.fill(outer);
    ctx.restore();

    const rim = litGradient();
    rim.addColorStop(0, rgb(mix(pigment, [255, 251, 243], .27 + .14 * light)));
    rim.addColorStop(.50, rgb(mix(pigment, [218, 216, 228], .10)));
    rim.addColorStop(1, rgb(mix(pigment, [40, 42, 60], .44)));
    ctx.fillStyle = rim;
    ctx.fill(outer);

    const body = litGradient();
    body.addColorStop(0, rgb(mix(pigment, [253, 245, 238], .10 + .18 * shine)));
    body.addColorStop(.42, rgb(mix(pigment, [226, 232, 229], .08 * shine)));
    body.addColorStop(1, rgb(mix(pigment, [43, 45, 62], .10 + .09 * beam)));
    ctx.fillStyle = body;
    ctx.fill(face);

    ctx.save();
    ctx.clip(face);
    ctx.translate(44, 44);
    ctx.rotate(-.66 + .12 * (variant % 6));
    // 珠光随受光强度变。宽色带和细层纹叠在原色上，深色片用更窄的反射范围。
    const nacre = ctx.createLinearGradient(0, -44, 0, 44);
    const bandShift = (variant % 4 - 1.5) * .055;
    nacre.addColorStop(0, "rgba(245, 220, 234, 0)");
    nacre.addColorStop(.20 + bandShift, "rgba(246, 222, 241, " + (.45 * shine) + ")");
    nacre.addColorStop(.38 + bandShift, "rgba(238, 245, 252, " + (.60 * shine) + ")");
    nacre.addColorStop(.56 + bandShift, "rgba(212, 243, 229, " + (.46 * shine) + ")");
    nacre.addColorStop(.69 + bandShift, "rgba(229, 223, 252, " + (.12 * shine) + ")");
    nacre.addColorStop(.84 + bandShift, "rgba(255, 242, 223, " + (.37 * shine) + ")");
    nacre.addColorStop(1, "rgba(255, 245, 232, 0)");
    ctx.fillStyle = nacre;
    ctx.fillRect(-63, -63, 126, 126);

    for (let rib = 0; rib < 9; rib++) {
      const wave = random(variant, rib, 422);
      const y = rib * 8.5 - 33 + 3.7 * wave;
      const line = new Path2D();
      line.moveTo(-55, y + 5);
      line.quadraticCurveTo(-14, y - 8 * wave, 9, y - 2);
      line.quadraticCurveTo(26, y + 4 * wave, 56, y - 6);
      ctx.lineWidth = .42 + 1.0 * wave;
      ctx.strokeStyle = "rgba(255, 252, 246, " + ((.075 + .23 * wave) * shine) + ")";
      ctx.stroke(line);
      if (rib % 3 === variant % 3) {
        ctx.translate(0, 1.6);
        ctx.lineWidth = .62;
        ctx.strokeStyle = "rgba(40, 43, 66, " + (.09 * shine) + ")";
        ctx.stroke(line);
        ctx.translate(0, -1.6);
      }
    }
    ctx.restore();

    const polish = litGradient();
    polish.addColorStop(0, "rgba(255, 254, 250, " + (.21 + .66 * shine) + ")");
    polish.addColorStop(.36, "rgba(255, 250, 244, " + (.17 * shine) + ")");
    polish.addColorStop(.69, "#26203500");
    polish.addColorStop(1, "rgba(45, 40, 62, " + (.12 + .13 * beam) + ")");
    ctx.lineWidth = 1.55;
    ctx.strokeStyle = polish;
    ctx.stroke(face);

    sprites.set(key, canvas);
    return canvas;
  }

  function drawShell(ctx, { color, surface, light, col, row, width, height, variation }) {
    const variant = Math.floor(random(col, row, 423) * 12);
    const angle = (random(col, row, 424) - .5) * (.085 + .05 * variation);
    const offsetX = (random(col, row, 425) - .5) * .038;
    const offsetY = (random(col, row, 426) - .5) * .038;
    const scale = 1.22;
    ctx.save();
    ctx.translate((col + .5 + offsetX) * width, (row + .5 + offsetY) * height);
    ctx.rotate(angle);
    ctx.drawImage(shellSprite(color, variant, light, surface),
      -width * scale / 2, -height * scale / 2, width * scale, height * scale);
    ctx.restore();
  }

  function previewShell() {
    const preview = makeCanvas(184, 106);
    const ctx = preview.getContext("2d");
    ctx.fillStyle = "#d9d3d5";
    ctx.fillRect(0, 0, preview.width, preview.height);
    const colors = [
      [240, 232, 226], [200, 187, 211], [119, 105, 155], [222, 217, 221], [236, 223, 210], [178, 167, 202],
      [170, 158, 187], [237, 230, 232], [204, 199, 214], [130, 115, 169], [212, 195, 211], [240, 234, 225],
      [223, 214, 215], [154, 143, 175], [242, 235, 237], [191, 178, 204], [230, 220, 211], [212, 202, 219],
    ];
    ctx.translate(5, 7);
    colors.forEach((color, index) => {
      const col = index % 6;
      const row = Math.floor(index / 6);
      const light = { level: col < 4 ? 5 : 3, bearing: 0 };
      const surface = chooseSurface({ isAccent: luminance(color) < 155, col, row });
      drawShell(ctx, { color, surface, light, col, row, width: 29, height: 30, variation: .6 });
    });
    return preview;
  }

  window.MosaicShellMaterial = {
    id: "shell", label: "贝壳", preview: previewShell,
    renderer: { chooseSurface, drawTile: drawShell },
  };
})();
