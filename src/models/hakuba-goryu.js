// エスカルプラザ。外形は OSM、壁・窓・ガラス屋根・テラスは公式写真を参照。
// u は北寄り、v はゲレンデ側。寸法は写真と外形から見積もったもの。
(window.SKI_MODELS ||= {}).hakuba.push({
  name: 'エスカルプラザ',
  at: [137.83653, 36.66296],
  heading: 350,
  replaces: [235293791],
  levels: { terrace: [[-17, 11], [0, 13], [10, 17]] },
  clear: [
    [[-65, -15], [-9, -29], [27, -18], [55, -6], [68, 45], [45, 46], [24, 34], [12, 22], [-12, 13], [-65, 13]],
    [[-8, 9], [19, 9], [19, 28], [-8, 28]],
  ],
  pois: [{ kind: 'info', name: 'エスカルプラザ', at: [2, 10] }],
  build({ texture, close, face, wall, walls, rect, flat, box, beam, winter, SNOW }) {
    const concrete = '#9e9b91';
    const pale = '#c1bdb1';
    const sill = '#656962';
    const frame = '#4f5b5a';
    const teal = '#326c55';
    const wood = '#825c3e';
    const roof = winter ? SNOW : '#737773';

    const glass = 'goryu-plaza-glass';
    const pane = 1.55;
    const glassSize = [pane * 4, 1.7];
    const tiles = (rect, colors) => {
      colors.forEach((color, i) => {
        rect(i * pane + 0.055, 0.085, pane - 0.11, 1.52, color);
        rect(i * pane + 0.055, 0.57, pane - 0.11, 0.047, frame);
      });
    };
    texture(glass, {
      size: glassSize,
      scale: 48,
      wash: '#343c38',
      draw(ctx, rect) {
        rect(0, 0, ...glassSize, frame);
        tiles(rect, ['#526c77', '#627b83', '#3c5763', '#556f79']);
      },
      glow(ctx, rect) {
        tiles(rect, ['#f5bb72', '#f9d395', '#6a4934', '#dfab67']);
      },
    });

    const sign = 'goryu-plaza-sign';
    texture(sign, {
      size: [10, 0.93],
      scale: 72,
      repeat: false,
      wash: '#3c4138',
      draw(ctx, rect) {
        rect(0, 0, 10, 0.93, teal);
        letter(ctx, '#f1f6ef');
      },
      glow(ctx) {
        letter(ctx, '#abb9a0');
      },
    });
    function letter(ctx, color) {
      ctx.save();
      ctx.scale(1, -1);
      ctx.fillStyle = color;
      ctx.font = 'bold 0.61px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ESCAL PLAZA', 5, -0.465);
      ctx.restore();
    }

    const south = [[-64, -5], [-31, -21], [-12, -22], [-12, 3], [-30, 8], [-44, 4], [-60, 10]];
    // 棟の外側は折れているので、屋根は凸な面に分ける。
    const southRoof = [
      [[-64, -5], [-44, -15], [-44, 4], [-60, 10]],
      [[-44, -15], [-31, -21], [-30, 8], [-44, 4]],
      [[-31, -21], [-12, -22], [-12, 3], [-30, 8]],
    ];
    walls(south, -7, 7.8, { color: concrete });
    for (const section of southRoof) flat(section, 7.8, { color: roof });
    for (const [p, q] of [[south[4], south[5]], [south[5], south[6]], [south[1], south[2]], [south[0], south[1]], [south[3], south[4]]]) {
      // ガラスは壁の外側へわずかに出し、コンクリートの水平帯を間に残す。
      const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const du = (q[1] - p[1]) * 0.13 / length;
      const dv = (p[0] - q[0]) * 0.13 / length;
      for (const z of [2.05, 5.55]) {
        wall([p[0] + du, p[1] + dv], [q[0] + du, q[1] + dv], z, z + 1.7, { paint: glass, ref: z });
      }
    }

    const north = [[17, -20], [47, -5], [65, 35], [61, 44], [35, 37], [22, 27]];
    walls(north, -7, 8.5, { color: concrete });
    flat(north, 8.5, { color: roof });
    wall([60, 44.2], [35, 37.2], 3.4, 6.8, { paint: glass, ref: 3.4 });
    wall([34.9, 37.12], [21.9, 27.12], 3.4, 6.8, { paint: glass, ref: 3.4 });

    const skylight = rect(31, 52, 9, 31).map(([u, v]) => [u, v, 8.75]);
    const peak = [41.5, 20, 16.2];
    walls(rect(31, 52, 9, 31), 8.5, 8.75, { color: sill });
    skylight.forEach((a, i) => {
      const b = skylight[(i + 1) % skylight.length];
      const size = Math.hypot(b[0] - a[0], b[1] - a[1]);
      face([a, b, peak], { paint: glass, out: [0, 0, 1], uv: [[0, 0], [size, 0], [size / 2, 11.5]] });
    });

    // 入口は中央のガラス面と張り出したひさし。南棟との継ぎ目に階段室。
    const entry = [[-12, -22], [17, -20], [20, 8], [-1, 8], [-12, 3]];
    walls(entry, -7, 9.2, { color: pale });
    flat(entry, 9.2, { color: roof });
    box(-15, -6, -9, 3, 7.8, 13.8, concrete, roof);
    box(-16, -5, -10, 4, 13.8, 14.15, sill, roof);
    box(-4, 17, 9, 14.2, -4, 0.68, concrete, pale);
    box(-4, 17, 8.6, 14.4, 3.65, 4.55, sill, roof, { under: true });
    walls(rect(-2, 17, 2, 11), 0.68, 3.65, { paint: glass, ref: 0.68 });
    for (const u of [-3.4, 7, 16.4]) box(u - 0.17, u + 0.17, 13.48, 13.82, 0.68, 3.65, pale);
    face([[1.4, 14.415, 3.7], [12.6, 14.415, 3.7], [12.6, 14.415, 4.52], [1.4, 14.415, 4.52]], {
      paint: sign, out: [0, 1, 0], uv: [[0, 0], [10, 0], [10, 0.93], [0, 0.93]],
    });
    for (const [u, v] of [[22, 22], [29, 30]]) box(u, u + 3.2, v, v + 0.85, 6.6, 8.45, teal);
    close(() => {
      for (let step = 0; step < 4; step++) {
        box(1, 13, 14.2 + step * 0.35, 14.55 + step * 0.35, -1, 0.68 - step * 0.18, sill, pale);
      }
      for (const u of [1.22, 12.78]) {
        beam([u, 14.2, 1.55], [u, 15.75, 0.85], 0.068, frame);
        for (const [v, z] of [[14.4, 0.5], [15.39, 0.06]]) beam([u, v, z], [u, v, z + 0.93], 0.06, frame);
      }
      // ゲレンデを向く木のカウンター。
      box(14.1, 16.8, 12.65, 13.24, 1.68, 1.8, wood);
      for (const u of [14.3, 16.6]) box(u - 0.07, u + 0.07, 12.8, 13.04, 0.68, 1.69, frame);
      for (const p of skylight) beam(p, peak, 0.16, frame);
    });
  },
});
