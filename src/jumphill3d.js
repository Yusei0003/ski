// ---------------------------------------------------------------------------
// スキージャンプ台の立体表示 (夏は緑のマット、冬は雪)
//
// 位置と形は、1 m ごとのレーザー測量 (国土地理院) の断面と、公式の寸法 (山形市・県スポーツコミッション・施工会社の資料) から作る。
// 建物や照明の柱は、正面と横からの写真 2 枚でカメラの位置を求めて測った。
// 台の座標は [s, t, h]: s は滑る向きの水平距離、t は滑る人の右、h は標高 (どれも m)。
//
//   jumphill3d.of(resort)          … そのスキー場のジャンプ台。無ければ undefined
//   jumphill3d.build(THREE, hill, project, exag, look) … { group, dispose }。描画は buildings.js が受け持つ
//   jumphill3d.cuts                … 台とまわりの地面 (data/jump-ground.js) を敷くので、ground.js が標高を下げる所
//   poisOf / clearings / lampsOf / replaces … 名前の札・木を生やさない所・照明・代わりに消す OSM の建物
// ---------------------------------------------------------------------------

const jumphill3d = (() => {
  const HILLS = {
    zao: {
      name: 'アリオンテック蔵王シャンツェ (ジャンプ台 HS102)',
      at: [140.401934, 38.1752136], // s = 0, t = 0
      heading: 245.14,
      center: 0.5, // 着地の斜面の真ん中の t
      lip: 90.3, // 踏み切りの先端
      // 着地の斜面から、止まる所 (ブレーキングトラック) まで
      landing: [[90.3, 988.6], [95, 986.8], [100, 985.1], [105, 983.8], [110, 982.2], [115, 980.3], [120, 978], [125, 975.5], [130, 972.9], [135, 970.1], [140, 967], [145, 963.8], [150, 960.5], [155, 957.1], [160, 953.6], [165, 950], [170, 946.5], [175, 943.3], [180, 940.1], [185, 937.2], [190, 934.7], [195, 932.5], [200, 930.6], [205, 929], [210, 927.8], [215, 926.9], [220, 926.3], [226, 926], [250, 926], [255, 926.3], [260, 926.8], [265, 927.5], [270, 928.6], [275, 930.1], [280, 931.6], [285, 933], [290, 934.1], [295, 934.9], [302, 935.4]],
      // マットの端まで (s, 真ん中からの m)
      mat: [[90.3, 4.3], [105, 5], [127, 6.2], [139, 7.3], [150, 7.7], [160, 8], [170, 8.7], [178, 9.4], [190, 10.1], [200, 10.4], [216, 10.4], [226, 12.5], [302, 12.5]],
      drop: 2.38, // 踏み切り台の高さ
      table: { length: 6.3, angle: 11 },
      bend: 50, // 助走路の曲がっている所の長さ
      slope: 35, // 助走路のまっすぐな所の傾き (度)
      top: 8, // スタートの台の端
      pad: 1015, // スタートの塔の地面
      side: [-4.6, 3.9], // 塔の幅
      gate: 32.5, // 塔が地面に着く所
      turf: 231, // ここから先の止まる所は、明るい人工芝
      boardEnd: 212, // 斜面の横の板の終わり
      poles: [[80, -12.6, 991.9], [110.3, -21.8, 987.2], [168, -26.2, 954.2], [195, -27, 941.4]],
      rail: [[205, 933.9], [196, 937], [185, 941], [175, 946.1], [165, 953.3], [155, 960.4], [145, 966.9], [135, 972.6], [125, 977.9], [115, 982.5], [105, 986.3], [95, 989.4], [85, 992.6], [75, 996.8], [65, 1002.4], [55, 1008], [46, 1012.6], [38, 1015.6]],
      osm: [855893233, 855893231], // スタートの塔と、スロープカーの駅
    },
  };
  const RAD = Math.PI / 180;

  const interp = (list, x) => {
    if (x <= list[0][0]) return list[0][1];
    for (let i = 1; i < list.length; i++) {
      if (x <= list[i][0]) return list[i - 1][1] + ((list[i][1] - list[i - 1][1]) * (x - list[i - 1][0])) / (list[i][0] - list[i - 1][0]);
    }
    return list.at(-1)[1];
  };

  // 助走路: 先端から上へ、まっすぐな台 → だんだん急に → まっすぐな斜面。[[s, h], ...] を上から順に
  for (const hill of Object.values(HILLS)) {
    const { table, bend, slope, lip, drop, top } = hill;
    const list = [[lip, hill.landing[0][1] + drop]];
    const step = 1;
    for (let d = step / 2; list[0][0] > top; d += step) {
      const into = Math.min(1, Math.max(0, (d - table.length) / bend));
      const angle = (table.angle + (slope - table.angle) * into * into * (3 - 2 * into)) * RAD;
      const [s, h] = list[0];
      list.unshift([s - step * Math.cos(angle), h + step * Math.sin(angle)]);
    }
    hill.inrun = list;
  }

  // [s, t] → 基準からの東と北 (m)
  const turn = (hill, s, t) => {
    const [x, y] = [Math.sin(hill.heading * RAD), Math.cos(hill.heading * RAD)];
    return [x * s + y * t, y * s - x * t];
  };
  const lngLat = (hill, s, t) => {
    const [e, n] = turn(hill, s, t);
    return [hill.at[0] + e / (111320 * Math.cos(hill.at[1] * RAD)), hill.at[1] + n / 110990];
  };

  // ------------------------------------------------------------------ 着地の斜面の絵

  const WIDE = 28; // 絵にする幅 (m)

  // 斜面に沿った、先端からの距離
  function alongOf(hill) {
    const list = [[hill.landing[0][0], 0]];
    for (let i = 1; i < hill.landing.length; i++) {
      const [a, b] = [hill.landing[i - 1], hill.landing[i]];
      list.push([b[0], list[i - 1][1] + Math.hypot(b[0] - a[0], b[1] - a[1])]);
    }
    return list;
  }

  // 下から見上げた向きに描く
  function paint(hill, winter) {
    const along = alongOf(hill);
    const back = along.map(([s, d]) => [d, s]);
    const total = along.at(-1)[1];
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 2048;
    const ctx = canvas.getContext('2d');
    ctx.scale(canvas.width / WIDE, canvas.height / total); // ここからは m で描く。x: 左端から, y: 先端から
    const mid = WIDE / 2;
    const rect = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(mid + x, y, w, h);
    };
    const half = (d) => interp(hill.mat, interp(back, d));
    const between = (from, to, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let d = from; d <= to; d += 1) ctx.lineTo(mid - half(d), d);
      for (let d = to; d >= from; d -= 1) ctx.lineTo(mid + half(d), d);
      ctx.fill();
    };
    const turf = interp(along, hill.turf);
    // 決まった並びの、ごく薄いむら
    const grain = (from, to, color, count) => {
      ctx.fillStyle = color;
      for (let i = 0; i < count; i++) {
        const r = (k) => Math.abs(Math.sin(i * 127.1 + k * 311.7) * 43758.5) % 1;
        ctx.fillRect(r(1) * WIDE, from + r(2) * (to - from), 0.3 + r(3) * 1.6, 0.25 + r(4) * 0.6);
      }
    };
    if (winter) {
      rect(-mid, 0, WIDE, total, '#f1f5fb');
      between(0, total, '#fbfdff');
      for (let x = -mid; x < mid; x += 0.5) rect(x, 0, 0.12, total, 'rgba(150,175,205,0.16)');
      grain(0, total, 'rgba(165,185,210,0.1)', 500);
    } else {
      rect(-mid, 0, WIDE, total, '#c9c7bf');
      between(0, turf, '#35784c');
      between(turf, total, '#6f9a52');
      grain(0, turf, 'rgba(20,60,38,0.16)', 900);
      grain(0, turf, 'rgba(150,200,160,0.1)', 500);
      grain(turf, total, 'rgba(50,80,30,0.14)', 500);
      for (let d = 1.2; d < turf; d += 1.2) rect(-mid, d, WIDE, 0.07, 'rgba(15,50,30,0.16)'); // マットの継ぎ目
    }
    // 両端の色: K 点の手前は青、K 点から HS までは赤
    for (const [from, to, color] of [[82, 95, '#2b82dc'], [95, 102, '#d0483d']]) {
      for (let d = from; d < to; d += 0.5) for (const side of [-1, 1]) rect(side * half(d) - (side > 0 ? 0.7 : 0), d, 0.7, 0.52, color);
    }
    rect(-half(95), 94.65, half(95) * 2, 0.7, '#d0342c');
    if (winter) for (let x = -half(102); x < half(102) - 0.5; x += 1.9) rect(x, 101.7, 1.3, 0.6, '#d0342c');
    else rect(-half(102), 101.65, half(102) * 2, 0.7, '#d0342c');
    // 文字を線で書く。x, top: 左上 (m)
    const line = (x, top, points, width, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const [px, py] of points) ctx.lineTo(mid + x + px, top + py);
      ctx.stroke();
    };
    const O = [[1.35, 0.5], [0.8, 0.5], [0.35, 1.2], [0.35, 4.2], [0.8, 4.9], [1.9, 4.9], [2.35, 4.2], [2.35, 1.2], [1.9, 0.5], [1.35, 0.5]];
    if (winter) {
      // 雪に針葉樹の枝を並べた、細い線の字と、5 m ごとの点線
      const twig = 'rgba(38,48,58,0.85)';
      line(-4.6, 20, [[0, 0.5], [2.5, 0.5], [0, 5], [2.6, 5]], 0.35, twig);
      line(-1.5, 20, [[0, 5], [1.45, 0.5], [2.9, 5]], 0.35, twig);
      line(-1.5, 20, [[0.55, 3.4], [2.4, 3.4]], 0.35, twig);
      line(1.8, 20, O.map(([x, y]) => [x * 1.1, y]), 0.35, twig);
      for (let d = 35; d <= 120; d += 5) if (d !== 95) for (let x = -half(d) + 0.5; x < half(d) - 0.5; x += 0.9) rect(x, d - 0.12, 0.4, 0.24, 'rgba(40,70,120,0.6)');
    } else {
      const white = '#f4f7f4';
      for (let d = 45; d <= 115; d += 5) {
        if (d === 95) continue;
        if (d % 10) for (let k = 0; k < 5; k++) rect(-4.4 + k * 1.95, d - 0.22, 1, 0.45, white);
        else rect(-4.4, d - 0.22, 8.8, 0.45, white);
      }
      line(-4.7, 34.6, [[0, 0.5], [2.4, 0.5], [0.3, 4.9], [2.7, 4.9]], 1, white);
      line(-1.3, 34.6, [[0.3, 5.4], [0.3, 1.6], [0.9, 0.5], [1.7, 0.5], [2.3, 1.6], [2.3, 5.4]], 0.9, white);
      line(-1.3, 34.6, [[0.3, 3.5], [2.3, 3.5]], 0.9, white);
      line(2.1, 34.6, O, 0.9, white);
      // 板の終わりの白い目印
      const end = interp(along, hill.boardEnd);
      for (const side of [-1, 1]) rect(side * 8 - 1.6, end + 1.5, 3.2, 0.5, white);
      rect(-half(turf), turf - 0.2, half(turf) * 2, 0.3, 'rgba(240,245,235,0.5)');
    }
    return { canvas, along, total };
  }

  // まわりの地面に重ねる、草のむら (白に近い濃淡)。上下左右につながる
  function grass(winter) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) {
      const r = (k) => Math.abs(Math.sin(i * 91.7 + k * 47.3) * 43758.5) % 1;
      ctx.fillStyle = `rgba(${winter ? '150,175,205' : '60,62,30'},${(winter ? 0.04 : 0.15) * r(3)})`;
      const [x, y, w, h] = [r(1) * 128, r(2) * 128, 1 + r(4) * 5, 1 + r(5) * 5];
      for (const dx of [0, -128]) for (const dy of [0, -128]) ctx.fillRect(x + dx, y + dy, w, h);
    }
    return canvas;
  }

  // ------------------------------------------------------------------ 形

  function build(THREE, hill, project, exag, look) {
    const { winter } = look;
    const [ox, oy] = project(hill.at);
    const world = (s, t, h, up = 0) => {
      const [e, n] = turn(hill, s, t);
      return [ox + e, h * exag + up, -(oy + n)];
    };
    const position = [];
    const color = [];
    const paints = new Map();
    const rgb = (hex) => {
      if (!paints.has(hex)) paints.set(hex, new THREE.Color(hex).toArray());
      return paints.get(hex);
    };
    const tri = (a, b, c, hex) => {
      position.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) color.push(...rgb(hex));
    };
    const quad = (a, b, c, d, hex) => {
      tri(a, b, c, hex);
      tri(a, c, d, hex);
    };
    // 箱: 地面の標高 base からの高さ up0〜up1 は、起伏の強調に関係なく実寸
    const box = (s0, s1, t0, t1, base, up0, up1, wall, roof = wall, tilt = 0) => {
      const c = [[s0, t0], [s1, t0], [s1, t1], [s0, t1]];
      const low = c.map(([s, t]) => world(s, t, base, up0));
      const high = c.map(([s, t], i) => world(s, t, base, up1 + (i < 2 ? 0 : tilt)));
      for (let i = 0; i < 4; i++) quad(low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i], wall);
      quad(...high, roof);
      quad(...low, wall);
    };
    const beam = (a, b, width, hex) => {
      const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
      const u = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(width / 2);
      const v = new THREE.Vector3().crossVectors(dir, u).normalize().multiplyScalar(width / 2);
      const ring = (p) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [p[0] + u.x * i + v.x * j, p[1] + u.y * i + v.y * j, p[2] + u.z * i + v.z * j]);
      const [p, q] = [ring(a), ring(b)];
      for (let i = 0; i < 4; i++) quad(p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i], hex);
    };
    const SNOW = '#f4f8fd';
    const top = (hex) => (winter ? SNOW : hex);

    // ---- まわりの地面。斜面と助走路の下になる所は、面から出ないように下げる
    const earth = earthOf(hill);
    const earthAt = (i, k) => {
      const [s, t] = [earth.s[i], earth.t[k]];
      const h = earth.base + earth.rows[i][k] / 10;
      if (s >= hill.lip - 3 && Math.abs(t - hill.center) < interp(hill.mat, s) + 1.9) return world(s, t, Math.min(h, interp(hill.landing, s) - 1.8));
      if (s < hill.lip && s > hill.gate && Math.abs(t) < 4.5) return world(s, t, Math.min(h, interp(hill.inrun, s) - 1.2));
      return world(s, t, h);
    };
    // 枯れ草と土のむら
    const soil = (i, k) => {
      if (winter) return '#d2dbe7'; // まわりの地図の雪の明るさに合わせる
      const wave = (a, b, c) => Math.sin(i * a + k * b + c) * 0.5 + 0.5;
      const green = 0.55 * wave(0.9, 1.7, 1) * wave(0.37, 0.8, 4) + 0.45 * wave(2.3, 1.1, 2) * (Math.abs(earth.t[k]) > 14 ? 1 : 0.5);
      return `#${new THREE.Color('#b8a273').lerp(new THREE.Color('#6f7d3f'), green).getHexString()}`;
    };
    const land = { position: [], color: [], uv: [], index: [] };
    const cols = earth.t.length;
    const rim = (i, k, i2, k2) => {
      const [a, b] = [earthAt(i, k), earthAt(i2, k2)];
      quad(a, b, [b[0], b[1] - 9, b[2]], [a[0], a[1] - 9, a[2]], winter ? '#e6edf5' : '#8f8055');
    };
    earth.s.forEach((s, i) => {
      earth.t.forEach((side, k) => {
        land.position.push(...earthAt(i, k));
        land.color.push(...rgb(soil(i, k)));
        land.uv.push(s / 9, side / 9);
        const n = i * cols + k;
        if (i && k) land.index.push(n - cols - 1, n - 1, n, n - cols - 1, n, n - cols);
        if (i && (!k || k === cols - 1)) rim(i - 1, k, i, k);
        if (k && (!i || i === earth.s.length - 1)) rim(i, k - 1, i, k);
      });
    });

    // ---- 助走路
    const { inrun, lip, side, gate, pad } = hill;
    const lanes = winter
      ? [[-2.35, '#eef3f9'], [-1.3, '#fafcff'], [-0.75, '#a9c3df'], [-0.55, '#fafcff'], [0.3, '#a9c3df'], [0.5, '#fafcff'], [1.05, '#eef3f9'], [2.35]]
      : [[-2.35, '#c4c5bd'], [-1.42, '#eceeec'], [-1.3, '#33363c'], [-0.4, '#e6eaf0'], [0.45, '#33363c'], [1.05, '#eceeec'], [1.17, '#d8d9d0'], [2.35]];
    const heightAt = (s) => interp(inrun, s);
    for (let i = 2; i < inrun.length; i += 2) {
      const [a, b] = [inrun[i - 2], inrun[i]];
      for (let k = 1; k < lanes.length; k++) {
        const [t0, hex] = lanes[k - 1];
        const t1 = lanes[k][0];
        quad(world(a[0], t0, a[1]), world(b[0], t0, b[1]), world(b[0], t1, b[1]), world(a[0], t1, a[1]), hex);
      }
      // 両脇: 塔の部分は階段のある床と風よけの壁、その先は地面に置いたコンクリートの台
      const tower = b[0] <= gate + 0.5;
      for (const [near, far] of [[2.35, tower ? side[1] : 3.7], [-2.35, tower ? side[0] : -3.7]]) {
        const floor = winter ? SNOW : tower ? (i % 4 ? '#b9bfca' : '#aeb5c1') : i % 4 ? '#cfcec6' : '#c2c1b8';
        const low = (tower ? 0 : 0.25) / exag;
        quad(world(a[0], near, a[1] - low), world(b[0], near, b[1] - low), world(b[0], far, b[1] - low), world(a[0], far, a[1] - low), floor);
        const ground = (s) => (tower ? pad - 2 : Math.min(heightAt(s) - 1.5, interp([[gate, pad - 2], [40, 1009], [50, 1002], [60, 996.5], [70, 992.5], [lip, 986]], s)));
        const wall = tower ? (i % 4 ? '#a3abb9' : '#99a1b0') : '#d2cfc4';
        const rise = tower ? 1.8 : 0;
        quad(world(a[0], far, a[1] - low, rise), world(b[0], far, b[1] - low, rise), world(b[0], far, ground(b[0])), world(a[0], far, ground(a[0])), wall);
      }
    }
    // スタートの台と、その後ろの壁
    const [start, peak] = inrun[0];
    for (const [s0, s1, t0, t1, hex] of [[start - 6.5, start, side[0], side[1], '#c9ced8']]) {
      quad(world(s0, t0, peak), world(s1, t0, peak), world(s1, t1, peak), world(s0, t1, peak), top(hex));
      for (const t of [t0, t1]) quad(world(s0, t, peak, 1.3), world(s1, t, peak, 1.8), world(s1, t, pad - 2), world(s0, t, pad - 2), '#a3abb9');
      quad(world(s0, t0, peak, 1.3), world(s0, t1, peak, 1.3), world(s0, t1, pad - 2), world(s0, t0, pad - 2), '#98a0af');
    }
    box(start - 3.2, start - 0.4, -1.6, 1.4, peak, 0, 1.1, '#eef1f4', top('#eef1f4')); // 選手の出る所
    for (const s of [start + 2, start + 5]) beam(world(s, -1.7, heightAt(s), 0.45), world(s, 1.4, heightAt(s), 0.45), 0.25, '#d84a34'); // スタートの横木
    for (const [t0, t1] of [[side[0] - 0.3, -2.35], [2.35, 5.9]]) box(gate - 1, gate + 1.5, t0, t1, pad, -2, 3.4, '#eeeee8', top('#eeeee8')); // 塔の足元のコンクリート
    for (const [s, t] of [[start - 5, -6], [start + 9, -6], [start - 5, 5.3]]) beam(world(s, t, pad, -1), world(s, t, pad, 12), 0.3, '#aab0ba');

    // ---- 踏み切りの先端
    const lipH = heightAt(lip);
    const foot = hill.landing[0][1];
    quad(world(lip, -3.7, lipH - 0.2), world(lip, 3.7, lipH - 0.2), world(lip, 3.7, foot - 2), world(lip, -3.7, foot - 2), '#d9d6ca');
    const front = [-1.3, 1.05].map((t) => [world(lip + 0.12, t, lipH), world(lip + 0.12, t, lipH, -1)]);
    quad(front[0][0], front[1][0], front[1][1], front[0][1], '#8fe0f2');

    // ---- 着地の斜面の横の板と、コンクリートの縁
    const mid = hill.center;
    const landingAt = (s) => interp(hill.landing, s);
    const edgeAt = (s, sign) => mid + sign * interp(hill.mat, s);
    const marks = hill.landing.map(([s]) => s);
    for (let i = 1; i < marks.length; i++) {
      const [a, b] = [marks[i - 1], marks[i]];
      for (const sign of [-1, 1]) {
        const at = (s, out, up) => world(s, edgeAt(s, sign) + sign * out, landingAt(s), up);
        const board = b <= hill.boardEnd + 3;
        if (board) {
          // 内側の板 → 幅 1.6 m のコンクリートの縁 → 外側の壁
          quad(at(a, 0.05, 0.9), at(b, 0.05, 0.9), at(b, 0.05, -0.5), at(a, 0.05, -0.5), sign < 0 ? '#9c5c30' : '#a8a7a3');
          quad(at(a, 0, 0.94), at(b, 0, 0.94), at(b, 0.3, 0.94), at(a, 0.3, 0.94), sign < 0 ? '#7d4c2b' : '#6c645c');
          quad(at(a, 0.3, 0.9), at(b, 0.3, 0.9), at(b, 1.7, 0.9), at(a, 1.7, 0.9), top('#d6d5cf'));
          quad(at(a, 1.7, 0.9), at(b, 1.7, 0.9), at(b, 2, -4.5), at(a, 2, -4.5), '#cdbf9f');
        } else {
          quad(at(a, 0, 0), at(b, 0, 0), at(b, 1.2, -4), at(a, 1.2, -4), winter ? '#e9eff6' : '#b9b3a2');
        }
      }
    }
    // 右の縁の細い柵
    for (let s = 92; s < hill.boardEnd; s += 4) {
      const t = (v) => edgeAt(v, 1) + 0.2;
      beam(world(s, t(s), landingAt(s), 0.9), world(s, t(s), landingAt(s), 1.9), 0.07, '#8d4436');
      beam(world(s, t(s), landingAt(s), 1.85), world(Math.min(s + 4, hill.boardEnd), t(s + 4), landingAt(s + 4), 1.85), 0.06, '#8d4436');
    }

    // ---- 止まる所の左の、高い擁壁と作業用の道
    const wallTop = [[214, 930.6], [226, 930.3], [250, 930.2], [262, 930.8], [276, 932.3], [287, 934.6]];
    for (let i = 1; i < wallTop.length; i++) {
      const [[a, ha], [b, hb]] = [wallTop[i - 1], wallTop[i]];
      // 下ほど手前に出る。横の筋が並ぶ
      const row = (s, h, f) => world(s, -13.2 + 1.2 * f, h + (Math.min(h, landingAt(s)) - 0.5 - h) * f);
      for (let k = 0; k < 14; k++) quad(row(a, ha, k / 14), row(b, hb, k / 14), row(b, hb, (k + 1) / 14), row(a, ha, (k + 1) / 14), k % 2 ? '#4d4a47' : '#8a857d');
      quad(world(a, -13.2, ha, 0.35), world(b, -13.2, hb, 0.35), world(b, -13.2, hb, -0.4), world(a, -13.2, ha, -0.4), '#d3cfc4');
      quad(world(a, -13.2, ha, 0.35), world(b, -13.2, hb, 0.35), world(b, -13.9, hb, 0.35), world(a, -13.9, ha, 0.35), top('#d3cfc4'));
    }

    // ---- 審判の建物 (鉄の足の上)
    {
      const base = 965.5;
      const [s0, s1, t0, t1] = [144.7, 155.4, -32, -25.7];
      box(s0, s1, t0, t1, base, 6, 12.4, '#8f8589', top('#9a9094'), -0.4);
      for (const s of [s0 + 0.3, (s0 + s1) / 2, s1 - 0.3]) {
        for (const t of [t0 + 0.3, t1 - 0.3]) beam(world(s, t, base, -3), world(s, t, base, 6), 0.35, '#a79a98');
      }
      for (const t of [t0 + 0.3, t1 - 0.3]) {
        beam(world(s0 + 0.3, t, base, 3), world(s1 - 0.3, t, base, 3), 0.2, '#a79a98');
        beam(world((s0 + s1) / 2, t, base, 3), world(s1 - 0.3, t, base, 0), 0.16, '#a79a98');
      }
      const glass = (a, b, c, d, t) => quad(world(a, t, base, d), world(b, t, base, d), world(b, t, base, c), world(a, t, base, c), '#3c4650');
      for (let k = 0; k < 5; k++) glass(s0 + 4.4 + k * 1.25, s0 + 5 + k * 1.25, 8.6, 9.9, t1 + 0.04);
      glass(s0 + 1.1, s0 + 3.2, 9, 10.4, t1 + 0.04);
      quad(...[[-30.4, 10.2], [-28.8, 10.2], [-28.8, 8.6], [-30.4, 8.6]].map(([t, up]) => world(s1 + 0.04, t, base, up)), '#5d7078');
    }

    // ---- スロープカーの線路と駅
    const track = (s) => -17.6 + Math.max(0, (52 - s) / 14) * 5.6; // 上の端では、塔の足元へ曲がる
    const RUST = '#7d6450';
    for (let i = 1; i < hill.rail.length; i++) {
      const [[a, ha], [b, hb]] = [hill.rail[i - 1], hill.rail[i]];
      for (const off of [-0.45, 0.45]) beam(world(a, track(a) + off, ha), world(b, track(b) + off, hb), 0.24, RUST);
      const [m, h] = [(a + b) / 2, (ha + hb) / 2];
      beam(world(m, track(m) - 0.6, h), world(m, track(m) + 0.6, h), 0.2, RUST);
      for (const off of [-0.5, 0.5]) beam(world(m, track(m) + off, h), world(m, track(m) + off * 1.5, h, -3.4), 0.18, RUST);
    }
    {
      const base = 930;
      const [s0, s1, t0, t1] = [203.8, 209.8, -18.2, -14.3];
      box(s0, s1, t0, t1, base, -2, 3.4, '#f1f1ea');
      box(s0, s1, t0, t1, base, 3.4, 9.5, '#95837a', top('#c5b2a8'), 0.7);
      for (let up = 4.2; up < 9.4; up += 0.8) {
        quad(world(s0, t1 + 0.03, base, up), world(s1, t1 + 0.03, base, up), world(s1, t1 + 0.03, base, up - 0.08), world(s0, t1 + 0.03, base, up - 0.08), '#6f5f58');
        quad(world(s1 + 0.03, t0, base, up), world(s1 + 0.03, t1, base, up), world(s1 + 0.03, t1, base, up - 0.08), world(s1 + 0.03, t0, base, up - 0.08), '#6f5f58');
      }
      // 赤茶色の階段
      for (let k = 0; k < 8; k++) box(s1 + 0.2 + k * 0.45, s1 + 0.65 + k * 0.45, -17.6, -16, base, 2.9 - k * 0.42, 3.1 - k * 0.42, '#9a4a35');
      for (const t of [-17.7, -15.9]) beam(world(s1 + 0.2, t, base, 4.2), world(s1 + 3.8, t, base, 1), 0.1, '#9a4a35');
      // 後ろの段々のコンクリート壁
      for (let k = 0; k < 5; k++) box(202, 225, -24, -18.2 - k * 0.85, base, -2, 2.4 + k * 1.55, k % 2 ? '#a9a8a2' : '#b4b3ad', top('#bdbcb5'));
    }
    // 右の斜面から線路へ渡る白い橋
    beam(world(139.5, -8.6, 967.4, 1.2), world(139.5, -17.3, 967.4, 1.9), 0.4, '#e9e8e2');
    beam(world(139.5, -12.5, 966, -1), world(139.5, -12.5, 967.4, 1.5), 0.5, '#e9e8e2');
    // 道ぞいの白い倉庫
    box(231, 237, -26, -21.8, 930.2, -1, 4.6, '#eef0f0', top('#f3f5f5'), -0.3);
    quad(...[[-25.3, 3.4], [-22.5, 3.4], [-22.5, 0.2], [-25.3, 0.2]].map(([t, up]) => world(237.04, t, 930.2, up)), '#c9cfd2');

    // ---- 踏み切りのわきの、コーチの立つやぐら
    for (const [s0, s1, base, up] of [[84, 88.5, 989.8, 3.2], [88.5, 93, 988.6, 2.6], [93, 97, 987.2, 2]]) {
      const [t0, t1] = [-15.5, -9.6];
      const c = [[s0, t0], [s1, t0], [s1, t1], [s0, t1]];
      box(s0, s1, t0, t1, base, up - 0.15, up, '#7d6c5c', top('#8b7a68'));
      for (const [s, t] of c) beam(world(s, t, base, -2.5), world(s, t, base, up + 1.1), 0.14, '#6f665d');
      for (const h of [0.55, 1.1]) c.forEach(([s, t], i) => beam(world(s, t, base, up + h), world(...c[(i + 1) % 4], base, up + h), 0.08, '#8a8177'));
      beam(world(s0, t1, base, 0), world(s1, t1, base, up), 0.1, '#6f665d');
    }

    // ---- 照明の柱 (光は night3d.js が描く)
    for (const [s, t, base] of hill.poles) {
      beam(world(s, t, base, -2), world(s, t, base, 15.4), 0.42, '#d5d9dd');
      const way = Math.atan2(hill.center - t, 18);
      const [a, b] = [Math.cos(way), Math.sin(way)];
      for (const up of [14.6, 15.6]) {
        beam(world(s + b * 1.5, t - a * 1.5, base, up), world(s - b * 1.5, t + a * 1.5, base, up), 0.14, '#b9bec4');
        for (const k of [-1.2, -0.4, 0.4, 1.2]) {
          const [cs, ct] = [s - b * k, t + a * k];
          beam(world(cs, ct, base, up), world(cs + a * 0.45, ct + b * 0.45, base, up - 0.2), 0.55, '#4b5056');
        }
      }
    }

    const group = new THREE.Group();
    const textures = [];
    const textureOf = (canvas) => {
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 8;
      textures.push(texture);
      return texture;
    };
    const add = (geometry, options, gain) => {
      const m = new THREE.Mesh(geometry, night3d.withLamps(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, ...options }), { gain }));
      m.frustumCulled = false;
      group.add(m);
    };
    const body = new THREE.BufferGeometry();
    body.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    body.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    body.computeVertexNormals();
    add(body, { vertexColors: true });

    const soilMesh = new THREE.BufferGeometry();
    soilMesh.setAttribute('position', new THREE.Float32BufferAttribute(land.position, 3));
    soilMesh.setAttribute('color', new THREE.Float32BufferAttribute(land.color, 3));
    soilMesh.setAttribute('uv', new THREE.Float32BufferAttribute(land.uv, 2));
    soilMesh.setIndex(land.index);
    soilMesh.computeVertexNormals();
    const tufts = textureOf(grass(winter));
    tufts.wrapS = tufts.wrapT = THREE.RepeatWrapping;
    add(soilMesh, { vertexColors: true, map: tufts }, 1);

    // ---- 着地の斜面
    const { canvas, along, total } = paint(hill, winter);
    const [p, uv, index] = [[], [], []];
    const ss = [];
    for (let s = hill.lip; s < hill.landing.at(-1)[0]; s += s < 226 ? 2.5 : 5) ss.push(s);
    ss.push(hill.landing.at(-1)[0]);
    ss.forEach((s, i) => {
      for (const sign of [-1, 1]) {
        const t = edgeAt(s, sign);
        p.push(...world(s, t, landingAt(s)));
        uv.push(0.5 - (t - mid) / WIDE, 1 - interp(along, s) / total);
      }
      if (i) index.push(2 * i - 2, 2 * i - 1, 2 * i + 1, 2 * i - 2, 2 * i + 1, 2 * i);
    });
    const slope = new THREE.BufferGeometry();
    slope.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    slope.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    slope.setIndex(index);
    slope.computeVertexNormals();
    add(slope, { map: textureOf(canvas) }, 1.1);

    return {
      group,
      dispose() {
        for (const m of group.children) {
          m.geometry.dispose();
          m.material.dispose();
        }
        for (const texture of textures) texture.dispose();
      },
    };
  }

  // ------------------------------------------------------------------ ほかの部品へ渡すもの

  const of = (resort) => HILLS[resort?.id];
  const earthOf = (hill) => window.SKI_JUMP_GROUND[Object.keys(HILLS).find((id) => HILLS[id] === hill)];

  // 地面を下げる所 { at, heading, half: 幅の半分 m, edge: 端からこれだけかけて下げる m, line: [[s, 標高]] }
  const cuts = Object.values(HILLS).map((hill) => {
    const { base, s, t, rows } = earthOf(hill);
    const line = s.map((v, i) => [v, base + Math.min(...rows[i].filter((_, k) => Math.abs(t[k]) < 17)) / 10 - 2]);
    return { at: hill.at, heading: hill.heading, half: t.at(-1), edge: 10, line };
  });

  function poisOf(resort) {
    const hill = of(resort);
    return hill ? [{ kind: 'jump', name: hill.name, lngLat: lngLat(hill, hill.lip, hill.center), size: 0 }] : [];
  }

  // コースと同じ形の線で返す (trees3d がその周りを空ける)
  function clearings(resort) {
    const hill = of(resort);
    if (!hill) return [];
    return [[0, 302, 0], [34, 290, -13], [140, 200, -26]].map(([from, to, t]) => ({
      type: 'way',
      tags: { 'piste:type': 'downhill' },
      geometry: [from, to].map((s) => lngLat(hill, s, t)).map(([lon, lat]) => ({ lat, lon })),
    }));
  }

  // 照明 [{ at: [経度, 緯度], aim: 照らす所。まわりだけを照らす小さい灯りは null, base: 足元の標高, height, size: 光の大きさ m }]
  function lampsOf(resort) {
    const hill = of(resort);
    if (!hill) return [];
    const list = hill.poles.map(([s, t, base]) => ({ base, at: lngLat(hill, s, t), aim: lngLat(hill, s + 18, hill.center), height: 15.6, size: 34 }));
    for (let s = 10; s < hill.lip; s += 9) list.push({ base: interp(hill.inrun, s), at: lngLat(hill, s, 3.5), aim: null, height: 2, size: 5 }); // 助走路ぞい
    return list;
  }

  const replaces = (resort) => of(resort)?.osm || [];

  return { of, build, cuts, poisOf, clearings, lampsOf, replaces };
})();
