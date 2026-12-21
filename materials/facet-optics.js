(() => {
  "use strict";

  const view = [0, 0, -1];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const subtract = (a, b) => a.map((value, i) => value - b[i]);
  const advance = (a, b, distance) =>
    [a[0] + b[0] * distance, a[1] + b[1] * distance, a[2] + b[2] * distance];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function plane(a, b, c) {
    const normal = cross(subtract(b, a), subtract(c, a));
    const sign = dot(normal, [a[0], a[1], a[2] + .24]) >= 0 ? 1 : -1;
    const scale = sign / Math.hypot(...normal);
    const unit = normal.map(value => value * scale);
    return { normal: unit, offset: dot(unit, a), anchor: a.map((value, i) => (value + b[i] + c[i]) / 3) };
  }

  function refract(ray, normal, eta) {
    const cosine = -dot(ray, normal);
    const discriminant = 1 - eta ** 2 * (1 - cosine ** 2);
    if (discriminant < 0) return null;
    const bend = eta * cosine - Math.sqrt(discriminant);
    return [eta * ray[0] + bend * normal[0], eta * ray[1] + bend * normal[1], eta * ray[2] + bend * normal[2]];
  }

  function fresnel(inCosine, outCosine, eta) {
    const s = (eta * inCosine - outCosine) / (eta * inCosine + outCosine);
    const p = (inCosine - eta * outCosine) / (inCosine + eta * outCosine);
    return (s * s + p * p) / 2;
  }

  function nextFace(point, ray, faces) {
    let nearest = Infinity;
    let normal = null;
    for (const face of faces) {
      const incidence = dot(ray, face.normal);
      if (incidence <= 1e-7) continue;
      const distance = (face.offset - dot(point, face.normal)) / incidence;
      if (distance > 1e-6 && distance < nearest) {
        nearest = distance;
        normal = face.normal;
      }
    }
    return { distance: nearest, normal };
  }

  function principalExit(point, entry, index, faces) {
    let ray = refract(view, entry, 1 / index);
    const surfaceWeight = fresnel(entry[2], -dot(ray, entry), 1 / index);
    let weight = 1 - surfaceWeight;
    let primary = null;
    let travel = 0;
    // 逆向追踪折射和全反射。保留最强的出射路径，避免弱反光淹没主要刻面的轮廓。
    for (let bounce = 0; bounce < 5 && weight > .028; bounce++) {
      const { normal, distance } = nextFace(point, ray, faces);
      if (!normal) break;
      point = advance(point, ray, distance);
      travel += distance;
      const cosine = dot(ray, normal);
      const passed = refract(ray, [-normal[0], -normal[1], -normal[2]], index);
      if (passed) {
        const returned = fresnel(cosine, dot(passed, normal), index);
        const exits = weight * (1 - returned);
        if (!primary || exits > primary.weight) primary = { ray: passed, weight: exits, travel };
        weight *= returned;
      }
      ray = advance(ray, normal, -2 * cosine);
    }
    return primary;
  }

  window.MosaicFacetOptics = {
    plane, principalExit, surfaceRay: normal => advance(view, normal, 2 * normal[2]),
  };
})();
