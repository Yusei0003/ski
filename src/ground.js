'use strict';

// 地面の高さ。国土地理院の標高タイルを読んで、地図の地形・陰影と、立体の木や建物などに渡す。
// 近くでは、航空レーザー測量の標高 (dem5a_png) を使う。無い所は、地形図の等高線から作った粗い標高 (dem_png) で補う。
//
// 冬は、雪で変わった形にする。沢やくぼ地には雪が溜まり、尾根や風上は薄くなって、夏より起伏がゆるやかになる。
// 雪が一様に積もった分 (どこも数 m) は形を変えないので足さず、周りとの差だけを足し引きする。
//   1. 浅いくぼみは埋まり、出っ張りは薄くなる
//   2. 北西の季節風で、風下に吹きだまり、風上は削れる。森の中では弱い
//   3. 圧雪するコースは、実際の幅 (pistes.js) いっぱいに、細かいでこぼこがならされ、横の傾きも少し平らになる。
//      さらに、コースに沿った上り下りもなめらかにつなぐ。斜面を横切る細いコースでは、地図の線が実際の道から数 m ずれるだけで
//      高さが何 m も変わり、本当は無い上り下りができるため
// ジャンプ台 (jumphill3d.js) や、斜面を平らに削って建てた建物 (resorts.js の cuts) の下は、地面が突き出ないよう、季節に関係なく低くする。
// 1 と 2 の強さは、ニセコアンヌプリの積雪の測量図 (防災科学技術研究所 2023) と、地形と積雪の深さの関係
// (西原・中津川 2013、鳥谷部ほか 2010) に合わせて求め、見て分かるように BOOST 倍にしてある。
//
// 計算は別のスレッド (Web Worker) でする。
//
//   ground.enter(resort)              … エリアを切り替える (コースの線を渡すまで、冬の細かいタイルは待たせる)
//   ground.setCourses(id, features)   … コースの線 (GeoJSON) を渡す
//   ground.setWinter(bool)            … 季節を切り替える。形が変わるなら true を返す
//   ground.url                        … 地図のタイルの URL。エリアと季節で変わるので、変わったら地図に渡し直す
//   ground.mapTile(url, signal)       … その URL の地形 (mapbox 形式の PNG)。signal: 要らなくなったら止める
//   ground.heights(z, x, y, summer)   … 256×256 の標高 (m)。読めなければ null。summer: 雪の無い元の標高
const ground = (() => {
  const DEM_URL = 'https://cyberjapandata.gsi.go.jp/xyz/{kind}/{z}/{x}/{y}.png';
  const WINTER_ZOOM = 13; // これより粗いタイルは、遠くでしか使わず形の差も見えないので、元のまま
  const TREELINE = 1500; // resorts.js に treeline が無いエリアの森林限界 (m)
  const CUTS = [...jumphill3d.cuts, ...window.RESORTS.flatMap((r) => r.cuts || [])]; // ジャンプ台や建物の下で、標高を下げる (盛る) 所
  const WAIT = 12000; // コースの線をこれ以上は待たない (ミリ秒)
  const AT_ONCE = 16; // 同時に頼むタイルの数。残りは順番を待ち、その間に要らなくなったら計算しない

  // 同じものを何度も作らないよう、新しいほうから limit 個を覚えておく (Worker の中でも使う)
  function remember(map, key, limit, make) {
    let value = map.get(key);
    if (value) map.delete(key);
    else {
      value = make();
      value.catch(() => map.get(key) === value && map.delete(key)); // 次の機会にもう一度作る
    }
    map.set(key, value);
    if (map.size > limit) map.delete(map.keys().next().value);
    return value;
  }

  // ------------------------------------------------------------------ 計算 (Worker の中で動く。外の変数は使えない)

  function engine(DEM_URL, remember, CUTS) {
    const N = 256;
    const BOOST = 2; // 実測の何倍にするか
    const HOLLOW = { radius: 20, rate: 0.6, fill: 3, scour: 1.5 }; // 周り radius m の平均との差の rate 倍。fill: 埋まる上限 m, scour: 薄くなる上限 m
    const WIND = { from: [292.5, 315, 337.5], reach: 100, rate: 0.05, forest: 0.3, min: -2, max: 8 }; // 風上 reach m までを見上げる角度 1 度あたり rate m。forest: 森の中での割合
    const SOFTEN = 8; // 仕上げにならす半径 (m)
    // smooth: 圧雪するコースをならす半径 (m)。smoothWide はレーザー測量の無い、標高の粗い所。edge: コースの端の外で、これだけかけて元の形に戻す (m)
    // 中心線から flat m まではしっかり、half m までだんだん弱く、横の傾きを rate だけ減らす
    const PISTE = { smooth: 16, smoothWide: 24, edge: 14, half: 24, flat: 8, rate: 0.5 };
    // コースに沿ってならす長さ (m)。斜面を横切るほど長くする (横の傾き 1 あたり cross)。幅が narrow[0] m までの細いコースは、道のように横の傾きも rate まで平らにする
    const ALONG = { min: 20, max: 40, cross: 60, step: 10, narrow: [9, 24], rate: 0.9 };
    const LIDAR_ZOOM = 13; // これより粗いタイルは、遠くでしか使わないので dem_png だけ
    const SEAM = 12; // レーザー測量の範囲の端では、これだけかけて粗い標高につなぐ (画素)

    const raws = new Map(); // 読んだ標高 { h, fine: レーザー測量の割合 }
    let missed = 0; // レーザー測量の無いタイルが続いた数
    const pngs = new Map(); // 地形と陰影が同じタイルを続けて読むので、少しだけ覚えておく

    // 地理院の標高タイルは x = R*2^16 + G*2^8 + B, 標高 = x*0.01m (x >= 2^23 は負値/欠測)。タイルが無ければ null、欠測は NaN
    async function load(kind, z, x, y) {
      const res = await fetch(DEM_URL.replace('{kind}', kind).replace('{z}', z).replace('{x}', x).replace('{y}', y));
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`DEM tile ${res.status}`);
      const bitmap = await createImageBitmap(await res.blob());
      const ctx = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0);
      const src = ctx.getImageData(0, 0, N, N).data;
      const h = new Float32Array(N * N);
      for (let i = 0; i < h.length; i++) {
        const v = src[i * 4] * 65536 + src[i * 4 + 1] * 256 + src[i * 4 + 2];
        h[i] = v === 8388608 ? NaN : v > 8388608 ? (v - 16777216) * 0.01 : v * 0.01;
      }
      return h;
    }

    // 欠けた所までの近さ (画素)。limit より遠ければ limit
    function distanceToHole(h, limit) {
      const d = new Float32Array(N * N);
      for (let i = 0; i < d.length; i++) d[i] = h[i] === h[i] ? limit : 0;
      const pass = (i, x, y, s) => {
        if (x - s >= 0 && x - s < N) d[i] = Math.min(d[i], d[i - s] + 1);
        if (y - s < 0 || y - s >= N) return;
        d[i] = Math.min(d[i], d[i - s * N] + 1);
        if (x > 0) d[i] = Math.min(d[i], d[i - s * N - 1] + 1.4);
        if (x < N - 1) d[i] = Math.min(d[i], d[i - s * N + 1] + 1.4);
      };
      for (let i = 0; i < d.length; i++) pass(i, i % N, Math.floor(i / N), 1);
      for (let i = d.length - 1; i >= 0; i--) pass(i, i % N, Math.floor(i / N), -1);
      return d;
    }

    // 元の標高。海の上などタイルが無ければ null
    function raw(z, x, y) {
      return remember(raws, `${z}/${x}/${y}`, 140, async () => {
        const wide = () => load('dem_png', z, x, y);
        // レーザー測量の無いエリアでは、待たずに粗い標高も頼んでおく
        const early = z < LIDAR_ZOOM || missed > 1 ? wide() : null;
        early?.catch(() => {});
        const fine = z < LIDAR_ZOOM ? null : await load('dem5a_png', z, x, y);
        if (z >= LIDAR_ZOOM) missed = fine ? 0 : missed + 1;
        if (fine && !fine.some((v) => v !== v)) return { h: fine, fine: 1 };
        const h = await (early || wide());
        if (!h) return fine && { h: fine.map((v) => v || 0), fine: 1 };
        for (let i = 0; i < h.length; i++) if (h[i] !== h[i]) h[i] = 0;
        if (!fine) return { h, fine: 0 };
        const near = distanceToHole(fine, SEAM);
        let share = 0;
        for (let i = 0; i < h.length; i++) {
          if (!near[i]) continue;
          h[i] += ((fine[i] - h[i]) * near[i]) / SEAM;
          share++;
        }
        return { h, fine: share / h.length };
      });
    }

    // 正方形 (一辺 w) を、半径 sigma 画素でぼかす。端は、端の値が続くものとして扱う
    function blur(src, w, sigma) {
      const r = Math.max(1, Math.ceil(sigma * 2.5));
      const weights = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
      const sum = weights.reduce((a, b) => a + b);
      const k = Float32Array.from(weights, (v) => v / sum);
      const across = new Float32Array(w * w);
      const row = new Float32Array(w + 2 * r);
      for (let y = 0; y < w; y++) {
        row.fill(src[y * w], 0, r).fill(src[y * w + w - 1], w + r);
        row.set(src.subarray(y * w, y * w + w), r);
        for (let x = 0; x < w; x++) {
          let v = 0;
          for (let i = 0; i < k.length; i++) v += row[x + i] * k[i];
          across[y * w + x] = v;
        }
      }
      const out = new Float32Array(w * w);
      for (let y = 0; y < w; y++) {
        for (let i = 0; i < k.length; i++) {
          const from = Math.min(w - 1, Math.max(0, y + i - r)) * w;
          const weight = k[i];
          for (let x = 0; x < w; x++) out[y * w + x] += across[from + x] * weight;
        }
      }
      return out;
    }

    // コースの線の前後に、つながる別のコースの点を足す (つなぎ目でも高さをなめらかに続けるため)。{ points, first, last: もとの線の範囲 }
    function link(courses) {
      const key = (p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
      const passing = new Map(); // 点 → その点を通る [線, 何番目]
      for (const line of courses) {
        line.forEach((p, i) => {
          if (!passing.has(key(p))) passing.set(key(p), []);
          passing.get(key(p)).push([line, i]);
        });
      }
      // 端 a (手前の点 b) から、step の向きにいちばんまっすぐ続く線の点を、reach だけ
      const beyond = (own, a, b, step) => {
        const reach = 0.06; // z14 のタイルで約 110 m
        const [ux, uy] = [a[0] - b[0], a[1] - b[1]];
        let best = [0.5, null];
        for (const [line, i] of passing.get(key(a))) {
          const next = line[i + step];
          if (line === own || !next) continue;
          const [vx, vy] = [next[0] - a[0], next[1] - a[1]];
          const straight = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
          if (straight > best[0]) best = [straight, [line, i]];
        }
        const out = [];
        if (!best[1]) return out;
        const [line, i] = best[1];
        for (let k = i + step, run = 0; line[k] && run < reach; k += step) {
          run += Math.hypot(line[k][0] - line[k - step][0], line[k][1] - line[k - step][1]);
          out.push(line[k]);
        }
        return out;
      };
      return courses.filter((line) => line.length > 1).map((line) => {
        const before = beyond(line, line[0], line[1], -1).reverse();
        const after = beyond(line, line.at(-1), line.at(-2), 1);
        return { points: [...before, ...line, ...after], first: before.length, last: before.length + line.length - 1 };
      });
    }

    // mode: { treeline, courses: link の結果。元は [[[x, y, 左の幅 m, 右の幅 m], ...], ...] (圧雪するコースの線。z14 のタイル座標) }
    async function winter(z, x, y, mode) {
      const own = await raw(z, x, y);
      if (!own) return null;
      const center = own.h;
      const world = 2 ** z;
      const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / world)));
      const px = (40075016.7 * Math.cos(lat)) / world / N; // 1 画素の大きさ (m)
      // 周りのタイルも使って、つなぎ目に段差が出ないようにする
      const sigma = (own.fine > 0.5 ? PISTE.smooth : PISTE.smoothWide) / px;
      const course = Math.ceil(PISTE.half / px) + Math.ceil((ALONG.max * 2) / px) + 2;
      const soft = Math.ceil((SOFTEN / px) * 2.5) + 1;
      const pad = course + soft + Math.ceil(WIND.reach / px) + 4;
      const w = N + 2 * pad;
      const near = await Promise.all([-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => (i || j ? raw(z, x + i, y + j).then((t) => t?.h, () => null) : center))));
      const base = new Float32Array(w * w);
      for (let j = 0; j < w; j++) {
        for (let i = 0; i < w; i++) {
          const gx = i - pad;
          const gy = j - pad;
          const tx = Math.floor(gx / N);
          const ty = Math.floor(gy / N);
          const tile = near[(ty + 1) * 3 + tx + 1];
          base[j * w + i] = tile
            ? tile[(gy - ty * N) * N + gx - tx * N]
            : center[Math.min(N - 1, Math.max(0, gy)) * N + Math.min(N - 1, Math.max(0, gx))];
        }
      }

      // 1. くぼみと出っ張り
      const mean = blur(base, w, HOLLOW.radius / px);
      // 2. 風上を見上げる角度。高い所が風上にあるほど風下になる
      const edge = pad - course - soft - ((course + soft) & 1); // pad と偶奇をそろえ、となりのタイルと同じ画素で計算する
      const shelter = new Float32Array(w * w); // 角度 (ラジアン) の合計
      const up = new Float32Array(w);
      const upwind = WIND.from.map((deg) => {
        const a = (deg * Math.PI) / 180;
        const steps = new Map();
        for (let d = px; d <= WIND.reach; d += px) {
          const i = Math.round((Math.sin(a) * d) / px);
          const j = Math.round((-Math.cos(a) * d) / px);
          if (i || j) steps.set(j * w + i, 1 / (Math.hypot(i, j) * px));
        }
        return [...steps];
      });
      // 計算が多いので 1 画素おきに求めて、間は両隣の平均にする
      for (let j = edge; j < w - edge; j += 2) {
        const at = j * w;
        for (const steps of upwind) {
          up.fill(-9);
          for (const [offset, inverse] of steps) {
            for (let i = edge; i < w - edge; i += 2) {
              const t = (base[at + i + offset] - base[at + i]) * inverse;
              if (t > up[i]) up[i] = t;
            }
          }
          for (let i = edge; i < w - edge; i += 2) shelter[at + i] += Math.atan(up[i]);
        }
        for (let i = edge + 1; i < w - edge - 1; i += 2) shelter[at + i] = (shelter[at + i - 1] + shelter[at + i + 1]) / 2;
        if (j > edge) for (let i = edge; i < w - edge; i++) shelter[at - w + i] = (shelter[at - 2 * w + i] + shelter[at + i]) / 2;
      }
      let change = new Float32Array(w * w);
      for (let j = edge; j < w - edge; j++) {
        for (let i = edge; i < w - edge; i++) {
          const n = j * w + i;
          const h = base[n];
          const dip = (mean[n] - h) * HOLLOW.rate;
          const limit = dip > 0 ? HOLLOW.fill : HOLLOW.scour;
          const open = Math.min(1, Math.max(0, (h - mode.treeline + 150) / 250)); // 森林限界の下 150m から上 100m にかけて、風が効くようになる
          const degrees = (shelter[n] * 180) / Math.PI / upwind.length;
          const drift = Math.min(WIND.max, Math.max(WIND.min, WIND.rate * (WIND.forest + (1 - WIND.forest) * open) * degrees));
          change[n] = BOOST * (limit * Math.tanh(dip / limit) + drift);
        }
      }
      change = blur(change, w, SOFTEN / px);
      for (let i = 0; i < base.length; i++) if (base[i] > 0) base[i] += change[i];

      // 3. 圧雪するコース
      const sample = (grid, fx, fy) => {
        const i = Math.floor(fx);
        const j = Math.floor(fy);
        const u = fx - i;
        const v = fy - j;
        const n = j * w + i;
        return (grid[n] * (1 - u) + grid[n + 1] * u) * (1 - v) + (grid[n + w] * (1 - u) + grid[n + w + 1] * u) * v;
      };
      const out = new Float32Array(N * N);
      const give = (change) => {
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) out[j * N + i] = change((j + pad) * w + i + pad);
        return out;
      };
      const scale = 2 ** (z - 14) * N;
      const [lo, hi] = [pad - 1, w - pad + 1]; // 結果に使う範囲
      const spans = []; // 結果に関わる区切り { a, b: 両端 [x, y, 左, 右, 沿ってならした高さ, 横の傾きの減らし方], reach: 届く範囲 (画素) }
      for (const { points: line, first, last } of mode.courses) {
        const points = line.map((p) => [p[0] * scale - x * N + pad, p[1] * scale - y * N + pad, p[2], p[3]]);
        const near = [];
        for (let k = first + 1; k <= last; k++) {
          const [a, b] = [points[k - 1], points[k]];
          const reach = Math.max(PISTE.half, a[2] + PISTE.edge, a[3] + PISTE.edge, b[2] + PISTE.edge, b[3] + PISTE.edge) / px;
          if (Math.max(a[0], b[0]) + reach < lo || Math.min(a[0], b[0]) - reach > hi || Math.max(a[1], b[1]) + reach < lo || Math.min(a[1], b[1]) - reach > hi) continue;
          near.push({ a, b, reach });
        }
        if (near.length) grade(points, near);
        spans.push(...near);
      }
      if (!spans.length) return give((n) => base[n]);
      const evened = blur(base, w, sigma);

      // コースに沿ってならした高さを、区切りの両端に書く
      function grade(points, near) {
        // 線を step ごとに区切り、その場の高さ (左右の平均) と横の傾きを調べる
        const list = [];
        let run = 0;
        const last = points.length - 1;
        const room = course - 1; // この外は雪の計算ができていない
        for (let k = 0; k <= last; k++) {
          const [p, q] = [points[k], points[Math.min(k + 1, last)]];
          const back = points[Math.max(k - 1, 0)];
          const [dx, dy] = k < last ? [q[0] - p[0], q[1] - p[1]] : [p[0] - back[0], p[1] - back[1]];
          const length = Math.hypot(dx, dy) || 1;
          const n = k < last ? Math.max(1, Math.round((length * px) / ALONG.step)) : 1;
          for (let i = 0; i < n; i++) {
            const [cx, cy] = [p[0] + (k < last ? (dx * i) / n : 0), p[1] + (k < last ? (dy * i) / n : 0)];
            const inside = cx > pad - room && cy > pad - room && cx < w - 1 - pad + room && cy < w - 1 - pad + room;
            const [ox, oy] = [(-dy / length) * (6 / px), (dx / length) * (6 / px)];
            const [l, c, r] = inside ? [-1, 0, 1].map((s) => sample(base, cx + ox * s, cy + oy * s)) : [0, 0, 0];
            list.push({ at: run + (length * px * i) / n, h: (l + c + r) / 3, tilt: Math.abs(r - l) / 12, inside });
          }
          p.at = run;
          if (k < last) run += length * px;
        }
        // 距離の近いほど重くした直線の当てはめ。端でも傾きを保てる
        const wanted = new Set(near.flatMap((s) => [s.a, s.b]));
        let from = 0;
        for (const p of points) {
          if (!wanted.has(p)) continue;
          while (from < list.length && list[from].at < p.at - ALONG.max * 2) from++;
          const window = [];
          for (let i = from; i < list.length && list[i].at <= p.at + ALONG.max * 2; i++) if (list[i].inside) window.push(list[i]);
          const around = window.filter((v) => Math.abs(v.at - p.at) <= 30);
          const tilt = around.reduce((s, v) => s + v.tilt, 0) / (around.length || 1);
          const long = Math.min(ALONG.max, ALONG.min + ALONG.cross * tilt);
          let [s0, s1, s2, h0, h1] = [0, 0, 0, 0, 0];
          for (const v of window) {
            const d = (v.at - p.at) / long;
            if (Math.abs(d) > 2) continue;
            const g = Math.exp((-d * d) / 2);
            s0 += g;
            s1 += g * d;
            s2 += g * d * d;
            h0 += g * v.h;
            h1 += g * d * v.h;
          }
          const det = s0 * s2 - s1 * s1;
          p[4] = det > 1e-6 ? (s2 * h0 - s1 * h1) / det : NaN;
          const wide = p[2] + p[3];
          p[5] = ALONG.rate + (PISTE.rate - ALONG.rate) * Math.min(1, Math.max(0, (wide - ALONG.narrow[0]) / (ALONG.narrow[1] - ALONG.narrow[0])));
        }
      }
      const groom = new Float32Array(w * w); // ならす強さ
      // 中心線では沿ってならした高さにし、横の傾きは中心線の高さへ寄せて減らす。何本も近いときは、近い線ほど重くして混ぜる
      const pull = new Float32Array(w * w);
      const level = new Float32Array(w * w);
      const flatter = new Float32Array(w * w);
      const most = new Float32Array(w * w);
      const ease = (s) => s * s * (3 - 2 * s);
      for (const { a: [ax, ay, al, ar, ah, af], b: [bx, by, bl, br, bh, bf], reach } of spans) {
        const [dx, dy] = [bx - ax, by - ay];
        const len2 = dx * dx + dy * dy || 1;
        const i1 = Math.min(hi, Math.floor(Math.max(ax, bx) + reach));
        const j1 = Math.min(hi, Math.floor(Math.max(ay, by) + reach));
        for (let j = Math.max(lo, Math.ceil(Math.min(ay, by) - reach)); j <= j1; j++) {
          for (let i = Math.max(lo, Math.ceil(Math.min(ax, bx) - reach)); i <= i1; i++) {
            const t = Math.min(1, Math.max(0, ((i - ax) * dx + (j - ay) * dy) / len2));
            const cx = ax + dx * t;
            const cy = ay + dy * t;
            const d = Math.sqrt((i - cx) ** 2 + (j - cy) ** 2) * px;
            const n = j * w + i;
            const right = dx * (j - ay) - dy * (i - ax) > 0;
            const side = right ? ar + (br - ar) * t : al + (bl - al) * t;
            const inside = (side + PISTE.edge - d) / PISTE.edge;
            if (inside > 0) groom[n] = Math.max(groom[n], ease(Math.min(1, inside)));
            if (d >= PISTE.half) continue;
            const weight = ease(Math.min(1, (PISTE.half - d) / (PISTE.half - PISTE.flat)));
            const own = sample(evened, cx, cy);
            const graded = ah + (bh - ah) * t;
            const rate = af + (bf - af) * t;
            pull[n] += weight;
            level[n] += weight * ((graded === graded ? graded - own : 0) + rate * own);
            flatter[n] += weight * rate;
            if (weight > most[n]) most[n] = weight;
          }
        }
      }
      return give((n) => {
        if (!groom[n]) return base[n];
        const flat = evened[n] + (pull[n] ? (most[n] * (level[n] - flatter[n] * evened[n])) / pull[n] : 0);
        return base[n] + groom[n] * (flat - base[n]);
      });
    }

    // MapLibre の terrain 形式 (mapbox エンコード) の PNG にする。標高の無いタイルは 0m の平面
    async function encode(heights) {
      const canvas = new OffscreenCanvas(N, N);
      const ctx = canvas.getContext('2d');
      const img = ctx.createImageData(N, N);
      for (let i = 0; i < N * N; i++) {
        const v = Math.max(0, Math.round(((heights ? heights[i] : 0) + 10000) * 10));
        img.data[i * 4] = (v >> 16) & 255;
        img.data[i * 4 + 1] = (v >> 8) & 255;
        img.data[i * 4 + 2] = v & 255;
        img.data[i * 4 + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
    }

    // ジャンプ台とまわりの地面は細かい形を別に敷くので、その下だけ低くする
    function carve(h, z, x, y) {
      if (!h || z < LIDAR_ZOOM) return h;
      let out = h;
      for (const { at, heading, half, edge, line, fill } of CUTS) {
        const size = 2 ** z * N;
        const lat = (at[1] * Math.PI) / 180;
        const cx = ((at[0] + 180) / 360) * size - x * N;
        const cy = (0.5 - Math.log((1 + Math.sin(lat)) / (1 - Math.sin(lat))) / (4 * Math.PI)) * size - y * N;
        const px = (40075016.7 * Math.cos(lat)) / size;
        const [from, to] = [line[0][0], line.at(-1)[0]];
        const reach = (to + half) / px;
        if (cx < -reach || cy < -reach || cx > N + reach || cy > N + reach) continue;
        const [e, n] = [Math.sin((heading * Math.PI) / 180), Math.cos((heading * Math.PI) / 180)];
        if (out === h) out = h.slice();
        for (let i = 0; i < out.length; i++) {
          // 画素の左上の角が、その画素の標高の場所 (地図の地形と同じ)
          const east = ((i % N) - cx) * px;
          const north = (cy - Math.floor(i / N)) * px;
          const s = e * east + n * north;
          const weight = Math.min(1, (half - Math.abs(n * east - e * north)) / edge, (s - from) / edge, (to - s) / edge);
          if (weight <= 0) continue;
          let k = 1;
          while (s > line[k][0]) k++;
          const [[s0, h0], [s1, h1]] = [line[k - 1], line[k]];
          const limit = h0 + ((h1 - h0) * (s - s0)) / (s1 - s0);
          if (fill ? out[i] < limit : out[i] > limit) out[i] += weight * (limit - out[i]);
        }
      }
      return out;
    }

    const shapes = new Map(); // 雪を足した標高
    const modes = new Map();
    const plain = ({ z, x, y, key }) => (key ? remember(shapes, `${key}/${z}/${x}/${y}`, 60, () => winter(z, x, y, modes.get(key))) : raw(z, x, y).then((t) => t?.h));
    const heights = async (job) => carve(await plain(job), job.z, job.x, job.y);
    return async (job) => {
      if (job.mode) modes.set(job.key, { ...job.mode, courses: link(job.mode.courses) });
      else if (job.png) return (await remember(pngs, `${job.key}/${job.z}/${job.x}/${job.y}`, 24, async () => encode(await heights(job)))).slice(0);
      else return (await heights(job))?.slice() ?? null;
    };
  }

  // ------------------------------------------------------------------ 呼び出し

  const jobs = new Map();
  let jobId = 0;
  let run; // (job) => Promise
  const inline = () => {
    const work = engine(DEM_URL, remember, CUTS);
    run = (job) => work(job);
  };
  try {
    const source = `'use strict';const work=(${engine})(${JSON.stringify(DEM_URL)},${remember},${JSON.stringify(CUTS)});
onmessage=async({data})=>{try{const r=await work(data);postMessage({id:data.id,r},r?[r.buffer||r]:[])}catch(e){postMessage({id:data.id,error:String(e&&e.message||e)})}};`;
    const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
    worker.onmessage = ({ data }) => {
      const { job, resolve, reject } = jobs.get(data.id);
      jobs.delete(data.id);
      if (data.error) reject(new Error(data.error));
      else resolve(data.r);
    };
    worker.onerror = (e) => {
      // Worker が使えないブラウザでは、画面のスレッドで計算する
      console.warn('地形の計算を別スレッドでできませんでした', e.message);
      inline();
      for (const mode of sent) run(mode);
      for (const { job, resolve, reject } of jobs.values()) run(job).then(resolve, reject);
      jobs.clear();
    };
    run = (job) =>
      new Promise((resolve, reject) => {
        job.id = ++jobId;
        jobs.set(job.id, { job, resolve, reject });
        worker.postMessage(job);
      });
  } catch (e) {
    console.warn('地形の計算を別スレッドでできませんでした', e);
    inline();
  }

  // タイルを頼む。細かいタイルは一度に AT_ONCE 個までで、先に頼んだものから
  const waiting = [];
  let busy = 0;
  function ask(job, signal) {
    // 遠くの粗い地形は、計算が軽く、遅れると地平線に穴があいて見えるので、順番を待たせない
    if (job.png && job.z < WINTER_ZOOM) return run(job);
    return new Promise((resolve, reject) => {
      waiting.push({ job, signal, resolve, reject });
      next();
    });
  }
  function next() {
    while (busy < AT_ONCE && waiting.length) {
      const { job, signal, resolve, reject } = waiting.shift();
      if (signal?.aborted) {
        reject(new DOMException('もう要らないタイル', 'AbortError'));
        continue;
      }
      busy++;
      run(job)
        .then(resolve, reject)
        .finally(() => {
          busy--;
          next();
        });
    }
  }

  // ------------------------------------------------------------------ エリアと季節

  const sent = []; // Worker に渡した冬の条件
  const grids = new Map(); // 立体の物を置くときに使う標高
  let isWinter = true;
  let area = null; // { resort, key, ready: Promise, settle }

  function enter(resort) {
    if (area?.resort === resort) return;
    const next = { resort, key: null };
    next.ready = new Promise((resolve) => {
      next.settle = resolve;
    });
    area = next;
    setTimeout(() => area === next && !next.key && setCourses(resort.id, []), WAIT);
  }

  const tilePoint = ([lng, lat]) => {
    const s = Math.sin((lat * Math.PI) / 180);
    return [((lng + 180) / 360) * 2 ** 14, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** 14];
  };

  // 一度決めたら変えない。途中で変えると、先に読んだ地形と合わなくなる
  function setCourses(id, features) {
    if (area?.resort.id !== id || area.key) return;
    const courses = features
      .filter(({ properties: p }) => p.kind === 'run' && !/^(park|freeride)$/.test(p.difficulty) && !/^(backcountry|mogul)/.test(p.grooming))
      .map((f) => pistes.sidesOf(f.geometry.coordinates).map(({ at, left, right }) => [...tilePoint(at), left, right]));
    const key = `${id}-${courses.length}`;
    const mode = { key, mode: { treeline: area.resort.treeline ?? TREELINE, courses } };
    sent.push(mode);
    run(mode);
    area.key = key;
    area.settle();
  }

  const shape = () => (isWinter && area ? area.resort.id : 'summer');

  // 冬の形を使うタイルなら、その条件の名前。元の標高のままなら ''
  async function keyFor(z, summer) {
    if (summer || !isWinter || !area || z < WINTER_ZOOM) return '';
    const own = area;
    await own.ready;
    return own.key;
  }

  return {
    enter,
    setCourses,
    setWinter(on) {
      if (on === isWinter) return false;
      isWinter = on;
      return true;
    },
    get url() {
      return `gsidem://${shape()}/{z}/{x}/{y}`;
    },
    async mapTile(url, signal) {
      const [z, x, y] = url.split('/').slice(-3).map(Number);
      // 作っている間に季節が変わったら、今の形で作り直す (古い形が後から届いて、新しい形を上書きしないように)
      for (;;) {
        const now = shape();
        const data = await ask({ png: true, key: await keyFor(z), z, x, y }, signal);
        if (now === shape()) return data;
      }
    },
    async heights(z, x, y, summer = false) {
      const key = await keyFor(z, summer);
      return remember(grids, `${key}/${z}/${x}/${y}`, 48, () => ask({ key, z, x, y })).catch(() => null);
    },
  };
})();
