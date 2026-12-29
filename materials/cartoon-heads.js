(() => {
  "use strict";

  const { random } = window.Mosaic.materialTools;
  const atlas = window.MosaicCartoonAtlas;
  const { count } = atlas;
  const arrangements = new WeakMap();
  // 方格扫描时最多已有 2r(r + 1) 个近邻，至少留一款可选。
  const repeatRadius = [4, 3, 2, 1, 0].find(radius => 2 * radius * (radius + 1) < count);

  function arrangeHeads(grid) {
    if (arrangements.has(grid)) return arrangements.get(grid);
    const { cols, rows } = grid;
    const placed = new Uint16Array(cols * rows);
    const blocked = new Uint32Array(count);
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const location = row * cols + col;
        const visit = location + 1;
        const start = Math.max(0, col - repeatRadius);
        const last = Math.min(cols - 1, col + repeatRadius);
        let available = count;
        // 先排完整网格，遮罩只选画哪些格子。检查周围方格里已经放好的头像。
        for (let step = 0; step <= Math.min(row, repeatRadius); step++) {
          const earlierRow = row - step;
          const end = step ? last : col - 1;
          for (let otherCol = start; otherCol <= end; otherCol++) {
            const other = placed[earlierRow * cols + otherCol];
            if (blocked[other] === visit) continue;
            blocked[other] = visit;
            available--;
          }
        }
        let remaining = Math.floor(random(col, row, 812) * available);
        for (let head = 0; head < count; head++) {
          if (blocked[head] === visit) continue;
          if (remaining === 0) {
            placed[location] = head;
            break;
          }
          remaining--;
        }
      }
    }
    arrangements.set(grid, placed);
    return placed;
  }

  window.MosaicCartoonMaterial = window.createMosaicCartoonMaterial({
    id: "cartoon-heads", label: "卡通头像", atlas, scale: 1.12, tileVariants: arrangeHeads,
  });
})();
