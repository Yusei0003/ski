// 頂上から麓まで、複数のコースをつないだ道のりを探す。
// コースの線を頂点と辺のつながり (グラフ) として扱い、標高の高い方から低い方へ進む経路を選ぶ。
//
//   const network = await buildRunNetwork(features, elevations);
//   network.routesFor('白馬八方尾根スキー場')  … そのスキー場の「頂上から麓まで」 (種類ごとに最大3本)
//   network.routeThrough(run)                … 指定したコースを通る「頂上から麓まで」。つながらなければ null
// 結果: { coords, length, parts: [{ name, difficulty, area, from, to }], top, bottom }  (from / to はスタートからの距離 m)
window.buildRunNetwork = async function (features, elevations) {
  const LINK_MAX = 80; // 線どうしがつながっていない所を、この距離 (m) までは隣のコースへ渡れるとみなす
  const MIN_DROP = 150; // これより標高差 (m) が小さいスキー場では「頂上から麓まで」を出さない
  const RISE_COST = 25; // 1m 登ることを、何 m 余分に滑るのと同じとみなすか
  // 種類ごとの、難易度別の「通りにくさ」。小さいほど選ばれやすい
  const STYLES = [
    { id: 'easy', label: 'やさしめ', cost: { novice: 1, easy: 1, intermediate: 3, advanced: 10, expert: 14, extreme: 20, freeride: 14, '': 4 } },
    { id: 'middle', label: '中級中心', cost: { novice: 2.5, easy: 2.5, intermediate: 1, advanced: 3, expert: 5, extreme: 8, freeride: 6, '': 3 } },
    { id: 'steep', label: '急斜面多め', cost: { novice: 5, easy: 4, intermediate: 2, advanced: 1, expert: 1, extreme: 1.2, freeride: 1.5, '': 3 } },
  ];

  const nodes = []; // { p: [経度, 緯度], h: 標高, out: 辺[] }
  const nodeOf = new Map();
  const keyOf = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
  const addNode = (p) => {
    const key = keyOf(p);
    if (!nodeOf.has(key)) nodeOf.set(key, nodes.push({ p, h: null, out: [], ways: 0 }) - 1);
    return nodeOf.get(key);
  };

  const ways = [];
  for (const f of features) {
    if (f.properties.kind !== 'run' || f.geometry.type !== 'LineString' || f.properties.difficulty === 'park') continue;
    const ids = f.geometry.coordinates.map(addNode);
    ways.push({ props: f.properties, ids, cuts: [] });
    for (const id of new Set(ids)) nodes[id].ways++;
  }

  // コースの端がほかのコースの線に少し届いていない所を渡す (すでにつながっている端は、すぐ近くの線にだけ)
  const links = [];
  for (const way of ways) {
    for (const end of new Set([way.ids[0], way.ids.at(-1)])) {
      const p = nodes[end].p;
      const reach = nodes[end].ways > 1 ? LINK_MAX / 2 : LINK_MAX;
      for (const other of ways) {
        if (other === way || other.ids.includes(end)) continue;
        const near = nearestOnWay(other, p, reach);
        if (!near) continue;
        const to = addNode(near.p);
        if (to !== other.ids[near.i] && to !== other.ids[near.i + 1]) other.cuts.push({ i: near.i, t: near.t, id: to });
        links.push([end, to]);
      }
    }
  }

  function nearestOnWay(way, p, reach) {
    const kx = 111320 * Math.cos((p[1] * Math.PI) / 180);
    let best = null;
    for (let i = 0; i + 1 < way.ids.length; i++) {
      const a = nodes[way.ids[i]].p;
      const b = nodes[way.ids[i + 1]].p;
      const ax = (a[0] - p[0]) * kx;
      const ay = (a[1] - p[1]) * 111320;
      const dx = (b[0] - a[0]) * kx;
      const dy = (b[1] - a[1]) * 111320;
      const t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(ax + dx * t, ay + dy * t);
      if (d < (best?.d ?? reach)) best = { d, i, t, p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] };
    }
    return best;
  }

  const heights = await elevations(nodes.map((n) => n.p));
  heights.forEach((h, i) => (nodes[i].h = h));

  // コースは高い方の端から低い方の端へ滑るものとして、その向きなら途中の小さな登り (標高データの誤差や起伏) を許す。
  // 逆向きに通れるのは、ほとんど登らない所だけ。
  const connect = (a, b, props, forward) => {
    if (nodes[a].h == null || nodes[b].h == null) return;
    const length = distance(nodes[a].p, nodes[b].p);
    for (const [from, to, along] of [[a, b, forward], [b, a, !forward]]) {
      const rise = nodes[to].h - nodes[from].h;
      if (rise > (along ? Math.max(6, length * 0.12) : Math.max(1.5, length * 0.06))) continue;
      nodes[from].out.push({ to, length, rise: Math.max(0, rise), props });
    }
  };
  for (const way of ways) {
    const ids = [];
    way.ids.forEach((id, i) => {
      ids.push(id);
      way.cuts.filter((c) => c.i === i).sort((a, b) => a.t - b.t).forEach((c) => ids.push(c.id));
    });
    way.allIds = ids;
    const forward = nodes[ids[0]].h >= nodes[ids.at(-1)].h;
    for (let i = 0; i + 1 < ids.length; i++) if (ids[i] !== ids[i + 1]) connect(ids[i], ids[i + 1], way.props, forward);
  }
  for (const [a, b] of links) if (a !== b) connect(a, b, null, nodes[a].h >= nodes[b].h);

  // 出発点から全地点への、いちばん「通りやすい」道 (ダイクストラ法)。reverse なら出発点へ来る道
  const incoming = nodes.map(() => []);
  nodes.forEach((n, from) => n.out.forEach((e) => incoming[e.to].push({ ...e, to: from })));

  function search(start, style, reverse = false) {
    const cost = new Map([[start, 0]]);
    const via = new Map(); // 地点 → { from, edge }
    const heap = [[0, start]];
    const done = new Set();
    while (heap.length) {
      const [c, id] = pop(heap);
      if (done.has(id)) continue;
      done.add(id);
      for (const e of reverse ? incoming[id] : nodes[id].out) {
        const weight = e.props ? style.cost[e.props.difficulty] ?? style.cost[''] : 6;
        const next = c + e.length * weight + e.rise * RISE_COST;
        if (next < (cost.get(e.to) ?? Infinity)) {
          cost.set(e.to, next);
          via.set(e.to, { from: id, edge: e });
          push(heap, [next, e.to]);
        }
      }
    }
    return { cost, via };
  }

  function push(heap, item) {
    let i = heap.push(item) - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent][0] <= heap[i][0]) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  }
  function pop(heap) {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let min = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] < heap[min][0]) min = c;
        if (min === i) break;
        [heap[min], heap[i]] = [heap[i], heap[min]];
        i = min;
      }
    }
    return top;
  }

  // search の結果をたどって、出発点から goal までの [{ id, props }] にする
  function trace(found, start, goal) {
    const steps = [];
    for (let id = goal; id !== start; ) {
      const { from, edge } = found.via.get(id);
      steps.push({ id, props: edge.props });
      id = from;
    }
    return steps.reverse();
  }

  function toRoute(start, steps) {
    const coords = [nodes[start].p];
    const parts = [];
    const connections = [];
    let d = 0;
    for (const { id, props } of steps) {
      const p = nodes[id].p;
      const from = d;
      d += distance(coords.at(-1), p);
      coords.push(p);
      const last = parts.at(-1);
      if (!props) {
        connections.push([coords.at(-2), p]);
        if (last) last.to = d; // 表示位置と距離の対応は保つ
      } else if (last && last.name === props.name && last.difficulty === props.difficulty) last.to = d;
      else parts.push({ name: props.name, difficulty: props.difficulty, area: props.area, from: last ? from : 0, to: d });
    }
    return { coords, length: d, parts, connections, top: nodes[start].h, bottom: nodes[steps.at(-1).id].h };
  }

  const areaNodes = new Map();
  for (const way of ways) {
    if (!areaNodes.has(way.props.area)) areaNodes.set(way.props.area, new Set());
    for (const id of way.allIds) if (nodes[id].h != null) areaNodes.get(way.props.area).add(id);
  }

  // リフトの乗り場・降り場のそばは、隣のスキー場に振り分けられたコースの上でもそのスキー場の一部とみなす
  const baseNodes = new Map(); // スキー場 → リフト乗り場のそばの地点 (麓のゴールの候補)
  for (const f of features) {
    if (f.properties.kind !== 'lift') continue;
    const own = areaNodes.get(f.properties.area);
    if (!own) continue;
    if (!baseNodes.has(f.properties.area)) baseNodes.set(f.properties.area, new Set());
    const ends = [f.geometry.coordinates[0], f.geometry.coordinates.at(-1)];
    const near = ends.map((end) => nodes.flatMap((n, id) => (n.h != null && distance(n.p, end) < 120 ? [id] : [])));
    for (const id of near.flat()) own.add(id);
    const lowest = (ids) => Math.min(...ids.map((id) => nodes[id].h));
    for (const id of near[lowest(near[0]) <= lowest(near[1]) ? 0 : 1]) baseNodes.get(f.properties.area).add(id);
  }

  function routesFor(area) {
    const own = areaNodes.get(area);
    const base = baseNodes.get(area);
    if (!own?.size || !base?.size) return [];
    // 高い所から始まるコースの端を、出発点の候補にする
    const starts = [...own]
      .sort((a, b) => nodes[b].h - nodes[a].h)
      .filter((id, i, all) => i < 5 || !incoming[id].some((e) => own.has(e.to) && nodes[e.to].h > nodes[id].h + 1))
      .slice(0, 20);
    const options = [];
    for (const style of STYLES) {
      for (const start of starts) {
        const found = search(start, style);
        for (const id of found.cost.keys()) {
          if (id !== start && base.has(id)) options.push({ style, start, goal: id, found, drop: nodes[start].h - nodes[id].h });
        }
      }
    }
    if (!options.length) return [];
    const best = Math.max(...options.map((o) => o.drop));
    if (best < MIN_DROP) return [];
    // 出発点は、麓まで行ける地点のうちほぼいちばん高い所に揃える
    const low = options.filter((o) => o.drop >= best * 0.88);
    const summit = Math.max(...low.map((o) => nodes[o.start].h)) - best * 0.04;
    const routes = [];
    for (const style of STYLES) {
      // ほぼいちばん下まで行けるもののうち、その種類らしい (1m あたり通りやすい) 道を選ぶ
      const picked = low
        .filter((o) => o.style === style && nodes[o.start].h >= summit)
        .map((o) => ({ ...o, score: o.found.cost.get(o.goal) - o.drop * 20 }))
        .sort((a, b) => a.score - b.score)[0];
      if (!picked) continue;
      const route = { ...toRoute(picked.start, trace(picked.found, picked.start, picked.goal)), style: style.id, label: style.label };
      if (!routes.some((r) => overlap(r, route) > 0.7)) routes.push(route);
    }
    return routes;
  }

  // 2つの道のりが同じ所を通る割合
  function overlap(a, b) {
    const seen = new Set(a.coords.map(keyOf));
    let same = 0;
    for (let i = 1; i < b.coords.length; i++) {
      if (seen.has(keyOf(b.coords[i - 1])) && seen.has(keyOf(b.coords[i]))) same += distance(b.coords[i - 1], b.coords[i]);
    }
    return same / Math.max(a.length, b.length);
  }

  function routeThrough(run) {
    let ids = run.coords.map((p) => nodeOf.get(keyOf(p)));
    if (ids.some((id) => id == null || nodes[id].h == null)) return null;
    if (nodes[ids[0]].h < nodes[ids.at(-1)].h) ids = ids.reverse();
    const style = STYLES[1];
    const head = ids[0];
    const tail = ids.at(-1);
    const up = search(head, style, true);
    const down = search(tail, style);
    const pick = (found, sign, from) => {
      const all = [...found.cost.keys()];
      const best = Math.max(...all.map((id) => sign * (nodes[id].h - nodes[from].h)));
      return all
        .filter((id) => sign * (nodes[id].h - nodes[from].h) >= best * 0.95)
        .sort((a, b) => found.cost.get(a) - sign * nodes[a].h * 20 - (found.cost.get(b) - sign * nodes[b].h * 20))[0];
    };
    const start = pick(up, 1, head);
    const goal = pick(down, -1, tail);
    // 上の区間は逆向きに探しているので、出発点から順にたどり直す
    const steps = [];
    for (let id = start; id !== head; ) {
      const { from, edge } = up.via.get(id);
      steps.push({ id: from, props: edge.props });
      id = from;
    }
    for (let i = 1; i < ids.length; i++) steps.push({ id: ids[i], props: run });
    steps.push(...trace(down, tail, goal));
    return steps.length ? toRoute(start, steps) : null;
  }

  // 一覧の区間表示にも、経路計算で取得済みの標高を使う。
  const elevation = (p) => nodes[nodeOf.get(keyOf(p))]?.h;
  return { routesFor, routeThrough, elevation };
};
