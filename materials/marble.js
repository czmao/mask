(() => {
  "use strict";

  const { makeCanvas, luminance, materialTools } = window.Mosaic;
  const { clamp, lerp, mix, ease, random, spriteTone, makeMaterialSample, drawMaterialSprite,
    LIGHT_SCENE_LEVELS, LIGHT_ANGLE_STEP, DEFAULT_LIGHT_ANGLE } = materialTools;
  const size = 64;
  const center = size / 2;
  const radius = 25.6;
  const glassIndex = 1.51;
  const orientationCount = 18;
  const neutralGround = { base: [220, 216, 209], dx: 0, dy: 0 };
  const clearGlass = { opacityBoost: .72 };
  const glassSprites = new Map();
  const shadowSprites = new Map();
  const silhouettes = new Map();
  const lightingMaps = new Map();
  const transmissionProfiles = new Map();

  function sphereRays() {
    const rays = [];
    const eta = 1 / glassIndex;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = (x + .5 - center) / radius;
        const v = (y + .5 - center) / radius;
        const r = Math.hypot(u, v);
        const coverage = clamp((1 - r) * radius + .5);
        if (!coverage) continue;
        const z = Math.sqrt(Math.max(.004, 1 - r * r));

        // 沿视线经过空气到玻璃、玻璃到空气两次折射，再求底面上的透射取样点。
        const bend = eta * z - Math.sqrt(1 - eta ** 2 * (1 - z ** 2));
        const dx = bend * u;
        const dy = bend * v;
        const dz = -eta + bend * z;
        const distance = -2 * (u * dx + v * dy + z * dz);
        const bx = u + dx * distance;
        const by = v + dy * distance;
        const bz = z + dz * distance;
        const cosine = bx * dx + by * dy + bz * dz;
        const exitBend = glassIndex * cosine - Math.sqrt(Math.max(0, 1 - glassIndex ** 2 * (1 - cosine ** 2)));
        const exitX = glassIndex * dx - exitBend * bx;
        const exitY = glassIndex * dy - exitBend * by;
        const exitZ = glassIndex * dz - exitBend * bz;
        const toGround = exitZ < -.06 ? Math.max(0, -1.05 - bz) / -exitZ : 0;
        rays.push({
          index: (y * size + x) * 4, u, v, z, dx, dy, dz, distance, coverage,
          exitX, exitY, exitZ,
          groundX: clamp(bx + exitX * toGround, -1.55, 1.55),
          groundY: clamp(by + exitY * toGround, -1.55, 1.55),
          fresnel: .041 + .959 * (1 - z) ** 5,
        });
      }
    }
    return rays;
  }

  const rays = sphereRays();

  function vaneMesh(orientation) {
    const yaw = 2 * Math.PI * random(orientation, 0, 618);
    const spin = 2 * Math.PI * random(orientation, 0, 619);
    const pitch = Math.acos(lerp(.12, .98, random(orientation, 0, 620)));
    const cosPitch = Math.cos(pitch);
    const sinPitch = Math.sin(pitch);
    const cosYaw = Math.cos(yaw);
    const sinYaw = Math.sin(yaw);
    const triangles = [];

    function point(vane, t, edge) {
      // 三片同色玻璃围着同一根轴，各差 120°。靠两端收窄，叶尖随轴轻微扭转。
      const sweep = Math.PI * 2 / 3 * vane + spin + .62 * t + .31 * edge ** 2;
      const reach = .56 * Math.cos(t * Math.PI / 2) ** .85 * edge;
      const x = reach * Math.cos(sweep) + .05 * Math.sin(Math.PI * t);
      const y = reach * Math.sin(sweep);
      const z = .78 * t + .045 * edge * Math.sin(Math.PI * t);
      const yp = y * cosPitch - z * sinPitch;
      return [x * cosYaw - yp * sinYaw, x * sinYaw + yp * cosYaw, y * sinPitch + z * cosPitch];
    }

    function vertex(vane, t, edge) {
      const p = point(vane, t, edge);
      const u = point(vane, clamp(t + .003, -1, 1), edge);
      const v = point(vane, t, clamp(edge + .003));
      const a = point(vane, clamp(t - .003, -1, 1), edge);
      const b = point(vane, t, clamp(edge - .003));
      const ux = u[0] - a[0], uy = u[1] - a[1], uz = u[2] - a[2];
      const vx = v[0] - b[0], vy = v[1] - b[1], vz = v[2] - b[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const magnitude = Math.hypot(nx, ny, nz) || 1;
      return { p, n: [nx / magnitude, ny / magnitude, nz / magnitude], edge };
    }

    function addTriangle({ p: a, n: na, edge: ea }, { p: b, n: nb, edge: eb }, { p: c, n: nc, edge: ec }) {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      triangles.push({ x: a[0], y: a[1], z: a[2], ux, uy, uz, vx, vy, vz, na, nb, nc, ea, eb, ec });
    }

    for (let vane = 0; vane < 3; vane++) {
      for (let strip = 0; strip < 10; strip++) {
        const start = strip / 5 - 1;
        const end = (strip + 1) / 5 - 1;
        for (let bend = 0; bend < 2; bend++) {
          const a = vertex(vane, start, bend / 2);
          const b = vertex(vane, end, bend / 2);
          const c = vertex(vane, end, (bend + 1) / 2);
          const d = vertex(vane, start, (bend + 1) / 2);
          addTriangle(a, b, c);
          addTriangle(a, c, d);
        }
      }
    }
    return triangles;
  }

  function intersect(ray, mesh) {
    const { u, v, z, dx, dy, dz, distance } = ray;
    let first = null;
    let nearest = distance;
    let weightA = 0, weightB = 0;
    for (const tri of mesh) {
      const px = dy * tri.vz - dz * tri.vy;
      const py = dz * tri.vx - dx * tri.vz;
      const pz = dx * tri.vy - dy * tri.vx;
      const det = tri.ux * px + tri.uy * py + tri.uz * pz;
      if (Math.abs(det) < 1e-7) continue;
      const tx = u - tri.x, ty = v - tri.y, tz = z - tri.z;
      const a = (tx * px + ty * py + tz * pz) / det;
      if (a < 0 || a > 1) continue;
      const qx = ty * tri.uz - tz * tri.uy;
      const qy = tz * tri.ux - tx * tri.uz;
      const qz = tx * tri.uy - ty * tri.ux;
      const b = (dx * qx + dy * qy + dz * qz) / det;
      if (b < 0 || a + b > 1) continue;
      const hit = (tri.vx * qx + tri.vy * qy + tri.vz * qz) / det;
      if (hit > 0 && hit < nearest) {
        first = tri;
        nearest = hit;
        weightA = a;
        weightB = b;
      }
    }
    if (!first) return null;
    // 插值的是曲面的法线，三角片之间的接缝不会变成珠芯上的折痕。
    const { na, nb, nc, ea, eb, ec } = first;
    const normal = na.map((value, axis) => value * (1 - weightA - weightB) + nb[axis] * weightA + nc[axis] * weightB);
    const magnitude = Math.hypot(...normal) || 1;
    const [nx, ny, nz] = normal.map(value => value / magnitude);
    const edge = ea * (1 - weightA - weightB) + eb * weightA + ec * weightB;
    return { nx, ny, nz, edge, facing: Math.abs(nx * dx + ny * dy + nz * dz) };
  }

  function silhouette(orientation) {
    if (!silhouettes.has(orientation)) {
      const mesh = vaneMesh(orientation);
      silhouettes.set(orientation, rays.map(ray => intersect(ray, mesh)));
    }
    return silhouettes.get(orientation);
  }

  function illuminationMap(direction) {
    if (!lightingMaps.has(direction)) {
      const angle = DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP;
      const hx = Math.cos(angle), hy = Math.sin(angle);
      const values = rays.map(({ u, v, z, exitX, exitY, exitZ }) => {
        const along = u * hx + v * hy;
        const across = v * hx - u * hy;
        const outAlong = exitX * hx + exitY * hy;
        const outAcross = exitY * hx - exitX * hy;
        // 取从球后射出的方向，判断这条光路是否接到受光底面。亮区由球边和珠芯切开。
        const exitAlong = outAlong + .10 * outAcross;
        const exitWindow = ease((.80 - Math.abs(outAcross + .045)) / .22) * ease((-exitZ - .08) / .30);
        const reachesLight = ease((exitAlong - .18) / .29) * exitWindow;
        return {
          // 球面反到光源的窄面高光，和透过球体的大片亮区分别计算。
          reflection: (1 - ease((Math.abs(2 * z * along - .77) - .035) / .18)) *
            (1 - ease((Math.abs(2 * z * across) - .04) / .155)) * ease((2 * z ** 2 - 1) / .50),
          side: along,
          exitAlong,
          exitWindow,
          reachesLight,
        };
      });
      lightingMaps.set(direction, { hx, hy, values });
    }
    return lightingMaps.get(direction);
  }

  function transmissionProfile(orientation, direction, vanes, lighting) {
    const key = orientation * 16 + direction;
    if (!transmissionProfiles.has(key)) {
      let clear = 0;
      let total = 0;
      let clearEdge = 0;
      let totalEdge = 0;
      for (let i = 0; i < lighting.length; i++) {
        const { reachesLight, exitAlong, exitWindow } = lighting[i];
        const weight = reachesLight ** 2;
        const edgeWeight = (ease((exitAlong + .12) / .29) * exitWindow - reachesLight) ** 2;
        const vane = vanes[i];
        clear += weight * (vane ? .34 + .21 * (1 - vane.facing) : 1);
        total += weight;
        if (!vane) clearEdge += edgeWeight;
        totalEdge += edgeWeight;
      }
      const opening = clear / total;
      // 邻近亮区也有连续清玻璃时，强光才往珠心扩展。珠芯覆盖多的角度仍保持窄亮边。
      const spread = ease((clearEdge / totalEdge - .23) / .47) * ease((opening - .52) / .32);
      transmissionProfiles.set(key, { opening, spread });
    }
    return transmissionProfiles.get(key);
  }

  function availableLight(light, base) {
    // 场景光级描述相对明暗，底色亮度补足阴影里的环境光。接近黑场时才把它压下去。
    const brightness = luminance(base);
    return Math.max(light * ease((brightness - 8) / 46), .50 * ease((brightness - 12) / 86));
  }

  function marbleSprite(color, orientation, { level, bearing }, underpaint = neutralGround) {
    const pigment = spriteTone(color);
    const base = underpaint.base.map(channel => clamp(Math.round(channel / 10) * 10, 0, 255));
    const gradientX = Math.round(underpaint.dx / 10) * 10;
    const gradientY = Math.round(underpaint.dy / 10) * 10;
    const direction = (bearing + 16) % 16;
    const key = [pigment.join(","), base.join(","), gradientX, gradientY, orientation, level, direction].join("/");
    if (glassSprites.has(key)) return glassSprites.get(key);
    if (glassSprites.size >= 1200) glassSprites.delete(glassSprites.keys().next().value);

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const pixels = ctx.createImageData(size, size);
    const vanes = silhouette(orientation);
    const { hx, hy, values } = illuminationMap(direction);
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const available = availableLight(light, base);
    const beam = ease((light - .25) / .75);
    const glint = .10 + .28 * available + .62 * beam;
    const { opening, spread } = transmissionProfile(orientation, direction, vanes, values);
    const exposure = beam ** 1.45 * (.88 + .42 * opening);
    const expansion = .39 * beam ** 2 * spread;
    const pigmentDensity = ease((Math.max(...pigment) - Math.min(...pigment) - 13) / 64);
    const brightCore = pigment.map(value => lerp(value, 255, .08 + .12 * beam * (1 - .84 * pigmentDensity)));

    for (let i = 0; i < rays.length; i++) {
      const { index, z, fresnel, groundX, groundY, coverage } = rays[i];
      const { reflection, side, reachesLight, exitAlong, exitWindow } = values[i];
      const vane = vanes[i];
      const edge = (1 - z) ** 1.6;
      const transmission = vane ? reachesLight : ease((exitAlong - .18 + expansion) / .29) * exitWindow;
      const unlit = (1 - transmission) * (1 - .75 * reflection);
      const filtered = .67 + .28 * light - .34 * edge + side * .056 - .13 * beam * unlit;
      const refracted = .70 * (groundX * gradientX + groundY * gradientY);
      const surface = reflection * glint;
      const backlight = transmission * (.47 * available + .33 * beam);
      const vaneLight = vane ? Math.abs(vane.nx * hx * .76 + vane.ny * hy * .76 + vane.nz * .65) : 0;
      // 共轴连接处的遮挡落在珠芯内部，沿叶片展开渐淡，清玻璃不一起变暗。
      const seam = vane ? 1 - ease(vane.edge / .43) : 0;
      const vaneShade = 1 - seam * (.39 + .24 * beam);
      // 已经取到的颜色保留在三片珠芯里，清玻璃的透光和亮度单独计算。
      const vaneStrength = vane ? clamp(.59 - .22 * vane.facing + .16 * vaneLight + .18 * seam + .37 * pigmentDensity) * (1 - fresnel * .35) : 0;
      const environment = fresnel * (.43 + .27 * light);
      const edgeGlint = ease((.52 - z) / .50) * ease((side + .23) / .85) * (.12 + .36 * beam);
      // 珠芯和出射亮区的重叠由当前朝向决定。强光穿过清玻璃时，一片透光会到达显示白点。
      const passage = vane ? .54 + .24 * (1 - vane.facing) - .16 * seam : 1;
      const transmittedWhite = ease((transmission * exposure * passage * (1 - fresnel * .62) - .43) / .55);

      for (let channel = 0; channel < 3; channel++) {
        const ground = clamp(base[channel] + refracted, 0, 255) * filtered;
        const ribbon = brightCore[channel] * (.57 + .20 * light + .32 * vaneLight) * vaneShade;
        const transmitted = lerp(ground, ribbon, vaneStrength);
        const glow = lerp(pigment[channel], 255, vane ? .79 - .35 * pigmentDensity : .79);
        const lit = lerp(transmitted, glow, backlight * (vane ? .75 - .24 * seam - .26 * pigmentDensity : 1));
        const ambient = lerp(lit, base[channel] * (.48 + .06 * light) + 42 + 13 * channel, environment);
        const reflected = lerp(ambient, 253 - channel, Math.max(surface * .96, edgeGlint));
        pixels.data[index + channel] = lerp(reflected, 255, transmittedWhite);
      }
      pixels.data[index + 3] = 255 * coverage;
    }
    ctx.putImageData(pixels, 0, 0);
    glassSprites.set(key, canvas);
    return canvas;
  }

  function shadowSprite(color, { level, bearing }, underpaint = neutralGround) {
    const direction = (bearing + 16) % 16;
    const light = level / (LIGHT_SCENE_LEVELS - 1);
    const available = Math.round(availableLight(light, underpaint.base) * 16) / 16;
    const tint = color.map(channel => clamp(Math.round(channel / 32) * 32, 0, 255));
    const key = [tint.join(","), direction, level, available].join("/");
    if (shadowSprites.has(key)) return shadowSprites.get(key);
    if (shadowSprites.size >= 320) shadowSprites.delete(shadowSprites.keys().next().value);

    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext("2d");
    const beam = ease((light - .25) / .75);
    ctx.translate(center, center);
    ctx.rotate(DEFAULT_LIGHT_ANGLE + direction * LIGHT_ANGLE_STEP + Math.PI);
    const shade = mix(tint, [27, 30, 38], .87).map(Math.round).join(",");
    function pool(x, stretchX, stretchY, spread, color, alpha) {
      ctx.save();
      ctx.translate(x, 0);
      ctx.scale(stretchX, stretchY);
      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, spread);
      gradient.addColorStop(0, `rgba(${color}, ${alpha})`);
      gradient.addColorStop(.56, `rgba(${color}, ${alpha * .75})`);
      gradient.addColorStop(1, `rgba(${color}, 0)`);
      ctx.fillStyle = gradient;
      ctx.fillRect(-spread, -spread, spread * 2, spread * 2);
      ctx.restore();
    }

    // 接触阴影先铺。只要还有环境光，落在影子里的透光也保留一层柔亮。
    pool(6, 1.15, .83, 20, shade, .26 + .17 * beam);
    pool(12 + beam * 4, 1.18, .69, 15, shade, .24 + .31 * beam);
    const spill = .16 * available + .41 * beam;
    if (spill > 0) {
      const glow = mix(tint, [255, 249, 224], .73).map(Math.round).join(",");
      pool(24, 1.1, .48, 8, glow, spill);
    }
    shadowSprites.set(key, canvas);
    return canvas;
  }

  function drawSprite(ctx, sprite, { col, row, width, height, variation }, scale, footprint = sprite) {
    const x = (col + .5 + (random(col, row, 622) - .5) * (.047 + variation * .066)) * width;
    const y = (row + .5 + (random(col, row, 623) - .5) * (.047 + variation * .066)) * height;
    drawMaterialSprite(ctx, sprite, x - width * scale / 2, y - height * scale / 2,
      width * scale, height * scale, footprint);
  }

  function drawMarble(ctx, tile) {
    // 随机数来自固定的网格坐标。滑块重绘、撤销和 PNG 导出都保持这一颗的朝向。
    const orientation = Math.floor(random(tile.col, tile.row, 621) * orientationCount);
    drawSprite(ctx, marbleSprite(tile.color, orientation, tile.light, tile.underpaint), tile, 1.17);
  }

  function drawShadow(ctx, tile) {
    drawSprite(ctx, shadowSprite(tile.color, tile.light, tile.underpaint), tile, 1.36, null);
  }

  function previewMarbles(palette) {
    return makeMaterialSample(tile => {
      const canvas = makeCanvas(size, size);
      const ctx = canvas.getContext("2d");
      const backdrop = palette?.[0]?.color ?? neutralGround.base;
      const base = mix(backdrop, neutralGround.base, luminance(backdrop) < 150 ? .52 : .29);
      const underpaint = { base, dx: 0, dy: 0 };
      ctx.drawImage(shadowSprite(tile.color, tile.light, underpaint), 0, 0);
      ctx.drawImage(marbleSprite(tile.color, tile.index % orientationCount, tile.light, underpaint), 0, 0);
      return canvas;
    }, palette);
  }

  window.MosaicMarbleMaterial = {
    id: "marble", label: "弹珠", preview: previewMarbles,
    renderer: { usesUnderpaint: true, chooseSurface: () => clearGlass, drawShadow, drawTile: drawMarble },
  };
})();
