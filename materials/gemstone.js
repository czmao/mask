(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { plane, principalExit, surfaceRay } = window.MosaicFacetOptics;
  const { clamp, lerp, mix, ease, spriteTone, makeMaterialSample, makeFootprint, drawCenteredSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const size = 104;
  const center = size / 2;
  const unit = 43;
  const halfSide = .84;
  const rotation = Math.PI / 4;
  const refractiveIndex = 1.77;
  const surface = { opacityBoost: .44 };
  const sprites = new Map();
  const lighting = new Map();
  const glintColor = [254, 255, 252];

  function stepCut() {
    const outline = [[-.60, -halfSide], [.60, -halfSide], [halfSide, -.60], [halfSide, .60],
      [.60, halfSide], [-.60, halfSide], [-halfSide, .60], [-halfSide, -.60]];
    const ring = (scale, z) => outline.map(([x, y]) => [x * scale, y * scale, z]);
    const join = (outer, inner) => outer.map((point, i) =>
      plane(point, outer[(i + 1) % outer.length], inner[i]));

    // 大桌面、两圈平行的长刻面和截角来自祖母绿式阶梯切工。略收桌面、加高冠部与亭部以增强火彩与镜廊层次。
    const top = ring(1, 0);
    const shoulder = ring(.84, .13);
    const table = ring(.62, .21);
    const girdle = ring(1, -.035);
    const pavilion = ring(.72, -.30);
    const inner = ring(.40, -.52);
    const culet = ring(.06, -.65);
    const crown = [plane(...table.slice(0, 3)), ...join(top, shoulder), ...join(shoulder, table)];
    const sides = join(top, girdle);
    const faces = [...crown, ...sides, ...join(girdle, pavilion), ...join(pavilion, inner),
      ...join(inner, culet), plane(...culet.slice(0, 3))];
    return { crown, sides, faces };
  }

  function buildOptics() {
    const { crown, sides, faces } = stepCut();
    const crownRays = crown.map(face => surfaceRay(face.normal));
    const pixels = [];
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const screenX = (col + .5 - center) / unit;
        const screenY = (row + .5 - center) / unit;
        // 把画布坐标逆旋到切工的局部坐标，轮廓和内部刻面一起转。
        let x = screenX * cos + screenY * sin;
        let y = screenY * cos - screenX * sin;
        let edge = -Infinity;
        for (const face of sides) edge = Math.max(edge, x * face.normal[0] + y * face.normal[1] - face.offset);
        const coverage = clamp(.50 - edge * unit);
        if (!coverage) continue;
        if (edge >= 0) {
          x *= 1 - 1.4 * edge - .0001;
          y *= 1 - 1.4 * edge - .0001;
        }
        let height = Infinity;
        let facet = 0;
        for (const [index, { normal, offset }] of crown.entries()) {
          const z = (offset - x * normal[0] - y * normal[1]) / normal[2];
          if (z < height) {
            height = z;
            facet = index;
          }
        }
        const exit = principalExit([x, y, height], crown[facet].normal, refractiveIndex, faces);
        pixels.push({ offset: (row * size + col) * 4, coverage, x, y, facet, exit });
      }
    }
    return { pixels, crownRays };
  }

  let optics;
  let footprint;

  function lightMap(direction) {
    if (lighting.has(direction)) return lighting.get(direction);
    optics ??= buildOptics();
    // 光从照片的方向来。折射计算用局部方向，gemSprite 里的投影仍用画布方向。
    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP - rotation;
    const hx = Math.cos(angle);
    const hy = Math.sin(angle);
    const surface = optics.crownRays.map(([x, y, z]) => {
      const along = x * hx + y * hy;
      const across = y * hx - x * hy;
      const mainGlint = (1 - ease((Math.abs(along - .67) - .11) / .16))
        * (1 - ease((Math.abs(across) - .26) / .28)) * ease((z - .10) / .48);
      const rimGlint = .45 * (1 - ease((Math.abs(along + .52) - .08) / .14))
        * (1 - ease((Math.abs(across) - .30) / .24)) * ease((z - .08) / .48);
      return Math.max(mainGlint, rimGlint);
    });
    const map = new Float32Array(optics.pixels.length * 3);
    for (const [i, { x, y, exit }] of optics.pixels.entries()) {
      const [rx, ry, rz] = exit?.ray ?? [0, 0, -1];
      const along = rx * hx + ry * hy;
      const across = ry * hx - rx * hy;
      const floorX = x * hx + y * hy + along * .36;
      const floorY = y * hx - x * hy + across * .36;

      // 阶梯切工桌面下的“镜廊”明暗交错（参考红/蓝宝石实拍的亭部返光与丝绒暗域对比）
      const cheb = Math.max(Math.abs(x), Math.abs(y));
      const stepRing = Math.abs(Math.sin(cheb * 13.5));
      const windmill = Math.abs(Math.sin(Math.atan2(y, x) * 4 + (along > 0 ? .35 : -.35)));
      const tableMask = ease((.56 - cheb) / .14);
      const hallContrast = lerp(1, .78 + .44 * stepRing * (.45 + .55 * windmill), tableMask * .80);

      const floorLight = (.34 + .24 * floorX) * hallContrast;
      const window = (1 - ease((Math.abs(along - .46) - .17) / .24))
        * (1 - ease((Math.abs(across) - .34) / .50)) * ease((rz + .14) / .78);
      const counterFlash = .56 * (1 - ease((Math.abs(along + .38) - .12) / .22))
        * (1 - ease((Math.abs(across - .24) - .08) / .34)) * ease((rz + .10) / .78);
      const softFill = .28 * ease((-along + .22) / 1.0) * ease((rz + .12) / .62);
      const throughFill = .26 * (1 - ease((Math.abs(floorX + .18) - .06) / .54))
        * (1 - ease((Math.abs(floorY) - .18) / .56)) * ease((-rz - .08) / .80) * hallContrast;
      const weight = exit?.weight ?? .38;
      map[i * 3] = lerp(floorLight, .26 + softFill, ease((rz + .2) / .46)) * (.62 + .38 * weight);
      map[i * 3 + 1] = (window + counterFlash + throughFill) * (.58 + .42 * weight);
      map[i * 3 + 2] = (window + counterFlash) * (.48 + .52 * weight);
    }
    const result = { map, surface };
    lighting.set(direction, result);
    return result;
  }

  function gemSprite(color, { level, bearing }) {
    const pigment = spriteTone(color);
    const direction = (bearing + 16) % 16;
    const key = [pigment.join(","), level, direction].join("/");
    if (sprites.has(key)) return sprites.get(key);
    if (sprites.size >= 700) sprites.delete(sprites.keys().next().value);

    const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
    const { map, surface: reflection } = lightMap(direction);
    const scene = level / (LIGHT_SCENE_LEVELS - 1);
    const beam = ease((scene - .20) / .80);
    const shade = 1 - ease((scene - .14) / .62);
    const peak = Math.max(1, ...pigment);
    const chroma = ease((peak - Math.min(...pigment) - 8) / 106);
    const pale = ease((luminance(pigment) - 121) / 116);
    const clearTint = pigment.map(channel => clamp(255 * ((channel + 8) / (peak + 8)) ** .70, 0, 255));
    const shortColor = mix(pigment, clearTint, .68);
    // 丝绒感暗域保留色相饱和度，避免发灰发闷或把白钻压黑。
    const avgPigment = (pigment[0] + pigment[1] + pigment[2]) / 3;
    const velvetDark = pigment.map(channel => clamp(channel * (.42 + .10 * pale) + Math.max(0, channel - avgPigment) * .20, 0, 255));
    const deepColor = mix(velvetDark, [14, 16, 24], (.34 - .18 * chroma) * (1 - .35 * pale) + (.08 + .12 * (1 - pale)) * shade);
    const reflectionTint = mix(clearTint, glintColor, .90);
    const hotFlash = mix(clearTint, [255, 253, 250], .52 + .18 * pale);
    const gem = makeCanvas(size, size);
    const ctx = gem.getContext("2d");
    const pixels = ctx.createImageData(size, size);

    for (const [i, { offset, coverage, facet, exit }] of optics.pixels.entries()) {
      const depth = clamp(((exit?.travel ?? 2.75) - .42) / 2.25);
      const trans = Math.exp(-depth * (.42 + .48 * chroma));
      const transmitted = map[i * 3 + 1] * (.24 + .80 * beam);
      const ambient = map[i * 3];
      const fill = .22 + .48 * ambient + .07 * scene;
      // 弱光优先压暗出光少、路径长的区域。整颗统一降亮度会抹掉暗处的切面。
      const facetLight = ease((ambient - .12) / .24);
      const relief = shade * (lerp(-.26, .20, facetLight) - .12 * depth);
      const clarity = clamp((fill + transmitted * (.98 - .16 * depth) + relief) * (.72 + .28 * trans));
      const fire = clamp(map[i * 3 + 2] * (.28 + .72 * beam), 0, 1);
      const glint = clamp(reflection[facet] * (.14 + .80 * beam + .08 * shade), 0, 1);

      // 比尔-朗伯衰减 + 亭部高亮火彩 + 冠部玻璃光泽反光。
      for (let ch = 0; ch < 3; ch++) {
        const body = lerp(deepColor[ch], shortColor[ch], clarity);
        const glow = lerp(body, clearTint[ch], transmitted * (.64 + .20 * pale));
        const sparked = lerp(glow, hotFlash[ch], fire * .44 * (.45 + .55 * chroma + .25 * pale));
        pixels.data[offset + ch] = lerp(sparked, reflectionTint[ch], glint);
      }
      pixels.data[offset + 3] = 255 * coverage;
    }
    ctx.putImageData(pixels, 0, 0);

    const sprite = makeCanvas(size, size);
    const face = sprite.getContext("2d");
    const [r, g, b] = mix(pigment, [20, 18, 24], .76).map(Math.round);
    face.translate(center, center);
    face.shadowColor = `rgba(${r}, ${g}, ${b}, ${.21 + .14 * beam})`;
    face.shadowBlur = 3.5 + 1.1 * beam;
    face.shadowOffsetX = -(1.4 + 2.1 * beam) * Math.cos(angle);
    face.shadowOffsetY = -(1.4 + 2.1 * beam) * Math.sin(angle);
    face.drawImage(gem, -center, -center);
    sprites.set(key, sprite);
    return sprite;
  }

  function drawGem(ctx, tile) {
    const sprite = gemSprite(tile.color, tile.light);
    footprint ??= makeFootprint(size, optics.pixels);
    // 用完整方片的对角线定宽，让错排后的长边相接，截角处保留小缝。
    drawCenteredSprite(ctx, sprite, tile, .996 * size / (2 * unit * halfSide * Math.SQRT2), footprint);
  }

  function previewGem(palette) {
    return makeMaterialSample(tile => gemSprite(tile.color, tile.light), palette);
  }

  window.MosaicGemstoneMaterial = {
    id: "gemstone", label: "宝石", preview: previewGem,
    renderer: { layout: "diagonal", chooseSurface: () => surface, drawTile: drawGem },
  };
})();
