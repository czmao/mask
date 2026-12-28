(() => {
  "use strict";

  const { makeCanvas, luminance, rgb, materialTools } = window.Mosaic;
  const {
    clamp, lerp, mix, ease, random, spriteTone, makeMaterialSample, drawCenteredSprite, shadePaleBody,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE,
  } = materialTools;
  const sprites = new Map();
  const glazed = { sheen: 1, opacityBoost: .18 };
  const satin = { sheen: .7, opacityBoost: .13 };
  const colored = { sheen: .47, opacityBoost: .09 };
  const nacreTints = [[157, 228, 251], [184, 170, 250], [251, 171, 211], [255, 220, 155], [154, 239, 212]];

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

  const footprints = Array.from({ length: 4 }, (_, variant) => {
    const canvas = makeCanvas(88, 88);
    canvas.getContext("2d").fill(shellOutline(1, variant));
    return canvas;
  });

  function drawNacreGlints(ctx, variant, direction, ray, beam, sheen) {
    const hx = Math.cos(ray);
    const hy = Math.sin(ray);
    ctx.lineCap = "round";
    // 光碎在各层纹的短段上，位置随片变化。光线方向决定哪一侧显色更强。
    for (let fleck = 0; fleck < 7; fleck++) {
      const grain = random(variant, fleck, 435);
      const x = (random(variant, fleck, 436) - .5) * 46 + hx * 9;
      const y = (random(variant, fleck, 437) - .5) * 45 + hy * 9;
      const span = 8 + grain * 14;
      const rise = (random(variant, fleck, 438) - .55) * 5;
      const facing = clamp(.62 + (x * hx + y * hy) / 42);
      const strength = beam * sheen * facing * (.48 + .44 * grain);
      const hue = (variant * 2 + fleck * 3 + Math.floor(direction / 3)) % nacreTints.length;
      const from = nacreTints[hue];
      const to = nacreTints[(hue + 1) % nacreTints.length];
      const light = mix(from, [255, 253, 248], .52).map(Math.round);
      const glint = ctx.createLinearGradient(x - span / 2, y, x + span / 2, y + rise);
      glint.addColorStop(0, `rgba(${from.join(",")}, 0)`);
      glint.addColorStop(.28, `rgba(${from.join(",")}, ${strength * .82})`);
      glint.addColorStop(.54, `rgba(${light.join(",")}, ${strength})`);
      glint.addColorStop(.80, `rgba(${to.join(",")}, ${strength * .66})`);
      glint.addColorStop(1, `rgba(${to.join(",")}, 0)`);
      ctx.beginPath();
      ctx.moveTo(x - span / 2, y);
      ctx.quadraticCurveTo(x, y - 2.6, x + span / 2, y + rise);
      ctx.lineWidth = 1.45 + grain * 2.4;
      ctx.strokeStyle = glint;
      ctx.stroke();
    }
  }

  function shellSprite(color, variant, { level, bearing }, { sheen }) {
    const swatch = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = swatch.join(",") + "/" + variant + "/" + level + "/" + direction + "/" + sheen;
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 1200) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(88, 88);
    const ctx = canvas.getContext("2d");
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const shine = sheen * (.40 + .60 * light);
    const beam = ease((light - .30) / .70);
    const pigment = shadePaleBody(swatch, light);
    const edgeContrast = beam * ease((luminance(swatch) - 152) / 94);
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
    body.addColorStop(0, rgb(mix(pigment, [253, 245, 238], .10 + .18 * shine + .08 * edgeContrast)));
    body.addColorStop(.42, rgb(mix(pigment, [226, 232, 229], .08 * shine)));
    body.addColorStop(1, rgb(mix(pigment, [43, 45, 62], .10 + .09 * beam + .06 * edgeContrast)));
    ctx.fillStyle = body;
    ctx.fill(face);

    ctx.save();
    ctx.clip(face);
    ctx.translate(44, 44);
    const grainAngle = -.66 + .12 * (variant % 6);
    ctx.rotate(grainAngle);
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
    if (beam > .06) drawNacreGlints(ctx, variant, direction, angle - grainAngle, beam, sheen);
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

  function drawShell(ctx, tile) {
    const { color, surface, light, col, row } = tile;
    const variant = Math.floor(random(col, row, 423) * 12);
    // 按外弧最宽处定标，平行方片收拢，圆角保留自然留白。
    drawCenteredSprite(ctx, shellSprite(color, variant, light, surface), tile, 1.32, footprints[variant % 4]);
  }

  function previewShell(palette) {
    return makeMaterialSample(tile => {
      const { color, index, light } = tile;
      return shellSprite(color, index % 12, light, chooseSurface(tile));
    }, palette);
  }

  window.MosaicShellMaterial = {
    id: "shell", label: "贝壳", preview: previewShell,
    renderer: { chooseSurface, drawTile: drawShell },
  };
})();
