// ---------------------------------------------------------------------------
// リフトのいすとゴンドラを動かす
//
// lifts3d.js が作ったワイヤーに沿って、上り → 山頂の折り返し → 下り → 麓の折り返し、と回り続ける。
//   大きさ … OpenStreetMap の定員 (aerialway:occupancy)。フード付き (aerialway:bubble) はフードも付ける
//   形と色 … resorts.js の liftLooks (公式サイトの写真で確かめたもの)。書いていないリフトは、よくある形と地味な色
//   速さ   … 所要時間 (aerialway:duration) があればそこから、無ければ種類ごとの標準
//   間隔   … データに無いので、種類ごとの標準。景色が見やすいように、数は実際の半分ほどにしている (THIN)
//   特別なリフト … liftLooks に shape があるものは、形・番号・乗っている人を SKI_LIFT_SHAPES (src/models) から受け取る。建物の中の乗り場では、ゆっくり動く
// 「乗ってみる」の間は、乗っているリフトのいすを、カメラと同じ速さで動かす。
// 近くのリフトだけを、同じ形をまとめて描く (InstancedMesh)。遠いものは、角の少ない形に替える。描画は buildings.js が受け持つ。
// ---------------------------------------------------------------------------

const carriers3d = (() => {
  const REACH = 1200; // いすを描く範囲 (m)
  const NEAR = 220; // これより近いものを、細かい形で描く (m)
  const THIN = 2; // いすの間隔を標準の何倍にするか
  const LIMIT = 1200; // 1 つの形で一度に描く数の上限

  // ------------------------------------------------------------------ 形
  // 進む向きを +x、右 (支柱と反対側) を +z、ワイヤーを y = 0 とする

  // 箱形の乗り物。rings は上から下へ [高さの割合, 大きさの割合]、bands はその間の塗り分け (glass は窓)
  const FORMS = {
    // 丸みのある新しいゴンドラ。ほぼ全面が窓
    round: {
      size: (seats) => [1.5 + 0.07 * seats, 1.5 + 0.055 * seats, 2.25],
      drop: 1.75,
      corner: 0.42,
      panels: 2,
      rings: [[0, 0.62], [0.05, 0.8], [0.2, 0.94], [0.48, 1], [0.7, 0.99], [0.88, 0.88], [1, 0.68]],
      bands: ['roof', 'glass', 'glass', 'glass', 'belt', 'base'],
    },
    // 角のある、これまでのゴンドラ。腰から下が塗ってある
    box: {
      size: (seats) => [1.2 + 0.1 * seats, 1.35 + 0.07 * seats, 2.1],
      drop: 1.65,
      corner: 0.2,
      panels: 2,
      rings: [[0, 0.72], [0.05, 0.87], [0.12, 0.9], [0.54, 1], [0.64, 1], [0.92, 0.87], [1, 0.72]],
      bands: ['roof', 'frame', 'glass', 'belt', 'body', 'base'],
    },
    // 4 人乗りの、縦に長い小さなゴンドラ
    tall: {
      size: () => [1.3, 1.3, 2.05],
      drop: 1.6,
      corner: 0.1,
      panels: 1,
      rings: [[0, 0.82], [0.05, 0.97], [0.12, 1], [0.52, 1], [0.6, 1], [0.94, 0.97], [1, 0.85]],
      bands: ['roof', 'frame', 'glass', 'frame', 'body', 'base'],
    },
    // 2 本のワイヤーにつかまる、幅の広いゴンドラ
    funitel: {
      size: () => [2.9, 2.5, 2.5],
      drop: 1.9,
      corner: 0.3,
      panels: 3,
      rings: [[0, 0.78], [0.05, 0.9], [0.12, 0.93], [0.58, 1], [0.66, 1], [0.92, 0.86], [1, 0.7]],
      bands: ['roof', 'frame', 'glass', 'belt', 'body', 'base'],
    },
    // ロープウェイの大きな箱
    ropeway: {
      size: (seats) => [3.6 + 0.032 * seats, 2.1 + 0.011 * seats, 2.5],
      drop: 4.2,
      corner: 0.25,
      panels: 5,
      rings: [[0, 0.9], [0.06, 0.98], [0.14, 1], [0.52, 1], [0.6, 1], [0.8, 0.98], [1, 0.84]],
      bands: ['roof', 'frame', 'glass', 'belt', 'body', 'base'],
    },
  };
  // 腰板に書く文字の線。幅 0.72・高さ 1 の枠の中の折れ線
  const GLYPHS = {
    A: [[[0, 0], [0.36, 1], [0.72, 0]], [[0.16, 0.34], [0.56, 0.34]]],
    P: [[[0.06, 0], [0.06, 0.94], [0.62, 0.94], [0.62, 0.45], [0.06, 0.45]]],
    I: [[[0.14, 0], [0.14, 1]]],
  };
  const ROPES = 1.6; // 2 本のワイヤーの、中心からの距離 (lifts3d.js の funitel と同じ)

  // 1 台分の形。fine: 近くで見る細かい形か。{ solid, glass, label } (glass は透ける窓、label は絵の付いた面。遠くの形には無い)
  function shapeOf(THREE, type, fine) {
    const solid = { pos: [], nor: [], col: [] };
    const glass = { pos: [], nor: [], col: [] };
    const color = (hex) => new THREE.Color(hex);
    const box = (x, y, z, length, width, height, c, top) => lifts3d.pushBox(solid, [x, y, z], [1, 0], length, width, height, c, top);
    // 曲がった棒。[x, y, z] の点を順につなぐ
    const rod = (points, r, c, sides = fine ? 6 : 3) => {
      for (let i = 1; i < points.length; i++) lifts3d.pushTube(solid, points[i - 1], points[i], r, c, sides);
    };
    const snow = color('#f6f9fc');
    let label = null;

    if (type.kind === 'special') label = window.SKI_LIFT_SHAPES[type.shape].chair(THREE, { type, fine, solid, glass, box, rod });
    else if (type.kind === 't_bar') {
      rod([[-0.5, -2.6, 0], [0, -0.1, 0]], 0.03, color('#6d767e'));
      box(-0.5, -2.6, 0, 0.07, 1.3, 0.07, color('#2f353b'));
    } else if (type.chairStyle === 'ace3') aceQuad();
    else if (type.kind === 'chair') chair();
    else cabin();

    // 旧キング第3クワッドから移設された搬器。寸法は公式写真からの推定。
    function aceQuad() {
      const steel = color(type.frame);
      const seat = color(type.seat);
      const rubber = color('#252b2d');
      const hardware = color('#51575b');
      const tinted = color(type.hood);
      const hanger = [[0, -0.11, 0], [0, -0.29, 0.22], [0, -0.55, 0.37], [0, -0.96, 0.41], [0, -1.34, 0.31], [-0.08, -1.79, 0.07], [-0.19, -2.01, 0]];
      box(0, -0.07, 0, 0.55, 0.19, 0.21, hardware);
      rod(fine ? hanger : [hanger[0], hanger[2], hanger[4], hanger[6]], 0.06, steel);
      box(-0.20, -2.02, 0, 0.16, 0.31, 0.15, hardware);
      box(-0.02, -3.34, 0, 0.56, 2.15, 0.10, hardware, steel);
      box(-0.36, -2.95, 0, 0.07, 2.08, 0.38, seat);
      for (const side of [-1, 1]) {
        const z = side * 1.06;
        const frame = [[-0.19, -2.06, side * 0.40], [-0.29, -2.14, z], [-0.36, -2.58, z], [-0.37, -3.26, z], [0.18, -3.34, z]];
        rod(fine ? frame : [frame[0], frame[1], frame[3], frame[4]], 0.034, steel);
        if (fine) box(-0.14, -2.67, z, 0.19, 0.12, 0.18, hardware); // フードの左右の軸受け
      }
      rod([[-0.19, -2.06, -0.4], [-0.19, -2.06, 0.4]], 0.045, steel);

      // フードの断面。両肩を絞り、フードの前面から両脇へ連続して回り込ませる。
      const profile = [[-0.45, -2.42], [-0.42, -2.23], [-0.23, -2.04], [0.04, -1.98], [0.29, -2.04], [0.51, -2.22], [0.65, -2.47], [0.70, -2.69], [0.68, -2.84]];
      const arc = fine ? profile : [profile[0], profile[2], profile[3], profile[5], profile[7], profile[8]];
      const cross = fine ? [-1, -0.95, -0.79, 0, 0.79, 0.95, 1] : [-1, -0.81, 0.81, 1];
      const surface = (x, y, u) => {
        const shoulder = Math.max(0, (Math.abs(u) - 0.79) / 0.21) ** 1.5;
        return [x - (x + 0.24) * 0.65 * shoulder, y - 0.30 * shoulder, u * 1.12];
      };
      const center = [-0.12, -2.8, 0];
      const skin = fine ? glass : solid;
      const first = skin.pos.length;
      for (let i = 1; i < arc.length; i++) {
        const a = arc[i - 1], b = arc[i];
        for (let j = 1; j < cross.length; j++) {
          const u = cross[j - 1], v = cross[j];
          lifts3d.pushQuad(skin, surface(...a, u), surface(...b, u), surface(...b, v), surface(...a, v), tinted, center);
        }
      }
      for (const side of [-1, 1]) {
        const rim = arc.map(([x, y]) => surface(x, y, side));
        const hinge = [-0.16, -2.94, side * 1.075];
        for (let i = 1; i < rim.length; i++) {
          lifts3d.pushQuad(skin, rim[i - 1], rim[i], hinge, hinge, tinted, center);
        }
        if (fine) rod(rim, 0.014, tinted, 4);
      }
      if (fine) {
        // 面を増やさずに法線を共有し、透明フードの曲面に光を連続させる。
        const normals = new Map();
        const keyAt = (i) => skin.pos.slice(i, i + 3).join(',');
        for (let i = first; i < skin.pos.length; i += 3) {
          const key = keyAt(i);
          if (!normals.has(key)) normals.set(key, new THREE.Vector3());
          normals.get(key).add(new THREE.Vector3(...skin.nor.slice(i, i + 3)));
        }
        for (const n of normals.values()) n.normalize();
        for (let i = first; i < skin.pos.length; i += 3) {
          normals.get(keyAt(i)).toArray(skin.nor, i);
        }
      }
      const lip = cross.map((u) => surface(...arc.at(-1), u));
      rod(lip, 0.047, rubber, 4); // フード下端の黒い縁
      if (!fine) return;

      for (let i = 0; i < type.seats; i++) {
        const z = (i - (type.seats - 1) / 2) * 0.51;
        box(-0.27, -2.96, z, 0.15, 0.47, 0.36, seat);
        box(-0.02, -3.27, z, 0.52, 0.47, 0.085, seat);
      }
      rod(lip.map(([x, y, z]) => [x - 0.055, y + 0.035, z]), 0.017, tinted, 4);
      rod([[-0.16, -2.63, -1.06], [0.53, -2.88, -1.02], [0.53, -2.88, 1.02], [-0.16, -2.63, 1.06]], 0.034, hardware, 5);
      for (const z of [-0.51, 0.51]) {
        rod([[0.48, -2.88, z], [0.37, -3.67, z], [0.52, -3.76, z]], 0.026, steel, 5);
        box(0.53, -3.76, z, 0.19, 0.86, 0.035, hardware);
      }
      box(-0.408, -3.12, 0, 0.04, 1.94, 0.14, steel); // 背面の銀色の横桟
      box(-0.425, -2.86, 0, 0.02, 0.21, 0.14, color('#e7e9e7'));
    }

    function chair() {
      const w = 0.5 * type.seats + 0.14;
      const steel = color(type.frame);
      const seat = color(type.seat);
      const padded = type.seats >= 4; // 4 人乗り以上は、1 人ずつの背もたれ
      const r = type.seats >= 4 ? 0.045 : 0.035;
      box(0, -0.06, 0, 0.5, 0.18, 0.24, color('#2b3035')); // ワイヤーをつかむ金具
      // 支柱を避けて、外側へふくらむ吊り手
      const arm = [[0, -0.1, 0], [0, -0.35, 0.3], [0, -0.85, 0.36], [0, -1.4, 0.2], [0, -1.8, 0]];
      rod(fine ? arm : [arm[0], arm[2], arm[4]], r * 1.25, steel);
      // 角の丸い枠。両わきを通って座面まで下りる
      const h = w / 2;
      const side = (s) => [[-0.08, -1.84, s * (h - 0.28)], [-0.1, -1.92, s * (h - 0.08)], [-0.13, -2.12, s * h], [-0.34, -3.0, s * h], [-0.24, -3.32, s * h]];
      for (const s of [-1, 1]) {
        const p = side(s);
        rod(fine ? p : [p[1], p[4]], r, steel);
        if (!fine) continue;
        rod([p[3], [0.3, -3.02, s * h], [0.34, -3.3, s * h], p[4]], r * 0.8, steel); // ひじ掛けと座面の横
      }
      rod([side(-1)[fine ? 0 : 1], side(1)[fine ? 0 : 1]], r, steel);
      // 座面と背もたれ
      box(0.04, -3.34, 0, 0.5, w - 0.06, 0.08, seat);
      if (!fine) box(-0.3, -2.98, 0, 0.08, w - 0.06, 0.42, seat);
      else if (padded) {
        for (let i = 0; i < type.seats; i++) box(-0.29, -2.95, (i - (type.seats - 1) / 2) * 0.5, 0.08, 0.44, 0.46, seat);
        box(-0.35, -2.95, 0, 0.05, w - 0.04, 0.1, steel);
      } else {
        for (const y of [-2.82, -3.08]) box(y < -3 ? -0.3 : -0.34, y, 0, 0.05, w - 0.04, 0.16, seat); // 横に渡した板
      }
      if (!fine) {
        if (type.hood) box(0.2, -2.35, 0, 1.0, w + 0.04, 0.75, color(type.hood));
        return;
      }
      box(-0.4, -2.92, 0, 0.02, 0.2, 0.26, color('#eef0f0')); // 番号の板
      // 下ろした安全バー。4 人乗り以上は足置きも付く
      rod([[-0.2, -2.55, -h + 0.05], [0.38, -2.86, -h + 0.05], [0.38, -2.86, h - 0.05], [-0.2, -2.55, h - 0.05]], r * 0.7, steel);
      if (padded) {
        for (const z of [-h * 0.5, h * 0.5]) rod([[0.38, -2.86, z], [0.5, -3.78, z]], r * 0.6, steel);
        rod([[0.5, -3.78, -h * 0.85], [0.5, -3.78, h * 0.85]], r * 0.7, steel);
      }
      if (type.hood) {
        // 下ろしたフード
        const tint = color(type.hood);
        const arc = [[-0.36, -2.3], [-0.2, -2.0], [0.16, -1.93], [0.5, -2.14], [0.68, -2.5], [0.66, -2.92]];
        const z = h + 0.03;
        for (let i = 1; i < arc.length; i++) {
          const [a, b] = [arc[i - 1], arc[i]];
          lifts3d.pushQuad(glass, [...a, -z], [...b, -z], [...b, z], [...a, z], tint, [0, -2.7, 0]);
          for (const s of [-z, z]) lifts3d.pushQuad(glass, [...a, s], [...b, s], [0.05, -2.62, s], [0.05, -2.62, s], tint, [0, -2.7, 0]);
        }
        rod(arc.map(([x, y]) => [x, y, -z]), 0.02, steel);
        rod(arc.map(([x, y]) => [x, y, z]), 0.02, steel);
      }
    }

    function cabin() {
      const form = FORMS[type.form];
      const [length, width, tall] = form.size(type.seats);
      const top = -form.drop;
      const { label, ...paint } = type.paint; // label: 腰板に書く文字
      paint.body ??= '#e9ebea';
      paint.frame ??= paint.body;
      paint.belt ??= paint.body;
      paint.roof ??= paint.frame;
      paint.base ??= '#2b2f33';
      paint.glass ??= '#1b2530';
      paint.ink ??= '#14191d';
      const c = Object.fromEntries(Object.entries(paint).map(([k, v]) => [k, color(v)]));
      const steel = color(type.paint.arm || '#3a3f44');
      const center = [0, top - tall / 2, 0];
      // 高さ t の輪の、辺ごとの両端
      const corner = form.corner;
      const at = (t, scale, u, v) => [u * scale, top - tall * t, v * scale];
      const [L, W] = [length / 2, width / 2];
      const sides = [
        { a: [-L + corner, W], b: [L - corner, W], panels: form.panels },
        { a: [L, W - corner], b: [L, -W + corner], panels: 1 },
        { a: [L - corner, -W], b: [-L + corner, -W], panels: form.panels },
        { a: [-L, -W + corner], b: [-L, W - corner], panels: 1 },
      ];
      const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      let rings = form.rings;
      let bands = form.bands;
      if (!fine) {
        // 遠くの形: 窓・腰・底だけの 3 段
        const from = bands.indexOf('glass');
        const to = bands.lastIndexOf('glass') + 1;
        rings = [rings[0], rings[from], rings[to], rings.at(-1)];
        bands = ['roof', 'glass', type.form === 'round' ? 'belt' : 'body'];
      }
      bands.forEach((band, i) => {
        const [t0, s0] = rings[i];
        const [t1, s1] = rings[i + 1];
        const window = band === 'glass';
        const quad = (buf, p, q, col) => lifts3d.pushQuad(buf, at(t0, s0, ...p), at(t0, s0, ...q), at(t1, s1, ...q), at(t1, s1, ...p), col, center);
        sides.forEach((side, k) => {
          quad(solid, side.b, sides[(k + 1) % 4].a, window ? c.frame : c[band]); // 角
          if (!window || !fine) return quad(solid, side.a, side.b, window ? c.glass : c[band]);
          // 窓と、その間の柱
          const post = 0.05 / Math.hypot(side.b[0] - side.a[0], side.b[1] - side.a[1]);
          for (let n = 0; n < side.panels; n++) {
            const [from, to] = [n / side.panels, (n + 1) / side.panels];
            quad(glass, lerp(side.a, side.b, from + (n ? post : 0)), lerp(side.a, side.b, to - (n < side.panels - 1 ? post : 0)), c.glass);
            if (n) quad(solid, lerp(side.a, side.b, from - post), lerp(side.a, side.b, from + post), c.frame);
          }
        });
      });
      // 腰板の文字。読む向きは、外から見て左から右
      function letters(text, ink) {
        const n = bands.indexOf('body');
        const [[t0, s0], [t1, s1]] = [rings[n], rings[n + 1]];
        const size = (t1 - t0) * tall * 0.5; // 文字の高さ
        const wide = (text.length * 0.86 - 0.14) * size;
        const thick = 0.085 * size;
        for (const { a, b } of sides) {
          const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const put = ([x, y]) => {
            const t = t0 + (t1 - t0) * (0.78 - (y * size) / ((t1 - t0) * tall));
            const s = s0 + ((s1 - s0) * (t - t0)) / (t1 - t0);
            const [u, v] = lerp(a, b, 0.5 + (x * size - wide / 2) / span);
            return at(t, s * 1.012, u, v);
          };
          [...text].forEach((letter, k) => {
            for (const line of GLYPHS[letter] || []) {
              for (let i = 1; i < line.length; i++) {
                const [[x0, y0], [x1, y1]] = [line[i - 1], line[i]];
                const len = Math.hypot(x1 - x0, y1 - y0);
                const [dx, dy] = [((x1 - x0) / len) * thick / size, ((y1 - y0) / len) * thick / size];
                const corners = [[x0 - dx - dy, y0 - dy + dx], [x1 + dx - dy, y1 + dy + dx], [x1 + dx + dy, y1 + dy - dx], [x0 - dx + dy, y0 - dy - dx]];
                lifts3d.pushQuad(solid, ...corners.map(([x, y]) => put([x + k * 0.86, y])), ink, center);
              }
            }
          });
        }
      }
      // 屋根と床
      const lid = (t, s, col) => box(0, top - tall * t, 0, length * s * 0.96, width * s * 0.96, 0.06, col, t === 0 && type.winter ? snow : col);
      lid(0, rings[0][1], c.roof);
      lid(1, rings.at(-1)[1], c.base);

      if (type.form === 'ropeway') {
        // 三角の吊り手と、ワイヤーの上を走る台車
        for (const s of [-1, 1]) rod([[s * length * 0.22, top, 0], [s * 0.35, -0.55, 0]], fine ? 0.13 : 0.16, steel, 4);
        if (fine) rod([[-length * 0.13, top * 0.55, 0], [length * 0.13, top * 0.55, 0]], 0.08, steel, 4);
        box(0, -0.25, 0, length * 0.72, 0.5, 0.42, steel);
      } else if (type.form === 'funitel') {
        for (const s of [-1, 1]) {
          box(0, -0.1, s * ROPES, 0.9, 0.22, 0.3, steel);
          rod([[0, top, s * width * 0.28], [0, top * 0.5, s * ROPES], [0, -0.1, s * ROPES]], 0.08, steel);
        }
      } else {
        box(0, -0.06, 0, 0.62, 0.2, 0.26, steel); // ワイヤーをつかむ金具
        const arm = [[0, -0.1, 0], [0, -0.3, 0.3], [0, -0.75, 0.38], [0, top * 0.72, 0.2], [0, top, 0]];
        rod(fine ? arm : [arm[0], arm[2], arm[4]], 0.07, steel);
      }
      if (!fine) return;
      if (label) letters(label, c.ink);
      if (type.form === 'ropeway') return;
      box(0, top - 0.08, 0, length * 0.55, 0.3, 0.1, steel); // 屋根の上の枠
      // 中のいすと、扉の外のスキー入れ
      for (const s of [-1, 1]) {
        box(s * length * 0.3, top - tall * 0.68, 0, length * 0.2, width * 0.72, 0.1, color('#3b4147'));
        // 板を差す細い筒が並ぶ
        for (const n of [-1, 0, 1]) box(s * length * 0.24 + n * 0.17, top - tall * 0.76, W * 0.96 + 0.05, 0.12, 0.1, tall * 0.3, type.form === 'round' ? c.belt : color('#a4a9ab'));
      }
    }

    const toGeometry = (buf) => {
      if (!buf.pos.length) return null;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nor, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
      return geo;
    };
    return { solid: toGeometry(solid), glass: toGeometry(glass), label };
  }

  // ------------------------------------------------------------------ 動き

  // そのリフトを回る乗り物の種類。色違いが交互に来るリフトは、順に並べる
  function typesOf({ tags, kind, look }, winter) {
    const seats = lifts3d.seatsOf(tags);
    if (kind === 't_bar') return [{ kind }];
    const chair = (n, hood) => ({
      kind: 'chair', seats: Math.min(8, Math.max(1, n)), frame: look.frame || '#666d73', seat: look.seat || '#2b3035',
      hood, chairStyle: look.chairStyle,
    });
    if (kind !== 'chair_lift') {
      const form = look.form || { cable_car: 'ropeway', funitel: 'funitel' }[kind] || (seats >= 10 ? 'round' : 'box');
      const size = form === 'ropeway' ? Math.min(110, seats || 60) : Math.min(12, Math.max(4, seats || 8));
      const cabins = (look.cabins || [{}]).map((paint) => ({ kind: 'cabin', form, seats: size, paint, winter }));
      return look.chairs ? cabins.flatMap((c) => [c, chair(look.chairs), chair(look.chairs)]) : cabins;
    }
    const hood = look.hood || (tags['aerialway:bubble'] === 'yes' ? '#5b6a76' : undefined);
    return [chair(seats || 2, hood)];
  }

  // 速さ (m/秒) と間隔 (m)
  function paceOf({ tags, kind, look, upLength, express }) {
    if (look.pace) return { speed: look.pace[0], gap: look.pace[1] };
    const minutes = parseFloat(tags['aerialway:duration']);
    const measured = minutes > 0 ? upLength / (minutes * 60) : null;
    const [speed, gap] = { cable_car: [7, null], funitel: [5, 90], gondola: [5, 62], t_bar: [2.5, 14] }[kind] || (express ? [4.5, 27] : [2.2, 13]);
    return { speed: measured ? Math.min(7, Math.max(1.5, measured)) : speed, gap };
  }

  // 道のりの点に、いすが着くまでの時間 t (外での速さなら 1m を 1 とする) を付ける。建物の中の乗り場では、ゆっくり動く
  function paced(loop) {
    const SLOW = 4; // 乗り場での、時間のかかり方 (倍)
    let [t, inside] = [0, loop[0].indoor ? 1e3 : 0];
    return loop.map((p, i) => {
      if (i) {
        const ds = p.s - loop[i - 1].s;
        inside = p.indoor && loop[i - 1].indoor ? inside + ds : 0;
        // 出口へ向かって、また速くなる
        let left = 0;
        for (let j = i; j < loop.length && loop[j].indoor && left < 12; j++) left = loop[j].s - p.s;
        if (i > loop.length - 9) left = 12;
        t += ds * (inside ? 1 + (SLOW - 1) * Math.min(1, inside / 12, (left + ds) / 12) : 1);
      }
      return { ...p, t };
    });
  }

  // 乗っている自分のいす用。地図はカメラのすぐ前 (2m ほど) を描かないので、いつも一番手前に描いて、消えないようにする
  function upClose(material) {
    const m = material.clone();
    m.customProgramCacheKey = () => `close-${material.customProgramCacheKey()}`;
    m.onBeforeCompile = (s, renderer) => {
      material.onBeforeCompile(s, renderer);
      s.vertexShader = s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        gl_Position.z = -0.99 * gl_Position.w - 0.0005 * (gl_Position.w - gl_Position.z);`);
    };
    return m;
  }

  // profiles: lifts3d.build の結果の profiles
  function create(THREE, profiles, winter) {
    const group = new THREE.Group();
    const material = night3d.withLamps(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const clear = night3d.withLamps(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, opacity: 0.62, depthWrite: false }));
    const meshes = new Map(); // 形の種類 → { mesh, glass } (glass は同じ場所に描く窓)
    const lifts = profiles.map((p, i) => {
      const types = p.shape ? p.shape.types.map((type) => ({ kind: 'special', shape: p.look.shape, ...type })) : typesOf(p, winter);
      const { speed, gap } = paceOf(p);
      const loop = paced(p.loop);
      const total = loop.at(-1).t;
      const count = gap ? Math.max(2, Math.round(total / (gap * THIN))) : 2; // ロープウェイは 2 台
      const xs = loop.map((q) => q.x);
      const zs = loop.map((q) => q.z);
      return {
        key: p.key,
        types: types.map((type) => ({ type, id: JSON.stringify(type) })),
        shape: p.shape,
        loop,
        upLength: p.upLength,
        seat: p.seat,
        speed,
        total,
        count,
        gap: total / count,
        phase: ((i * 0.37) % 1) * (total / count),
        box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)],
      };
    });

    function meshFor({ type, id }, fine) {
      const key = `${fine ? '近' : '遠'}${id}`;
      if (!meshes.has(key)) {
        const shape = shapeOf(THREE, type, fine);
        const room = lifts.reduce((n, l) => n + (l.types.some((t) => t.id === id) ? l.count : 0), 0);
        const mesh = new THREE.InstancedMesh(shape.solid, material, Math.min(LIMIT, room));
        // 同じ場所に描く、窓と、絵の付いた面 (番号 number は 1 台ずつ違う)
        const number = shape.label && new THREE.InstancedBufferAttribute(new Float32Array(Math.min(LIMIT, room)), 1);
        if (number) shape.label.geometry.setAttribute('number', number);
        const more = [shape.glass && new THREE.InstancedMesh(shape.glass, clear, 1), shape.label && new THREE.InstancedMesh(shape.label.geometry, shape.label.material, 1)].filter(Boolean);
        for (const m of more) m.instanceMatrix = mesh.instanceMatrix;
        const all = [mesh, ...more];
        if (type.state === 'own') for (const m of all) m.material = upClose(m.material);
        for (const m of all) {
          m.frustumCulled = false;
          group.add(m);
        }
        meshes.set(key, { mesh, all, number, room: Math.min(LIMIT, room), n: 0 });
      }
      return meshes.get(key);
    }

    // 上りのワイヤーの上で (x, z) に一番近い所の、乗り場からの道のり (t)
    function alongUp(lift, x, z) {
      let [best, along] = [Infinity, 0];
      for (let i = 1; i < lift.loop.length; i++) {
        const [a, b] = [lift.loop[i - 1], lift.loop[i]];
        if (a.s >= lift.upLength) break;
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const d = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
        if (d < best) [best, along] = [d, a.t + (b.t - a.t) * t];
      }
      return along;
    }

    // eye: カメラの位置 / dt: 前の描画からの秒数 / ride: 乗っているリフト { key, x, z, inside } か null / people: 人を出すか
    function update(eye, dt, ride, people) {
      for (const entry of meshes.values()) entry.n = 0;
      let drawn = 0;
      for (const lift of lifts) {
        const [x0, x1, z0, z1] = lift.box;
        const away = Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x1), Math.max(z0 - eye.z, 0, eye.z - z1));
        const riding = ride?.key === lift.key;
        if (riding) lift.phase = alongUp(lift, ride.x, ride.z);
        else lift.phase += lift.speed * dt;
        lift.phase %= lift.total;
        if (away > REACH) continue;
        const { loop, total } = lift;
        // 先頭のいすの番号 (距離が 0 に一番近いもの) から順に、線の上を一度だけたどる
        const first = Math.ceil(-lift.phase / lift.gap);
        let j = 1;
        for (let i = 0; i < lift.count; i++) {
          const s = lift.phase + (first + i) * lift.gap;
          if (s >= total) break;
          while (loop[j].t < s) j++;
          const own = riding && ride.inside && first + i === 0;
          if (own && !lift.shape) continue; // 自分のいすは視界をふさぐので出さない
          const [a, b] = [loop[j - 1], loop[j]];
          const t = (s - a.t) / (b.t - a.t || 1);
          let x = a.x + (b.x - a.x) * t;
          let y = a.y + (b.y - a.y) * t;
          let z = a.z + (b.z - a.z) * t;
          if (own) {
            // カメラは少し遅れてついてくるので、自分のいすはカメラに合わせる
            const drop = lift.seat;
            if (Math.hypot(x - eye.x, z - eye.z) > 12 || Math.abs(y - drop - eye.y) > 3) continue;
            [x, y, z] = [eye.x, eye.y + drop, eye.z];
          }
          const d = (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2;
          if (d > REACH * REACH) continue;
          const number = (first + i + lift.count) % lift.count; // 何台目か (色違いの並び)
          const type = lift.shape ? lift.shape.pick({ number, up: a.s < lift.upLength, own, people }) : number % lift.types.length;
          const entry = meshFor(lift.types[type], d < NEAR * NEAR);
          if (entry.n >= entry.room) continue;
          if (entry.number) entry.number.array[entry.n] = number * THIN + 1;
          const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const [fx, fz] = [(b.x - a.x) / len, (b.z - a.z) / len];
          entry.mesh.instanceMatrix.array.set([fx, 0, fz, 0, 0, 1, 0, 0, -fz, 0, fx, 0, x, y, z, 1], entry.n * 16);
          entry.n++;
          drawn++;
        }
      }
      for (const { mesh, all, number, n } of meshes.values()) {
        for (const m of all) {
          m.count = n;
          m.visible = n > 0;
        }
        if (!n) continue;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, n * 16);
        mesh.instanceMatrix.needsUpdate = true;
        if (number) number.needsUpdate = true;
      }
      return drawn;
    }

    function dispose() {
      for (const { all } of meshes.values()) {
        for (const m of all) {
          m.geometry.dispose();
          m.dispose();
        }
      }
      material.dispose();
      clear.dispose();
    }
    return { group, update, dispose, lifts };
  }

  return { create };
})();
