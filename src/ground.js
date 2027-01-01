'use strict';

// 地面の高さ。国土地理院の標高タイル (dem_png) を読んで、地図の地形・陰影と、立体の木や建物などに渡す。
//
// 冬は、雪で変わった形にする。沢やくぼ地には雪が溜まり、尾根や風上は薄くなって、夏より起伏がゆるやかになる。
// 雪が一様に積もった分 (どこも数 m) は形を変えないので足さず、周りとの差だけを足し引きする。
//   1. 浅いくぼみは埋まり、出っ張りは薄くなる
//   2. 北西の季節風で、風下に吹きだまり、風上は削れる。森の中では弱い
//   3. 圧雪するコースは、横の傾きが少し平らになる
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
  const DEM_URL = 'https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png';
  const WINTER_ZOOM = 13; // これより粗いタイルは、遠くでしか使わず形の差も見えないので、元のまま
  const TREELINE = 1500; // resorts.js に treeline が無いエリアの森林限界 (m)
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

  function engine(DEM_URL, remember) {
    const N = 256;
    const BOOST = 2; // 実測の何倍にするか
    const HOLLOW = { radius: 20, rate: 0.6, fill: 3, scour: 1.5 }; // 周り radius m の平均との差の rate 倍。fill: 埋まる上限 m, scour: 薄くなる上限 m
    const WIND = { from: [292.5, 315, 337.5], reach: 100, rate: 0.05, forest: 0.3, min: -2, max: 8 }; // 風上 reach m までを見上げる角度 1 度あたり rate m。forest: 森の中での割合
    const SOFTEN = 8; // 仕上げにならす半径 (m)
    const PISTE = { half: 24, flat: 8, rate: 0.5 }; // 中心線から flat m まではしっかり、half m までだんだん弱く、横の傾きを rate だけ減らす

    const raws = new Map(); // 読んだ標高
    const pngs = new Map(); // 地形と陰影が同じタイルを続けて読むので、少しだけ覚えておく

    // 地理院の dem_png は x = R*2^16 + G*2^8 + B, 標高 = x*0.01m (x >= 2^23 は負値/欠測)。海の上などタイルが無ければ null
    function raw(z, x, y) {
      return remember(raws, `${z}/${x}/${y}`, 140, async () => {
        const res = await fetch(DEM_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y));
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`DEM tile ${res.status}`);
        const bitmap = await createImageBitmap(await res.blob());
        const ctx = new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bitmap, 0, 0);
        const src = ctx.getImageData(0, 0, N, N).data;
        const h = new Float32Array(N * N);
        for (let i = 0; i < h.length; i++) {
          const v = src[i * 4] * 65536 + src[i * 4 + 1] * 256 + src[i * 4 + 2];
          h[i] = v === 8388608 ? 0 : v > 8388608 ? (v - 16777216) * 0.01 : v * 0.01;
        }
        return h;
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

    // mode: { treeline, courses: [[[x, y], ...], ...] (圧雪するコースの線。z14 のタイル座標) }
    async function winter(z, x, y, mode) {
      const center = await raw(z, x, y);
      if (!center) return null;
      const world = 2 ** z;
      const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / world)));
      const px = (40075016.7 * Math.cos(lat)) / world / N; // 1 画素の大きさ (m)
      // 周りのタイルも使って、つなぎ目に段差が出ないようにする
      const course = Math.ceil(PISTE.half / px) + 1;
      const soft = Math.ceil((SOFTEN / px) * 2.5) + 1;
      const pad = course + soft + Math.ceil(WIND.reach / px) + 4;
      const w = N + 2 * pad;
      const near = await Promise.all([-1, 0, 1].flatMap((j) => [-1, 0, 1].map((i) => (i || j ? raw(z, x + i, y + j).catch(() => null) : center))));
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

      // 3. 圧雪するコース。中心線の高さへ寄せる。何本も近いときは、近い線ほど重くして混ぜる
      const half = PISTE.half / px;
      const scale = 2 ** (z - 14) * N;
      const pull = new Float32Array(w * w);
      const level = new Float32Array(w * w);
      const most = new Float32Array(w * w);
      const at = (fx, fy) => {
        const i = Math.floor(fx);
        const j = Math.floor(fy);
        const u = fx - i;
        const v = fy - j;
        const n = j * w + i;
        return (base[n] * (1 - u) + base[n + 1] * u) * (1 - v) + (base[n + w] * (1 - u) + base[n + w + 1] * u) * v;
      };
      const [lo, hi] = [pad - 1, w - pad + 1]; // 結果に使う範囲
      for (const line of mode.courses) {
        for (let k = 1; k < line.length; k++) {
          const ax = line[k - 1][0] * scale - x * N + pad;
          const ay = line[k - 1][1] * scale - y * N + pad;
          const bx = line[k][0] * scale - x * N + pad;
          const by = line[k][1] * scale - y * N + pad;
          const i0 = Math.max(lo, Math.ceil(Math.min(ax, bx) - half));
          const i1 = Math.min(hi, Math.floor(Math.max(ax, bx) + half));
          const j0 = Math.max(lo, Math.ceil(Math.min(ay, by) - half));
          const j1 = Math.min(hi, Math.floor(Math.max(ay, by) + half));
          const len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
          for (let j = j0; j <= j1; j++) {
            for (let i = i0; i <= i1; i++) {
              const t = Math.min(1, Math.max(0, ((i - ax) * (bx - ax) + (j - ay) * (by - ay)) / len2));
              const cx = ax + (bx - ax) * t;
              const cy = ay + (by - ay) * t;
              const d = Math.sqrt((i - cx) ** 2 + (j - cy) ** 2) * px;
              if (d >= PISTE.half) continue;
              const s = Math.min(1, (PISTE.half - d) / (PISTE.half - PISTE.flat));
              const weight = s * s * (3 - 2 * s);
              const n = j * w + i;
              pull[n] += weight;
              level[n] += weight * at(cx, cy);
              if (weight > most[n]) most[n] = weight;
            }
          }
        }
      }
      const out = new Float32Array(N * N);
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const n = (j + pad) * w + i + pad;
          out[j * N + i] = base[n] + (pull[n] ? PISTE.rate * most[n] * (level[n] / pull[n] - base[n]) : 0);
        }
      }
      return out;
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

    const shapes = new Map(); // 雪を足した標高
    const modes = new Map();
    const heights = ({ z, x, y, key }) => (key ? remember(shapes, `${key}/${z}/${x}/${y}`, 60, () => winter(z, x, y, modes.get(key))) : raw(z, x, y));
    return async (job) => {
      if (job.mode) modes.set(job.key, job.mode);
      else if (job.png) return (await remember(pngs, `${job.key}/${job.z}/${job.x}/${job.y}`, 24, async () => encode(await heights(job)))).slice(0);
      else return (await heights(job))?.slice() ?? null;
    };
  }

  // ------------------------------------------------------------------ 呼び出し

  const jobs = new Map();
  let jobId = 0;
  let run; // (job) => Promise
  const inline = () => {
    const work = engine(DEM_URL, remember);
    run = (job) => work(job);
  };
  try {
    const source = `'use strict';const work=(${engine})(${JSON.stringify(DEM_URL)},${remember});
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

  // タイルを頼む。一度に AT_ONCE 個までで、先に頼んだものから
  const waiting = [];
  let busy = 0;
  function ask(job, signal) {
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
      .map((f) => f.geometry.coordinates.map(tilePoint));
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
