(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { clamp, lerp, mix, ease, random, spriteTone, makeMaterialSample, makeFootprint, drawMaterialSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const size = 76;
  const radius = 31.8;
  const height = .72;
  const sphereRadius = (1 + height ** 2) / (2 * height);
  const sprites = new Map();
  const reflectedFields = new Map();
  const coating = { opacityBoost: .58 };
  const shadowTint = [53, 45, 54];
  const cream = [247, 242, 232];
  const aqua = [191, 233, 255];
  const rose = [250, 214, 236];
  const broadPatch = { near: 1.12, far: 1.28, radius: .42, width: .28, curve: .095, lean: -.055 };
  const edgePatch = { near: .87, far: 1.13, radius: .67, width: .132, curve: .11, lean: .075 };
  const darkPatch = { near: 1.43, far: 1.25, radius: .50, width: .38, curve: .077, lean: -.128 };
  const returnPatch = { near: .89, far: 1.13, radius: .86, width: .105, curve: .07, lean: .019 };

  const softBand = (value, center, inner, falloff) => 1 - ease((Math.abs(value - center) - inner) / falloff);
  const signedAngle = (angle, center) => (angle - center + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  function arcWeight(angle, center, inner, falloff) {
    return softBand(signedAngle(angle, center), 0, inner, falloff);
  }

  function taperedPatch(distance, azimuth, center, profile, ripple) {
    const angle = signedAngle(azimuth, center);
    const relative = angle / (angle < 0 ? profile.near : profile.far);
    const tail = 1 - Math.abs(relative);
    if (tail <= 0) return 0;
    // 反光片先鼓起再收尖。宽度和曲线半径分别变化，避免画成等宽的同心环。
    const swell = (1 - relative ** 2) ** .79;
    const radialCenter = profile.radius + profile.curve * relative ** 2 + profile.lean * relative + ripple * swell;
    const width = profile.width * swell * (1 + .16 * relative);
    return softBand(distance, radialCenter, width * .29, width * .76) * ease(tail / .31);
  }

  function makeDome() {
    const samples = [];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x + .5 - size / 2) / radius;
        const v = (y + .5 - size / 2) / radius;
        const distance = Math.hypot(u, v);
        if (distance > 1.055) continue;
        const nx = u / sphereRadius;
        const ny = v / sphereRadius;
        const nz = Math.sqrt(Math.max(0, 1 - nx ** 2 - ny ** 2));
        samples.push({ offset: (y * size + x) * 4, nx, ny, nz, distance,
          coverage: clamp((1 - distance) * radius + .5) });
      }
    }
    return samples;
  }

  const dome = makeDome();
  const footprint = makeFootprint(size, dome);

  function reflectionField(direction, variant) {
    const key = direction * 8 + variant;
    if (!reflectedFields.has(key)) {
      const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
      const hx = Math.cos(angle), hy = Math.sin(angle);
      const shift = (variant - 3.5) * .027;
      const fields = dome.map(({ nx, ny, nz, distance }) => {
        const along = nx * hx + ny * hy;
        const across = ny * hx - nx * hy;
        // 反光沿珠面弯曲，同时保留不同宽度、错开的重心和收尖的两端。
        const azimuth = Math.atan2(across, along);
        const ripple = .026 * Math.sin(3 * azimuth + variant * .76) + .010 * Math.sin(7 * azimuth + variant * .53);
        const window = taperedPatch(distance, azimuth, shift + .21, broadPatch, ripple);
        const arc = taperedPatch(distance, azimuth, shift - .21, edgePatch, ripple);
        const haze = softBand(distance, .46 + ripple, .17, .32) * arcWeight(azimuth, shift, .48, 1.23);
        const tint = ease((distance + .24 * across + ripple - .35) / .28);
        const form = clamp(.70 * along + .70 * nz);
        const shadow = taperedPatch(distance, azimuth, Math.PI + shift + .29, darkPatch, -ripple);
        const darker = shadow * (1 - window * .79);

        // 底圈的暗边和贴着它的回光都画在半珠上，露出一层厚度，纸面投影仍然很轻。
        const back = ease((-along + .16) / .76);
        const foot = ease((distance - .82) / .18) * (.28 + .72 * back);
        const bounce = taperedPatch(distance, azimuth, Math.PI + shift - .12, returnPatch, ripple) * back;
        return { window, arc, haze, tint, form, darker, foot, bounce, along };
      });
      reflectedFields.set(key, fields);
    }
    return reflectedFields.get(key);
  }

  function pearlSprite(color, variant, { level, bearing }) {
    const pigment = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = [pigment.join(","), variant, level, direction].join("/");
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 1000) sprites.delete(sprites.keys().next().value);

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(size, size);
    const field = reflectionField(direction, variant);
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const beam = ease((light - .18) / .82);
    const chroma = Math.max(...pigment) - Math.min(...pigment);
    const pale = ease((luminance(pigment) - 115) / 112) * (1 - .55 * ease((chroma - 16) / 55));
    const diffused = mix(pigment, cream, .05 + .11 * pale);
    const reflected = mix(pigment, [254, 253, 251], .62 + .35 * pale);
    const rimTint = mix(pigment, [230, 220, 234], .23 + .41 * pale);

    for (let i = 0; i < dome.length; i++) {
      const { offset, coverage, distance } = dome[i];
      const { window, arc, haze, tint, form, darker, foot, bounce, along } = field[i];
      const contact = (1 - ease((distance - .986) / .055)) * (.035 + .12 * ease((-along - .28) / .68));
      const alpha = coverage + contact * (1 - coverage);
      if (alpha <= 0) continue;
      // 平底接触面只留一丝贴边暗色，立体感主要来自弧面上的明暗过渡。
      const shape = .75 + .10 * light + .17 * form - (.09 + .11 * beam) * darker - (.08 + .08 * beam) * foot;
      const softLight = haze * (.10 + .21 * beam);
      const keyLight = window * (.24 + .62 * beam);
      const arcLight = arc * (.23 + .52 * beam);
      const overtone = (.44 * window + .39 * arc + .24 * haze) * (.11 + .53 * beam) * (.29 + .71 * pale);
      for (let channel = 0; channel < 3; channel++) {
        const body = clamp(diffused[channel] * shape, 0, 255);
        const milk = lerp(body, reflected[channel], softLight);
        const innerBounce = lerp(milk, rimTint[channel], bounce * (.17 + .18 * beam));
        const luster = lerp(innerBounce, reflected[channel], Math.max(keyLight, arcLight));
        const coloredSheen = lerp(rose[channel], aqua[channel], tint);
        const nacre = lerp(luster, coloredSheen, overtone);
        pixels.data[offset + channel] = lerp(shadowTint[channel], nacre, coverage / alpha);
      }
      pixels.data[offset + 3] = 255 * alpha;
    }
    ctx.putImageData(pixels, 0, 0);
    sprites.set(key, canvas);
    return canvas;
  }

  function drawPearl(ctx, { color, light, col, row, width, height, variation }) {
    const variant = Math.floor(random(col, row, 710) * 8);
    const x = (col + .5 + (random(col, row, 711) - .5) * (.028 + .05 * variation)) * width;
    const y = (row + .5 + (random(col, row, 712) - .5) * (.028 + .05 * variation)) * height;
    const scale = 1.115;
    drawMaterialSprite(ctx, pearlSprite(color, variant, light), x - width * scale / 2, y - height * scale / 2,
      width * scale, height * scale, footprint);
  }

  function previewPearls(palette) {
    return makeMaterialSample(tile => pearlSprite(tile.color, tile.index % 8, tile.light), palette);
  }

  window.MosaicPearlMaterial = {
    id: "pearl", label: "珍珠", preview: previewPearls,
    renderer: { chooseSurface: () => coating, drawTile: drawPearl },
  };
})();
