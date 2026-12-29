(() => {
  "use strict";

  const { random } = window.Mosaic.materialTools;
  const atlas = window.MosaicBikiniBottomAtlas;
  const { count } = atlas;
  const arrangements = new WeakMap();
  // 方格逐行扫描时半径一格最多有四个已占格，半径两格最多十二个。
  const repeatRadius = count > 12 ? 2 : count > 4 ? 1 : 0;

  function arrangeResidents(grid) {
    if (arrangements.has(grid)) return arrangements.get(grid);
    const { cols, rows } = grid;
    const placed = new Uint16Array(cols * rows);
    const weights = new Float32Array(count);
    const lastSeen = new Uint32Array(count);

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const index = row * cols + col;
        const left = col > 0 ? placed[index - 1] : -1;
        const above = row > 0 ? placed[index - cols] : -1;
        const leftTwo = col > 1 ? placed[index - 2] : -1;
        const aboveTwo = row > 1 ? placed[index - 2 * cols] : -1;
        const diagonal = row > 0 && col > 0 ? placed[index - cols - 1] : -1;

        const visit = index + 1;
        for (let dy = 0; dy <= Math.min(row, repeatRadius); dy++) {
          const end = Math.min(cols - 1, dy ? col + repeatRadius : col - 1);
          for (let x = Math.max(0, col - repeatRadius); x <= end; x++) {
            lastSeen[placed[(row - dy) * cols + x]] = visit;
          }
        }

        // 款数少时用概率降低连着重复的机会，款数足够时排除临近相同角色。
        let total = 0;
        for (let figure = 0; figure < count; figure++) {
          const penalty = .9 * (Number(figure === left) + Number(figure === above)) +
            .44 * (Number(figure === leftTwo) + Number(figure === aboveTwo)) + .35 * Number(figure === diagonal);
          weights[figure] = lastSeen[figure] === visit ? 0 : 1 / (1 + penalty);
          total += weights[figure];
        }
        let pick = random(col, row, 935) * total;
        let figure = 0;
        while (figure < count - 1 && pick >= weights[figure]) {
          pick -= weights[figure++];
        }
        placed[index] = figure;
      }
    }
    arrangements.set(grid, placed);
    return placed;
  }

  const sample = arrangeResidents({ cols: 6, rows: 3 });
  window.MosaicBikiniBottomMaterial = window.createMosaicCartoonMaterial({
    id: "bikini-bottom", label: "比奇堡居民", atlas, scale: 1.20,
    tileVariants: arrangeResidents, sampleIndex: index => sample[index],
  });
})();
