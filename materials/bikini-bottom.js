(() => {
  "use strict";

  const { makeCanvas, materialTools: { random } } = window.Mosaic;
  const atlas = window.MosaicBikiniBottomAtlas;
  const { residentCount: count, guestIdentities } = atlas;
  const arrangements = new WeakMap();
  const photoArrangements = new WeakMap();
  const imageSeeds = new WeakMap();
  // 逐行铺排时，半径 r 内最多已有 2r(r + 1) 格，至少留一个居民可选。
  const repeatRadius = [3, 2, 1, 0].find(radius => 2 * radius * (radius + 1) < count);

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


  function seedForImage(image) {
    if (imageSeeds.has(image)) return imageSeeds.get(image);
    const thumb = makeCanvas(12, 12);
    const ctx = thumb.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, thumb.width, thumb.height);
    const { data } = ctx.getImageData(0, 0, thumb.width, thumb.height);
    let seed = 2166136261;
    for (const value of data) seed = Math.imul(seed ^ value, 16777619);
    imageSeeds.set(image, seed);
    return seed;
  }

  function arrangePieces(grid, image) {
    const residents = arrangeResidents(grid);
    if (!image) return residents;
    const cached = photoArrangements.get(grid);
    if (cached?.image === image) return cached.pieces;

    const seed = seedForImage(image);
    // 主角落在完整的内部单元。先对整张照片选位置，遮罩只决定其中哪些格可见。
    const innerCols = Math.min(grid.cols, Math.floor(grid.width / grid.pitch + 1e-8)) - 2;
    const innerRows = Math.min(grid.rows, Math.floor(grid.height / grid.rowPitch + 1e-8)) - 2;
    const limit = innerCols > 0 && innerRows > 0
      ? Math.min(Math.floor(innerCols * innerRows / 90), Math.floor(random(7, 11, seed) * 4))
      : 0;
    const pieces = limit ? residents.slice() : residents;

    if (limit) {
      const ranked = guestIdentities.map((identities, index) => ({
        identities, index, order: random(index, 34, seed),
      })).sort((a, b) => a.order - b.order);
      const positions = [];
      const used = new Set();

      // 换姿势仍使用同一角色的名额。合照中的每位角色也单独计数。
      for (const guest of ranked) {
        if (positions.length === limit) break;
        if (guest.identities.some(identity => used.has(identity))) continue;
        for (let attempt = 0; attempt < 12; attempt++) {
          const col = 1 + Math.floor(random(guest.index, attempt, seed ^ 409) * innerCols);
          const row = 1 + Math.floor(random(guest.index, attempt, seed ^ 923) * innerRows);
          if (positions.some(pos => Math.max(Math.abs(pos.col - col), Math.abs(pos.row - row)) < 4)) continue;
          pieces[row * grid.cols + col] = count + guest.index;
          positions.push({ col, row });
          for (const identity of guest.identities) used.add(identity);
          break;
        }
      }
    }

    photoArrangements.set(grid, { image, pieces });
    return pieces;
  }

  const sample = arrangeResidents({ cols: 6, rows: 3 });
  window.MosaicBikiniBottomMaterial = window.createMosaicCartoonMaterial({
    id: "bikini-bottom", label: "比奇堡居民", atlas, scale: 1.20,
    flatFrom: count, tileVariants: arrangePieces, sampleIndex: index => sample[index],
  });
})();
