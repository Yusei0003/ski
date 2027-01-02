// 五竜テレキャビンの両駅。平面は OSM の建物ポリゴン、立面は五竜公式と信州Styleの現地写真。
// どちらの駅も、ワイヤーが建物から出ていく方向を u の正とする。
(() => {
  const CONCRETE = '#aaa69a';
  const TRIM = '#545651';
  const BROWN = '#9a6556';
  const BLUE = '#395e70';
  const GLASS = 'goryu-gondola-glass';

  function windowPaint(texture) {
    texture(GLASS, {
      size: [3.8, 1.85], scale: 48, wash: '#323c42',
      draw(ctx, rect) {
        rect(0, 0, 3.8, 1.85, TRIM);
        for (const x of [0.06, 1.05, 2.02]) rect(x, 0.08, 0.9, 1.69, BLUE);
        rect(3.03, 0.08, 0.71, 1.69, '#4c6a76');
        rect(0, 0.42, 3.8, 0.07, TRIM);
      },
      glow(ctx, rect) {
        rect(0.07, 0.11, 0.88, 1.63, '#d0a165');
        rect(1.06, 0.11, 0.88, 1.63, '#ecc183');
        rect(3.04, 0.11, 0.67, 1.63, '#b98b54');
      },
    });
  }

  (window.SKI_MODELS ||= {}).hakuba.push({
    name: '五竜テレキャビン とおみ駅',
    at: [137.834977, 36.663669],
    heading: 269.72,
    replaces: [700439946],
    levels: { yard: [[1, -6], [3, 0], [0, 5.7]] },
    clear: [[[-55, -37], [2, -34], [10, 7], [-58, 7]]],
    pois: [{ kind: 'info', name: '五竜テレキャビン とおみ駅', at: [-9, -10] }],
    build({ texture, winter, SNOW, rect, walls, wall, flat, box, gable, slope, close, beam }) {
      const roof = winter ? SNOW : '#6e706c';
      windowPaint(texture);
      const office = rect(-53.8, -8.5, -29.7, 4.2);
      walls(office, -6, 7.8, { color: CONCRETE });
      flat(office, 7.8, { color: roof });
      box(-46, -13, -15, -5, 7.8, 9.5, CONCRETE, roof);
      // 駐車場側の階段と、斜め屋根の入口。
      box(-46, -31, -32.7, -29.6, -5, 1.4, CONCRETE);
      gable({ axis: 'v', from: -35.3, to: -25.5, mid: -39, half: 7.6, eave: 3.85, ridge: 5.85, color: TRIM, snow: 0.19 });
      wall([-46.1, -30.05], [-32, -30.05], 0.2, 3.9, { paint: GLASS, ref: 0.2 });
      wall([-44, -29.86], [-11, -29.86], 4.4, 6.25, { paint: GLASS, ref: 4.4 });
      wall([-11, 4.31], [-50, 4.31], 4.4, 6.25, { paint: GLASS, ref: 4.4 });
      // 駅の右手の低い増築と車庫。索道口を空けて、側壁と軒で囲む。
      box(-8.5, 0.4, -28.9, -7.6, -6, 5.9, CONCRETE, roof);
      box(-9, 2.3, -7.6, -4.45, -6, 6.35, '#8e887b', roof);
      box(-9, 2.3, 4.5, 5.05, -6, 6.35, '#8e887b', roof);
      box(-9, 2.7, -7.6, 5.05, 6.35, 7.4, TRIM, roof, { under: true });
      slope([-8.9, -7.6, 7.4], [2.7, -7.6, 7.4], [2.7, -1.2, 8.22], [-8.9, -1.2, 8.22], { color: TRIM, snow: 0.17 });
      slope([2.7, 5.05, 7.4], [-8.9, 5.05, 7.4], [-8.9, -1.2, 8.22], [2.7, -1.2, 8.22], { color: TRIM, snow: 0.17 });
      close(() => {
        for (const u of [-44, -33.5]) beam([u, -35, 0.2], [u, -35, 4.12], 0.18, TRIM);
        for (const z of [0.55, 0.85, 1.15]) {
          box(-30.8, -29 + z * 2.6, -31.7, -29.75, -1, z, '#8d8c83', CONCRETE);
        }
      });
    },
  });

  (window.SKI_MODELS ||= {}).hakuba.push({
    name: '五竜テレキャビン アルプス平駅',
    at: [137.814519, 36.66351],
    heading: 89.51,
    replaces: [383939127, 383939126],
    levels: { yard: [[2.5, 7], [5, 9], [-1, 17]] },
    clear: [[[-38, -10], [8, -10], [10, 54], [-38, 54]]],
    pois: [{ kind: 'info', name: '五竜テレキャビン アルプス平駅', at: [-13, 4] },
      { kind: 'food', name: 'レストラン アルプス360', at: [0, 34] }],
    build({ texture, winter, SNOW, rect, wall, walls, flat, box, gable, gableWall, close, beam }) {
      const roof = winter ? SNOW : '#5d534b';
      windowPaint(texture);
      const main = [[-35, -8.8], [-18.7, -8.9], [-18.8, -4.3], [1.5, -4.3], [1.5, 11.6], [-19.4, 11.8], [-19.5, 17.4], [-35, 17.4]];
      // 搬器の出入り口だけ開け、連続した屋上展望スペースを載せる。
      walls(main, -8, 7.1, { color: CONCRETE, skip: [3] });
      wall([1.5, 4.25], [1.5, 11.6], -8, 7.1, { color: CONCRETE });
      wall([1.5, -4.3], [1.5, 4.25], 6.2, 7.1, { color: TRIM });
      flat(rect(-35, -19.4, -8.8, 17.4), 7.1, { color: roof });
      flat([[-19.4, -4.3], [1.5, -4.3], [1.5, 11.6], [-19.4, 11.8]], 7.1, { color: roof });
      wall([1.65, 4.6], [1.65, 11.25], 2.3, 4.15, { paint: GLASS, ref: 2.3 });
      box(-30.8, -24, 10, 15.9, 7.1, 10.15, CONCRETE, roof);

      const restaurant = [[-13.9, 13.8], [4.8, 13.1], [7.6, 51], [-8.7, 52.7]];
      walls(restaurant, -7, 6.7, { color: BROWN });
      flat(restaurant, 6.7, { color: roof });
      walls(rect(-11.9, 5.4, 22.2, 43.5), 6.7, 8.35, { color: BROWN });
      gable({ axis: 'v', from: 21.8, to: 43.8, mid: -3.25, half: 9.15, eave: 8.35, ridge: 11.9, color: '#594c43', snow: 0.24 });
      for (const [at, facing] of [[22.15, -1], [43.55, 1]]) {
        gableWall({ axis: 'v', at, x0: -11.9, x1: 5.4, bottom: 8.35, apex: 11.67, facing, color: BROWN });
      }
      wall([4.96, 13.6], [7.74, 50.6], 2.85, 6.55, { paint: GLASS, ref: 2.85 });
      wall([7.7, 51.14], [-8.6, 52.85], 2.85, 6.55, { paint: GLASS, ref: 2.85 });
      const balcony = [[5.27, 16.1], [7.65, 48.2], [9.24, 48.06], [6.88, 15.96]];
      walls(balcony, 2.53, 2.86, { color: '#574a43' });
      flat(balcony, 2.86, { color: '#928177' });
      close(() => {
        const rail = '#727671';
        const near = [6.88, 15.96];
        const far = [9.24, 48.06];
        for (const z of [3.25, 3.91]) beam([...near, z], [...far, z], 0.055, rail);
        for (let k = 0; k <= 11; k++) {
          const t = k / 11;
          const [u, v] = near.map((n, j) => n + (far[j] - n) * t);
          beam([u, v, 2.86], [u, v, 3.91], 0.067, rail);
        }
        for (const [u, v0, v1] of [[-34.7, -8.5, 17.1], [1.25, -4, 11.3]]) {
          beam([u, v0, 8.1], [u, v1, 8.1], 0.055, rail);
          beam([u, v0, 7.65], [u, v1, 7.65], 0.04, rail);
          for (let v = v0; v < v1; v += 2.9) beam([u, v, 7.1], [u, v, 8.1], 0.052, rail);
        }
        for (let step = 0; step < 8; step++) {
          box(5.2 + step * 0.34, 5.56 + step * 0.34, 13.6, 17.15, -1, 1.45 - step * 0.17, TRIM, CONCRETE);
        }
      });
    },
  });
})();
