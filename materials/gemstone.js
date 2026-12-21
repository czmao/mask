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
  const refractiveIndex = 1.67;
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

    // 大桌面、两圈平行的长刻面和截角来自祖母绿式阶梯切工。底部也保留阶梯面以形成体色深浅。
    const top = ring(1, 0);
    const shoulder = ring(.85, .12);
    const table = ring(.66, .19);
    const girdle = ring(1, -.035);
    const pavilion = ring(.74, -.275);
    const inner = ring(.42, -.479);
    const culet = ring(.075, -.598);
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
      return (1 - ease((Math.abs(along - .69) - .13) / .22))
        * (1 - ease((Math.abs(across) - .28) / .37)) * ease((z - .09) / .52);
    });
    const map = new Float32Array(optics.pixels.length * 2);
    for (const [i, { x, y, exit }] of optics.pixels.entries()) {
      const [rx, ry, rz] = exit?.ray ?? [0, 0, -1];
      const along = rx * hx + ry * hy;
      const across = ry * hx - rx * hy;
      const floorX = x * hx + y * hy + along * .34;
      const floorY = y * hx - x * hy + across * .34;
      const floorLight = .33 + .21 * floorX;
      const window = (1 - ease((Math.abs(along - .48) - .20) / .30))
        * (1 - ease((Math.abs(across) - .37) / .61)) * ease((rz + .13) / .85);
      const softFill = .27 * ease((-along + .23) / 1.1) * ease((rz + .12) / .64);
      // 穿过台面向下的光路会接到底面漫反射，让大桌面也有同色的透亮过渡。
      const throughFill = .29 * (1 - ease((Math.abs(floorX + .28) - .08) / .62))
        * (1 - ease((Math.abs(floorY) - .22) / .69)) * ease((-rz - .10) / .83);
      map[i * 2] = lerp(floorLight, .26 + softFill, ease((rz + .2) / .48)) * (.65 + .35 * (exit?.weight ?? .4));
      map[i * 2 + 1] = (window + throughFill) * (.60 + .40 * (exit?.weight ?? .4));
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
    const beam = ease((scene - .24) / .76);
    const shade = 1 - ease((scene - .14) / .62);
    const peak = Math.max(1, ...pigment);
    const chroma = ease((peak - Math.min(...pigment) - 8) / 106);
    const pale = ease((luminance(pigment) - 121) / 116);
    const clearTint = pigment.map(channel => 252 * ((channel + 9) / (peak + 9)) ** .75);
    const shortColor = mix(pigment, clearTint, .55);
    const deepColor = mix(pigment, [10, 13, 20], .56 - .20 * chroma + (.09 + .14 * (1 - pale)) * shade);
    const reflectionTint = mix(clearTint, glintColor, .87);
    const gem = makeCanvas(size, size);
    const ctx = gem.getContext("2d");
    const pixels = ctx.createImageData(size, size);

    for (const [i, { offset, coverage, facet, exit }] of optics.pixels.entries()) {
      const depth = clamp(((exit?.travel ?? 2.65) - .45) / 2.30);
      const transmitted = map[i * 2 + 1] * (.19 + .79 * beam);
      const ambient = map[i * 2];
      const fill = .19 + .45 * ambient + .06 * scene;
      // 弱光优先压暗出光少、路径长的区域。整颗统一降亮度会抹掉暗处的切面。
      const facetLight = ease((ambient - .13) / .25);
      const relief = shade * (lerp(-.25, .19, facetLight) - .16 * depth);
      const clarity = clamp(fill + transmitted * (.89 - .21 * depth) - (.09 + .16 * chroma) * depth + relief);
      const glint = reflection[facet] * (.09 + .72 * beam + .09 * shade);

      // 光在彩色晶体里路径越长，体色越浓。只有表面那一小块反光会接近中性色。
      for (let ch = 0; ch < 3; ch++) {
        const body = lerp(deepColor[ch], shortColor[ch], clarity);
        const glow = lerp(body, clearTint[ch], transmitted * (.66 + .17 * pale));
        pixels.data[offset + ch] = lerp(glow, reflectionTint[ch], glint);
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
