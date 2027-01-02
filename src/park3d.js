// ---------------------------------------------------------------------------
// スノーパーク (キッカー・ボックス・レールなど) の立体表示 (冬だけ)
//
// 場所と種類は src/parks.js の items に書く (公式の配置図などをもとにする)。
//   { type, size, name, at: [経度, 緯度] (アイテムの中心), heading: 滑る向き (北から時計回りの度) }
//   type … 下の SHAPES のどれか
//   size … キッカーは飛び出し口から着地の斜面までの長さ、ボウルとアーチは幅、ほかは全長 (m)
//   side … バンクの壁が、滑る人の右 (1) か左 (-1) か / count … ウェーブの山の数
// 高さや幅は公開されていないので、size から決めた標準的な形にする。
// キッカーの真ん中を通るコースでは、滑るときに踏み切って飛び、ウェーブなどはその上を通る (hopAlong)。
// 描画は buildings.js が受け持つ。
// ---------------------------------------------------------------------------

const park3d = (() => {
  const SNOW = [0.95, 0.97, 1];
  const DYE = [0.2, 0.5, 0.95]; // 踏み切りと着地の目印に雪へ吹き付ける色
  const DECK = [0.13, 0.14, 0.16];
  const PANEL = [0.93, 0.42, 0.1];
  const STEEL = [0.55, 0.58, 0.62];
  const BURY = 0.8; // 地形の細かい凸凹で浮かないよう、縁を地面の下まで伸ばす (m)
  const lerp = (a, b, t) => a + (b - a) * t;

  // キッカーの寸法 (m)。踏み切りの先端を 0 として、手前 ramp から上り、table の平らな部分の先に land の下り斜面がある
  function kickerSize(size) {
    const top = 0.45 + 0.19 * size;
    return { top, deck: top * 0.55, ramp: 2.5 + 0.95 * size, table: size, land: 2.5 + 1.3 * size, lipWidth: 2.8 + 0.15 * size, width: 5 + 0.5 * size };
  }
  const rampHeight = (k, s) => k.top * Math.max(0, 1 + s / k.ramp) ** 1.6;
  const deckHeight = (k, s) => (s < 0 ? k.deck * Math.max(0, 1 + s / k.ramp) : s < k.table ? k.deck : k.deck * Math.max(0, 1 - (s - k.table) / k.land));

  // ---- 形: アイテムごとの座標 [滑る向き s, 右 t, 地面からの高さ h] (m) の三角形の並び

  function makeShape() {
    const points = [];
    const colors = [];
    const tri = (a, b, c, color) => {
      points.push(a, b, c);
      colors.push(color, color, color);
    };
    const quad = (a, b, c, d, color) => {
      tri(a, b, c, color);
      tri(a, c, d, color);
    };
    return { points, colors, tri, quad };
  }

  // 雪の山: ss と ts の格子の上に、高さ heightOf(s, t) の面を張る
  function mound(shape, ss, ts, heightOf, colorOf = () => SNOW, bend = (s, t) => [s, t]) {
    const at = (u, v) => {
      const [s, t] = bend(u, v); // 弧に沿った格子のとき (バンク)
      const h = heightOf(s, t);
      return [s, t, h > 0.02 ? h : -BURY];
    };
    for (let i = 1; i < ss.length; i++) {
      for (let j = 1; j < ts.length; j++) {
        const [s0, s1, t0, t1] = [ss[i - 1], ss[i], ts[j - 1], ts[j]];
        const q = [at(s0, t0), at(s1, t0), at(s1, t1), at(s0, t1)];
        if (q.every((p) => p[2] === -BURY)) continue;
        shape.quad(...q, colorOf((s0 + s1) / 2, (t0 + t1) / 2));
      }
    }
  }

  const steps = (from, to, step, extra = []) => {
    const n = Math.max(1, Math.ceil((to - from) / step));
    const list = Array.from({ length: n + 1 }, (_, i) => lerp(from, to, i / n));
    return [...new Set([...list, ...extra.filter((v) => v > from && v < to)])].sort((a, b) => a - b);
  };

  function kicker(shape, size) {
    const k = kickerSize(size);
    const lip = k.lipWidth / 2;
    const half = k.width / 2;
    // 踏み切り台は先端で切り立つので、先端のすぐ先までの格子を別に作る
    const deckTs = steps(-half - k.deck - 0.6, half + k.deck + 0.6, 0.5, [-half, half]);
    mound(
      shape,
      steps(-k.ramp, k.table + k.land, 0.6, [0, k.table - 0.15, k.table + 0.15]),
      deckTs,
      (s, t) => deckHeight(k, s) - Math.max(0, Math.abs(t) - half),
      (s, t) => (Math.abs(s - k.table) < 0.15 && Math.abs(t) < half ? DYE : SNOW),
    );
    lipped(shape, { ramp: k.ramp, half: lip, height: (s) => rampHeight(k, s) });
  }

  // 手前から上って、先端 (s = 0) で切り立つ雪の台
  function lipped(shape, { ramp, half, height, slope = 0.5 }) {
    const edge = half + height(0) * slope + 0.3; // slope: 横の面の傾き
    const ts = steps(-edge, edge, 0.4, [-half, -half + 0.2, half - 0.2, half]);
    const h = (s, t) => height(s) - Math.max(0, Math.abs(t) - half) / slope;
    mound(shape, steps(-ramp, 0, 0.5, [-0.35]), ts, h, (s, t) =>
      Math.abs(t) < half && (s > -0.35 || (Math.abs(t) > half - 0.2 && s > -ramp * 0.6)) ? DYE : SNOW,
    );
    for (let j = 1; j < ts.length; j++) {
      const [a, b] = [ts[j - 1], ts[j]].map((t) => [t, Math.max(-BURY, h(0, t))]);
      shape.quad([0, a[0], a[1]], [0, a[0], -BURY], [0, b[0], -BURY], [0, b[0], b[1]], SNOW);
    }
  }

  // 切り立った壁。上って当て込む
  function wall(shape, size) {
    const top = 1 + 0.25 * size;
    lipped(shape, { ramp: size, half: 1 + 0.3 * size, height: (s) => top * Math.max(0, 1 + s / size) ** 2 });
  }

  // 弧の土手の断面: 頂上からの距離 across (内側が負) → 高さ。両端は bermEnd でなだらかに低くする
  const berm = (across, { top, inside, outside }) => top * (across < 0 ? Math.max(0, 1 + across / inside) ** 1.5 : Math.max(0, 1 - Math.max(0, across - 0.4) / outside));
  const bermEnd = (k) => {
    const end = Math.max(0, Math.min(1, k));
    return end * end * (3 - 2 * end);
  };

  // 上を滑って通る雪の山: アイテム → { ss, ts (格子), height(s, t), dye (色を付ける所) }
  const RIDEABLE = {
    // 山が続くウェーブ (ロール)
    wave({ size, count = Math.max(2, Math.round(size / 7)) }) {
      const top = Math.min(1.2, (0.11 * size) / count);
      const half = 3;
      return {
        ss: steps(-size / 2, size / 2, Math.min(1, size / count / 8)),
        ts: steps(-half - 2, half + 2, 1, [-half, half]),
        height: (s, t) => (Math.abs(s) >= size / 2 ? 0 : (top * (1 - Math.cos((2 * Math.PI * count * (s + size / 2)) / size))) / 2) * Math.min(1, Math.max(0, (half + 2 - Math.abs(t)) / 2)),
      };
    },
    // 上が平らな台 (テーブル)。踏み切り台は無い
    table({ size }) {
      const top = 0.5 + 0.1 * size;
      const [up, down] = [2.5 * top + 1, 3.5 * top + 1];
      const half = 2 + 0.2 * size;
      const [from, to] = [-size / 2 - up, size / 2 + down];
      return {
        ss: steps(from, to, 0.6, [-size / 2, size / 2]),
        ts: steps(-half - top * 1.5, half + top * 1.5, 0.6, [-half, half]),
        height: (s, t) => Math.max(0, top * Math.min(1, (s - from) / up, (to - s) / down) - Math.max(0, Math.abs(t) - half) / 1.5),
        dye: (s, t) => Math.abs(s - size / 2) < 0.3 && Math.abs(t) < half,
      };
    },
    // ハーフパイプ。地面は掘れないので、両側に壁を盛る。size は長さ
    halfpipe({ size }) {
      const [flat, r, wall, deck] = [2.5, 4, 3.9, 2]; // 底の平らな所の半分・壁の丸み・壁の幅・壁の上の平らな所
      const top = r - Math.sqrt(r * r - wall * wall);
      const edge = flat + wall + deck;
      return {
        ss: steps(-size / 2 - 0.5, size / 2 + 0.5, 1.5, [-size / 2, size / 2]),
        ts: steps(-edge - top * 1.3, edge + top * 1.3, 0.5, [flat, flat + wall - 0.5, flat + wall - 0.2, flat + wall, edge].flatMap((t) => [-t, t])),
        height(s, t) {
          if (Math.abs(s) > size / 2) return 0;
          const x = Math.abs(t) - flat;
          if (x <= 0) return 0;
          return x < wall ? r - Math.sqrt(r * r - x * x) : top - Math.max(0, x - wall - deck) / 1.3;
        },
        dye: (s, t) => Math.abs(Math.abs(t) - flat - wall - 0.25) < 0.26,
      };
    },
    // 雪の円すい (ボルケーノ)。size は直径
    volcano({ size }) {
      const top = 0.28 * size;
      const list = steps(-size / 2, size / 2, 0.5);
      return { ss: list, ts: list, height: (s, t) => Math.min(top * 0.85, top * Math.max(0, 1 - Math.hypot(s, t) / (size / 2))) };
    },
    // 弧を描く土手 (バンク)。at が土手の真ん中で、滑る人はその内側を回る
    bank({ size, side = 1 }) {
      const r = size * 0.6;
      const top = 0.6 + 0.06 * size;
      const inside = 1.8 * top;
      const reach = size / 2 / r;
      const arc = steps(-size / 2, size / 2, 0.5);
      return {
        ss: [-r * Math.sin(reach) - 1, r * Math.sin(reach) + 1],
        // 縁がギザギザにならないよう、格子を弧に沿わせる (左右どちらの向きでも、面の表裏がそろうように並べる)
        us: side > 0 ? arc : arc.reverse(),
        ts: steps(-inside, 1.7, 0.35, [0, 0.4]),
        bend: (u, v) => [(r + v) * Math.sin(u / r), side * ((r + v) * Math.cos(u / r) - r)],
        height(s, t) {
          const y = t * side + r; // 弧の中心から
          return berm(Math.hypot(s, y) - r, { top, inside, outside: 1.3 }) * bermEnd(((1 - Math.abs(Math.atan2(s, y)) / reach) * size) / 5);
        },
      };
    },
    // すり鉢形 (ボウル)。左右と下側を土手が囲み、上から入る。size は差し渡し、at が真ん中
    bowl({ size }) {
      const r = size / 2;
      const top = 0.5 + 0.07 * size;
      const inside = Math.min(r - 0.5, 2.4 * top);
      const outside = 2.2 * top;
      const reach = 1.9; // 下側の真ん中から、土手が続く角度 (ラジアン)
      return {
        ss: [-r, r + outside],
        us: steps(-reach * r, reach * r, 0.6).reverse(),
        ts: steps(-inside, outside + 0.4, 0.5, [0, 0.4]),
        bend: (u, v) => [(r + v) * Math.cos(u / r), (r + v) * Math.sin(u / r)],
        height: (s, t) => berm(Math.hypot(s, t) - r, { top, inside, outside }) * bermEnd(((reach - Math.abs(Math.atan2(t, s))) * r) / 5),
      };
    },
    // コブが並ぶ斜面。size は長さ
    bumps({ size }) {
      const [pitch, lane, half, top, low] = [7, 2.4, 6, 0.95, 0.12]; // コブの間隔・コブ 1 つの幅・斜面の幅の半分・高さ・谷の底の高さ
      return {
        ss: steps(-size / 2, size / 2, 0.7),
        ts: steps(-half, half, 0.6),
        height(s, t) {
          const wave = (1 + Math.cos((2 * Math.PI * s) / pitch) * Math.cos((Math.PI * t) / lane)) / 2;
          return (low + top * wave) * Math.max(0, Math.min(1, half - Math.abs(t), (size / 2 - Math.abs(s)) / 2));
        },
      };
    },
  };
  const ride = (shape, item) => {
    const { ss, us = ss, ts, height, dye, bend } = RIDEABLE[item.type](item);
    mound(shape, us, ts, height, dye && ((s, t) => (dye(s, t) ? DYE : SNOW)), bend);
  };

  // 尾根のように両側から越えるスパイン。尾根は滑る向きに伸びる
  function spine(shape, size) {
    const top = 0.6 + 0.12 * size;
    const half = 1.2 + 0.32 * size;
    mound(
      shape,
      steps(-size / 2, size / 2, 0.6),
      steps(-half, half, 0.3, [-0.15, 0.15]),
      (s, t) => top * Math.min(1, (1 - Math.abs(s) / (size / 2)) * 2.2) * (1 - Math.abs(t) / half) ** 1.4,
      (s, t) => (Math.abs(t) < 0.15 && Math.abs(s) < size * 0.4 ? DYE : SNOW),
    );
  }

  // a から b までの太さ r の筒
  function tube(shape, a, b, r, color, sides = 10) {
    const ring = (p, i) => {
      const angle = (i / sides) * 2 * Math.PI;
      return [p[0], p[1] + Math.cos(angle) * r, p[2] + Math.sin(angle) * r];
    };
    for (let i = 0; i < sides; i++) {
      shape.quad(ring(a, i), ring(b, i), ring(b, i + 1), ring(a, i + 1), color);
      shape.tri(a, ring(a, i), ring(a, i + 1), color);
      shape.tri(b, ring(b, i), ring(b, i + 1), color);
    }
  }

  // 上に乗るもの共通の、乗り口の雪のスロープ
  function runIn(shape, start, height, half = 0.9) {
    const length = 2.2 + height * 3;
    mound(shape, steps(start - length, start - 0.35, 0.5), steps(-half - 0.5, half + 0.5, 0.35, [-half, half]), (s, t) => {
      const up = (s - (start - length)) / (length - 0.35);
      return height * 0.95 * Math.min(1, up * 1.05) - Math.max(0, Math.abs(t) - half) * 1.6;
    });
    const h = height * 0.95;
    shape.quad([start - 0.35, -half, h], [start - 0.35, -half, -BURY], [start - 0.35, half, -BURY], [start - 0.35, half, h], SNOW);
  }

  const posts = (shape, list, t = 0) => {
    for (const [s, h] of list) {
      shape.quad([s - 0.06, t - 0.05, h], [s + 0.06, t - 0.05, h], [s + 0.06, t - 0.05, -BURY], [s - 0.06, t - 0.05, -BURY], STEEL);
      shape.quad([s - 0.06, t + 0.05, h], [s + 0.06, t + 0.05, h], [s + 0.06, t + 0.05, -BURY], [s - 0.06, t + 0.05, -BURY], STEEL);
      shape.quad([s - 0.06, t - 0.05, h], [s - 0.06, t + 0.05, h], [s - 0.06, t + 0.05, -BURY], [s - 0.06, t - 0.05, -BURY], STEEL);
      shape.quad([s + 0.06, t - 0.05, h], [s + 0.06, t + 0.05, h], [s + 0.06, t + 0.05, -BURY], [s + 0.06, t - 0.05, -BURY], STEEL);
    }
  };

  // 横から見た形: [全長に対する位置 (-0.5〜0.5), 上面の高さ (m)] の並び
  const FLAT = [[-0.5, 0.5], [0.5, 0.5]];
  const DOWN = [[-0.5, 0.6], [0, 0.6], [0.5, 0.22]]; // フラットダウン
  const STEP_DOWN = [[-0.5, 0.75], [-0.2, 0.75], [0.2, 0.35], [0.5, 0.35]]; // フラットダウンフラット
  const CANNON = [[-0.5, 0.5], [0.5, 1.2]]; // 先が上がる
  const RAINBOW = Array.from({ length: 11 }, (_, i) => [i / 10 - 0.5, 0.35 + 0.8 * Math.sin((i / 10) * Math.PI)]);

  // 箱形のボックス。half: 幅の半分
  function box(shape, size, { profile = FLAT, half = 0.28 } = {}) {
    const line = profile.map(([k, h]) => [k * size, h]);
    for (let i = 1; i < line.length; i++) {
      const [[s0, h0], [s1, h1]] = [line[i - 1], line[i]];
      shape.quad([s0, -half, h0], [s1, -half, h1], [s1, half, h1], [s0, half, h0], DECK);
      for (const t of [-half, half]) {
        shape.quad([s0, t, h0 - 0.03], [s1, t, h1 - 0.03], [s1, t, h1 - 0.4], [s0, t, h0 - 0.4], PANEL);
        tube(shape, [s0, t, h0], [s1, t, h1], 0.035, STEEL, 6);
      }
    }
    for (const [s, h] of [line[0], line.at(-1)]) shape.quad([s, -half, h], [s, half, h], [s, half, h - 0.4], [s, -half, h - 0.4], PANEL);
    for (const t of [-half, half]) posts(shape, [[-size / 2 + 0.3, 0.3], [0, 0.3]], t);
    runIn(shape, -size / 2, line[0][1], Math.max(0.9, half + 0.3));
  }

  // レール: tubes は管を並べる位置
  function rail(shape, size, { profile = FLAT, tubes = [0], radius = 0.05, color = STEEL } = {}) {
    const line = profile.map(([k, h]) => [k * size, h - radius]);
    const heightAt = (s) => {
      const i = Math.max(1, line.findIndex(([x]) => x >= s));
      const [[s0, h0], [s1, h1]] = [line[i - 1], line[i]];
      return lerp(h0, h1, (s - s0) / (s1 - s0));
    };
    for (const t of tubes) {
      for (let i = 1; i < line.length; i++) tube(shape, [line[i - 1][0], t, line[i - 1][1]], [line[i][0], t, line[i][1]], radius, color);
      posts(shape, [-0.42, 0, 0.42].map((k) => [k * size, heightAt(k * size) - radius * 0.5]), t);
    }
    for (let i = 0; tubes.length > 1 && i <= 6; i++) {
      const s = lerp(-size / 2, size / 2, i / 6);
      tube(shape, [s - 0.03, 0, heightAt(s) - 0.07], [s + 0.03, 0, heightAt(s) - 0.07], 0.17, color, 4);
    }
    runIn(shape, -size / 2, line[0][1] + radius);
  }

  // 下をくぐるアーチ。size は幅
  function arch(shape, size) {
    const foot = 1.2; // ここまでまっすぐ立ち上がる (m)
    const line = [[0, -size / 2, -BURY], ...Array.from({ length: 13 }, (_, i) => [0, (-size / 2) * Math.cos((i / 12) * Math.PI), foot + (size / 2) * Math.sin((i / 12) * Math.PI)]), [0, size / 2, -BURY]];
    for (let i = 1; i < line.length; i++) hoop(shape, line[i - 1], line[i], 0.16);
  }
  // 滑る向きと直角の面の中で、a から b へ渡す角材
  function hoop(shape, a, b, r) {
    const [dt, dh] = [b[1] - a[1], b[2] - a[2]];
    const k = r / Math.hypot(dt, dh);
    const at = (p, s, side) => [s * r, p[1] - side * dh * k, p[2] + side * dt * k];
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    ring.forEach(([s, side], i) => {
      const [s1, side1] = ring[(i + 1) % 4];
      shape.quad(at(a, s, side), at(b, s, side), at(b, s1, side1), at(a, s1, side1), PANEL);
    });
  }

  const boxes = (options) => (shape, { size }) => box(shape, size, options);
  const rails = (options) => (shape, { size }) => rail(shape, size, options);
  const SHAPES = {
    kicker: (shape, { size }) => kicker(shape, size),
    spine: (shape, { size }) => spine(shape, size), // ミニヒップにも使う
    wall: (shape, { size }) => wall(shape, size),
    wave: ride,
    table: ride,
    bank: ride,
    bowl: ride,
    bumps: ride,
    halfpipe: ride,
    volcano: ride,
    box: boxes(), // まっすぐなボックス
    downBox: boxes({ profile: DOWN }),
    narrowBox: boxes({ half: 0.16 }),
    wideBox: boxes({ half: 0.6 }),
    rainbowBox: boxes({ profile: RAINBOW }),
    rail: rails(), // 細いレール
    downRail: rails({ profile: DOWN }),
    stepRail: rails({ profile: STEP_DOWN }),
    fatRail: rails({ radius: 0.13 }),
    rainbow: rails({ profile: RAINBOW, radius: 0.1 }),
    double: rails({ tubes: [-0.17, 0.17] }),
    shotgun: rails({ tubes: [-0.12, 0.12], radius: 0.11 }), // 太い管が 2 本並ぶもの
    slimPipe: rails({ radius: 0.09, color: DECK }),
    pipe: rails({ radius: 0.17, color: DECK }), // 塩ビ管
    cannon: rails({ profile: CANNON, radius: 0.17, color: DECK }),
    drum: rails({ radius: 0.3, color: PANEL }), // ドラム缶
    arch: (shape, { size }) => arch(shape, size), // 下をくぐる
  };

  // ---- 地図への置き方

  // アイテムの座標 [s, t] → [経度, 緯度]。キッカーは中心から踏み切りの先端までずらす
  function placer({ type, size, at, heading }) {
    const k = type === 'kicker' && kickerSize(size);
    const shift = k ? (k.ramp - k.table - k.land) / 2 : 0;
    const [sin, cos] = [Math.sin((heading * Math.PI) / 180), Math.cos((heading * Math.PI) / 180)];
    const north = 110990;
    const east = 111320 * Math.cos((at[1] * Math.PI) / 180);
    return {
      lngLat: (s, t) => [at[0] + ((s + shift) * sin + t * cos) / east, at[1] + ((s + shift) * cos - t * sin) / north],
      local([lng, lat]) {
        const [x, y] = [(lng - at[0]) * east, (lat - at[1]) * north];
        return [x * sin + y * cos - shift, x * cos - y * sin];
      },
    };
  }

  const MARGIN = 8; // 影を落とす範囲を、アイテムの周りにこれだけ広げる (m)
  const CELL = 1.5; // 影を載せる地面の格子の間隔 (m)
  const PIXELS = 7; // 影の画像の細かさ (1 m あたりの画素)

  // アイテムと周りの地面の標高を求めておく。elevations: [経度, 緯度] の並び → 標高の並び
  async function prepare(resort, elevations) {
    const items = (resort.park?.items || []).map((item) => {
      const shape = makeShape();
      SHAPES[item.type](shape, item);
      const { lngLat } = placer(item);
      const range = (k) => {
        const list = shape.points.map((q) => q[k]);
        const [from, to] = [list.reduce((a, b) => Math.min(a, b)) - MARGIN, list.reduce((a, b) => Math.max(a, b)) + MARGIN];
        const n = Math.ceil((to - from) / CELL);
        return Array.from({ length: n + 1 }, (_, i) => lerp(from, to, i / n));
      };
      const [ss, ts] = [range(0), range(1)];
      const floor = ss.flatMap((s) => ts.map((t) => [s, t]));
      return { item, shape, ss, ts, floor, lngLats: [...shape.points, ...floor].map(([s, t]) => lngLat(s, t)) };
    });
    if (!items.length) return null;
    const ground = await elevations(items.flatMap((p) => p.lngLats));
    if (ground.some((h) => h == null)) return null;
    let from = 0;
    for (const p of items) p.ground = ground.slice(from, (from += p.lngLats.length));
    return items;
  }

  // 雪は白い地面に溶け込まないよう、面の向きで明るさを付けた色にする
  function shadeOf(color, normal, look) {
    const [nx, ny, nz] = normal;
    const { dir } = look.sun;
    const sunny = nx * dir[0] + ny * dir[1] + nz * dir[2] - dir[1]; // 平らな雪面と比べた日の当たり方
    const light = 1 - 0.45 * (1 - Math.max(0, ny)) + (look.shadow ? 0.5 * Math.min(0, sunny) + 0.12 * Math.max(0, sunny) : 0);
    if (color !== SNOW && color !== DYE) return color.map((v) => v * (0.55 + 0.45 * Math.min(1, Math.max(0, light))));
    const k = Math.min(1, Math.max(0.3, light - 0.06));
    return color.map((v, i) => v * lerp(look.shade[i] * 0.9 + 0.1, 1, k));
  }

  function build(THREE, items, project, exag, look) {
    const group = new THREE.Group();
    const position = [];
    const colors = [];
    const decals = [];
    for (const { item, shape, ss, ts, floor, lngLats, ground } of items) {
      const count = shape.points.length;
      const world = lngLats.map((p, i) => {
        const [x, y] = project(p);
        return [x, ground[i] * exag + (i < count ? shape.points[i][2] : 0.03), -y];
      });
      for (let i = 0; i < count; i += 3) {
        const [a, b, c] = [world[i], world[i + 1], world[i + 2]];
        const [u, v] = [b, c].map((q) => q.map((w, k) => w - a[k]));
        // 雪の面は、どれも外側がこの向きになる順に点を並べてある
        const n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]];
        const size = Math.hypot(...n) || 1;
        const lamp = night3d.sample(a[0], a[2]);
        const color = shadeOf(shape.colors[i], n.map((w) => w / size), look).map((v, k) => v * Math.min(1, look.tone[k] + lamp[k]));
        position.push(...a, ...b, ...c);
        colors.push(...color, ...color, ...color);
      }
      if (look.shadow) decals.push(shadowDecal(THREE, item, shape, ss, ts, floor.map((_, i) => world[count + i]), look));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    group.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })), ...decals);
    return {
      group,
      update(eye) {
        for (const d of decals) d.material.uniforms.eye.value.copy(eye);
      },
      dispose() {
        for (const m of group.children) {
          m.geometry.dispose();
          m.material.uniforms?.map.value.dispose();
          m.material.dispose();
        }
      },
    };
  }

  // 雪面に落ちる影: 形を太陽の向きに地面へ倒した絵を作り、地形に沿った板に貼る
  function shadowDecal(THREE, item, shape, ss, ts, floor, look) {
    const [s0, s1, t0, t1] = [ss[0], ss.at(-1), ts[0], ts.at(-1)];
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((s1 - s0) * PIXELS);
    canvas.height = Math.ceil((t1 - t0) * PIXELS);
    const [x, y, z] = look.sun.dir;
    const angle = (item.heading * Math.PI) / 180;
    const stretch = Math.min(1 / Math.max(y, 0.05), 3.5); // 朝夕の長い影は、板からはみ出さない長さにとどめる
    const flat = Math.hypot(x, z) || 1;
    const fall = [-(x * Math.sin(angle) - z * Math.cos(angle)), -(x * Math.cos(angle) + z * Math.sin(angle))].map((v) => (v / flat) * stretch * flat);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = ctx.strokeStyle = '#fff';
    const draw = (q, k) => {
      const h = Math.max(0, q[2]);
      ctx[k ? 'lineTo' : 'moveTo']((q[0] + fall[0] * h - s0) * PIXELS, (q[1] + fall[1] * h - t0) * PIXELS);
    };
    for (let i = 0; i < shape.points.length; i += 3) {
      const tri = shape.points.slice(i, i + 3);
      if (tri.every((q) => q[2] < 0.05)) continue;
      ctx.beginPath();
      tri.forEach(draw);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    const map = new THREE.CanvasTexture(canvas);
    map.flipY = false;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(floor.flat(), 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(ss.flatMap((s) => ts.flatMap((t) => [(s - s0) / (s1 - s0), (t - t0) / (t1 - t0)])), 2));
    const index = [];
    for (let i = 0; i < ss.length - 1; i++) {
      for (let j = 0; j < ts.length - 1; j++) {
        const a = i * ts.length + j;
        index.push(a, a + 1, a + ts.length, a + 1, a + ts.length + 1, a + ts.length);
      }
    }
    geometry.setIndex(index);
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: false, // アイテムや木より先に描く
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: { map: { value: map }, eye: { value: new THREE.Vector3() }, shade: { value: new THREE.Color(...look.shade) } },
      vertexShader: `
        uniform vec3 eye;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          mat4 m = projectionMatrix * modelViewMatrix;
          gl_Position = m * vec4(position, 1.0);
          // 地図の地形とのわずかなずれで隠れないよう、前後の判定だけ手前にする
          vec4 q = m * vec4(mix(position, eye, 0.02), 1.0);
          if (gl_Position.w > 0.0 && q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform vec3 shade;
        varying vec2 vUv;
        void main() {
          float a = texture2D(map, vUv).a;
          if (a < 0.02) discard;
          gl_FragColor = vec4(shade, a * 0.42);
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = -0.45; // 雪面の質感の後、建物の前
    mesh.frustumCulled = false;
    return mesh;
  }

  // 線 coords に沿って滑るときの、出発点からの距離 (m) → 地面から浮く高さ (m)。何も通らなければ null
  function hopAlong(resort, path) {
    const items = (resort.park?.items || []).filter(({ type }) => type === 'kicker' || RIDEABLE[type]);
    if (!items.length) return null;
    // 1m ごとの経路上の点は、どのアイテムでも同じ。
    const points = Array.from({ length: Math.floor(path.total) + 1 }, (_, d) => path.at(d));
    const jumps = [];
    for (const item of items) {
      if (item.type !== 'kicker') continue;
      const k = kickerSize(item.size);
      const { local } = placer(item);
      let before = local(points[0]);
      for (let d = 1; d < points.length; d++) {
        const now = local(points[d]);
        if (before[0] < 0 && now[0] >= 0 && Math.abs(now[1]) < k.lipWidth / 2) {
          jumps.push({ k, lip: d - now[0] });
          break;
        }
        before = now;
      }
    }
    // 上を通るウェーブなど: 線が近くを通る区間だけ、その場の高さを求める
    const mounds = items.filter((item) => RIDEABLE[item.type]).flatMap((item) => {
      const { height, ss } = RIDEABLE[item.type](item);
      const { local } = placer(item);
      const [near, far] = [ss[0] - 1, ss.at(-1) + 1];
      let first = -1;
      let last;
      for (let d = 0; d < points.length; d++) {
        const [s, t] = local(points[d]);
        if (s > near && s < far && Math.abs(t) < 8) {
          if (first < 0) first = d;
          last = d;
        }
      }
      return first < 0 ? [] : [{ from: first - 1, to: last + 1, at: (d) => height(...local(path.at(d))) }];
    });
    if (!jumps.length && !mounds.length) return null;
    return (d) => {
      for (const { k, lip } of jumps) {
        const s = d - lip;
        if (s < -k.ramp || s > k.table + k.land) continue;
        if (s < 0) return rampHeight(k, s);
        // 踏み切りの傾きのまま飛び出し、着地の斜面へ放物線で下りる
        const reach = k.table + k.land * 0.4;
        if (s > reach) return deckHeight(k, s);
        const climb = (1.6 * k.top) / k.ramp;
        return k.top + climb * s - ((k.top + climb * reach - deckHeight(k, reach)) * s * s) / (reach * reach);
      }
      return Math.max(0, ...mounds.map((m) => (d > m.from && d < m.to ? m.at(d) : 0)));
    };
  }

  // 地図に出す名前。遠くではパーク全体の名前、近づくとアイテムごとの名前にする
  function poisOf({ park }) {
    if (!park) return [];
    const label = (name, lngLat, zooms) => ({ kind: 'park', name, lngLat, size: 0, ...zooms });
    return [
      ...park.items.filter((item) => item.name).map((item) => label(item.name, item.at, { minZoom: 16.8 })),
      ...park.areas.map(({ name, at }) => label(name, at, { maxZoom: 16.8 })),
    ];
  }

  // 木を生やさない所: アイテムごとに、滑る向きの短い線をコースと同じ形で返す (trees3d がその周りを空ける)
  const clearings = ({ park }) =>
    (park?.items || []).map((item) => {
      const { lngLat } = placer(item);
      const ends = [-item.size / 2 - 5, item.size / 2 + 5].map((s) => lngLat(s, 0));
      return { type: 'way', tags: { 'piste:type': 'downhill' }, geometry: ends.map(([lon, lat]) => ({ lat, lon })) };
    });

  return { prepare, build, hopAlong, poisOf, clearings };
})();
