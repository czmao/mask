(() => {
  "use strict";

  const { random } = window.Mosaic.materialTools;
  const atlas = window.MosaicBikiniBottomAtlas;
  const { residentCount, count } = atlas;
  // 抱咖啡和抱包裹的红鱼，以及通勤和伸展的蓝鱼，各算同一个居民。
  const identities = Array.from({ length: count }, (_, index) => index);
  identities[12] = 2;
  identities[13] = 4;
  const arrangements = new WeakMap();
  const samplePieces = [0, 8, 4, 23, 11, 5, 20, 1, 19, 12, 16, 7, 3, 22, 6, 15, 9, 17];

  function arrangeResidents(grid) {
    if (arrangements.has(grid)) return arrangements.get(grid);
    const { cols, rows } = grid;
    const placed = new Uint16Array(cols * rows);
    const lastSeen = new Uint32Array(count);

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const location = row * cols + col;
        const visit = location + 1;
        let besideProp = false;
        for (let dy = 0; dy <= Math.min(2, row); dy++) {
          const end = Math.min(cols - 1, dy ? col + 2 : col - 1);
          for (let x = Math.max(0, col - 2); x <= end; x++) {
            const previous = placed[(row - dy) * cols + x];
            lastSeen[identities[previous]] = visit;
            if (dy <= 1 && Math.abs(x - col) <= 1 && previous >= residentCount) besideProp = true;
          }
        }

        // 摆件低频出现，也不在上下左右和对角聚成团。居民的不同动作共用同一个身份。
        const available = [];
        if (!besideProp && random(col, row, 934) < .20) {
          for (let i = residentCount; i < count; i++) {
            if (lastSeen[identities[i]] !== visit) available.push(i);
          }
        }
        if (available.length === 0) {
          for (let i = 0; i < residentCount; i++) {
            if (lastSeen[identities[i]] !== visit) available.push(i);
          }
        }
        placed[location] = available[Math.floor(random(col, row, 935) * available.length)];
      }
    }
    arrangements.set(grid, placed);
    return placed;
  }

  window.MosaicBikiniBottomMaterial = window.createMosaicCartoonMaterial({
    id: "bikini-bottom", label: "比奇堡居民", atlas, scale: 1.08,
    tileVariants: arrangeResidents, sampleIndex: index => samplePieces[index],
  });
})();
