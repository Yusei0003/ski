// ---------------------------------------------------------------------------
// 白馬コルチナのふもとのホテルグリーンプラザ白馬
//
// 平面は国土地理院の航空写真、高さと飾りは公式サイトの写真 4 枚から。写真ごとに撮った場所を計算して、軒・棟・三角屋根の高さを測った。
// 座標は models3d.js のとおり: u は建物の長い向き (北東)、v はスキー場側 (北西) が +、z は高さ (m)。
// 北東の棟と玄関は駐車場の地面 (front)、南西の棟は 10 m 高い段の地面 (upper) を基準にする。
// ---------------------------------------------------------------------------

(window.SKI_MODELS ||= {}).hakuba = [
  {
    name: 'ホテルグリーンプラザ白馬',
    at: [137.88745, 36.77551],
    heading: 48.5,
    replaces: [1258950283],
    levels: { front: [[40, -34], [50, -34], [60, -33]], upper: [[-30, -18], [-25, -15], [-20, -20]] },
    clear: [[[-71, -27], [72, -30], [72, 27], [-71, 14]], [[12, -45], [34, -45], [34, -26], [12, -26]]],
    pois: [{ kind: 'hotel', name: 'ホテルグリーンプラザ白馬', at: [24, -10] }],
    build(kit) {
      const { texture, level, close, face, wall, walls, rect, flat, box, beam, slope, gable, strip, winter } = kit;
      const BLACK = '#1b1d21';
      const WHITE = '#f4f1ea';
      const LIGHT = 1.8;
      const GLASS = '#5d6b78';
      const GLOW = ['#ffcf86', '#ffbf66', '#f7b25a', '#ffdca6'];

      // ---- 絵
      // 格子の窓。n 枚の戸で、白い枠
      const panes = (rect, x, y, w, h, n, random) => {
        rect(x - 0.05, y - 0.05, w + 0.1, h + 0.1, BLACK);
        rect(x, y, w, h, WHITE);
        for (let i = 0; i < n; i++) {
          const [a, b] = [x + (w * i) / n + 0.06, w / n - 0.09];
          rect(a, y + 0.07, b, h - 0.14, random && random() < 0.3 ? '#a98683' : GLASS);
          rect(a, y + h * 0.55, b, h * 0.38, random && random() < 0.5 ? '#8f9ca8' : '#75838f');
          rect(a + b / 2 - 0.015, y + 0.07, 0.03, h - 0.14, WHITE);
          rect(a, y + h * 0.5, b, 0.03, WHITE);
        }
      };
      const stroke = (ctx, width, color, path) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        path();
        ctx.stroke();
      };
      // 白い十字の入った四角
      const plus = (rect, x, y, s) => {
        rect(x, y, s, s, BLACK);
        rect(x + s * 0.4, y + s * 0.12, s * 0.2, s * 0.76, WHITE);
        rect(x + s * 0.12, y + s * 0.4, s * 0.76, s * 0.2, WHITE);
      };
      const diamonds = (ctx, rect, x, y, w, h, step) => {
        rect(x, y, w, h, BLACK);
        const n = Math.round(w / step);
        for (let i = 0; i < n; i++) {
          const [cx, cy, r] = [x + (w * (i + 0.5)) / n, y + h / 2, Math.min(w / n, h) * 0.4];
          ctx.fillStyle = WHITE;
          ctx.beginPath();
          ctx.moveTo(cx - r, cy);
          ctx.lineTo(cx, cy + r);
          ctx.lineTo(cx + r, cy);
          ctx.lineTo(cx, cy - r);
          ctx.fill();
        }
      };
      const BAY = 3.93;
      const FLOOR = 3;
      // 壁 1 区画 (窓と、とがったアーチ)
      const bay = (ctx, rect, x, y, random) => {
        rect(x, y, BAY, FLOOR, WHITE);
        // 横の木: 床・腰・窓の上
        for (const [h, t] of [[0, 0.13], [0.55, 0.08], [0.86, 0.08], [2.32, 0.08], [2.68, 0.08]]) rect(x, y + h, BAY, t, BLACK);
        for (let i = 0; i <= 8; i++) rect(x + (BAY * i) / 8 - 0.042, y, 0.084, FLOOR, BLACK);
        // 窓の下の十字の飾り
        for (let i = 0; i < 4; i++) plus(rect, x + 0.33 + i * 0.56, y + 0.14, 0.36);
        panes(rect, x + 0.2, y + 0.95, 2.28, 1.34, 4, random);
        // アーチ
        const [a, b, m] = [x + 2.66, x + BAY - 0.06, x + 3.28];
        rect(a, y + 0.62, b - a, 1.98, WHITE);
        rect(m - 0.03, y + 0.62, 0.06, 1.98, BLACK);
        for (const s of [a, b]) {
          stroke(ctx, 0.1, BLACK, () => {
            ctx.moveTo(s, y + 0.62);
            ctx.quadraticCurveTo(s + (m - s) * 0.12, y + 1.95, m, y + 2.6);
          });
          rect(s - 0.05, y, 0.1, FLOOR, BLACK);
        }
      };
      const WALL = 'hgp-wall';
      texture(WALL, {
        size: [BAY * 4, FLOOR * 4],
        scale: 64,
        light: LIGHT,
        wash: '#2a2414',
        draw(ctx, rect, random) {
          for (let i = 0; i < 16; i++) bay(ctx, rect, (i % 4) * BAY, Math.floor(i / 4) * FLOOR, random);
        },
        glow(ctx, rect, random) {
          for (let i = 0; i < 16; i++) {
            if (random() < 0.3) continue;
            const [x, y] = [(i % 4) * BAY + 0.2, Math.floor(i / 4) * FLOOR + 0.95];
            rect(x + 0.06, y + 0.07, 2.16, 1.2, GLOW[i % 4]);
            for (let k = 1; k < 4; k++) rect(x + k * 0.57 - 0.04, y, 0.08, 1.34, '#000000');
          }
        },
      });

      // 三角屋根の縁の、白い波形の飾り。上ほど黒い板が広い
      const wavy = (ctx, w, h, board, step) => {
        for (const s of [0, 1]) {
          const X = (x) => (s ? w - x : x);
          const n = Math.round(Math.hypot(w / 2, h) / step);
          const nx = h / Math.hypot(w / 2, h);
          const ny = w / 2 / Math.hypot(w / 2, h);
          ctx.fillStyle = BLACK;
          ctx.beginPath();
          ctx.moveTo(X(0), 0);
          ctx.lineTo(w / 2, h);
          ctx.lineTo(w / 2, h - board / ny);
          ctx.lineTo(X(board / nx), 0);
          ctx.fill();
          stroke(ctx, step * 0.17, WHITE, () => {
            for (let i = 0; i <= n * 6; i++) {
              const t = i / (n * 6);
              const d = board * (0.86 + 0.14 * Math.abs(Math.sin(t * n * Math.PI)));
              const p = [X((w / 2) * t + nx * d), h * t - ny * d];
              if (i) ctx.lineTo(...p);
              else ctx.moveTo(...p);
            }
          });
          stroke(ctx, step * 0.16, WHITE, () => {
            ctx.moveTo(X(nx * 0.1), 0);
            ctx.lineTo(w / 2, h - 0.1);
          });
        }
      };
      // 小さな三角屋根の妻
      const GABLE = 'hgp-gable';
      const [GW, GH] = [7.2, 6.2];
      texture(GABLE, {
        size: [GW, GH],
        scale: 64,
        light: LIGHT,
        wash: '#6a5a2c',
        repeat: false,
        draw(ctx, rect) {
          rect(0, 0, GW, GH, WHITE);
          for (let x = 0.5; x < GW; x += 0.52) rect(x, 0, 0.1, GH, BLACK);
          diamonds(ctx, rect, 0, 0.3, GW, 0.75, 0.5);
          for (const y of [0, 1.1, 2.55]) rect(0, y, GW, 0.12, BLACK);
          for (const s of [-1, 1]) {
            stroke(ctx, 0.13, BLACK, () => {
              ctx.moveTo(GW / 2 + s * 1.9, 1.1);
              ctx.quadraticCurveTo(GW / 2 + s * 1.1, 1.9, GW / 2 + s * 0.95, 3.2);
            });
          }
          for (const x of [-0.72, 0.1]) panes(rect, GW / 2 + x, 1.35, 0.62, 1.15, 1);
          ctx.fillStyle = BLACK;
          ctx.beginPath();
          ctx.moveTo(GW / 2 - 1.9, 3.1);
          ctx.lineTo(GW / 2 + 1.9, 3.1);
          ctx.lineTo(GW / 2, GH);
          ctx.fill();
          wavy(ctx, GW, GH, 0.45, 0.5);
          rect(GW / 2 - 0.07, GH - 2, 0.14, 2, WHITE);
        },
        glow(ctx, rect) {
          for (const x of [-0.72, 0.1]) rect(GW / 2 + x + 0.06, 1.42, 0.5, 1, GLOW[0]);
        },
      });

      // 玄関側の大きな三角屋根の正面 (地面から頂点まで)
      const FRONT = 'hgp-front';
      const [FW, FH] = [18, 37.4];
      const LOW = 21.8; // 三角の下の端の高さ
      const windows = [21.7, 18.7, 15.7, 12.5, 9.3];
      const spans = [[1.5, 3], [6.3, 1.9], [9.8, 1.9], [13.5, 3]];
      texture(FRONT, {
        size: [FW, FH],
        scale: 40,
        light: LIGHT,
        wash: '#7d6a34',
        repeat: false,
        draw(ctx, rect, random) {
          rect(0, 0, FW, FH, WHITE);
          for (let x = 0; x < FW; x += 0.6) rect(x, 0, 0.08, 24, BLACK);
          for (const y of windows) {
            rect(0, y - 0.3, FW, 0.12, BLACK);
            rect(0, y + 2.15, FW, 0.12, BLACK);
            rect(0, y - 0.95, FW, 0.1, BLACK);
            for (let x = 0.2; x < FW; x += 0.62) plus(rect, x, y - 0.88, 0.46);
            for (const [x, w] of spans) panes(rect, x, y, w, 2, Math.round(w / 0.75), random);
            for (const x of [5.4, 9, 12.6]) {
              rect(x - 0.5, y, 1, 2.1, WHITE);
              for (const d of [-0.5, 0.5]) {
                stroke(ctx, 0.1, BLACK, () => {
                  ctx.moveTo(x + d, y);
                  ctx.quadraticCurveTo(x + d * 0.9, y + 1.5, x, y + 2.1);
                });
              }
            }
          }
          for (let y = 0.6; y < 7.6; y += 1.4) rect(0, y, FW, 0.1, BLACK);
          // 三角の中: 下から、格子と菱形の帯・小窓・張り出した窓・菱形・アーチ
          rect(0, 24, FW, FH - 24, WHITE);
          for (let x = 0; x < FW; x += 0.5) rect(x, 24, 0.1, 9.9, BLACK);
          diamonds(ctx, rect, 0, 24.1, FW, 0.75, 0.55);
          diamonds(ctx, rect, 0, 24.9, FW, 1, 1);
          diamonds(ctx, rect, 0, 25.95, FW, 0.75, 0.55);
          for (const y of [26.75, 28.5, 31.1]) rect(0, y, FW, 0.14, BLACK);
          for (const x of [-3.1, 0.5]) panes(rect, FW / 2 + x, 27, 2.6, 1.3, 4, random);
          for (const x of [-3.3, 0.6]) {
            rect(FW / 2 + x - 0.25, 28.55, 3.2, 2.4, BLACK);
            panes(rect, FW / 2 + x, 28.85, 2.7, 1.95, 4, random);
          }
          for (const s of [-1, 1]) {
            for (const x of [0.2, 4.1]) {
              stroke(ctx, 0.16, BLACK, () => {
                ctx.moveTo(FW / 2 + s * (x + 1.3), 28.6);
                ctx.quadraticCurveTo(FW / 2 + s * (x + 0.5), 29.6, FW / 2 + s * x, 31);
              });
            }
          }
          diamonds(ctx, rect, 0, 31.2, FW, 1.25, 1.15);
          for (let x = 0.25; x < FW; x += 1) {
            stroke(ctx, 0.1, BLACK, () => {
              ctx.moveTo(x, 32.5);
              ctx.quadraticCurveTo(x + 0.1, 33.5, x + 0.5, 33.9);
            });
          }
          ctx.fillStyle = BLACK;
          ctx.beginPath();
          ctx.moveTo(FW / 2 - 3, 33.8);
          ctx.lineTo(FW / 2 + 3, 33.8);
          ctx.lineTo(FW / 2, FH);
          ctx.fill();
          ctx.save();
          ctx.translate(0, LOW);
          wavy(ctx, FW, FH - LOW, 0.95, 0.8);
          ctx.restore();
          rect(FW / 2 - 0.12, FH - 4.2, 0.24, 4.2, WHITE);
        },
        glow(ctx, rect, random) {
          for (const y of windows) for (const [x, w] of spans) if (random() < 0.75) for (let k = 0; k < Math.round(w / 0.75); k++) rect(x + 0.06 + k * 0.75, y + 0.1, 0.62, 1.8, GLOW[Math.floor(random() * 4)]);
          for (const x of [-3.3, 0.6]) for (let k = 0; k < 4; k++) rect(FW / 2 + x + 0.06 + k * 0.675, 28.95, 0.55, 1.75, GLOW[1]);
        },
      });

      // 1 階の壁: 石積みの上に、筋交いのある白壁と窓
      const GROUND = 'hgp-ground';
      texture(GROUND, {
        size: [7.8, 3.6],
        scale: 56,
        light: LIGHT,
        draw(ctx, rect, random) {
          rect(0, 0, 7.8, 3.6, WHITE);
          for (let x = 0; x < 7.8; x += 0.65) rect(x, 1, 0.1, 2.6, BLACK);
          for (const y of [1.1, 3.3]) rect(0, y, 7.8, 0.13, BLACK);
          for (const x of [0.75, 3.35, 5.95]) panes(rect, x, 1.35, 1.1, 1.65, 2, random);
          for (const x of [2.5, 5.1]) {
            stroke(ctx, 0.13, BLACK, () => {
              ctx.moveTo(x - 0.55, 1.2);
              ctx.quadraticCurveTo(x - 0.1, 2, x, 3.3);
            });
          }
          stones(rect, random, 7.8, 1.1);
        },
        glow(ctx, rect) {
          for (const x of [0.75, 3.35, 5.95]) rect(x + 0.06, 1.42, 0.98, 1.5, GLOW[0]);
        },
      });
      function stones(rect, random, w, h) {
        rect(0, 0, w, h, '#37363a');
        for (let i = 0; i < w * h * 34; i++) {
          const [s, g] = [0.1 + random() * 0.13, 52 + Math.floor(random() * 62)];
          rect(random() * w, random() * (h - 0.1), s * 1.3, s, `rgb(${g + 4},${g},${g})`);
        }
      }
      const STONE = 'hgp-stone';
      texture(STONE, { size: [6, 3], scale: 40, draw: (ctx, rect, random) => stones(rect, random, 6, 3.2) });

      // 軒の下の白い波形の飾り (下は透ける)
      const TRIM = 'hgp-trim';
      texture(TRIM, {
        size: [1.2, 0.5],
        scale: 90,
        light: LIGHT,
        draw(ctx, rect) {
          rect(0, 0.3, 1.2, 0.2, BLACK);
          rect(0, 0.42, 1.2, 0.08, WHITE);
          for (const x of [0.3, 0.9]) {
            ctx.fillStyle = WHITE;
            ctx.beginPath();
            ctx.ellipse(x, 0.32, 0.29, 0.26, 0, Math.PI, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = BLACK;
            ctx.beginPath();
            ctx.ellipse(x, 0.33, 0.18, 0.17, 0, Math.PI, Math.PI * 2);
            ctx.fill();
          }
        },
      });
      const RAIL = 'hgp-rail';
      texture(RAIL, {
        size: [1.6, 1.3],
        scale: 60,
        draw(ctx, rect) {
          rect(0, 0, 1.6, 1.3, '#26282c');
          for (let x = 0.07; x < 1.6; x += 0.2) rect(x, 0.42, 0.08, 0.66, '#8b8d90');
          for (let x = 0.2; x < 1.6; x += 0.4) plus(rect, x - 0.15, 0.05, 0.3);
          rect(0, 1.16, 1.6, 0.05, '#a9aaab');
        },
      });
      // 赤い屋根。冬は、急な面にまだらに雪が残る
      const courses = (rect, random, w, h) => {
        rect(0, 0, w, h, '#c4161f');
        for (let y = 0; y < h; y += 0.38) {
          rect(0, y, w, 0.05, '#8f0f17');
          for (let i = 0; i < w / 3; i++) rect(random() * w, y + 0.05, 1 + random() * 2, 0.33, random() < 0.5 ? '#cf1e27' : '#b9141c');
        }
      };
      const ROOF = 'hgp-roof';
      texture(ROOF, { size: [9.12, 9.12], scale: 28, draw: (ctx, rect, random) => courses(rect, random, 9.12, 9.12) });
      const SNOWY = 'hgp-roof-snow';
      texture(SNOWY, {
        size: [27.36, 13.68],
        scale: 24,
        draw(ctx, rect, random) {
          courses(rect, random, 27.36, 13.68);
          rect(0, 0, 27.36, 13.68, 'rgba(244,232,236,0.16)'); // 霜でうっすら白い
          ctx.fillStyle = 'rgba(240,245,251,0.3)';
          for (let i = 0; i < 210; i++) {
            const [x, y, w] = [random() * 27.36, random() ** 3 * 9, 0.3 + random() * 1.1];
            for (const shift of [0, -27.36]) {
              ctx.beginPath();
              ctx.ellipse(x + shift, y, w, 0.12 + random() * 0.3, 0, 0, 7);
              ctx.fill();
            }
          }
          rect(0, 0, 27.36, 0.35, '#f0f4fa');
        },
      });

      // ---- 組み立ての道具
      const red = { paint: ROOF, snowy: SNOWY, edge: '#ece8e0', under: '#4a4440' };
      const low = { ...red, snow: 0.5 }; // ゆるい屋根は雪をかぶる
      const finial = (u, v, z, h = 2.6) =>
        close(() => {
          beam([u, v, z - 0.3], [u, v, z + h], 0.13, '#d9d9d6');
          beam([u, v, z + 0.35], [u, v, z + 0.75], 0.42, WHITE);
        });
      // 壁の面から張り出した三角屋根。front は屋根の先、back は棟の終わり、plane は妻の壁の位置、face は外の向き
      const peak = ({ u, apex, half, eave, front, back, plane, side, art = GABLE }) => {
        gable({ axis: 'v', from: back, to: front, mid: u, half, eave, ridge: apex, ...red });
        const [x0, x1] = [u - half + 0.2, u + half - 0.2];
        const top = apex - 0.15;
        if (art === GABLE) face([[x0, plane, eave], [x1, plane, eave], [u, plane, top]], { paint: GABLE, out: [0, side, 0], uv: [[0, 0], [GW, 0], [GW / 2, GH]] });
        else face([[x0, plane, eave], [x1, plane, eave], [u, plane, top]], { paint: FRONT, out: [0, side, 0], uv: [[0, LOW], [FW, LOW], [FW / 2, FH]] });
        close(() => {
          for (const x of [u - half, u + half]) strip([x, front + side * 0.03, eave + 0.1], [u, front + side * 0.03, apex + 0.1], 0.55, { paint: TRIM, out: [0, side, 0] });
        });
        finial(u, front - side * 0.2, apex + 0.2);
      };

      // ---- 北東の棟 (玄関の上、6 階分の客室)
      level('front', 0.5);
      const N = { u0: -8.3, u1: 70.5, v0: -13.5, v1: 7.6, eave: 24.7, ridge: 30.2, mid: -2.95 };
      const rows = { paint: WALL, ref: 1.2 };
      walls(rect(N.u0, N.u1, N.v0, N.v1), -3, N.eave, { ...rows, shift: 1.2 });
      gable({ axis: 'u', from: N.u0 - 0.8, to: N.u1 + 1, mid: N.mid, half: 11.5, eave: N.eave - 0.4, ridge: N.ridge, ...red });
      for (const [u, out] of [[N.u0, -1], [N.u1, 1]]) {
        face([[u, N.v0, N.eave], [u, N.v1, N.eave], [u, N.mid, N.ridge - 0.2]], { paint: WALL, out: [out, 0, 0], uv: [[0, 23.5], [21.1, 23.5], [10.5, 29]] });
      }
      for (const u of [66.4, 54.7, 8.3, -3.3]) {
        peak({ u, apex: 30.3, half: 3.6, eave: 24.2, front: 9.1, back: N.mid, plane: 8, side: 1 });
        peak({ u, apex: 30.3, half: 3.6, eave: 24.2, front: -15, back: N.mid, plane: -13.9, side: -1 });
      }
      peak({ u: 38.9, apex: 32.4, half: 3.9, eave: 24.2, front: 9.1, back: N.mid, plane: 8, side: 1 });
      // 玄関の右上の、少し張り出した区画
      walls([[32.3, -13.5], [32.3, -16.4], [42.6, -16.4], [42.6, -13.5]], -1, N.eave, { ...rows, skip: [3] });
      peak({ u: 38.4, apex: 32.4, half: 4.6, eave: 24, front: -17.6, back: N.mid, plane: -16.5, side: -1 });
      slope([31.8, -17.4, 23.2], [34.6, -17.4, 23.2], [34.6, -13.5, 25.2], [31.8, -13.5, 25.2], red);
      // 大きな三角屋根
      const B = { u: 23.9, apex: 37.4 };
      peak({ u: B.u, apex: B.apex, half: 7.2, eave: 24.8, front: 9.1, back: -13.5, plane: 8.02, side: 1, art: FRONT });
      gable({ axis: 'v', from: -22.6, to: -13.4, mid: B.u, half: 9.3, eave: LOW - 0.6, ridge: B.apex, ...red });
      const [b0, b1] = [B.u - 8.5, B.u + 8.5];
      wall([b0, -13.5], [b0, -21.3], -1, 22.4, rows);
      wall([b1, -21.3], [b1, -13.5], -1, 22.4, rows);
      face([[b0, -21.3, 0], [b1, -21.3, 0], [b1, -21.3, 22.2], [B.u, -21.3, B.apex - 0.2], [b0, -21.3, 22.2]], { paint: FRONT, out: [0, -1, 0], uv: [[0.5, 0], [17.5, 0], [17.5, 22.2], [9, 37.2], [0.5, 22.2]] });
      close(() => {
        for (const x of [B.u - 9.3, B.u + 9.3]) strip([x, -22.65, LOW - 0.5], [B.u, -22.65, B.apex + 0.1], 0.8, { paint: TRIM, out: [0, -1, 0] });
        // バルコニー
        for (const [u0, u1, z] of [[18.3, 29.5, 20.6], [18.3, 29.5, 17.6], [16.2, 21.8, 14.6], [26, 31.6, 14.6]]) {
          flat(rect(u0, u1, -22.7, -21.3), z, { color: '#4b4a4a' });
          for (const [p, q] of [[[u0, -21.3], [u0, -22.7]], [[u0, -22.7], [u1, -22.7]], [[u1, -22.7], [u1, -21.3]]]) wall(p, q, z - 0.25, z + 1.05, { paint: RAIL, ref: z - 0.25 });
        }
        // 張り出した窓
        for (const x of [-3.5, 0.4]) {
          walls(rect(B.u + x, B.u + x + 3.1, -21.9, -21.3), 28.6, 31, { color: BLACK, skip: [0] });
          face([[B.u + x, -21.9, 28.6], [B.u + x + 3.1, -21.9, 28.6], [B.u + x + 3.1, -21.9, 31], [B.u + x, -21.9, 31]], { paint: FRONT, out: [0, -1, 0], uv: [[9 + x - 0.05, 28.6], [12.1 + x, 28.6], [12.1 + x, 31], [9 + x - 0.05, 31]] });
          slope([B.u + x - 0.1, -22, 31], [B.u + x + 3.2, -22, 31], [B.u + x + 3.2, -21.2, 31.5], [B.u + x - 0.1, -21.2, 31.5], { ...red, thick: 0.1 });
        }
      });
      finial(B.u, -22.4, B.apex + 0.2, 3.4);
      box(27.4, 32.4, -10.5, -1.5, 24, 33.6, '#4b4643', winter ? kit.SNOW : '#55504c'); // 屋上の機械室

      // 2 階分の張り出し (玄関の左、大きな窓の食堂)
      walls([[-8, -13.5], [-8, -15.8], [15.4, -15.8], [15.4, -13.5]], 5, 13.2, { ...rows, ref: 4.2, skip: [3] });
      slope([-8.6, -16.8, 12.9], [15.4, -16.8, 12.9], [15.4, -13.5, 14], [-8.6, -13.5, 14], red);
      strip([-8.6, -16.85, 13], [15.4, -16.85, 13], 0.5, { paint: TRIM, out: [0, -1, 0] });
      // その下の 2 段の低い屋根
      walls(rect(6.5, 15.5, -21.6, -13.5), -1, 8.2, { ...rows, ref: 5.2 });
      slope([5.9, -22.4, 8], [15.6, -22.4, 8], [15.6, -13.5, 10], [5.9, -13.5, 10], low);
      strip([5.9, -22.45, 8.1], [15.6, -22.45, 8.1], 0.5, { paint: TRIM, out: [0, -1, 0] });
      walls(rect(5.8, 18, -26.8, -21), -1, 3.3, { paint: GROUND });
      slope([5, -28, 2.9], [18.6, -28, 2.9], [18.6, -21.3, 5.8], [5, -21.3, 5.8], low);
      strip([5, -28.05, 3], [18.6, -28.05, 3], 0.5, { paint: TRIM, out: [0, -1, 0] });

      // 玄関の大屋根 (車寄せ)
      const P = { u: 23.3, half: 5.8, eave: 2.8, ridge: 10.9 };
      gable({ axis: 'v', from: -43, to: -20.5, mid: P.u, half: P.half, eave: P.eave, ridge: P.ridge, ...red, thick: 0.15 });
      const PORCH = 'hgp-porch';
      const [PW, PH] = [11.2, 8];
      texture(PORCH, {
        size: [PW, PH],
        scale: 60,
        light: LIGHT,
        wash: '#4d4430',
        repeat: false,
        draw(ctx, rect) {
          // 透けた三角の中に、アーチと横木
          diamonds(ctx, rect, 2.6, 2.5, 6, 0.8, 0.7);
          for (const [w, hex] of [[0.5, BLACK], [0.16, WHITE]]) {
            stroke(ctx, w, hex, () => {
              ctx.moveTo(3.4, 1.9);
              ctx.quadraticCurveTo(3.7, 4.6, PW / 2, 5.6);
              ctx.quadraticCurveTo(PW - 3.7, 4.6, PW - 3.4, 1.9);
            });
          }
          wavy(ctx, PW, PH, 1.05, 0.7);
          rect(PW / 2 - 0.1, PH - 2.6, 0.2, 2.6, WHITE);
        },
      });
      for (const v of [-42.6, -42.5]) {
        face([[P.u - PW / 2, v, P.eave], [P.u + PW / 2, v, P.eave], [P.u + PW / 2, v, P.eave + PH], [P.u - PW / 2, v, P.eave + PH]], { paint: PORCH, out: [0, v === -42.6 ? -1 : 1, 0], uv: [[0, 0], [PW, 0], [PW, PH], [0, PH]] });
      }
      finial(P.u, -42.8, P.ridge + 0.2, 1.2);
      for (const u of [P.u - 4.7, P.u + 4.7]) {
        strip([u < P.u ? P.u - P.half : P.u + P.half, -43, P.eave + 0.15], [u < P.u ? P.u - P.half : P.u + P.half, -28, P.eave + 0.15], 0.5, { paint: TRIM, out: [Math.sign(u - P.u), 0, 0] });
        for (const v of [-41.8, -36, -30.5]) {
          box(u - 0.9, u + 0.9, v - 0.9, v + 0.9, -1, 1.4, '#4a494c', '#57565a');
          for (const d of [-0.35, 0.35]) box(u + d - 0.22, u + d + 0.22, v - 0.22, v + 0.22, 1.4, 3.4, WHITE);
        }
      }
      walls(rect(17.8, 29, -28.6, -21), -1, 3.4, { color: '#2b2c30' }); // 奥の玄関
      close(() => {
        wall([19.3, -28.65], [27.5, -28.65], 0.5, 3, { color: '#39434c' });
        for (let u = 19.3; u <= 27.6; u += 1.64) box(u - 0.06, u + 0.06, -28.75, -28.6, 0.5, 3, WHITE);
      });

      // 駐車場側の平屋 (ロビー)
      walls(rect(30, 69.5, -26.8, -13.5), -1, 3.4, { paint: GROUND });
      slope([28.6, -28, 3], [70.6, -28, 3], [70.6, -15.6, 8.2], [28.6, -15.6, 8.2], { ...red, thick: 0.15 });
      face([[69.5, -26.8, 3.3], [69.5, -13.5, 3.3], [69.5, -13.5, 8], [69.5, -15.6, 8]], { paint: GROUND, out: [1, 0, 0], uv: [[0, 1.2], [13, 1.2], [13, 3.3], [11, 3.3]] });
      strip([28.6, -28.05, 3.1], [70.6, -28.05, 3.1], 0.5, { paint: TRIM, out: [0, -1, 0] });
      for (const u of [51, 58.6]) peak({ u, apex: 6.2, half: 2.1, eave: 2.7, front: -29, back: -21, plane: -28.1, side: -1 });
      walls([[32.3, -16.4], [32.3, -18.6], [44, -18.6], [44, -16.4]], 6, 9.4, { ...rows, skip: [3] });
      slope([31.9, -19.6, 9.2], [44.6, -19.6, 9.2], [44.6, -16.3, 10.3], [31.9, -16.3, 10.3], red);

      // 玄関の左の、コンクリートの擁壁
      const bank = 6.4 * kit.exag;
      texture('hgp-bank', { size: [6, 3], scale: 32, draw(ctx, rect, random) {
        rect(0, 0, 6, 3, '#8d908e');
        for (let i = 0; i < 260; i++) rect(random() * 6, random() * 3, 0.5 + random() * 0.3, 0.22, ['#9b9e9b', '#858987', '#a4a6a2'][i % 3]);
      } });
      wall([5.6, -15.8], [3.6, -46], -1, [bank, bank * 0.5], { paint: 'hgp-bank' });
      face([[5.6, -15.8, bank], [3.6, -46, bank * 0.5], [-9, -46, bank * 1.02], [-9, -15.8, bank * 1.05]], { color: winter ? kit.SNOW : '#8f9460', out: [0, 0, 1] });
      box(16.8, 29.8, -43.5, -26, -1, 0.75, winter ? '#dfe5ec' : '#a9a7a2');

      // ---- ゲレンデ側
      // 2 階の赤いひさし
      walls([[18, 7.6], [18, 12], [-8, 12], [-8, 7.6]], -2, 11.4, { ...rows, ref: 5, skip: [3] });
      slope([19, 13, 11.1], [-8.6, 13, 11.1], [-8.6, 7.6, 12.9], [19, 7.6, 12.9], red);
      strip([-8.6, 13.05, 11.2], [19, 13.05, 11.2], 0.5, { paint: TRIM, out: [0, 1, 0] });
      // レストハウスの低い屋根と、張り出した三角屋根
      walls([[70, 7.6], [70, 19.4], [7.5, 19.4], [7.5, 7.6]], 3, 6.4, { ...rows, ref: 2.7, skip: [3] });
      walls([[70, 7.6], [70, 19.4], [7.5, 19.4], [7.5, 7.6]], -2, 3, { paint: GROUND, ref: -0.6, skip: [3] });
      slope([71, 20.4, 5.9], [7, 20.4, 5.9], [7, 7.6, 8.7], [71, 7.6, 8.7], low);
      strip([7, 20.45, 6], [71, 20.45, 6], 0.5, { paint: TRIM, out: [0, 1, 0] });
      for (const [u, half] of [[27, 4.7], [57.7, 4.7]]) {
        walls([[u + half - 0.6, 19], [u + half - 0.6, 25.4], [u - half + 0.6, 25.4], [u - half + 0.6, 19]], -2, 5, { ...rows, ref: 1.3, skip: [3] });
        gable({ axis: 'v', from: 13, to: 26.6, mid: u, half, eave: 4.6, ridge: 9.8, ...low, snow: 0.35 });
        face([[u - half + 0.6, 25.42, 4.8], [u + half - 0.6, 25.42, 4.8], [u, 25.42, 9.6]], { paint: GABLE, out: [0, 1, 0], uv: [[0, 0], [GW, 0], [GW / 2, GH]] });
      }
      for (const u of [41.5, 48.5]) peak({ u, apex: 8.6, half: 2.1, eave: 5.5, front: 21.4, back: 12, plane: 20.5, side: 1 });

      // ---- 2 つの棟のあいだ
      walls(rect(-14.6, -8.2, -7.5, 2), -2, 29.4, rows);
      flat(rect(-14.6, -8.2, -7.5, 2), 29.4, { color: winter ? kit.SNOW : '#2f3033' });

      // ---- 南西の棟 (10 m 高い段の上、7 階分)
      level('upper');
      const S = { u0: -69.6, u1: -14.4, v0: -12.7, v1: 8.3, eave: 24, ridge: 29.8, mid: -2.2 };
      const upper = { paint: WALL, ref: 2.9 };
      walls(rect(S.u0, S.u1, S.v0, S.v1), 2.9, S.eave, { ...upper, shift: 2 });
      walls(rect(S.u0, S.u1, S.v0, S.v1), -8, 2.9, { paint: STONE });
      gable({ axis: 'u', from: S.u0 - 1, to: S.u1 + 0.6, mid: S.mid, half: 11.5, eave: S.eave - 0.4, ridge: S.ridge, ...red });
      for (const [u, out] of [[S.u0, -1], [S.u1, 1]]) {
        face([[u, S.v0, S.eave], [u, S.v1, S.eave], [u, S.mid, S.ridge - 0.2]], { paint: WALL, out: [out, 0, 0], uv: [[0, 21.1], [21, 21.1], [10.5, 26.7]] });
      }
      for (const u of [-45.9, -61.1]) {
        peak({ u, apex: S.ridge + 0.1, half: 3.6, eave: 23.6, front: 9.7, back: S.mid, plane: 8.6, side: 1 });
        peak({ u, apex: S.ridge + 0.1, half: 3.6, eave: 23.6, front: -14.1, back: S.mid, plane: -13, side: -1 });
      }
      peak({ u: -22.4, apex: 32.1, half: 4.8, eave: 23.6, front: 9.7, back: S.mid, plane: 8.6, side: 1 });
      peak({ u: -22.4, apex: 32.1, half: 4.8, eave: 23.6, front: -14.1, back: S.mid, plane: -13, side: -1 });
      box(-20.5, -18.3, -10.8, -8.6, 24, 30.6, '#5b4540'); // 煙突
      // 石積みの台
      walls(rect(-38.6, -14.5, -25, -12.7), -10, 3.4, { paint: STONE });
      flat(rect(-38.6, -14.5, -25, -12.7), 2.9, { color: winter ? kit.SNOW : '#a19f98' });
      // ゲレンデ側の赤いひさし
      walls([[-15, 8.3], [-15, 12.2], [-38, 12.2], [-38, 8.3]], -4, 2.4, { ...upper, ref: 0, skip: [3] });
      slope([-14.2, 13.2, 2.2], [-38.6, 13.2, 2.2], [-38.6, 8.3, 4], [-14.2, 8.3, 4], red);
      strip([-38.6, 13.25, 2.3], [-14.2, 13.25, 2.3], 0.5, { paint: TRIM, out: [0, 1, 0] });
    },
  },
];
