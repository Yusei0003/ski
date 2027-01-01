// ---------------------------------------------------------------------------
// 夜の明かり: ナイターの照明・樹氷ライトアップ・町の明かり
//
// 照らすコースは resorts.js の night (公式の案内で確かめたもの)。
//
// 明かりの当たり方は、真上から見た 1 枚の絵 (明かりの地図) にして、地面と立体物で共有する。
//   計算   … 投光器 1 つずつの向き・距離・地面の傾きから明るさを出し、木の影になる所は暗くする。
//            柱の足元が明るく、柱の間や林の奥は暗い、実際のナイターの明暗になる
//   地面   … 明かりの地図を、地形に貼る画像として重ねる。建物のまわりの小さな明かりは、ぼかした丸 (線の層) で描く
//   立体物 … 木・樹氷・人・建物などが、明かりの地図から自分の足元の明るさと、明かりの来る向きを読む (GLSL の lampAt, lampFrom)
//   柱と光 … 投光器の並んだ柱の立体と、まぶしい光の点
// ---------------------------------------------------------------------------

const night3d = (() => {
  const SPACING = 60; // 推定で置く柱の間隔 (m)
  const SIDE = [9, 30]; // 推定で置く柱は、コースの端のすぐ外に立てる。中心線からの距離は、この範囲にする (m)
  const GAP = 85; // 読み取れた柱がこれより近くにある所には、推定の柱を足さない (m)。読み取れた柱どうしの間隔は 60〜170 m
  const POLE = 13; // 柱の高さ (m)
  const REACH = 110; // 投光器の光が届く範囲 (m)
  const TILT = (64 * Math.PI) / 180; // 投光器の向き。真下からの角度
  const FAN = [-0.95, 0, 0.95]; // 1 本の柱の投光器を、左右に振る角度 (rad)
  const DIM = 4.9e-4; // この明るさが、画面の明るさの 6 割ほどになる
  const MARGIN = 110; // 明かりの地図を、照明からどこまで広げるか (m)
  const MAP_SIZE = 2048; // 明かりの地図の大きさ (画素)。立体物で使うものは、縦横とも半分
  const TOWN_LIMIT = 900; // 玄関先の明かりの数の上限
  // 照明の色。公式サイトのナイターの写真に合わせて、コースごとに選ぶ (resorts.js の night の light)
  const COLORS = {
    white: [0.93, 0.975, 1], // 水銀灯・メタルハライドランプ・LED
    neutral: [1, 0.965, 0.9],
    orange: [1, 0.66, 0.24], // 高圧ナトリウム灯
  };
  const WARM = [1, 0.72, 0.4];
  // 樹氷ライトアップ: 水銀灯・ナトリウム灯と、赤・青・緑の照明が合わせて 37 灯 (観光案内による。並び方は目安)
  const LIGHT_UP = [[0.74, 0.9, 1], [1, 0.7, 0.36], [0.42, 0.55, 1], [0.74, 0.9, 1], [1, 0.42, 0.5], [0.74, 0.9, 1], [1, 0.7, 0.36], [0.4, 1, 0.66]];
  const LIGHT_UP_COUNT = 37;

  // ------------------------------------------------------------------ 明かりの地図 (全部の材質で共有する)

  const shared = { lampMap: { value: null }, lampWay: { value: null }, lampBox: { value: null }, lampOn: { value: 0 }, windowsOn: { value: 0 } };
  const GLSL = `
        uniform sampler2D lampMap;
        uniform sampler2D lampWay;
        uniform vec4 lampBox; // 左上の位置と、大きさの逆数
        uniform float lampOn;
        vec3 lampAt(vec2 p) {
          vec2 q = (p - lampBox.xy) * lampBox.zw;
          if (lampOn < 0.5 || q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec3(0.0);
          return texture2D(lampMap, q).rgb;
        }
        // 明かりの来る向き (東, 南)。いろいろな向きから照らされる所ほど短い
        vec2 lampFrom(vec2 p) {
          vec2 q = (p - lampBox.xy) * lampBox.zw;
          if (lampOn < 0.5 || q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec2(0.0);
          return texture2D(lampWay, q).rg * 2.0 - 1.0;
        }`;
  let pixels = null; // 明かりの地図の中身 { data, size: [横, 縦], box }
  let lights = []; // コースの照明の柱
  let here = 0; // カメラの位置の明るさ (0〜1)。降る雪の明るさに使う

  // 地点 (m) の明るさ [r, g, b]。立体を作り直すときに使う
  function sample(x, z) {
    if (!pixels || !shared.lampOn.value) return [0, 0, 0];
    const { data, size, box } = pixels;
    const px = Math.floor((x - box[0]) * box[2] * size[0]);
    const py = Math.floor((z - box[1]) * box[3] * size[1]);
    if (px < 0 || py < 0 || px >= size[0] || py >= size[1]) return [0, 0, 0];
    return [0, 1, 2].map((c) => data[(py * size[0] + px) * 4 + c] / 255);
  }

  // 地点 (x, z) を照らす柱を、明るい順に n 本まで [{ dir: 投光器への向き (東, 上, 南), share: 全体の明るさに占める割合 }]。人の影に使う
  function strongest(x, z, n) {
    if (!shared.lampOn.value) return [];
    const found = [];
    let all = 0;
    for (const l of lights) {
      const [dx, dz] = [l.x - x, l.z - z];
      const d = Math.hypot(dx, dz);
      if (d > REACH) continue;
      const up = Math.max(2, l.height + l.slope[0] * dx + l.slope[1] * dz);
      const r = Math.hypot(d, up);
      const front = Math.max(0.05, (-dx * Math.cos(l.pole) - dz * Math.sin(l.pole)) / (d + 1));
      const e = (front * l.height) / r ** 3;
      all += e;
      found.push({ dir: [dx / r, up / r, dz / r], e });
    }
    return found.sort((a, b) => b.e - a.e).slice(0, n).map(({ dir, e }) => ({ dir, share: e / all }));
  }

  function setTexture(THREE, key, data, size) {
    shared[key].value?.dispose();
    const texture = new THREE.DataTexture(data, ...size);
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    shared[key].value = texture;
  }

  function setup(THREE) {
    if (shared.lampMap.value) return;
    for (const key of ['lampMap', 'lampWay']) setTexture(THREE, key, new Uint8Array(4), [1, 1]);
    shared.lampBox.value = new THREE.Vector4(0, 0, 1, 1);
  }

  // 三次元の材質 (MeshLambertMaterial) に、足元の明かりと、夜に灯る窓を足す
  // windows: 建物の壁なら、絵の中の窓の場所 [左, 右, 下, 上]。頂点の foot (絵の縦の位置) より下は、雪に備えたコンクリートの高い基礎の色にする
  // gain: 照らされて明るくなる強さ
  function withLamps(material, { windows = null, gain = 0.6 } = {}) {
    material.customProgramCacheKey = () => `lamps-${windows}-${gain}`; // これが無いと、窓のあるなしで同じシェーダーが使い回される
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = `varying vec2 vLampAt;\n${windows ? 'attribute float foot;\nvarying float vFoot;\n' : ''}${s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        ${windows ? 'vFoot = foot;' : ''}
        vec4 lampPlace = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lampPlace = instanceMatrix * lampPlace;
        #endif
        vLampAt = lampPlace.xz;`)}`;
      // 小さく映る窓は、ちらつかないよう平均の明るさにする
      const [left, right, bottom, top] = (windows || [0, 0, 0, 0]).map((v) => v.toFixed(3));
      const glass = `
        vec2 cell = floor(vMapUv);
        vec2 pane = fract(vMapUv);
        float seed = fract(sin(dot(cell, vec2(12.9898, 78.233)) + dot(vColor.rgb, vec3(91.7, 37.3, 53.1))) * 43758.5453);
        float glass = step(${left}, pane.x) * step(pane.x, ${right}) * step(${bottom}, pane.y) * step(pane.y, ${top}) * step(0.68, seed);
        vec2 spread = fwidth(vMapUv);
        glass = mix(glass, 0.36 * (${right} - ${left}) * (${top} - ${bottom}), smoothstep(0.25, 0.8, max(spread.x, spread.y)));
        totalEmissiveRadiance += mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.74, 0.42), fract(seed * 7.0)) * glass * windowsOn;`;
      const base = `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.33, 0.31), 1.0 - smoothstep(vFoot - 0.01, vFoot + 0.01, vMapUv.y));`;
      if (windows) s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', base);
      s.fragmentShader = `varying vec2 vLampAt;\n${windows ? 'varying float vFoot;\n' : ''}uniform float windowsOn;\n${GLSL}\n${s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * lampAt(vLampAt) * ${gain.toFixed(2)};
        ${windows ? glass : ''}`)}`;
    };
    return material;
  }

  // ------------------------------------------------------------------ 照明の配置

  const hash = (n) => {
    const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  // 点 p から折れ線 line までの距離の 2 乗が r² より小さいか
  function touches(p, line, r) {
    for (let i = 0; i < line.length - 1; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
      if ((a[0] + dx * t - p[0]) ** 2 + (a[1] + dz * t - p[1]) ** 2 < r * r) return true;
    }
    return false;
  }

  // 折れ線を step m ごとの点 { p, dir } にする
  function walk(line, step, start = step / 2) {
    const out = [];
    let next = start;
    let gone = 0;
    for (let i = 0; i < line.length - 1; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!length) continue;
      const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
      for (; next <= gone + length; next += step) out.push({ p: [a[0] + dir[0] * (next - gone), a[1] + dir[1] * (next - gone)], dir });
      gone += length;
    }
    return out;
  }

  // 円 [中心, 半径] の中に入っている部分だけを残す
  function clipLine(line, center, radius) {
    const inside = ({ p }) => Math.hypot(p[0] - center[0], p[1] - center[1]) < radius;
    const parts = [];
    let part = [];
    for (const at of walk(line, 10, 0)) {
      if (inside(at)) part.push(at.p);
      else if (part.length) parts.push(part), (part = []);
    }
    if (part.length) parts.push(part);
    return parts.filter((p) => p.length > 1);
  }

  // list の線のうち、点 q にいちばん近い所 { d: 距離, p: 近い点, color }
  function nearest(q, list) {
    let best = null;
    for (const { line, color } of list) {
      for (let i = 1; i < line.length; i++) {
        const [a, b] = [line[i - 1], line[i]];
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        const p = [a[0] + dx * t, a[1] + dz * t];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (!best || d < best.d) best = { d, p, color };
      }
    }
    return best;
  }

  // features: toFeatures の結果 (lit 付き) / buildings: 立体の建物 / woods: trees3d.prepare の結果 (木の影に使う。無ければ null)
  // elevations で標高を読んで、明かりの並びと明かりの地図を返す
  async function prepare(resort, features, buildings, project, elevations, woods) {
    const flat = (p) => {
      const [x, y] = project(p);
      return [x, -y];
    };
    const lines = []; // 照らすコース
    const all = []; // 柱を立てない所を調べるための、全部のコース
    for (const f of features) {
      if (f.properties.kind !== 'run' && f.properties.kind !== 'run-area') continue;
      const line = (f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates).map(flat);
      if (f.properties.kind === 'run') all.push(line);
      if (!f.properties.lit) continue;
      const clip = f.properties.litClip;
      const sides = f.geometry.type === 'Polygon' ? null : pistes.sidesOf(f.geometry.coordinates).map((s) => ({ ...s, at: flat(s.at) }));
      for (const part of clip ? clipLine(line, flat(clip), clip[2]) : [line]) lines.push({ line: part, sides, color: COLORS[f.properties.light] || COLORS.neutral, outline: f.geometry.type === 'Polygon' });
    }
    const lamps = []; // { x, z, height, color, size, pole: 柱の向き (東から南まわりの rad) か null, pool: 照らす所 [x, z, 大きさ] (柱の無いもの), built: 柱がほかで作ってあるときの、足元の標高 }
    // 航空写真で読み取れた柱 (data/lamps.js)。いちばん近い照らすコースへ向ける。離れていれば、近くのリフトへ向ける
    const lifts = features.filter((f) => f.properties.kind === 'lift').map((f) => ({ line: f.geometry.coordinates.map(flat), color: COLORS.neutral }));
    for (const [lng, lat, light] of window.SKI_LAMPS[resort.id] || []) {
      const [x, z] = flat([lng, lat]);
      const aim = [lines.filter((l) => !l.outline), lines, lifts].map((list) => nearest([x, z], list)).find((n) => n && n.d < 90);
      if (!aim) continue;
      lamps.push({ x, z, height: resort.lampHeight || POLE, color: COLORS[light] || aim.color, size: 34, pole: Math.atan2(aim.p[1] - z, aim.p[0] - x), own: !!light, modeled: !!resort.lampHeight });
    }
    const read = lamps.slice();
    for (const { line, sides: widths, color } of lines) {
      walk(line, SPACING).forEach(({ p, dir }, i) => {
        const far = (l) => Math.hypot(l.x - p[0], l.z - p[1]);
        const next = read.reduce((best, l) => (!best || far(l) < far(best) ? l : best), null);
        if (next && far(next) < GAP) return;
        const sides = i % 2 ? [1, -1] : [-1, 1];
        const here = widths?.reduce((best, w) => (!best || Math.hypot(w.at[0] - p[0], w.at[1] - p[1]) < Math.hypot(best.at[0] - p[0], best.at[1] - p[1]) ? w : best), null);
        const away = (s) => Math.min(SIDE[1], Math.max(SIDE[0], (here?.[s > 0 ? 'right' : 'left'] ?? 18) + 3));
        const spot = (s) => [p[0] - dir[1] * away(s) * s, p[1] + dir[0] * away(s) * s];
        const side = sides.find((s) => !all.some((other) => touches(spot(s), other, away(s) * 0.72)) && !lamps.some((l) => Math.hypot(l.x - spot(s)[0], l.z - spot(s)[1]) < SPACING * 0.5));
        if (side == null) return;
        const [x, z] = spot(side);
        lamps.push({ x, z, height: POLE, color: next?.own && far(next) < 250 ? next.color : color, size: 34, pole: Math.atan2(p[1] - z, p[0] - x) });
      });
    }
    for (const { at, aim, base, height, size } of jumphill3d.lampsOf(resort)) {
      const [x, z] = flat(at);
      const to = aim && flat(aim);
      lamps.push({ x, z, height, color: COLORS.neutral, size, pole: to && Math.atan2(to[1] - z, to[0] - x), pool: to ? undefined : [x, z, 16], built: base });
    }
    if (resort.lightUp) {
      // 半分は駅のまわりに、残りはロープウェイに沿って左右交互に置く
      const { at, radius, along } = resort.lightUp;
      const [cx, cz] = flat(at);
      const spots = [];
      const half = Math.ceil(LIGHT_UP_COUNT / 2);
      for (let i = 0; i < half; i++) {
        const [a, r] = [i * 2.4, radius * Math.sqrt((i + 0.5) / half)];
        spots.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
      }
      const rope = along.map(flat);
      const length = Math.hypot(rope[1][0] - rope[0][0], rope[1][1] - rope[0][1]);
      walk(rope, length / (LIGHT_UP_COUNT - half)).forEach(({ p, dir }, i) => {
        const s = i % 2 ? 26 : -26;
        spots.push([p[0] - dir[1] * s, p[1] + dir[0] * s]);
      });
      spots.forEach(([x, z], i) => lamps.push({ x, z, height: 0.9, color: LIGHT_UP[i % LIGHT_UP.length], size: 3.4, pole: null, pool: [x, z, 62] }));
    }
    const lit = lamps.length;
    // 玄関先の明かり: 大きい建物から順に、壁の 1〜3 か所
    const homes = buildings.map((b) => b.outer.map(flat)).filter((ring) => ring.length > 3);
    const step = Math.max(1, Math.ceil(homes.length / TOWN_LIMIT));
    homes.forEach((ring, i) => {
      if (i % step || lamps.length - lit > TOWN_LIMIT) return;
      const n = ring.length - 1;
      const around = ring.reduce((sum, q, k) => sum + (k ? Math.hypot(q[0] - ring[k - 1][0], q[1] - ring[k - 1][1]) : 0), 0);
      const c = [0, 1].map((k) => ring.slice(0, n).reduce((sum, q) => sum + q[k], 0) / n);
      for (let j = 0; j < Math.min(3, Math.ceil(around / 90)); j++) {
        const k = Math.floor(hash(i * 3 + j) * n);
        const m = [0, 1].map((d) => (ring[k][d] + ring[k + 1][d]) / 2);
        const out = Math.hypot(m[0] - c[0], m[1] - c[1]) || 1;
        const [x, z] = [m[0] + ((m[0] - c[0]) / out) * 1.5, m[1] + ((m[1] - c[1]) / out) * 1.5];
        lamps.push({ x, z, height: 2.8, color: WARM, size: 3.6, pole: null, pool: [x, z, 24], town: true });
      }
    });
    if (!lamps.length) return null;
    const base = maplibregl.MercatorCoordinate.fromLngLat(resort.center);
    const meter = base.meterInMercatorCoordinateUnits();
    const lngLat = ([x, z]) => new maplibregl.MercatorCoordinate(base.x + x * meter, base.y + z * meter).toLngLat().toArray();
    // 柱の所は、地面の傾きも調べる
    const spots = lamps.flatMap((l) => [[l.x, l.z], ...(l.pole == null ? [] : [[l.x + 12, l.z], [l.x, l.z + 12]])]);
    const ground = await elevations(spots.map(lngLat));
    let at = 0;
    for (const l of lamps) {
      l.ground = l.built ?? ground[at];
      at++;
      if (l.pole == null) continue;
      l.slope = [ground[at++], ground[at++]].map((h) => (h == null || l.ground == null ? 0 : (h - l.ground) / 12));
    }
    const plan = { lamps: lamps.filter((l) => l.ground != null), lngLat };
    const trees = woods && ((x, z, r) => trees3d.near(woods, base.x + x * meter, base.y + z * meter, r * meter).map((t) => ({ x: (t.x - base.x) / meter, z: (t.y - base.y) / meter, height: t.height, conifer: t.conifer })));
    plan.light = plan.lamps.length ? await paintLampMap(plan, trees) : null;
    return plan;
  }

  // ------------------------------------------------------------------ 地面の明かり (地図の層)

  const hex = (c) => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
  // m を画面の画素にする (北緯 39.5° 付近)
  const PX = (z) => (512 * 2 ** z) / (40075016.7 * Math.cos((39.5 * Math.PI) / 180));
  const meters = (m) => ['interpolate', ['exponential', 2], ['zoom'], 9, ['*', m, PX(9)], 21, ['*', m, PX(21)]];
  const round = { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' };

  const sources = {
    'night-town': { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, maxzoom: 14, buffer: 256 },
  };
  const layers = [
    {
      id: 'night-town',
      type: 'line',
      source: 'night-town',
      layout: round,
      paint: { 'line-color': ['get', 'color'], 'line-width': meters(['get', 'size']), 'line-blur': meters(['*', ['get', 'size'], 0.95]), 'line-opacity': 0.34 },
    },
  ];

  // light: paintLampMap の結果
  function showOnMap(plan, light) {
    const features = (plan?.lamps || []).filter((l) => l.town).map(({ pool: [x, z, size], color }) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [plan.lngLat([x - 0.5, z]), plan.lngLat([x + 0.5, z])] }, // 短い線の丸い端で、丸を描く
      properties: { color: hex(color), size },
    }));
    map.getSource('night-town')?.setData({ type: 'FeatureCollection', features });
    // コースの明かりは、描いた canvas をそのまま重ねる (画像にすると、航空写真の読み込みの後ろで順番を待つので、点くのが遅れる)
    if (map.getLayer('night-courses')) map.removeLayer('night-courses');
    if (map.getSource('night-courses')) map.removeSource('night-courses');
    if (!light?.ground) return;
    const order = map.getLayersOrder();
    map.addSource('night-courses', { type: 'canvas', canvas: light.ground, animate: false, coordinates: light.corners });
    map.addLayer({ id: 'night-courses', type: 'raster', source: 'night-courses', layout: { visibility: shared.lampOn.value ? 'visible' : 'none' }, paint: { 'raster-fade-duration': 0 } }, order[order.indexOf('night-town') + 1]);
  }

  // look: atmosphere.describe の結果。コースの照明は冬だけ点ける
  function applyLook(look) {
    map.setLayoutProperty('night-town', 'visibility', look.night ? 'visible' : 'none');
    if (map.getLayer('night-courses')) map.setLayoutProperty('night-courses', 'visibility', look.night && look.winter ? 'visible' : 'none');
    shared.lampOn.value = look.night && look.winter ? 1 : 0;
    shared.windowsOn.value = look.night ? 1 : 0;
  }

  // ------------------------------------------------------------------ 立体 (明かりの地図・柱・光の点)

  // 柱のまわりの、向きと距離ごとの光の通り具合。木の後ろは、影の長さの分だけ暗い
  const [ANGLES, RINGS] = [256, 46]; // 向きの刻みと、距離の刻み
  const RING = REACH / RINGS;
  function treeShade({ x, z, height, slope }, trees) {
    const through = new Float32Array(ANGLES * RINGS).fill(1);
    for (const t of trees(x, z, REACH * 0.8)) {
      const [dx, dz] = [t.x - x, t.z - z];
      const d = Math.hypot(dx, dz);
      const crown = Math.min(3.2, t.height * (t.conifer ? 0.2 : 0.25));
      if (d < crown + 2) continue;
      const above = height - (slope[0] * dx + slope[1] * dz); // 木の根元から見た、投光器の高さ
      const end = t.height > above * 0.9 ? REACH : (d * above) / (above - t.height);
      const half = (Math.asin(Math.min(1, crown / d)) / (Math.PI * 2)) * ANGLES;
      const middle = (Math.atan2(dz, dx) / (Math.PI * 2) + 1) * ANGLES;
      for (let a = Math.ceil(middle - half); a <= middle + half; a++) {
        for (let r = Math.ceil((d + crown) / RING); r < Math.min(RINGS, end / RING); r++) through[(a % ANGLES) * RINGS + r] *= t.conifer ? 0.35 : 0.72;
      }
    }
    return through;
  }

  // 投光器 1 本分の明るさを light に足す。way: 明かりの来る向き
  function addPole(lamp, through, { light, way, width, rows, x0, z0, scale }) {
    const { x, z, height, color, slope, pole } = lamp;
    const fall = -(slope[0] * Math.cos(pole + Math.PI / 2) + slope[1] * Math.sin(pole + Math.PI / 2)); // 斜面の下がどちら側か
    const turn = pole + Math.max(-0.4, Math.min(0.4, fall * 1.6)); // まぶしくないよう、少し下のほうへ向ける
    const aims = FAN.map((a) => [Math.sin(TILT) * Math.cos(turn + a), Math.sin(TILT) * Math.sin(turn + a)]);
    const down = Math.cos(TILT);
    const steep = Math.hypot(1, ...slope);
    const range = (c, c0, n) => [Math.max(0, Math.ceil((c - REACH - c0) * scale)), Math.min(n - 1, Math.floor((c + REACH - c0) * scale))];
    const [[px0, px1], [py0, py1]] = [range(x, x0, width), range(z, z0, rows)];
    for (let py = py0; py <= py1; py++) {
      const dz = z0 + (py + 0.5) / scale - z;
      for (let px = px0; px <= px1; px++) {
        const dx = x0 + (px + 0.5) / scale - x;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d >= REACH) continue;
        const v = Math.max(1, height - slope[0] * dx - slope[1] * dz); // 地面から見た、投光器の高さ
        const r = Math.sqrt(d * d + v * v);
        let beam = 0.05;
        for (const [ax, az] of aims) {
          const c = Math.max(0, (dx * ax + dz * az + v * down) / r);
          beam += c * c * c * c;
        }
        const edge = 1 - (d / REACH) ** 4;
        let e = ((beam * height) / (r * r * r * steep)) * edge;
        if (through) {
          const a = (Math.atan2(dz, dx) / (Math.PI * 2) + 1) * ANGLES;
          const a0 = Math.floor(a);
          const ring = Math.min(RINGS - 1, Math.round(d / RING));
          e *= through[(a0 % ANGLES) * RINGS + ring] * (1 - a + a0) + through[((a0 + 1) % ANGLES) * RINGS + ring] * (a - a0);
        }
        const i = py * width + px;
        for (let c = 0; c < 3; c++) light[i * 3 + c] += e * color[c];
        way[i * 2] -= (e * dx) / (d + 1);
        way[i * 2 + 1] -= (e * dz) / (d + 1);
      }
    }
  }

  // 柱の無い明かり: 足元の丸い光
  function addSpot({ pool: [x, z, size], color }, strength, { light, width, rows, x0, z0, scale }) {
    const r = size / 2;
    for (let py = Math.max(0, Math.floor((z - r - z0) * scale)); py <= Math.min(rows - 1, (z + r - z0) * scale); py++) {
      for (let px = Math.max(0, Math.floor((x - r - x0) * scale)); px <= Math.min(width - 1, (x + r - x0) * scale); px++) {
        const d = Math.hypot(x0 + (px + 0.5) / scale - x, z0 + (py + 0.5) / scale - z) / r;
        if (d < 1) for (let c = 0; c < 3; c++) light[(py * width + px) * 3 + c] += strength * DIM * (1 - d) ** 2 * color[c];
      }
    }
  }

  // 明るさを画面の明るさにする。目やカメラと同じように、明るいほどゆるやかに頭打ちにし、まぶしい所は色を白に近づける
  const seen = new Float32Array(4); // 明るさ, 赤, 緑, 青
  function expose(light, i) {
    const most = Math.max(light[i], light[i + 1], light[i + 2]);
    if (!most) return false;
    const level = 0.97 * (1 - Math.exp(-((most / DIM) ** 0.62)));
    const pale = 0.45 * level ** 4;
    seen[0] = level;
    for (let c = 0; c < 3; c++) seen[c + 1] = light[i + c] / most + (1 - light[i + c] / most) * pale;
    return true;
  }

  async function paintLampMap(plan, trees) {
    const near = plan.lamps.filter((l) => !l.town);
    const list = near.length ? near : plan.lamps;
    const range = (k) => [Math.min(...list.map((l) => l[k])) - MARGIN, Math.max(...list.map((l) => l[k])) + MARGIN];
    const [[x0, x1], [z0, z1]] = [range('x'), range('z')];
    const scale = Math.min(0.5, MAP_SIZE / Math.max(x1 - x0, z1 - z0));
    const [width, rows] = [x1 - x0, z1 - z0].map((m) => Math.ceil((m * scale) / 2) * 2);
    const field = { light: new Float32Array(width * rows * 3), way: new Float32Array(width * rows * 2), width, rows, x0, z0, scale };
    // 画面の動きを止めないよう、少しずつ計算する
    let until = performance.now() + 12;
    const rest = async () => {
      if (performance.now() < until) return;
      await new Promise((resolve) => setTimeout(resolve, 4));
      until = performance.now() + 12;
    };
    for (const lamp of near) {
      if (lamp.pole == null) addSpot(lamp, 1.9, field);
      else addPole(lamp, trees && treeShade(lamp, trees), field);
      await rest();
    }

    // 地面に重ねる絵: 明るさを不透明度に、色みを色にする
    let ground = null;
    if (near.length) {
      ground = document.createElement('canvas');
      ground.width = width;
      ground.height = rows;
      const ctx = ground.getContext('2d');
      for (let top = 0; top < rows; top += 64) {
        const img = ctx.createImageData(width, Math.min(64, rows - top));
        for (let i = 0; i < img.data.length; i += 4) {
          if (!expose(field.light, (top * width + i / 4) * 3)) continue;
          for (let c = 0; c < 4; c++) img.data[i + c] = seen[(c + 1) % 4] * 255;
        }
        ctx.putImageData(img, 0, top);
        await rest();
      }
    }

    // 立体物で使う分。玄関先の明かりも足して、半分の細かさにする
    for (const lamp of plan.lamps) if (lamp.town) addSpot(lamp, 0.3, field);
    const size = [width / 2, rows / 2];
    const data = new Uint8Array(size[0] * size[1] * 4);
    const from = new Uint8Array(data.length);
    for (let y = 0; y < size[1]; y++) {
      for (let x = 0; x < size[0]; x++) {
        const i = (y * width + x) * 2;
        const o = (y * size[0] + x) * 4;
        from[o] = from[o + 1] = 128;
        if (!expose(field.light, i * 3)) continue;
        for (let c = 0; c < 3; c++) data[o + c] = seen[0] * seen[c + 1] * 255;
        const all = Math.max(field.light[i * 3], field.light[i * 3 + 1], field.light[i * 3 + 2]);
        for (let k = 0; k < 2; k++) from[o + k] = 128 + 127 * Math.max(-1, Math.min(1, field.way[i * 2 + k] / all));
      }
      await rest();
    }
    return {
      data,
      from,
      size,
      box: [x0, z0, scale / width, scale / rows],
      ground,
      corners: [[x0, z0], [x0 + width / scale, z0], [x0 + width / scale, z0 + rows / scale], [x0, z0 + rows / scale]].map(plan.lngLat),
    };
  }

  // 柱 1 本の形。先に 4 つの投光器が付く。+z の向きがコース側
  function poleShape() {
    const position = [];
    const color = [];
    const box = ([x, y, z], [w, h, d], c) => {
      const at = (i) => [x + (i & 1 ? w : -w) / 2, y + (i & 2 ? h : -h) / 2, z + (i & 4 ? d : -d) / 2];
      for (const [a, b, e, f] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 2, 6, 4], [1, 5, 7, 3], [2, 3, 7, 6], [0, 4, 5, 1]]) {
        for (const i of [a, b, e, a, e, f]) {
          position.push(...at(i));
          color.push(...c);
        }
      }
    };
    const steel = [0.16, 0.18, 0.21];
    box([0, POLE / 2, 0], [0.24, POLE, 0.24], steel);
    box([0, POLE - 0.25, 0.08], [3.6, 0.12, 0.12], steel);
    // 投光器: 横木に 4 つ。光る面だけをコースへ向け、裏は暗い。明るさが 1 を超える所は、柱ごとの照明の色になる
    for (const x of [-1.55, -0.52, 0.52, 1.55]) {
      box([x, POLE, 0.1], [0.62, 0.5, 0.26], steel);
      box([x, POLE - 0.04, 0.28], [0.54, 0.42, 0.1], [2, 2, 2]);
    }
    return { position, color };
  }

  function create(THREE, plan) {
    setup(THREE);
    const group = new THREE.Group();
    pixels = plan?.light || null;
    setTexture(THREE, 'lampMap', pixels?.data || new Uint8Array(4), pixels?.size || [1, 1]);
    setTexture(THREE, 'lampWay', pixels?.from || new Uint8Array(4), pixels?.size || [1, 1]);
    if (pixels) shared.lampBox.value.set(...pixels.box);
    lights = (plan?.lamps || []).filter((l) => l.pole != null);
    showOnMap(plan, pixels);
    const uniforms = { eye: { value: new THREE.Vector3() }, exag: { value: 1 }, focal: { value: 1 }, haze: { value: 0 }, coursesOn: { value: 1 } };
    const made = [];

    if (plan?.lamps.length) {
      const poles = plan.lamps.filter((l) => l.pole != null && !l.built && !l.modeled);
      if (poles.length) {
        const shape = poleShape();
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(shape.position, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(shape.color, 3));
        geometry.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(poles.flatMap((l) => [l.x, l.ground, l.z, Math.PI / 2 - l.pole])), 4));
        geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(poles.flatMap((l) => l.color)), 3));
        geometry.instanceCount = poles.length;
        const material = new THREE.ShaderMaterial({
          side: THREE.DoubleSide,
          uniforms,
          vertexShader: `
            attribute vec3 color;
            attribute vec3 tint;
            attribute vec4 place; // 東, 標高, 南, 向き
            uniform vec3 eye;
            uniform float exag;
            varying vec3 vColor;
            void main() {
              vec3 root = vec3(place.x, place.y * exag, place.z);
              float s = sin(place.w);
              float c = cos(place.w);
              vec3 p = vec3(c * position.x + s * position.z, position.y, c * position.z - s * position.x) * step(distance(eye, root), 1500.0);
              vColor = color.r > 1.0 ? mix(tint, vec3(1.0), 0.75) : color;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(root + p, 1.0);
            }`,
          fragmentShader: 'varying vec3 vColor; void main() { gl_FragColor = vec4(vColor, 1.0); }',
        });
        made.push(new THREE.Mesh(geometry, material));
        made[0].userData.courses = true;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(plan.lamps.flatMap((l) => [l.x, l.ground, l.z]), 3));
      geometry.setAttribute('lamp', new THREE.Float32BufferAttribute(plan.lamps.flatMap((l) => [l.height, l.size, l.town ? 0 : 1]), 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(plan.lamps.flatMap((l) => l.color), 3));
      geometry.setAttribute('facing', new THREE.Float32BufferAttribute(plan.lamps.flatMap((l) => (l.pole == null ? [0, 0] : [Math.cos(l.pole), Math.sin(l.pole)])), 2)); // 投光器の向き
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcColorFactor, // スクリーン合成。重なっても白く飛びすぎない
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        uniforms,
        vertexShader: `
          attribute vec3 color;
          attribute vec3 lamp; // 高さ, 光の大きさ (m), コースの照明か
          attribute vec2 facing;
          uniform vec3 eye;
          uniform float exag;
          uniform float focal;
          uniform float haze;
          uniform float coursesOn;
          varying vec3 vColor;
          varying float vStar;
          void main() {
            vec3 p = vec3(position.x, position.y * exag + lamp.x, position.z);
            float d = distance(eye, p);
            float size = lamp.y * (1.0 + 1.8 * haze * lamp.z) * focal / d;
            float least = focal * (lamp.y > 20.0 ? 0.013 : 0.0042);
            // 遠くて点より小さくなる明かりは、大きさを保って暗くする
            float toward = dot(normalize(eye.xz - p.xz + 1e-3), facing);
            vStar = length(facing);
            float glare = mix(1.0, mix(0.2, 1.0, smoothstep(-0.35, 0.5, toward)), vStar); // 裏から見ると、まぶしくない
            vColor = color * clamp(size / least, 0.22, 1.0) * smoothstep(2.0, 14.0, d) * max(1.0 - lamp.z, coursesOn) * glare;
            gl_PointSize = clamp(size, least, 300.0);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(p, eye, min(0.5, 2.6 / d)), 1.0);
          }`,
        fragmentShader: `
          varying vec3 vColor;
          varying float vStar;
          uniform float haze;
          void main() {
            vec2 q = (gl_PointCoord - 0.5) * 2.0;
            float r = length(q);
            if (r > 1.0) discard;
            float edge = 1.0 - r;
            // 光の芯と、そのまわりのにじみ。投光器は芯を小さくして、カメラで撮ったときのような細い光の筋を足す。雪やもやの日は、にじみが広がる
            float core = mix(smoothstep(0.17, 0.07, r), smoothstep(0.085, 0.035, r * (1.0 + 1.8 * haze)), vStar);
            float halo = mix(pow(edge, 2.6) * 0.75, (pow(edge, 9.0) * 0.8 + pow(edge, 2.4) * (0.1 + 0.75 * haze)), vStar);
            float a = atan(q.y, q.x);
            float rays = (pow(abs(cos(a * 3.0 + 0.5)), 90.0) + 0.5 * pow(abs(cos(a * 4.0 + 1.3)), 120.0)) * pow(edge, 5.0) * 0.5 * vStar * (1.0 - haze);
            vec3 light = mix(vColor, vec3(max(vColor.r, max(vColor.g, vColor.b))), core * 0.8) * min(core + halo + rays, 1.0);
            gl_FragColor = vec4(light, 1.0);
          }`,
      });
      const points = new THREE.Points(geometry, material);
      points.renderOrder = 50;
      made.push(points);
      for (const m of made) m.frustumCulled = false;
      group.add(...made);
    }

    return {
      group,
      // focal: 1m 先の 1m が画面で何画素になるか
      update({ look, eye, exag, focal }) {
        group.visible = !!look.night;
        if (!group.visible) return;
        here = Math.max(...sample(eye.x, eye.z));
        uniforms.eye.value.copy(eye);
        uniforms.exag.value = exag;
        uniforms.focal.value = focal;
        uniforms.haze.value = look.fog ? (look.weather === 'storm' ? 1 : 0.4) : 0;
        uniforms.coursesOn.value = look.winter ? 1 : 0;
        for (const m of made) if (m.userData.courses) m.visible = look.winter;
      },
      dispose() {
        for (const m of made) {
          m.geometry.dispose();
          m.material.dispose();
        }
      },
    };
  }

  return {
    get here() {
      return shared.lampOn.value ? here : 0;
    },
    GLSL,
    shared,
    setup,
    withLamps,
    sample,
    strongest,
    prepare,
    create,
    sources,
    layers,
    applyLook,
  };
})();
