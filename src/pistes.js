// ---------------------------------------------------------------------------
// コースの幅
//
// OSM のコースは幅の無い線なので、実際の幅を data/<id>-courses.js (scripts/build-course-data.py で作る) から読む。
// 雪の白い範囲 (snowcover.js)、圧雪の筋 (snow3d.js)、地面のならし (ground.js)、木を立てない範囲 (trees3d.js)、
// 人の滑る範囲 (skiers3d.js) が、みな同じ幅を使う。
//
//   pistes.load(id)              … 幅のデータを読む。無くても止めない
//   pistes.add(id, elements)     … OSM の元の線に幅を付けて覚える (線を分けたりつないだりする前に呼ぶ)
//   pistes.sidesOf(coordinates)  … 線を STEP m 以下に区切った点 [{ at: [経度, 緯度], left, right }]。left, right は線からコースの端まで (m)
//   pistes.fill(ctx, sides, toXY, grow) … コースの形を塗る。toXY: [経度, 緯度] → ctx の座標, grow: { per: 1m の長さ, by: 広げる幅 m, min: 最小の幅 }
// ---------------------------------------------------------------------------

const pistes = (() => {
  const STEP = 20; // scripts/build-course-data.py と同じ
  const PLAIN = 12; // 幅の分からないコースの、線から端まで (m)
  const NEAR = 15; // 覚えた点をこれより遠くからは使わない (m)
  const CELL = 0.0004; // 点を探すためのマス目 (度)
  const points = new Map(); // マス目 → [{ x, y, dx, dy, left, right }]
  const added = new Set();
  const known = new WeakMap(); // 線 → sidesOf の結果

  function load(id) {
    if (window.SKI_COURSES?.[id]) return Promise.resolve();
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = `data/${id}-courses.js`;
      script.onload = script.onerror = () => resolve();
      document.head.appendChild(script);
    });
  }

  // 線を n 等分した点と、その向き。単位は m (東, 北)
  function divide(line, count) {
    const ky = 110990;
    const kx = 111320 * Math.cos((line[0][1] * Math.PI) / 180);
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot((line[i][0] - line[i - 1][0]) * kx, (line[i][1] - line[i - 1][1]) * ky));
    const n = count || Math.max(1, Math.ceil(cum.at(-1) / STEP));
    const out = [];
    let i = 1;
    for (let k = 0; k <= n; k++) {
      const d = (cum.at(-1) * k) / n;
      while (i < line.length - 1 && cum[i] < d) i++;
      const t = Math.min(1, (d - cum[i - 1]) / (cum[i] - cum[i - 1] || 1));
      out.push([0, 1].map((c) => line[i - 1][c] + (line[i][c] - line[i - 1][c]) * t));
    }
    return out.map((at, k) => {
      const [a, b] = [out[Math.max(0, k - 1)], out[Math.min(n, k + 1)]];
      const [dx, dy] = [(b[0] - a[0]) * kx, (b[1] - a[1]) * ky];
      const len = Math.hypot(dx, dy) || 1;
      return { at, dx: dx / len, dy: dy / len };
    });
  }

  function add(id, elements) {
    const widths = window.SKI_COURSES?.[id];
    if (!widths || added.has(id)) return;
    added.add(id);
    for (const el of elements) {
      const text = widths[el.id];
      if (!text || !el.geometry) continue;
      const code = (i) => text.charCodeAt(i) - 35;
      divide(el.geometry.map((p) => [p.lon, p.lat]), text.length / 2 - 1).forEach((p, i) => {
        const key = p.at.map((v) => Math.floor(v / CELL)).join();
        if (!points.has(key)) points.set(key, []);
        points.get(key).push({ ...p, left: code(i * 2), right: code(i * 2 + 1) });
      });
    }
  }

  // 近くにある、同じ向きのコースの幅。線を分けたりつないだりしても使えるよう、場所で探す
  function widthAt({ at, dx, dy }) {
    const ky = 110990;
    const kx = 111320 * Math.cos((at[1] * Math.PI) / 180);
    const [cx, cy] = at.map((v) => Math.floor(v / CELL));
    let best = null;
    let near = NEAR;
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const p of points.get(`${cx + i},${cy + j}`) || []) {
          const along = p.dx * dx + p.dy * dy;
          const d = Math.hypot((p.at[0] - at[0]) * kx, (p.at[1] - at[1]) * ky) + (1 - Math.abs(along)) * 20;
          if (d >= near) continue;
          near = d;
          best = along < 0 ? { left: p.right, right: p.left } : p;
        }
      }
    }
    return best || { left: PLAIN, right: PLAIN };
  }

  function sidesOf(line) {
    if (!known.has(line)) {
      known.set(
        line,
        divide(line).map((p) => {
          const { left, right } = widthAt(p);
          return { at: p.at, left, right };
        }),
      );
    }
    return known.get(line);
  }

  function fill(ctx, sides, toXY, { per, by = 0, min = 0 }) {
    const edges = sides.map((s, k) => {
      const [x, y] = toXY(s.at);
      const [a, b] = [toXY(sides[Math.max(0, k - 1)].at), toXY(sides[Math.min(sides.length - 1, k + 1)].at)];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [rx, ry] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]; // 進む向きの右
      const [l, r] = [s.left, s.right].map((v) => Math.max(min, (v + by) * per));
      return [x - rx * l, y - ry * l, x + rx * r, y + ry * r];
    });
    // 曲がり角で重なっても穴があかないよう、区切りごとに塗る
    for (let k = 1; k < edges.length; k++) {
      const [a, b] = [edges[k - 1], edges[k]];
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(a[2], a[3]);
      ctx.lineTo(b[2], b[3]);
      ctx.lineTo(b[0], b[1]);
      ctx.closePath();
      ctx.fill();
      ctx.stroke(); // となりの区切りとの境目を埋める
    }
  }

  return { load, add, sidesOf, fill };
})();
