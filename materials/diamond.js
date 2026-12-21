(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { plane, principalExit, surfaceRay } = window.MosaicFacetOptics;
  const { clamp, lerp, mix, ease, random, spriteTone, makeMaterialSample, makeFootprint, drawMaterialSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const size = 128;
  const center = size / 2;
  const radius = 49.45;
  const symmetry = 8;
  const step = 2 * Math.PI / symmetry;
  const turnCount = 8;
  const turnStep = step / turnCount;
  const sprites = new Map();
  const reflections = new Map();
  const footprints = [];
  const setting = { opacityBoost: .35 };
  const indices = [2.407, 2.423, 2.451];

  function brilliantCut() {
    const tableZ = .18;
    const tableRadius = .57;
    const bottomZ = -.028;
    const culet = [0, 0, -.88];
    const ring = (r, z, stagger = 0) => Array.from({ length: symmetry }, (_, i) =>
      [r * Math.cos((i + stagger) * step), r * Math.sin((i + stagger) * step), z]);
    const table = ring(tableRadius, tableZ);
    const girdle = ring(1, 0);
    const girdleMid = ring(1, 0, .5);
    const lower = ring(1, bottomZ);
    const lowerMid = ring(1, bottomZ, .5);
    const halfFacet = Math.cos(step / 2);
    const stars = ring(.79, tableZ * (1 - (.79 * halfFacet - tableRadius) / (1 - tableRadius)), .5);
    const pavilion = ring(.26, lerp(culet[2], bottomZ, .26 * halfFacet), .5);
    const crown = [plane(table[0], table[1], table[2])];
    const sides = [];
    const underside = [];
    const pavilionMains = [];
    for (let i = 0; i < symmetry; i++) {
      const next = (i + 1) % symmetry;
      // 八边桌面外围依次是星刻面、风筝形台面主刻面和两片上腰刻面。
      crown.push(plane(table[i], table[next], stars[i]), plane(table[i], stars[i], girdle[i]),
        plane(stars[i], girdle[i], girdleMid[i]), plane(stars[i], girdleMid[i], girdle[next]));
      sides.push(plane(girdle[i], girdleMid[i], lower[i]), plane(girdleMid[i], girdle[next], lower[next]));
      const main = plane(culet, lower[i], pavilion[i]);
      pavilionMains.push(main);
      underside.push(main, plane(pavilion[i], lower[i], lowerMid[i]), plane(pavilion[i], lowerMid[i], lower[next]));
    }
    return { crown, sides, faces: [...crown, ...sides, ...underside], mainFaces: [...crown, ...sides, ...pavilionMains] };
  }

  const cut = brilliantCut();

  function buildOptics() {
    const crownReturns = new Map(cut.crown.slice(1).map(face =>
      [face, principalExit(face.anchor, face.normal, indices[1], cut.faces)]));
    const pixels = [];
    for (let iy = 0; iy < size; iy++) {
      for (let ix = 0; ix < size; ix++) {
        let x = (ix + .5 - center) / radius;
        let y = (iy + .5 - center) / radius;
        let edge = -Infinity;
        for (const face of cut.sides) edge = Math.max(edge, x * face.normal[0] + y * face.normal[1] - face.offset);
        const coverage = clamp(.50 - edge * radius);
        if (!coverage) continue;
        if (edge >= 0) {
          x *= 1 - edge - .0001;
          y *= 1 - edge - .0001;
        }
        let height = Infinity;
        let entry;
        for (const face of cut.crown) {
          const { normal, offset } = face;
          const z = (offset - x * normal[0] - y * normal[1]) / normal[2];
          if (z < height) {
            height = z;
            entry = face;
          }
        }
        const point = [x, y, height];
        const normal = entry.normal;
        const isTable = entry === cut.crown[0];
        // 主刻面先建立清楚的明暗边界，再用完整光路补足细节。
        const mainExit = isTable ? principalExit(point, normal, indices[1], cut.mainFaces) : crownReturns.get(entry);
        pixels.push({ offset: (iy * size + ix) * 4, coverage,
          mainExit, surfaceRay: surfaceRay(normal),
          spectrum: indices.map(index => principalExit(point, normal, index, cut.faces)) });
      }
    }
    return pixels;
  }

  let optics;
  let outline;

  function diamondFootprint(turn) {
    if (!footprints[turn]) {
      outline ??= makeFootprint(size, optics);
      const canvas = makeCanvas(size, size);
      const ctx = canvas.getContext("2d");
      ctx.translate(center, center);
      ctx.rotate(turn * turnStep);
      ctx.drawImage(outline, -center, -center);
      footprints[turn] = canvas;
    }
    return footprints[turn];
  }

  function lightAt([x, y, z], hx, hy) {
    const along = x * hx + y * hy;
    const across = y * hx - x * hy;
    if (z < -.09) return { ambient: .085 + .037 * (1 + z), window: 0 };
    // 摄影棚环境随照片光向旋转。窄一些的亮窗让少数刻面接近白，其余反到环境补光和暗区。
    const window = (1 - ease((Math.abs(along - .56) - .19) / .22))
      * (1 - ease((Math.abs(across + .07) - .23) / .37)) * ease((z - .03) / .44);
    const bounce = (1 - ease(Math.abs(along + .58) / .62))
      * (1 - ease(Math.abs(across - .23) / .91)) * ease((z - .01) / .39);
    const camera = ease((z - .87) / .117);
    return { ambient: .105 + .30 * Math.max(0, z) * (1 - .86 * camera) + .40 * bounce, window };
  }

  function lightMap(relative) {
    if (reflections.has(relative)) return reflections.get(relative);
    optics ??= buildOptics();
    const angle = DEFAULT_LIGHT_ANGLE + relative * turnStep;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const light = new Float32Array(optics.length * 6);
    for (const [i, { spectrum, mainExit, surfaceRay }] of optics.entries()) {
      const surface = lightAt(surfaceRay, hx, hy);
      const main = mainExit ? lightAt(mainExit.ray, hx, hy) : null;
      const structure = main ? .68 : 0;
      for (let channel = 0; channel < 3; channel++) {
        const at = i * 6 + channel * 2;
        const exit = spectrum[channel];
        const sample = exit ? lightAt(exit.ray, hx, hy) : { ambient: .06, window: 0 };
        const strength = exit ? .44 + .48 * exit.weight : .58;
        // 冠部的反光以整个刻面为单位，内部出射光在相邻面上形成直而清楚的明暗分界。
        light[at] = lerp(sample.ambient, main?.ambient ?? 0, structure) * strength + surface.ambient * .20;
        light[at + 1] = lerp(sample.window, main?.window ?? 0, structure) * strength + surface.window * .44;
      }
    }
    reflections.set(relative, light);
    return light;
  }

  function diamondSprite(color, turn, { level, bearing }) {
    const pigment = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = [pigment.join(","), turn, level, direction].join("/");
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 850) sprites.delete(sprites.keys().next().value);

    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const relative = (direction * 4 - turn + 64) % 64;
    const map = lightMap(relative);
    const scene = level / (LIGHT_SCENE_LEVELS - 1);
    const direct = ease((scene - .20) / .80);
    const crystal = makeCanvas(size, size);
    const ctx = crystal.getContext("2d");
    const pixels = ctx.createImageData(size, size);
    const pale = ease((luminance(pigment) - 86) / 148);
    const dark = mix(pigment, [15, 20, 34], .76 + .11 * direct);
    const body = mix(pigment, [224, 234, 244], .31 + .24 * pale);
    const white = mix(pigment, [255, 255, 253], .89 + .08 * pale);
    for (const [i, { offset, coverage }] of optics.entries()) {
      // 主色留在透出的中间调。只有高光和极少数色散边缘脱离共用色板。
      const stable = i * 6 + 2;
      const common = map[stable] + map[stable + 1] * (.30 + .85 * direct);
      for (let ch = 0; ch < 3; ch++) {
        const at = i * 6 + ch * 2;
        const spectral = map[at] + map[at + 1] * (.30 + .85 * direct);
        const intensity = lerp(common, spectral, direct * .23 * ease((common - .44) / .48));
        const transmission = ease((intensity - .10) / .48);
        const flare = ease((intensity - .41) / .59) * (.61 + .39 * direct);
        pixels.data[offset + ch] = lerp(lerp(dark[ch], body[ch], .19 + .80 * transmission), white[ch], flare);
      }
      pixels.data[offset + 3] = 255 * coverage;
    }
    ctx.putImageData(pixels, 0, 0);

    const sprite = makeCanvas(size, size);
    const face = sprite.getContext("2d");
    face.save();
    face.translate(center, center);
    face.rotate(turn * turnStep);
    face.shadowColor = `rgba(27,27,41,${.22 + .16 * direct})`;
    face.shadowBlur = 4 + .86 * direct;
    face.shadowOffsetX = -Math.cos(angle) * (2.2 + 1.3 * direct);
    face.shadowOffsetY = -Math.sin(angle) * (2.2 + 1.3 * direct);
    face.drawImage(crystal, -center, -center);
    face.restore();
    sprites.set(key, sprite);
    return sprite;
  }

  function drawDiamond(ctx, { color, light, col, row, width, height, variation }) {
    // 朝向由格点决定，同一颗钻石在切换设置和导出时不会重新抽样。
    const turn = Math.floor(random(col, row, 951) * turnCount);
    const jitter = .021 + .037 * variation;
    const x = (col + .5 + (random(col, row, 952) - .5) * jitter) * width;
    const y = (row + .5 + (random(col, row, 953) - .5) * jitter) * height;
    const scale = 1.16;
    const sprite = diamondSprite(color, turn, light);
    drawMaterialSprite(ctx, sprite, x - width * scale / 2, y - height * scale / 2,
      width * scale, height * scale, diamondFootprint(turn));
  }

  function previewDiamond(palette) {
    return makeMaterialSample(tile => diamondSprite(tile.color, tile.index % turnCount, tile.light), palette);
  }

  window.MosaicDiamondMaterial = {
    id: "diamond", label: "钻石", preview: previewDiamond,
    renderer: { chooseSurface: () => setting, drawTile: drawDiamond },
  };
})();
