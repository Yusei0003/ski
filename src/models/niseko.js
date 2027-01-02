// HANAZONO EDGE。平面は OpenStreetMap way 1109634242。
// 高さ・屋根の断面・アプローチは設計者の図面と外観写真を参照。
// https://www.gooood.cn/en/niseko-hanazono-resort-new-restaurant-nikken-sekkei-ltd.htm
(window.SKI_MODELS ||= {}).niseko = [
  {
    name: 'HANAZONO EDGE',
    at: [140.69965, 42.89173],
    heading: 235,
    replaces: [1109634242],
    levels: { base: [[12, -13], [9, 0], [8, 12]] },
    clear: [[[18.6, -19.4], [6.8, 22.1], [-8.4, 20.5], [-22.4, 14.6], [-12.5, -18.5]]],
    pois: [{ kind: 'food', name: 'HANAZONO EDGE', at: [7, 1] }],
    build({ texture, walls, wall, flat, face, beam, close, mix, winter, SNOW }) {
      const roof = this.clear[0];
      const glass = roof.map(([u, v]) => [u * 0.75, v * 0.84]);
      const frame = '#26353c';
      const plinth = '#4a5153';
      const glassPaint = 'hanazono-edge-glass';
      const timber = 'hanazono-edge-timber';
      const entry = 1.3;
      const snow = winter ? 0.24 : 0;

      texture(glassPaint, {
        size: [6, 11],
        scale: 32,
        draw(ctx, rect, random) {
          const sky = ctx.createLinearGradient(0, 0, 0, 10);
          sky.addColorStop(0, '#4d5c58');
          sky.addColorStop(0.45, '#728487');
          sky.addColorStop(1, '#456474');
          ctx.fillStyle = sky;
          ctx.fillRect(0, 0, 6, 11);
          rect(0, 1.18, 6, 0.32, '#a5a9a1');
          rect(0, 4.22, 6, 0.67, '#8a8680');
          rect(0, 6.64, 6, 0.24, '#96a8ac');
          for (const x of [0, 2, 4]) {
            rect(x, 0, 0.13, 11, frame);
            rect(x + 0.14, 1.6 + random() * 1.8, 1.68, 0.28, '#78898a');
          }
          for (const y of [0, 2.05, 3.96, 5.92, 7.75, 9.53]) rect(0, y, 6, 0.10, frame);
        },
        glow(_ctx, rect) {
          for (const x of [0.18, 2.18, 4.18]) {
            rect(x, 0.25, 1.69, 1.3, '#a57246');
            rect(x, 4.22, 1.69, 0.65, '#c1935e');
            rect(x, 6.4, 1.69, 0.12, '#ffd397');
          }
        },
      });
      texture(timber, {
        size: [3, 1.02],
        scale: 32,
        draw(_ctx, rect, random) {
          const boards = ['#b7a58e', '#c6b49c', '#bda88e', '#cbb89f'];
          rect(0, 0, 3, 1.02, '#958474');
          for (let i = 0; i < 24; i++) rect(i / 8, 0, 0.118, 1.02, boards[Math.floor(random() * boards.length)]);
          rect(0, 0.88, 3, 0.14, '#46525a');
        },
        glow(_ctx, rect) {
          rect(0, 0.84, 3, 0.05, '#ffc47f'); // 軒の上端に沿う間接照明
        },
      });

      // 屋根は中央で上下二枚に分かれる。反りを二つの折面で表し、近くからも輪郭が残るようにする。
      function clip(loop, x, keepHigh) {
        const inside = p => keepHigh ? p[0] >= x : p[0] <= x;
        const clipped = [];
        loop.forEach((p, i) => {
          const q = loop[(i + 1) % loop.length];
          if (inside(p)) clipped.push(p);
          if (inside(p) !== inside(q)) clipped.push(mix(p, q, (x - p[0]) / (q[0] - p[0])));
        });
        return clipped;
      }
      const sections = [
        { from: -23, to: -12, low: 7.55, high: 6.38 },
        { from: -12, to: 0, low: 6.38, high: 6.22 },
        { from: 0, to: 9, low: 8.50, high: 9.44 },
        { from: 9, to: 19, low: 9.44, high: 11.73 },
      ];
      const onLine = (p, q, x) => Math.abs(p[0] - x) < 1e-8 && Math.abs(q[0] - x) < 1e-8;
      walls(glass, -2.1, entry, { color: plinth });
      for (const [i, { from, to, low, high }] of sections.entries()) {
        const loop = clip(clip(roof, from, true), to, false);
        const curtain = clip(clip(glass, from, true), to, false);
        const z = ([u, v]) => low + ((u - from) / (to - from)) * (high - low) - 0.021 * v;
        const panel = (offset, color, out) => {
          face(loop.map(p => [...p, z(p) + offset]), { color, out });
        };
        panel(1.02 + snow, winter ? SNOW : '#5c6569', [0, 0, 1]);
        panel(0, '#aa9478', [0, 0, -1]);

        let uvs = 0;
        loop.forEach((p, j) => {
          const q = loop[(j + 1) % loop.length];
          const split = onLine(p, q, 0);
          const seam = onLine(p, q, -12) || onLine(p, q, 9);
          if (seam) return;
          const zp = z(p), zq = z(q);
          const nextUv = uvs + Math.hypot(q[0] - p[0], q[1] - p[1]);
          if (!split || i === 2) {
            face([[...p, zp], [...q, zq], [...q, zq + 1.02], [...p, zp + 1.02]], {
              paint: timber, out: [q[1] - p[1], p[0] - q[0], 0],
              uv: [[uvs, 0], [nextUv, 0], [nextUv, 1.02], [uvs, 1.02]],
            });
          }
          if (snow) wall(p, q, [zp + 1.02, zq + 1.02], [zp + 1.02 + snow, zq + 1.02 + snow], { color: '#dfe7ee' });
          if (split && i === 2) {
            const below = v => 6.22 - 0.021 * v + 1.02;
            wall(p, q, [below(p[1]), below(q[1])], [zp, zq], { paint: glassPaint, ref: 6.3 });
          }
          uvs = nextUv;
        });
        curtain.forEach((p, j) => {
          const q = curtain[(j + 1) % curtain.length];
          if (onLine(p, q, from) || onLine(p, q, to)) return;
          wall(p, q, entry, [z(p), z(q)], { paint: glassPaint, ref: entry });
        });
      }

      const [a, b] = glass;
      const towardSlope = [b[1] - a[1], a[0] - b[0]];
      const span = Math.hypot(...towardSlope);
      const fromWall = (t, depth) => mix(a, b, t).map((v, i) => v + towardSlope[i] * depth / span);
      const landing = [a, fromWall(0, 2.2), fromWall(1, 2.2), b];
      flat(landing, entry, { color: '#8d9496' });
      walls(landing, -0.35, entry, { color: plinth, skip: [3] });

      close(() => {
        // 幅の広い階段と、階段の端に立つ斜柱。遠くからの見た目は庇とガラスの形で決まる。
        for (let i = 0; i < 7; i++) {
          const d = 2.2 + i * 0.43;
          const h = entry * (1 - i / 7);
          const p = fromWall(0.06, d), q = fromWall(0.55, d);
          const nextP = fromWall(0.06, d + 0.43), nextQ = fromWall(0.55, d + 0.43);
          flat([p, nextP, nextQ, q], h, { color: '#8e989d' });
          wall(nextP, nextQ, h - entry / 7, h, { color: '#637179' });
        }
        for (const t of [0.06, 0.55]) {
          const p = [...fromWall(t, 2.2), entry + 1.04];
          const q = [...fromWall(t, 5.21), 1.06];
          beam(p, q, 0.06, '#c1c8c9');
          beam(p, [p[0], p[1], entry], 0.07, '#aeb7b8');
          beam(q, [q[0], q[1], 0.1], 0.07, '#aeb7b8');
        }
        for (const t of [0.14, 0.46, 0.77]) {
          const [u, v] = mix(roof[0], roof[1], t);
          const top = u < 9 ? 8.50 + (u / 9) * 0.94 : 9.44 + ((u - 9) / 10) * 2.29;
          beam([...fromWall(t, 2.35), entry - 0.18], [u - 0.75, v - 0.15, top - 0.021 * v - 0.08], 0.31, frame);
        }
      });
    },
  },
];
