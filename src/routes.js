// 頂上から麓まで、複数のコースをつないだ道のりを探す。
// コースの線を頂点と辺のつながり (グラフ) として扱い、標高の高い方から低い方へ進む経路を選ぶ。
//
//   const network = await buildRunNetwork(features, elevations);
//   network.routesFor('白馬八方尾根スキー場')  … そのスキー場の「頂上から麓まで」 (種類ごとに最大3本)
//   network.routeThrough(run)                … 指定したコースを通る「頂上から麓まで」。つながらなければ null
//   network.lineOf(run)                      … コースの線を、滑る向きの地点の並び { start, steps } にする。forksOn に渡す。できなければ null
//   network.forksOn(line, toBase)            … 滑る途中の分岐。forksOn の説明を参照
// 結果: { coords, length, parts: [{ name, difficulty, area, from, to }], top, bottom, line }  (from / to はスタートからの距離 m)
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
      nodes[from].out.push({ to, length, rise: Math.max(0, rise), props, back: !along });
    }
  };
  const between = new Map(); // コースの線の、となり合う 2 点の間に足した地点
  for (const way of ways) {
    const ids = [];
    way.ids.forEach((id, i) => {
      ids.push(id);
      const cuts = way.cuts.filter((c) => c.i === i).sort((a, b) => a.t - b.t).map((c) => c.id);
      if (!cuts.length) return;
      ids.push(...cuts);
      between.set(`${id},${way.ids[i + 1]}`, cuts);
      between.set(`${way.ids[i + 1]},${id}`, cuts.slice().reverse());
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
    return { coords, length: d, parts, connections, top: nodes[start].h, bottom: nodes[steps.at(-1).id].h, line: { start, steps } };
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
    const all = [...up.cost.keys()];
    const best = Math.max(...all.map((id) => nodes[id].h - nodes[head].h));
    const start = all
      .filter((id) => nodes[id].h - nodes[head].h >= best * 0.95)
      .sort((a, b) => up.cost.get(a) - nodes[a].h * 20 - (up.cost.get(b) - nodes[b].h * 20))[0];
    // 上の区間は逆向きに探しているので、出発点から順にたどり直す
    const steps = [];
    for (let id = start; id !== head; ) {
      const { from, edge } = up.via.get(id);
      steps.push({ id: from, props: edge.props });
      id = from;
    }
    for (let i = 1; i < ids.length; i++) steps.push({ id: ids[i], props: run });
    steps.push(...toBottom(tail));
    return steps.length ? toRoute(start, steps) : null;
  }

  // ------------------------------------------------------------------ 分岐

  function lineOf(run) {
    const ids = run.coords.map((p) => nodeOf.get(keyOf(p)));
    if (ids.length < 2 || ids.some((id) => id == null || nodes[id].h == null)) return null;
    if (nodes[ids[0]].h < nodes[ids.at(-1)].h) ids.reverse();
    const all = ids.flatMap((id, i) => [id, ...(between.get(`${id},${ids[i + 1]}`) || [])]);
    return { start: all[0], steps: all.slice(1).map((id) => ({ id, props: run })) };
  }

  const SKIP_START = 30; // 滑り始めてすぐの分岐は出さない (滑るコースを選んだばかりなので)
  const SAME_FORK = 40; // これより近い分岐は、1 か所にまとめる (m)
  const MIN_BRANCH = 80; // これより短い枝は、分岐とみなさない (m)
  const MAX_TURN = 135; // 来た道へ戻るような枝は出さない (度)

  const bearingOf = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
  const turnOf = (from, to) => ((to - from + 540) % 360) - 180;

  // 地点の並び ids の i 番目から、m 進んだ所 (負なら戻った所) のおおよその位置
  function pointAlong(ids, i, m) {
    const side = Math.sign(m);
    let left = Math.abs(m);
    for (let k = i; ids[k + side] != null; k += side) {
      const [a, b] = [nodes[ids[k]].p, nodes[ids[k + side]].p];
      const len = distance(a, b);
      if (len >= left) return [0, 1].map((c) => a[c] + ((b[c] - a[c]) * left) / len);
      left -= len;
    }
    return nodes[ids[m > 0 ? ids.length - 1 : 0]].p;
  }

  // 枝の先を、そのコースの終わりまでたどる。元の線 (rest) に戻ったら、そこで終える
  function follow(from, first, rest) {
    const steps = [];
    const seen = new Set([from]);
    let length = 0;
    let course = null; // 進んでいるコース
    let e = first[0];
    for (let n = 1; e; n++) {
      steps.push({ id: e.to, props: e.props });
      seen.add(e.to);
      length += e.length;
      course = e.props || course;
      if (rest.has(e.to) && steps.length > 1) break;
      if (n < first.length) {
        e = first[n];
        continue;
      }
      const ways = nodes[e.to].out.filter((o) => !seen.has(o.to) && !o.back);
      let next = ways.find((o) => o.props === course) || (course?.name && ways.find((o) => o.props?.name === course.name && o.props.area === course.area));
      if (!next && length < 150) {
        // 短い連絡路だけで終わらないよう、いちばんまっすぐな先へ進む
        const ids = [from, ...steps.map((s) => s.id)];
        const heading = bearingOf(pointAlong(ids, ids.length - 1, -25), nodes[e.to].p);
        const turn = (o) => Math.abs(turnOf(heading, bearingOf(nodes[e.to].p, nodes[o.to].p)));
        next = ways.filter((o) => o.props && turn(o) < 100).sort((a, b) => turn(a) - turn(b))[0];
      }
      e = next;
    }
    return { steps, length };
  }

  // line を滑る途中と終わりにある分岐。上から順に
  //   [{ at: スタートからの距離 m, end: 終わりか, options: [{ angle: 進む向きから見た角度 (右が +), stay: 今のコースのままか, name, difficulty, route: () => 道のり }] }]
  // toBase: 分かれた先も、コースの終わりで止まらず麓まで続ける
  function forksOn(line, toBase = false) {
    const ids = [line.start, ...line.steps.map((s) => s.id)];
    const at = [0];
    for (let i = 1; i < ids.length; i++) at.push(at[i - 1] + distance(nodes[ids[i - 1]].p, nodes[ids[i]].p));
    const mine = new Map(ids.map((id, i) => [id, i]));
    const last = ids.length - 1;
    const found = [];
    for (let i = 1; i <= last; i++) {
      if (at[i] < SKIP_START) continue;
      const here = ids[i];
      const heading = bearingOf(pointAlong(ids, i, -30), nodes[here].p);
      const rest = new Set(ids.slice(i + 1));
      for (const e of nodes[here].out) {
        if (mine.has(e.to) || e.back) continue;
        // 線がつながっていない所を渡るときは、渡った先のコースごとに分ける
        const starts = e.props ? [[e]] : nodes[e.to].out.filter((o) => o.props && !o.back && !mine.has(o.to)).map((o) => [e, o]);
        for (const first of starts) {
          const branch = follow(here, first, rest);
          const end = branch.steps.at(-1).id;
          if (branch.length < MIN_BRANCH || nodes[end].h > nodes[here].h) continue;
          const angle = turnOf(heading, bearingOf(nodes[here].p, pointAlong([here, ...branch.steps.map((s) => s.id)], 0, 40)));
          if (Math.abs(angle) > MAX_TURN) continue;
          // 名前は、少し滑ってわかる長さのあるコースのもの
          let d = 0;
          let from = here;
          const spans = new Map();
          for (const s of branch.steps) {
            d = distance(nodes[from].p, nodes[s.id].p);
            from = s.id;
            if (s.props) spans.set(s.props, (spans.get(s.props) || 0) + d);
          }
          const props = [...spans].find(([, m]) => m >= 60)?.[0] || [...spans.keys()][0];
          const back = rest.has(end) ? line.steps.slice(mine.get(end)) : [];
          const route = () => {
            let steps = [...line.steps.slice(0, i), ...branch.steps, ...back];
            if (toBase && !back.length) steps = [...steps, ...toBottom(end)];
            return toRoute(line.start, steps);
          };
          found.push({ i, at: at[i], angle, name: props.name, difficulty: props.difficulty, area: props.area, length: branch.length, route });
        }
      }
    }

    const forks = [];
    for (const o of found) {
      const group = forks.at(-1);
      if (group && o.at - group.at <= SAME_FORK) {
        // 同じコースへ入る口が並んでいるときは、手前の 1 つだけ
        if (!group.options.some((p) => p.name === o.name && p.difficulty === o.difficulty && Math.abs(p.angle - o.angle) < 60)) group.options.push(o);
      } else forks.push({ at: o.at, i: o.i, options: [o] });
    }
    for (const fork of forks) {
      fork.options = fork.options.sort((a, b) => b.length - a.length).slice(0, 3);
      fork.end = at[last] - fork.at < 1;
      if (!fork.end) {
        const heading = bearingOf(pointAlong(ids, fork.i, -30), nodes[ids[fork.i]].p);
        fork.options.push({ stay: true, angle: turnOf(heading, bearingOf(nodes[ids[fork.i]].p, pointAlong(ids, fork.i, 40))) });
      }
      fork.options.sort((a, b) => a.angle - b.angle);
    }
    return forks;
  }

  // 今の地点から、通りやすい道で麓まで
  function toBottom(from) {
    const found = search(from, STYLES[1]);
    const all = [...found.cost.keys()];
    const low = Math.min(...all.map((id) => nodes[id].h));
    const drop = nodes[from].h - low;
    const goal = all
      .filter((id) => nodes[from].h - nodes[id].h >= drop * 0.95)
      .sort((a, b) => found.cost.get(a) + nodes[a].h * 20 - (found.cost.get(b) + nodes[b].h * 20))[0];
    return trace(found, from, goal);
  }

  // 一覧の区間表示にも、経路計算で取得済みの標高を使う。
  const elevation = (p) => nodes[nodeOf.get(keyOf(p))]?.h;
  return { routesFor, routeThrough, lineOf, forksOn, elevation };
};
