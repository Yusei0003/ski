// ---------------------------------------------------------------------------
// 安比高原のビスタクワッド (1988 年、日本ケーブル)。いす・支柱・乗り場・降り場を、1 本だけ特別に作り込む
//
// 形と色は signallift1.com の写真 4 枚 (いすの前と後ろ、支柱 23 番、線の全体、乗り場の中)、駅舎の大きさと場所は
// 国土地理院の航空写真から。大きさは、写真を撮った場所を計算して測った。
//   いす   … 山を見上げて左側が上り。フードの前の下側がクリーム色で「APPI」と番号、後ろに白い横断幕
//            (横断幕の文字は、読めない模様にしてある)
//   支柱   … 亜鉛めっきの四角い柱。番号は麓から数え、駅の口のすぐ外に並ぶ 4 つの滑車の台が 1〜4 番
//            (写真の 23 番は麓から 19 本目。写した場所を計算すると、奥に写る山頂駅の位置が合う)
//   駅舎   … 赤い壁と、平らな屋根。山頂駅の人の出口と、乗り場の人の入口の場所は、写真が無いので見込み
//
// SKI_LIFT_SHAPES は lifts3d.js (支柱) と carriers3d.js (いす) が使う。駅舎は models3d.js の形で、SKI_MODELS に足す。
// ---------------------------------------------------------------------------

(window.SKI_LIFT_SHAPES ||= {}).vista = (() => {
  const STEEL = '#aab2b6';
  const ZINC = '#c6d0d6'; // 支柱の亜鉛めっき
  const PALE = '#c9cfd1';
  const DARK = '#25292c';
  const BLACK = '#191b1d';
  const CREAM = '#ece3c6';
  const SMOKE = '#4f4838';
  const { pushQuad, pushTube } = lifts3d;

  // ------------------------------------------------------------------ 文字の絵 (1 枚にまとめる)

  const SIZE = 1024;
  const PANEL = [0, 0, 1024, 160]; // フードの前の下側。[x, y, 幅, 高さ]
  const BANNER = [0, 168, 1024, 256]; // 横断幕
  const CELL = [64, 28]; // 番号 1 つ分。16 個ずつ、0〜159
  const SETS = { front: 432, plate: 720 }; // 番号の並びの上端。front: クリーム色に紺、plate: 白に黒
  let art = null;

  function texture(THREE) {
    if (art) return art;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    const rect = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 水色の、太い縁どりの無い「APPI」。日に焼けて薄くなっている
    rect(...PANEL, CREAM);
    ctx.strokeStyle = '#58dccc';
    ctx.lineWidth = 21;
    ctx.lineJoin = ctx.lineCap = 'butt';
    const line = (...points) => {
      ctx.beginPath();
      points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
      ctx.stroke();
    };
    const letters = { A: [[[0, 88], [44, 2], [86, 88]], [[18, 64], [72, 64]]], P: [[[11, 88], [11, 11], [66, 11], [66, 50], [11, 50]]], I: [[[11, 0], [11, 88]]] };
    [['A', 345], ['P', 452], ['P', 548], ['I', 642]].forEach(([c, x]) => letters[c].forEach((l) => line(...l.map(([a, b]) => [x + a, 32 + b]))));
    ctx.globalAlpha = 0.16;
    for (let i = 0; i < 26; i++) rect((i * 379) % 1024, (i * 53) % 120, 3, 40, i % 2 ? '#a8895a' : '#ffffff'); // 雨だれ
    ctx.globalAlpha = 1;
    // 白い横断幕。赤と青の文字のような模様と、真ん中に走る人の絵
    rect(...BANNER, '#f3f3f0');
    for (let i = 0; i < 21; i++) {
      if (i > 8 && i < 12) continue;
      const x = 44 + i * 45;
      ctx.fillStyle = ['#c9413c', '#3c5fa8', '#3c5fa8', '#c9413c'][i % 4];
      ctx.fillRect(x, 262, 9, 62);
      if (i % 3) ctx.fillRect(x, 262, 28, 10);
      if (i % 2) ctx.fillRect(x, 288, 24, 10);
      if (i % 3 !== 1) ctx.fillRect(x, 314, 28, 10);
      if (i % 4 === 2) ctx.fillRect(x + 20, 262, 9, 62);
    }
    ctx.lineWidth = 26;
    ctx.lineCap = 'round';
    for (const [color, ...points] of [['#e7b13a', [500, 236], [512, 290]], ['#e7b13a', [512, 262], [566, 236]], ['#3c5fa8', [512, 292], [474, 356]], ['#3c8fb8', [512, 292], [560, 330], [572, 372]], ['#c9413c', [500, 256], [462, 290]]]) {
      ctx.strokeStyle = color;
      line(...points);
    }
    ctx.fillStyle = '#c9413c';
    ctx.beginPath();
    ctx.arc(508, 208, 22, 0, 7);
    ctx.fill();
    // 番号
    for (const [name, back, ink, font] of [['front', CREAM, '#2b4374', 'italic 600 25px Arial, Helvetica, sans-serif'], ['plate', '#f1f2f0', '#1c1f22', '700 24px Arial, Helvetica, sans-serif']]) {
      const top = SETS[name];
      rect(0, top, SIZE, CELL[1] * 10, back);
      ctx.fillStyle = ink;
      ctx.font = font;
      for (let n = 1; n < 160; n++) ctx.fillText(String(n), ((n % 16) + 0.5) * CELL[0], top + (Math.floor(n / 16) + 0.54) * CELL[1]);
    }
    art = new THREE.CanvasTexture(canvas);
    art.colorSpace = THREE.SRGBColorSpace;
    art.anisotropy = 4;
    return art;
  }

  // 絵の付いた面を集める。number の面は、描くときに番号の分だけ絵をずらす
  function sheet() {
    const buf = { pos: [], nor: [], uv: [], moves: [] };
    // corners: 正面から見て [左下, 右下, 右上, 左上]
    const add = (corners, [x, y, w, h], moves = 0) => {
      const [a, b, , d] = corners;
      const [p, q] = [b.map((v, i) => v - a[i]), d.map((v, i) => v - a[i])];
      const n = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
      const len = Math.hypot(...n);
      const at = [[x, y + h], [x + w, y + h], [x + w, y], [x, y]].map(([u, v]) => [u / SIZE, 1 - v / SIZE]);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        buf.pos.push(...corners[i]);
        buf.nor.push(...n.map((v) => v / len));
        buf.uv.push(...at[i]);
        buf.moves.push(moves);
      }
    };
    const cell = (set, n = 0) => [(n % 16) * CELL[0], SETS[set] + Math.floor(n / 16) * CELL[1], CELL[0], CELL[1]];
    const geometry = (THREE) => {
      const geo = new THREE.BufferGeometry();
      for (const [name, size, list] of [['position', 3, buf.pos], ['normal', 3, buf.nor], ['uv', 2, buf.uv], ['moves', 1, buf.moves]]) geo.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
      return geo;
    };
    return { add, cell, geometry };
  }

  // instanced: 番号を 1 台ずつ変える
  function paper(THREE, instanced) {
    const material = night3d.withLamps(new THREE.MeshLambertMaterial({ map: texture(THREE), side: THREE.DoubleSide }));
    if (!instanced) return material;
    const lamps = material.onBeforeCompile;
    material.customProgramCacheKey = () => 'vista-labels';
    material.onBeforeCompile = (s) => {
      lamps(s);
      s.vertexShader = `attribute float moves;\nattribute float number;\n${s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        vMapUv += moves * vec2(mod(number, 16.0) * ${(CELL[0] / SIZE).toFixed(6)}, -floor(number / 16.0) * ${(CELL[1] / SIZE).toFixed(6)});`)}`;
    };
    return material;
  }

  // ------------------------------------------------------------------ いす
  // 進む向きを +x、右を +z、ワイヤーを y = 0 とする。支柱は右側にあるので、吊り手は左 (-z) へふくらむ

  const PIVOT = [-0.06, -2.5]; // フードが回る軸 [x, y]
  const OPEN = 96; // 上げたフードの角度。見上げたときに、空がふさがらない
  const WIDE = 1.2; // 枠の幅の半分
  // 横から見たフードの線 [x, y, 幅の半分]。後ろの下から前の下へ
  const HOOD = [[-0.44, -2.42, 1.1], [-0.37, -2.02, 1.06], [-0.2, -1.84, 0.98], [0.04, -1.77, 0.94], [0.32, -1.82, 0.95], [0.58, -1.98, 1], [0.77, -2.2, 1.05], [0.87, -2.42, 1.1]];

  // 上着・ズボン・板の色と、座る場所 (左から 0〜3)
  const PARTIES = [
    [[1, '#2f9fd0', '#3fb7de', 'board']],
    [[0, '#28407c', '#2a8f86', 'ski'], [2, '#2c7d5b', '#22386b', 'ski'], [3, '#c6d32f', '#1d2126', 'ski']],
    [[1, '#e0662a', '#1d2126', 'board'], [2, '#22262b', '#8a8f94', 'board']],
    [[0, '#c9333a', '#d8d9d6', 'ski'], [1, '#eceff2', '#2b3038', 'ski']],
  ];
  const types = [{ state: 'empty' }, ...PARTIES.map((_, i) => ({ state: 'open', party: i })), { state: 'own' }];

  // そのいすの形の番号 (types の何番目か)。上りには、ところどころに人が乗る
  function pick({ number, up, own, people }) {
    if (own) return types.length - 1;
    if (!up || !people) return 0;
    const dice = (number * 7919 + 13) % 11;
    return dice < 6 ? 1 + (dice % PARTIES.length) : 0;
  }

  function chair(THREE, { type, fine, solid, glass, box, rod }) {
    const color = (hex) => new THREE.Color(hex);
    const [steel, pale, dark, black, cream, smoke] = [STEEL, PALE, DARK, BLACK, CREAM, SMOKE].map(color);
    const open = type.state !== 'empty';
    const turn = ((open ? OPEN : 0) * Math.PI) / 180;
    // フードと一緒に回る点
    const on = (x, y, z) => {
      const [dx, dy] = [x - PIVOT[0], y - PIVOT[1]];
      return [PIVOT[0] + dx * Math.cos(turn) - dy * Math.sin(turn), PIVOT[1] + dx * Math.sin(turn) + dy * Math.cos(turn), z];
    };
    const heart = on(0.2, -2.4, 0);
    const both = (draw) => [-1, 1].forEach(draw);
    const sides = fine ? 6 : 3;

    // ワイヤーをつかむ金具と、案内の小さな車輪
    box(0, 0.02, -0.24, 0.34, 0.56, 0.13, pale);
    if (fine) {
      box(0, 0.1, -0.06, 0.42, 0.14, 0.1, steel);
      rod([[0, 0.06, -0.5], [0.02, 0.26, -0.28]], 0.024, pale, 5);
      rod([[0.02, 0.26, -0.3], [0.02, 0.29, -0.22]], 0.055, dark, 7);
      rod([[0, -0.1, -0.5], [0, -0.1, -0.6]], 0.02, steel, 5);
      rod([[0, -0.1, -0.6], [0, -0.1, -0.67]], 0.085, dark, 9);
      rod([[-0.05, -0.3, -0.5], [-0.05, -0.95, -0.53], [-0.03, -1.3, -0.6], [-0.06, -1.62, -1.1]], 0.009, color('#2b3a78'), 3); // 青い電線
    }
    // 外側を下りて、真ん中へ曲がる吊り手
    const arm = [[0, -0.05, -0.43], [0, -0.96, -0.45], [0, -1.17, -0.41], [0, -1.32, -0.28], [0, -1.38, -0.08]];
    rod(fine ? arm : [arm[0], arm[1], arm[4]], 0.052, steel, fine ? 8 : 3);
    box(0, -1.42, 0, 0.2, 0.27, 0.27, pale);
    // 角の丸い枠
    const bail = (s) => [[0, -1.45, s * 0.12], [0, -1.43, s * 0.78], [0, -1.46, s * 0.92], [-0.01, -1.54, s * 1.03], [-0.02, -1.66, s * 1.1], [-0.05, -1.95, s * 1.16], [-0.1, -2.4, s * WIDE], [-0.13, -2.74, s * WIDE], [-0.13, -2.94, s * 1.14]];
    both((s) => rod(fine ? bail(s) : [0, 1, 5, 8].map((i) => bail(s)[i]), 0.034, steel));
    // 座面の下の枠
    both((s) => rod([[-0.3, -2.97, s * 1.12], [0.4, -2.98, s * 1.12]], 0.03, steel));
    for (const x of [-0.3, 0.4]) rod([[x, -2.975, -1.12], [x, -2.975, 1.12]], 0.03, steel);
    box(0.03, -2.9, 0, 0.58, 2.14, 0.09, dark);
    // 背もたれ: 前はクリーム色、後ろは上がクリーム色の帯、下は黒く、縦の棒が 3 本
    const slab = (x0, y0, x1, y1, half, col, facing) => pushQuad(solid, [x0, y0, -half], [x0, y0, half], [x1, y1, half], [x1, y1, -half], col, [(x0 + x1) / 2 - facing, (y0 + y1) / 2, 0]);
    slab(-0.25, -2.85, -0.36, -2.46, 1.06, color('#c9bf9e'), 1);
    slab(-0.38, -2.62, -0.42, -2.47, 1.06, cream, -1);
    slab(-0.3, -2.88, -0.38, -2.62, 1.06, dark, -1);
    if (fine) {
      for (const z of [-0.54, 0, 0.54]) rod([[-0.32, -2.92, z], [-0.42, -2.6, z]], 0.02, steel, 4);
      rod([[-0.13, -2.44, -WIDE], [-0.44, -2.46, -1.08], [-0.46, -2.46, 1.08], [-0.13, -2.44, WIDE]].map((p) => p), 0.022, pale); // 背中を渡る管
      both((s) => box(-0.05, -2.56, s * 1.13, 0.16, 0.05, 0.42, black));
    }

    // フードの前の下側の、クリーム色の板
    const apron = [[0.88, -2.45, 1.05], [0.876, -2.62, 1.03], [0.85, -2.76, 0.99], [0.8, -2.81, 0.94]];
    const surface = (list, rows, col, grow = 0) => {
      for (let i = 1; i < rows.length; i++) {
        const [a, b] = [rows[i - 1], rows[i]];
        pushQuad(list, on(a[0] + grow, a[1], -a[2]), on(a[0] + grow, a[1], a[2]), on(b[0] + grow, b[1], b[2]), on(b[0] + grow, b[1], -b[2]), col, heart);
      }
    };
    surface(solid, fine ? apron : [apron[0], apron[3]], cream);
    both((s) => pushQuad(solid, on(0.88, -2.45, s * 1.05), on(0.84, -2.78, s * 0.98), on(0.58, -2.76, s * 1.06), on(0.6, -2.45, s * 1.11), cream, heart));
    if (fine) {
      // 丸みのあるフード。側面は、軸へ向かって閉じる
      const inner = HOOD.map(([x, y, w]) => [x, y, w - 0.12]);
      const outer = HOOD.map(([x, y, w]) => [0.2 + (x - 0.2) * 0.9, -2.42 + (y + 2.42) * 0.86, w + 0.03]);
      for (let i = 1; i < HOOD.length; i++) {
        const [a, b, c, d] = [inner[i - 1], inner[i], outer[i - 1], outer[i]];
        pushQuad(glass, on(a[0], a[1], -a[2]), on(b[0], b[1], -b[2]), on(b[0], b[1], b[2]), on(a[0], a[1], a[2]), smoke, heart);
        both((s) => {
          pushQuad(glass, on(a[0], a[1], s * a[2]), on(b[0], b[1], s * b[2]), on(d[0], d[1], s * d[2]), on(c[0], c[1], s * c[2]), smoke, heart);
          const axis = on(0.18, -2.42, s * 1.12);
          pushQuad(glass, on(c[0], c[1], s * c[2]), on(d[0], d[1], s * d[2]), axis, axis, smoke, heart);
        });
      }
      // 黒い縁と、下の端の銀色の管
      both((s) => rod(HOOD.map(([x, y, w]) => on(x, y - 0.03, s * (w - 0.02))), 0.024, black, 5));
      rod([on(0.05, -1.765, -0.93), on(0.05, -1.765, 0.93)], 0.024, black, 5);
      rod([on(-0.44, -2.43, -1.02), on(-0.44, -2.43, 1.02)], 0.022, pale);
      rod([on(0.2, -2.43, -1.14), on(0.72, -2.43, -1.13), on(0.88, -2.43, -1.02), on(0.89, -2.43, 1.02), on(0.72, -2.43, 1.13), on(0.2, -2.43, 1.14)], 0.022, pale);
      // 黒い帯 2 本と、中の黄色い注意書き
      both((s) => {
        const strap = [[0.775, -2.14], [0.925, -2.42], [0.905, -2.68]];
        for (let i = 1; i < 3; i++) {
          const [a, b] = [strap[i - 1], strap[i]];
          pushQuad(solid, on(a[0], a[1], s * 0.5 - 0.035), on(a[0], a[1], s * 0.5 + 0.035), on(b[0], b[1], s * 0.5 + 0.035), on(b[0], b[1], s * 0.5 - 0.035), black, heart);
        }
      });
      if (!open) pushQuad(solid, [0.765, -2.27, -0.42], [0.765, -2.27, 0.42], [0.825, -2.41, 0.42], [0.825, -2.41, -0.42], color('#f0b81e'), [0, -2.4, 0]);
    } else {
      surface(solid, [HOOD[7], HOOD[5], HOOD[3]], color('#57513f'));
      surface(solid, [HOOD[3], HOOD[1], HOOD[0]], color('#57513f'));
      both((s) => pushQuad(solid, on(-0.4, -2.42, s * 1.08), on(0.04, -1.8, s * 0.96), on(0.58, -1.98, s), on(0.86, -2.42, s * 1.08), color('#4d4839'), heart));
      pushQuad(solid, on(-0.46, -2.36, -0.78), on(-0.46, -2.36, 0.78), on(-0.4, -2.0, 0.78), on(-0.4, -2.0, -0.78), color('#e8e8e6'), heart);
    }

    // 安全バーと足置き。空いているいすでは、座面の前に畳んである
    if (open) {
      if (fine) {
        rod([[-0.05, -2.5, -1.06], [0.44, -2.6, -1.06], [0.44, -2.6, 1.06], [-0.05, -2.5, 1.06]], 0.022, pale);
        both((s) => rod([[0.44, -2.6, s * 0.5], [0.56, -3.44, s * 0.5]], 0.02, pale));
      }
      both((s) => rod([[0.56, -3.46, s * 0.08], [0.56, -3.46, s * 0.92]], 0.032, black, 4));
    } else if (fine) {
      both((s) => {
        box(0.5, -3.02, s * 0.5, 0.1, 0.62, 0.035, black);
        rod([[0.38, -2.9, s * 0.5], [0.5, -3.01, s * 0.5]], 0.022, pale, 4);
      });
    }

    for (const [seat, jacket, pants, gear] of type.state === 'own' ? [[1.5, null, '#2a3038', 'ski']] : PARTIES[type.party] || []) rider((seat - 1.5) * 0.53, jacket, pants, gear);

    // 座っている人。jacket が無ければ、自分の足だけ
    function rider(z, jacket, pants, gear) {
      const [top, legs, boot] = [jacket && color(jacket), color(pants), color('#22262a')];
      if (!fine) {
        box(-0.1, -2.5, z, 0.3, 0.42, 0.66, top);
        box(-0.08, -2.05, z, 0.24, 0.24, 0.26, boot);
        box(0.2, -2.78, z, 0.5, 0.36, 0.17, legs);
        box(0.46, -3.1, z, 0.16, 0.34, 0.6, legs);
        box(0.55, -3.44, z, gear === 'ski' ? 1.6 : 0.3, gear === 'ski' ? 0.3 : 1.35, 0.05, boot);
        return;
      }
      both((s) => {
        rod([[-0.1, -2.78, z + s * 0.1], [0.4, -2.73, z + s * 0.13]], 0.085, legs, 7);
        rod([[0.4, -2.73, z + s * 0.13], [0.48, -3.16, z + s * 0.14]], 0.068, legs, 7);
        box(0.52, -3.3, z + s * 0.14, 0.3, 0.12, 0.24, boot);
        if (gear === 'ski') {
          box(0.56, -3.43, z + s * 0.14, 1.62, 0.09, 0.025, color('#d7dce0'));
          box(1.4, -3.405, z + s * 0.14, 0.16, 0.08, 0.025, color('#c9473f'));
        }
        if (!top) return;
        rod([[-0.16, -2.34, z + s * 0.19], [0.06, -2.56, z + s * 0.25]], 0.06, top, 6);
        rod([[0.06, -2.56, z + s * 0.25], [0.38, -2.58, z + s * 0.2]], 0.05, top, 6);
        box(0.43, -2.57, z + s * 0.19, 0.1, 0.1, 0.1, boot);
      });
      if (gear === 'board') box(0.56, -3.44, z, 0.27, 1.5, 0.03, color('#3b4552'));
      if (!top) return;
      rod([[-0.1, -2.84, z], [-0.14, -2.6, z], [-0.17, -2.32, z]], 0.175, top, 8);
      // 頭: ヘルメットとゴーグル
      rod([[-0.13, -2.2, z], [-0.11, -2.14, z], [-0.1, -1.97, z]], 0.12, color('#33393f'), 8);
      box(0.02, -2.08, z, 0.05, 0.19, 0.09, color('#d98b2f'));
      box(0.01, -2.17, z, 0.05, 0.13, 0.08, color('#d9a98a'));
    }

    if (!fine) return null;
    // 文字の付いた面。前から見ると右が -z、後ろから見ると右が +z
    const labels = sheet();
    const front = (z0, z1, y0, y1) => {
      const x = (y) => 0.876 + 0.024 * (y + 2.62) + 0.012;
      return [on(x(y0), y0, z0), on(x(y0), y0, z1), on(x(y1), y1, z1), on(x(y1), y1, z0)];
    };
    labels.add(front(0.98, -0.98, -2.615, -2.462), [0, 0, 1024, 88]);
    const low = (y) => 0.876 + ((y + 2.62) * 0.026) / 0.14 + 0.012;
    labels.add([on(low(-2.74), -2.74, 0.95), on(low(-2.74), -2.74, -0.95), on(low(-2.62), -2.62, -1), on(low(-2.62), -2.62, 1)], [16, 88, 992, 68]);
    labels.add([on(low(-2.755), -2.755, -0.62), on(low(-2.755), -2.755, -0.92), on(low(-2.625), -2.625, -0.92), on(low(-2.625), -2.625, -0.62)].map(([x, y, z]) => [x + 0.008 * Math.cos(turn), y + 0.008 * Math.sin(turn), z]), labels.cell('front'), 1);
    const back = (y) => -0.44 + ((y + 2.42) * 0.07) / 0.4 - 0.016;
    labels.add([on(back(-2.38), -2.38, -0.78), on(back(-2.38), -2.38, 0.78), on(back(-2.02), -2.02, 0.78), on(back(-2.02), -2.02, -0.78)], BANNER);
    // 吊り手の四角い金具の番号
    labels.add([[-0.106, -1.5, -0.1], [-0.106, -1.5, 0.1], [-0.106, -1.4, 0.1], [-0.106, -1.4, -0.1]], labels.cell('plate'), 1);
    return { geometry: labels.geometry(THREE), material: paper(THREE, true) };
  }

  // ------------------------------------------------------------------ 支柱

  const ARM = -0.1; // 腕の真ん中の高さ (ワイヤーから)
  const FRAME = 1.72; // 腕の上の枠の高さ (ワイヤーから)
  const FIRST = 5; // 麓から 1 本目の支柱の番号
  const RUNS = Array.from({ length: 11 }, (_, i) => 15 + i); // コースのすぐ横に立つ支柱 (麓から何本目か)。滑ってくる山側に、赤いマットを巻く
  let numbers = sheet();

  // 1 本分。spot(前, 右, 高さ) → 座標
  function tower(THREE, buf, { spot, f, ground, foot, cable, half, winter, index }) {
    const color = (hex) => new THREE.Color(hex);
    const [steel, shade, seam, snow] = [color(ZINC), color('#b5bfc6'), color('#8f9aa1'), color('#f4f7fb')];
    const top = cable + ARM - 0.22;
    const tall = top - ground;
    const width = (y) => 0.5 - 0.22 * Math.min(1, Math.max(0, (y - ground) / tall)); // 柱の幅の半分
    const corner = (i, y, grow = 0) => {
      const [a, b] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][i % 4];
      return spot(a * (width(y) + grow), b * (width(y) + grow), y);
    };
    const middle = spot(0, 0, (ground + cable) / 2);
    const wrap = (y0, y1, grow, cols) => {
      for (let i = 0; i < 4; i++) pushQuad(buf, corner(i, y0, grow), corner(i + 1, y0, grow), corner(i + 1, y1, grow), corner(i, y1, grow), cols[i % 2], [middle[0], (y0 + y1) / 2, middle[2]]);
    };
    wrap(foot, top, 0, [shade, steel]);
    const flange = ground + 1.35;
    wrap(flange - 0.05, flange + 0.05, 0.11, [seam, seam]);
    for (const s of [-1, 1]) pushQuad(buf, spot(s * (width(ground) + 0.012), -0.02, ground), spot(s * (width(ground) + 0.012), 0.02, ground), spot(s * (width(top) + 0.012), 0.02, top), spot(s * (width(top) + 0.012), -0.02, top), seam, middle);
    // 山側のはしご
    const rung = (y, b) => spot(width(y) + 0.14, b, y);
    for (const b of [0, 0.34]) pushTube(buf, rung(ground + 2.2, b), rung(top + 0.3, b), 0.022, steel, 3);
    for (let y = ground + 2.4; y < top; y += 0.42) pushQuad(buf, rung(y, 0), rung(y, 0.34), rung(y + 0.04, 0.34), rung(y + 0.04, 0), seam, middle);
    // 腕と、その上の W 形の枠
    lifts3d.pushBox(buf, spot(0, 0, cable + ARM), f, 0.44, half * 2 - 0.5, 0.42, steel, winter ? snow : steel);
    lifts3d.pushBox(buf, spot(0, 0, cable + FRAME), f, 0.2, half * 2 + 0.3, 0.17, steel, winter ? snow : steel);
    for (const s of [-1, 1]) {
      pushTube(buf, spot(0, s * 1.34, cable + 0.1), spot(0, s * 2.42, cable + FRAME - 0.06), 0.075, steel, 4);
      pushTube(buf, spot(0, s * 1.34, cable + 0.1), spot(0, s * 0.12, cable + FRAME - 0.06), 0.075, steel, 4);
      pushTube(buf, spot(0, s * width(top), top - 0.55), spot(0, s * 1.25, top + 0.05), 0.09, shade, 4);
    }
    if (winter && RUNS.includes(index)) {
      // 赤いマット。上下をロープで縛る
      const AROUND = [0, 1, 2, 7, 8, 9]; // 麓側は開いている
      const ring = (y, r) => Array.from({ length: 10 }, (_, i) => spot(Math.cos((i / 10) * Math.PI * 2) * r, Math.sin((i / 10) * Math.PI * 2) * r, y));
      const [red, rope, lid] = [color('#d9282f'), color('#f0e9e2'), color('#a81d24')];
      const band = (y0, y1, r, col) => {
        const [a, b] = [ring(y0, r), ring(y1, r)];
        for (const i of AROUND) pushQuad(buf, a[i], a[(i + 1) % 10], b[(i + 1) % 10], b[i], col, [middle[0], (y0 + y1) / 2, middle[2]]);
      };
      band(foot, ground + 1.75, 0.76, red);
      for (const y of [0.55, 1.35]) band(ground + y, ground + y + 0.05, 0.77, rope);
      const edge = ring(ground + 1.75, 0.76);
      for (const i of AROUND) pushQuad(buf, edge[i], edge[i + 1] || edge[0], spot(0, 0, ground + 1.75), spot(0, 0, ground + 1.75), lid, [middle[0], ground, middle[2]]);
    }
    // 麓から見える面の、番号の札
    if (index === 1) numbers = sheet();
    const y = top - 0.62;
    const out = -width(y - 0.15) - 0.03;
    numbers.add([spot(out, -0.24, y - 0.3), spot(out, 0.24, y - 0.3), spot(out, 0.24, y), spot(out, -0.24, y)], numbers.cell('plate', FIRST - 1 + index));
  }

  const signs = (THREE) => new THREE.Mesh(numbers.geometry(THREE), paper(THREE, false));

  // 近くで見る細かい形。head … 腕のまわり、train … 右側の滑車の列 (左は半回転させて使う)
  function towerParts(THREE) {
    const color = (hex) => new THREE.Color(hex);
    const [steel, pale, dark, mesh, white] = [ZINC, '#dfe5e7', '#2a2e31', '#b9c3c8', '#eceeed'].map(color);
    const head = { pos: [], nor: [], col: [] };
    const train = { pos: [], nor: [], col: [] };
    const box = (buf, x, y, z, length, width, height, col) => lifts3d.pushBox(buf, [x, y, z], [1, 0], length, width, height, col);
    for (const s of [-1, 1]) {
      // 腕の下の、網の足場 2 段と手すり
      box(head, 0, -0.46, s * 1.72, 2.3, 0.56, 0.06, mesh);
      box(head, 0, -0.92, s * 1.55, 1.5, 0.56, 0.06, mesh);
      for (const x of [-0.75, 0.75]) pushTube(head, [x, -0.95, s * 1.28], [x, 0.75, s * 1.28], 0.028, steel, 4);
      pushTube(head, [-0.75, 0.72, s * 1.28], [0.75, 0.72, s * 1.28], 0.024, steel, 4);
      box(head, 0, -0.66, s * 1.28, 0.14, 0.14, 0.62, dark);
      // 腕の先の金具
      box(head, 0, 0.02, s * 2.14, 0.8, 0.34, 0.44, steel);
      box(head, 0, 0.27, s * 2.1, 0.92, 0.42, 0.05, pale);
      for (const x of [-0.36, 0.36]) box(head, x, 0.34, s * 2.1, 0.08, 0.08, 0.12, color('#8a5a3c'));
    }
    // 上りの側に下がる、白い拡声器
    pushTube(head, [0, FRAME, -1.12], [0, 1.42, -1.12], 0.025, steel, 4);
    box(head, 0, 1.22, -1.12, 0.34, 0.36, 0.4, white);
    // 真ん中の線を留める金具
    for (const z of [-0.3, 0, 0.3]) pushTube(head, [0, 0.1, z], [0, 0.42, z], 0.02, dark, 3);

    // 滑車: 黒いゴムの輪と、銀色の面
    const wheels = 8;
    for (let i = 0; i < wheels; i++) {
      const x = (i - (wheels - 1) / 2) * 0.5;
      const [y, r] = [-0.27, 0.23];
      pushTube(train, [x, y, -0.06], [x, y, 0.06], r, dark, 12);
      for (const z of [-0.064, 0.064]) {
        const ring = (n) => [x + Math.cos((n / 8) * Math.PI * 2) * r * 0.78, y + Math.sin((n / 8) * Math.PI * 2) * r * 0.78, z];
        for (const n of [0, 2, 4, 6]) pushQuad(train, [x, y, z], ring(n), ring(n + 1), ring(n + 2), pale, [x, y, 0]);
      }
    }
    for (const x of [-1.5, -0.5, 0.5, 1.5]) box(train, x, -0.27, -0.1, 0.62, 0.03, 0.12, pale);
    for (const x of [-1, 1]) box(train, x, -0.36, -0.14, 1.1, 0.04, 0.16, steel);
    box(train, 0, -0.3, -0.2, 2.2, 0.07, 0.22, steel);
    for (const x of [-2.02, 2.02]) box(train, x, 0.02, 0.1, 0.05, 0.03, 0.36, dark);
    return { head, train };
  }

  // 支柱から支柱へ張った線。side: 中心から右へ m、up: ワイヤーから上へ m、slack: たるみ
  const cords = [
    { side: -0.3, up: 0.42, slack: 0.022, size: 0.045 },
    { side: 0, up: 0.42, slack: 0.027, size: 0.045 },
    { side: 0.3, up: 0.42, slack: 0.019, size: 0.045 },
    { side: -2.5, up: FRAME, slack: 0.012, size: 0.014 },
  ];

  return { types, pick, chair, tower, towerParts, signs, cords };
})();

// ------------------------------------------------------------------ 駅舎
// 原点は、線が建物の壁を出る所。u は線の外へ向かう向き、v はその左 (m)

window.SKI_MODELS.appi.push(
  ...(() => {
    const RED = '#ee7376';
    const BLUE = '#8fb5c6'; // 機械の枠の水色
    const NAVY = '#24527f';
    const WOOL = '#8c867a'; // 日の当たらない、中の壁
    const ROOF = '#aba39d';
    const SNOWY = '#bcc5cf'; // 建物の中の、踏み固められた雪
    const H = 3.6; // 床からワイヤーまで (resorts.js の platform と同じ)
    const R = 2.6; // 滑車の半径

    function art(kit) {
      const { texture } = kit;
      texture('vi-ribs', { size: [4, 4], scale: 24, light: 1.25, draw(c, r) { r(0, 0, 4, 4, '#ffffff'); for (let x = 0; x < 4; x += 0.4) { r(x, 0, 0.1, 4, '#dcd2d2'); r(x + 0.1, 0, 0.05, 4, '#efeaea'); } for (let i = 0; i < 26; i++) { c.globalAlpha = 0.07; r((i * 1.37) % 4, (i * 0.73) % 3, 0.25, 1.4, '#7a5a50'); } c.globalAlpha = 1; } });
      texture('vi-roof', { size: [12, 12], scale: 22, light: 1.2, draw(c, r, n) {
        r(0, 0, 12, 12, ROOF);
        for (let i = 0; i < 90; i++) { c.globalAlpha = 0.2; r(n() * 12, Math.floor(n() * 40) * 0.3, 1 + n() * 4, 0.3, ['#8b7f78', '#c9c2bd', '#9c7f74'][i % 3]); }
        c.globalAlpha = 1;
        for (let y = 0; y < 12; y += 0.6) r(0, y, 12, 0.05, '#8d857f');
      } });
      texture('vi-roof-snow', { size: [12, 12], scale: 22, light: 1.15, draw(c, r, n) {
        r(0, 0, 12, 12, '#eef3f8');
        for (let i = 0; i < 120; i++) {
          const [x, y] = [n() * 12, n() * 12];
          for (let k = 0; k < 30; k++) { c.globalAlpha = 0.2 + n() * 0.35; r(x + (n() - 0.5) * 2.6, y + (n() - 0.5) * 0.9, 0.15 + n() * 0.7, 0.06 + n() * 0.12, ['#a39a93', '#b9b1ab', '#8f827a'][k % 3]); }
        }
        c.globalAlpha = 1;
      } });
      texture('vi-window', { size: [2, 1.4], scale: 48, light: 1.2, draw(c, r) { r(0, 0, 2, 1.4, '#f3f3ef'); for (const x of [0, 1]) for (const y of [0, 0.7]) r(x + 0.07, y + 0.07, 0.86, 0.56, y ? '#55666f' : '#3d4a52'); }, glow(c, r) { for (const x of [0, 1]) for (const y of [0, 0.7]) r(x + 0.07, y + 0.07, 0.86, 0.56, '#caa05c'); } });
      texture('vi-sign', { size: [3.2, 1], scale: 110, light: 1.25, repeat: false, draw(c, r) {
        r(0, 0, 3.2, 1, '#23409a');
        c.save(); c.scale(1, -1); c.textAlign = 'center'; c.textBaseline = 'middle';
        [['運転速度5m/秒のリフト', -0.79, '#ffffff', 0.235], ['乗車中セフティバー(足掛け)を', -0.49, '#ffd94a', 0.205], ['上げないで下さい', -0.2, '#ffd94a', 0.215]].forEach(([text, y, ink, size]) => { c.fillStyle = ink; c.font = `800 ${size}px "Hiragino Sans", "Noto Sans CJK JP", "Yu Gothic", sans-serif`; c.fillText(text, 1.6, y, 3.05); });
        c.restore();
      }, glow(c, r) { r(0, 0, 3.2, 1, '#1b2f6c'); } });
      texture('vi-panel', { size: [0.9, 2.1], scale: 60, light: 1.05, draw(c, r) { r(0, 0, 0.9, 2.1, '#cfcfc8'); r(0, 0, 0.02, 2.1, '#8f8f88'); r(0.44, 0.06, 0.015, 1.98, '#a5a59e'); r(0, 0, 0.9, 0.12, '#8d8d86'); for (const x of [0.14, 0.58]) { r(x, 1.62, 0.17, 0.17, '#2b2f33'); r(x + 0.02, 1.68, 0.13, 0.09, '#e8e6dc'); r(x + 0.05, 1.45, 0.05, 0.05, '#b8372f'); } r(0.38, 0.95, 0.05, 0.16, '#5b5e60'); } });
    }

    // 駅の中の機械。far: 滑車の真ん中までの奥行き (m)、side: 乗る側 (+1 なら v の正の側)、z0: 床の高さ
    function machinery(kit, { far, side, z0 }) {
      const { box, beam, face, flat, close } = kit;
      const w = -far;
      const wheel = (r, z) => Array.from({ length: 24 }, (_, i) => [w + Math.cos((i / 24) * Math.PI * 2) * r, Math.sin((i / 24) * Math.PI * 2) * r, z]);
      // 大きな滑車: 黒い縁と、水色の輪、下の羽根と白い軸
      const disc = (r, z, color, up) => face(wheel(r, z), { color, out: [0, 0, up] });
      const [rim, rim2] = [wheel(R + 0.03, H - 0.12), wheel(R + 0.03, H + 0.12)];
      for (let i = 0; i < 24; i++) { const k = (i + 1) % 24; face([rim[i], rim[k], rim2[k], rim2[i]], { color: '#24282b', out: [Math.cos(((i + 0.5) / 24) * Math.PI * 2), Math.sin(((i + 0.5) / 24) * Math.PI * 2), 0] }); }
      disc(R, H - 0.1, BLUE, -1);
      disc(R, H + 0.1, '#7ea4b6', 1);
      // 縦に長い 2 本の梁と、横の梁
      for (const s of [-1, 1]) {
        beam([w - 3.4, s * 1.55, H + 1.25], [-0.6, s * 1.55, H + 1.25], 0.5, '#84a9ba');
        beam([w - 0.5, s * (R + 0.45), H + 0.42], [-0.2, s * (R + 0.45), H + 0.42], 0.2, BLUE); // いすが載るレール
      }
      for (let i = 0; i <= 10; i++) {
        const t = [i, i + 1].map((k) => Math.PI / 2 + (k / 11) * Math.PI);
        beam(...t.map((a) => [w - 0.5 + Math.cos(a) * (R + 0.45), Math.sin(a) * (R + 0.45), H + 0.42]), 0.2, BLUE);
      }
      for (let u = w - 2.8; u < -1; u += 5.2) beam([u, -4.4, H + 1.7], [u, 4.4, H + 1.7], 0.34, '#8b8fae');
      // 奥の、くの字に曲がった 2 本の脚
      for (const s of [-1, 1]) {
        beam([w - 0.9, s * 1.15, z0], [w - 0.9, s * 1.15, 2.45], 0.5, BLUE);
        beam([w - 0.9, s * 1.15, 2.4], [w - 0.9, s * 1.95, 3.2], 0.46, BLUE);
        box(w - 1.3, w - 0.5, s * 1.15 - 0.42, s * 1.15 + 0.42, z0, z0 + 0.1, '#6f93a3');
      }
      beam([w - 0.9, -1.2, 2.45], [w - 0.9, 1.2, 2.45], 0.3, BLUE);
      // 紺色の機械の塊と、出口まで続く柱
      box(w + 3.2, w + 7.6, -0.95, 0.95, z0, 3.1, NAVY, '#2c6294');
      box(w + 4, w + 6.4, -0.6, 0.6, 3.1, 4.5, '#2b5f90');
      for (let u = w + 10; u < -1; u += 4.6) {
        beam([u, 0, z0], [u, 0, H + 1.1], 0.62, NAVY);
        beam([u, -3, H + 0.75], [u, 3, H + 0.75], 0.26, BLUE);
      }
      // 雪の通路と、黒い杭・黄色い鎖
      const lane = (a, b) => (side > 0 ? [a, b] : [-b, -a]);
      flat(kit.rect(w - 3, 0.2, ...lane(0.95, 5.3)), z0 + 0.12, { color: kit.winter ? SNOWY : '#77736c' });
      close(() => {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const at = (r, z) => [w + Math.cos(a) * r, Math.sin(a) * r, z];
          face([at(0.4, H - 0.1), at(R - 0.25, H - 0.1), at(R - 0.25, H - 0.16), at(0.4, H - 0.62)], { color: '#a3c6d4', out: [-Math.sin(a), Math.cos(a), 0] });
          const b = a + Math.PI / 6;
          const hole = Array.from({ length: 8 }, (_, k) => [w + Math.cos(b) * 1.5 + Math.cos((k / 8) * 6.283) * 0.3, Math.sin(b) * 1.5 + Math.sin((k / 8) * 6.283) * 0.3, H - 0.112]);
          face(hole, { color: '#33444d', out: [0, 0, -1] });
        }
        for (const [r, a, b, color] of [[0.62, H - 0.66, H - 0.56, BLUE], [0.38, H - 1.05, H - 0.66, '#dfe3ea'], [0.3, H - 1.12, H - 1.05, '#4f9ac4']]) {
          for (let k = 0; k < 10; k++) {
            const [p, q] = [k, k + 1].map((n) => [w + Math.cos((n / 10) * 6.2832) * r, Math.sin((n / 10) * 6.2832) * r]);
            face([[...p, a], [...q, a], [...q, b], [...p, b]], { color, out: [p[0] - w, p[1], 0] });
          }
          face(Array.from({ length: 10 }, (_, k) => [w + Math.cos((k / 10) * 6.2832) * r, Math.sin((k / 10) * 6.2832) * r, a]), { color, out: [0, 0, -1] });
        }
        const v = side * 0.85;
        for (let u = w + 1; u < -0.5; u += 2.4) {
          beam([u, v, z0], [u, v, z0 + 1], 0.07, '#1c1e20');
          if (u + 2.4 < -0.5) for (const [a, b] of [[0, 0.5], [0.5, 1]]) beam([u + 2.4 * a, v, z0 + 0.9 - (a ? 0.2 : 0)], [u + 2.4 * b, v, z0 + 0.9 - (b < 1 ? 0.2 : 0)], 0.035, '#e7b81f');
        }
        // 網の足場
        for (const s of [-1, 1]) for (let u = w + 9; u < -3; u += 6) box(u, u + 2.6, s * 3.35 - 0.35, s * 3.35 + 0.35, H + 0.72, H + 0.78, '#7d9aa6');
      });
    }

    // 出口のすぐ外に並ぶ、ワイヤーの向きを変える 4 つの滑車の台 (航空写真)。rise: 線の傾き、posts: 壁からの距離
    function sheaves(kit, rise, posts) {
      const { beam, box, close } = kit;
      const end = posts.at(-1) + 1;
      for (const s of [-1, 1]) {
        for (const u of posts) {
          const z = H + 0.25 + u * rise;
          beam([u, s * 1.55, z - 8], [u, s * 1.55, z + 0.1], 0.34, '#a3abaf');
          beam([u, s * 1.55, z - 0.1], [u, s * R, z - 0.1], 0.22, '#a3abaf');
        }
        beam([0.6, s * (R - 0.16), H - 0.1 + 0.6 * rise], [end, s * (R - 0.16), H - 0.1 + end * rise], 0.2, '#b3babd');
        close(() => {
          for (let u = 1; u < end; u += 0.52) {
            const z = H - 0.14 + u * rise;
            for (let k = 0; k < 8; k++) {
              const [p, q] = [k, k + 1].map((n) => [u + Math.cos((n / 8) * 6.2832) * 0.23, z + Math.sin((n / 8) * 6.2832) * 0.23]);
              kit.face([[p[0], s * R - 0.06, p[1]], [q[0], s * R - 0.06, q[1]], [q[0], s * R + 0.06, q[1]], [p[0], s * R + 0.06, p[1]]], { color: '#2a2e31', out: [p[0] - u, 0, p[1] - z] });
            }
            box(u - 0.14, u + 0.14, s * R - 0.07, s * R + 0.07, z - 0.14, z + 0.14, '#c3c9cb');
          }
        });
      }
      for (const u of posts) beam([u, -1.7, H + 0.35 + u * rise], [u, 1.7, H + 0.35 + u * rise], 0.3, '#a3abaf');
    }

    // 壁。外は赤い波板、内側は暗い色。p から q へ歩いて右手が外
    function shell(kit, p, q, z0, z1, { base, paint = 'vi-ribs', color = RED, ref, shift } = {}) {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const n = [((p[1] - q[1]) / len) * 0.18, ((q[0] - p[0]) / len) * 0.18]; // 内側へ
      kit.wall(p, q, z0, z1, { paint, color, ref, shift });
      const inner = (a) => [a[0] + n[0], a[1] + n[1]];
      kit.face([[...inner(p), Math.max(-0.2, [].concat(z0)[0])], [...inner(q), Math.max(-0.2, [].concat(z0).at(-1))], [...inner(q), [].concat(z1).at(-1)], [...inner(p), [].concat(z1)[0]]], { color: WOOL, out: [n[0], n[1], 0] });
      if (base) kit.wall([p[0] - n[0] * 0.2, p[1] - n[1] * 0.2], [q[0] - n[0] * 0.2, q[1] - n[1] * 0.2], z0, base, { color: '#6d3a3c' });
    }

    const base = {
      name: 'ビスタクワッド 山麓', at: [140.985689, 39.97769], heading: 260.3, replaces: [261593008],
      levels: { ground: [[0, 0], [-10, 0], [-20, 0]] },
      clear: [[[-49, -23], [4, -23], [4, 11], [-49, 11]]],
      build(kit) {
        art(kit);
        const { wall, face, flat, slope, box, beam, close } = kit;
        const z0 = 0.3;
        const [S, N, M] = [7.4, -19.6, -8.8]; // 南の壁、広い所の北の壁、奥の細い所の北の壁
        const [A, B] = [-29.8, -43]; // 広い所の奥、いちばん奥
        const eave = (u) => 6.7 + (-u * 1.3) / 43; // 奥ほど少し高い、1 枚の平らな屋根
        const [e0, eA, eB] = [eave(0), eave(A), eave(B)];
        // 西の壁: 北から順に、赤い壁、白い枠の窓、線の出る大きな口、南の端の赤い壁
        const west = (v0, v1, a, b, options) => shell(kit, [0, v0], [0, v1], a, b, { ref: 0, ...options });
        west(N, -13.2, -3, e0);
        west(-13.2, -7.3, -3, 0.8);
        west(-13.2, -7.3, 3.9, e0);
        wall([0.02, -13.2], [0.02, -7.3], 0.8, 3.9, { paint: 'vi-window', ref: 0.8 });
        west(-7.3, -5.7, -3, e0);
        west(-5.7, 5.9, 5.5, e0);
        west(5.9, S, -3, e0);
        close(() => {
          for (const v of [-13.2, -11.25, -9.25, -7.3]) box(0, 0.14, v - 0.1, v + 0.1, 0.7, 4, '#f2f2ee');
          for (const z of [0.7, 3.9]) box(0, 0.14, -13.3, -7.2, z, z + 0.14, '#f2f2ee');
        });
        for (const v of [-5.8, 5.9]) box(-0.1, 0.16, v - 0.16, v + 0.16, -3, 5.6, '#d9d6cf');
        box(-0.1, 0.16, -5.9, 6, 5.45, 5.75, '#d9d6cf');
        // ほかの壁。奥の壁の南寄りは、人の入口
        shell(kit, [0, S], [B, S], -3, [e0, eB]);
        shell(kit, [B, S], [B, 6.6], -3, eB);
        shell(kit, [B, 6.6], [B, 0.9], 3.8, eB);
        shell(kit, [B, 0.9], [B, M], -3, eB);
        shell(kit, [B, M], [A, M], -3, [eB, eA]);
        shell(kit, [A, M], [A, N], -3, eA);
        shell(kit, [A, N], [0, N], -3, [eA, e0]);
        // 南と北の壁の、高い所の窓
        close(() => {
          wall([-32, S + 0.03], [-42, S + 0.03], 1.2, 2.6, { paint: 'vi-window', ref: 1.2 });
          wall([-26, N - 0.03], [-6, N - 0.03], 3.4, 4.8, { paint: 'vi-window', ref: 3.4 });
          for (const [u0, u1, v] of [[-26, -6, N + 0.25], [-41, -33, M + 0.25]]) wall([u1, v], [u0, v], 3.4, 4.8, { paint: 'vi-window', ref: 3.4, color: '#dfe7ee' });
        });
        // 屋根: 雪がまだらに残る
        const skin = { paint: 'vi-roof', snowy: 'vi-roof-snow', thick: 0.3, edge: '#d8d2cd', under: '#3d3b39', cap: true };
        slope([0.6, N - 0.5, eave(-0.6)], [0.6, S + 0.5, eave(-0.6)], [A, S + 0.5, eA], [A, N - 0.5, eA], skin);
        slope([A, M - 0.5, eA], [A, S + 0.5, eA], [B - 0.6, S + 0.5, eB], [B - 0.6, M - 0.5, eB], skin);
        box(B - 3.2, B, M, -2.2, -3, 3.3, '#8d5d52', kit.winter ? kit.SNOW : '#7c5148'); // 奥の小さな茶色の棟
        // 床
        flat([[0, N], [0, S], [A, S], [A, N]], z0, { color: '#625f59' });
        flat([[A, M], [A, S], [B, S], [B, M]], z0, { color: '#625f59' });
        // 柱と屋根の梁
        for (let u = -3; u > B; u -= 6.4) {
          const north = u > A ? N : M;
          beam([u, S - 0.45, z0], [u, S - 0.45, eave(u)], 0.42, '#b9ac90');
          beam([u, north + 0.45, z0], [u, north + 0.45, eave(u)], 0.42, '#b9ac90');
          if (u > A) beam([u, -9.2, z0], [u, -9.2, eave(u)], 0.46, '#7b6f60');
          beam([u, north, eave(u) - 0.35], [u, S, eave(u) - 0.35], 0.4, '#5d5850');
        }
        machinery(kit, { far: 29, side: 1, z0 });
        sheaves(kit, 0.1, [2.4, 4.6, 6.8, 9]);
        // 口の外へ続く雪
        if (kit.winter) face([[0.2, 0.9, z0 + 0.12], [0.2, 5.6, z0 + 0.12], [9, 5.6, -0.5], [9, 0.9, -0.5]], { color: '#e9eef4', out: [0, 0, 1] });
        close(() => {
          // 係の人の小屋と、赤い板・青い看板 (乗る人のほうを向く)
          box(-9.4, -5.6, 5.3, S - 0.2, z0, 2.9, '#c4beae', '#c4beae');
          wall([-9.44, S - 0.3], [-9.44, 5.4], 1.1, 2.5, { paint: 'vi-window', ref: 1.1 });
          wall([-9.3, 5.26], [-5.7, 5.26], 1.1, 2.5, { paint: 'vi-window', ref: 1.1 });
          box(-9.4, -9.2, 3.9, S - 0.2, 2.9, 3.9, '#23409a');
          face([[-9.44, S - 0.25, 2.9], [-9.44, 3.9, 2.9], [-9.44, 3.9, 3.9], [-9.44, S - 0.25, 3.9]], { paint: 'vi-sign', out: [-1, 0, 0], uv: [[0, 0], [3.2, 0], [3.2, 1], [0, 1]] });
          box(-9.4, -9.2, 3.9, S - 0.2, 3.95, 4.9, '#c9332f');
          box(-10.2, -9.9, 5.1, 5.3, z0, 1.9, '#e5b71e');
          // 制御盤
          for (let u = -41; u < -33; u += 0.92) {
            box(u, u + 0.9, M + 0.35, M + 1, z0, z0 + 2.15, '#c9c9c2');
            wall([u + 0.9, M + 1.01], [u, M + 1.01], z0, z0 + 2.1, { paint: 'vi-panel', ref: z0 });
          }
          // 通路の南側の杭と鎖、仕切りの柵
          for (let u = -40; u < -12; u += 2.6) {
            beam([u, 5.5, z0], [u, 5.5, z0 + 1], 0.07, '#1c1e20');
            if (u + 2.6 < -12) for (const [a, b] of [[0, 0.5], [0.5, 1]]) beam([u + 2.6 * a, 5.5, z0 + 0.9 - (a ? 0.2 : 0)], [u + 2.6 * b, 5.5, z0 + 0.9 - (b < 1 ? 0.2 : 0)], 0.035, '#e7b81f');
          }
          for (const v of [-0.9, 0.35]) {
            for (const z of [0.55, 1.05]) beam([-33.4, v, z0 + z], [-33.4, v + 1.1, z0 + z], 0.06, '#c3c8ca');
            for (const d of [0, 1.1]) beam([-33.4, v + d, z0], [-33.4, v + d, z0 + 1.05], 0.06, '#c3c8ca');
          }
          // スキー板を立てるスノーボード用の台 (壁ぎわ)
          box(-16, -12, S - 0.9, S - 0.3, z0, z0 + 0.9, '#5d4c40');
        });
      },
    };

    const summit = {
      name: 'ビスタクワッド 山頂', at: [140.964136, 39.975062], heading: 81.3, replaces: [261595827],
      levels: { ground: [[-6, 0], [-12, 2], [-18, 4]] },
      clear: [[[-34, -16], [5, -16], [5, 23], [-34, 23]]],
      build(kit) {
        art(kit);
        const { flat, slope, box, beam, wall, close } = kit;
        const z0 = 0.3;
        const [S, N, W] = [-11, 18, -25.5]; // 南・北・西の壁
        const [e0, eW] = [7.2, 8];
        const low = 1.7;
        // 東の壁: 線の入る口の北は、赤い壁が続く
        const east = (v0, v1, a, b, dark) => shell(kit, [0, v0], [0, v1], a, b, { ref: 0, base: dark && low });
        east(S, -5.6, -6, e0, true);
        east(-5.6, 5.4, 5.5, e0);
        shell(kit, [0, -5.6], [0, 5.4], -6, z0, { ref: 0, color: '#6d3a3c' });
        east(5.4, N, -6, e0, true);
        for (const v of [-5.6, 5.4]) box(-0.1, 0.16, v - 0.16, v + 0.16, -6, 5.6, '#d9d6cf');
        box(-0.1, 0.16, -5.7, 5.5, 5.45, 5.75, '#d9d6cf');
        shell(kit, [0, N], [W, N], -3, [e0, eW], { base: low });
        // 西の壁: 南寄りが、滑り出す人の出口
        shell(kit, [W, N], [W, -0.6], -3, eW, { base: low });
        shell(kit, [W, -0.6], [W, -7.2], 4, eW);
        shell(kit, [W, -7.2], [W, S], -3, eW, { base: low });
        shell(kit, [W, S], [0, S], -3, [eW, e0], { base: low });
        slope([0.6, S - 0.5, e0], [0.6, N + 0.5, e0], [W - 0.6, N + 0.5, eW], [W - 0.6, S - 0.5, eW], { paint: 'vi-roof', snowy: 'vi-roof-snow', thick: 0.3, edge: '#e2dcd8', under: '#3d3b39', cap: true });
        flat([[0, S], [0, N], [W, N], [W, S]], z0, { color: '#625f59' });
        for (let u = -3; u > W; u -= 6.4) {
          const top = e0 + ((eW - e0) * u) / W;
          for (const v of [S + 0.45, N - 0.45, 8.6]) beam([u, v, z0], [u, v, top], 0.42, '#b9ac90');
          beam([u, S, top - 0.35], [u, N, top - 0.35], 0.4, '#5d5850');
        }
        machinery(kit, { far: 20, side: -1, z0 });
        sheaves(kit, -0.3, [1.6, 4.2, 6.8, 9.6]);
        close(() => {
          wall([-8, N + 0.03], [-20, N + 0.03], 3.4, 4.8, { paint: 'vi-window', ref: 3.4 });
          box(-14, -10.4, S + 0.2, -7.4, z0, 2.9, '#c4beae', '#c4beae');
          wall([-10.4, -7.37], [-14, -7.37], 1.1, 2.5, { paint: 'vi-window', ref: 1.1 });
        });
      },
    };
    return [base, summit];
  })(),
);
