// ---------------------------------------------------------------------------
// 夜の明かり: ナイターの照明・樹氷ライトアップ・町の明かり
//
// 照らすコースは resorts.js の night (公式の案内で確かめたもの)。照明の柱の位置は公開されていないので、
// コースの両側に一定の間隔で立てた目安。町の明かりは、立体の建物の窓と、玄関先の小さな明かり。
//
// 明かりの当たり方は、真上から見た 1 枚の絵 (明かりの地図) にして、地面と立体物で共有する。
//   地面   … 明かりの地図を、地形に貼る画像として重ねる。建物のまわりの小さな明かりは、ぼかした丸 (線の層) で描く
//   立体物 … 木・樹氷・建物などが、明かりの地図から自分の足元の明るさを読む (GLSL の lampAt)
//   柱と光 … 柱の立体と、にじんだ光の点
// ---------------------------------------------------------------------------

const night3d = (() => {
  const SPACING = 62; // 照明の柱の間隔 (m)
  const SIDE = 22; // コースの中心線から柱まで (m)
  const POLE = 13; // 柱の高さ (m)
  const MARGIN = 220; // 明かりの地図を、照明からどこまで広げるか (m)
  const MAP_SIZE = 1024; // 明かりの地図の大きさ (画素)
  const HALF = 0.5; // 明かりの地図を描くときの濃さ。重なっても振り切れないように薄く描き、soften で戻す
  const TOWN_LIMIT = 900; // 玄関先の明かりの数の上限
  const WHITE = [1, 0.965, 0.9];
  const WARM = [1, 0.72, 0.4];
  // 樹氷ライトアップ: 水銀灯・ナトリウム灯と、赤・青・緑の照明が合わせて 37 灯 (観光案内による。並び方は目安)
  const LIGHT_UP = [[0.74, 0.9, 1], [1, 0.7, 0.36], [0.42, 0.55, 1], [0.74, 0.9, 1], [1, 0.42, 0.5], [0.74, 0.9, 1], [1, 0.7, 0.36], [0.4, 1, 0.66]];
  const LIGHT_UP_COUNT = 37;
  const EMPTY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  // ------------------------------------------------------------------ 明かりの地図 (全部の材質で共有する)

  const shared = { lampMap: { value: null }, lampBox: { value: null }, lampOn: { value: 0 }, windowsOn: { value: 0 } };
  const GLSL = `
        uniform sampler2D lampMap;
        uniform vec4 lampBox; // 左上の位置と、大きさの逆数
        uniform float lampOn;
        vec3 lampAt(vec2 p) {
          vec2 q = (p - lampBox.xy) * lampBox.zw;
          if (lampOn < 0.5 || q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0) return vec3(0.0);
          return texture2D(lampMap, q).rgb;
        }`;
  let pixels = null; // 明かりの地図の中身 { data, size: [横, 縦], box }

  // 地点 (m) の明るさ [r, g, b]。立体を作り直すときに使う
  function sample(x, z) {
    if (!pixels || !shared.lampOn.value) return [0, 0, 0];
    const { data, size, box } = pixels;
    const px = Math.floor((x - box[0]) * box[2] * size[0]);
    const py = Math.floor((z - box[1]) * box[3] * size[1]);
    if (px < 0 || py < 0 || px >= size[0] || py >= size[1]) return [0, 0, 0];
    return [0, 1, 2].map((c) => data[(py * size[0] + px) * 4 + c] / 255);
  }

  function setup(THREE) {
    if (shared.lampMap.value) return;
    shared.lampMap.value = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    shared.lampMap.value.needsUpdate = true;
    shared.lampBox.value = new THREE.Vector4(0, 0, 1, 1);
  }

  // 三次元の材質 (MeshLambertMaterial) に、足元の明かりと、夜に灯る窓を足す
  function withLamps(material, { windows = false } = {}) {
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, shared);
      s.vertexShader = `varying vec2 vLampAt;\n${s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
        vec4 lampPlace = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          lampPlace = instanceMatrix * lampPlace;
        #endif
        vLampAt = lampPlace.xz;`)}`;
      // 窓は windowTexture の絵と同じ位置。小さく映るときは、ちらつかないよう平均の明るさにする
      const glass = `
        vec2 cell = floor(vMapUv);
        vec2 pane = fract(vMapUv);
        float seed = fract(sin(dot(cell, vec2(12.9898, 78.233)) + dot(vColor.rgb, vec3(91.7, 37.3, 53.1))) * 43758.5453);
        float glass = step(0.25, pane.x) * step(pane.x, 0.75) * step(0.375, pane.y) * step(pane.y, 0.72) * step(0.56, seed);
        vec2 spread = fwidth(vMapUv);
        glass = mix(glass, 0.085, smoothstep(0.25, 0.8, max(spread.x, spread.y)));
        totalEmissiveRadiance += mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.74, 0.42), fract(seed * 7.0)) * glass * windowsOn;`;
      s.fragmentShader = `varying vec2 vLampAt;\nuniform float windowsOn;\n${GLSL}\n${s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * lampAt(vLampAt) * 0.6;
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

  // features: toFeatures の結果 (lit 付き) / buildings: 立体の建物。elevations で標高を読んで、明かりの並びを返す
  async function prepare(resort, features, buildings, project, elevations) {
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
      lines.push(...(clip ? clipLine(line, flat(clip), clip[2]) : [line]));
    }
    const lamps = []; // { x, z, height, color, size, pole: 柱の向き (rad) か null, pool: 照らす所 [x, z, 大きさ] }
    for (const line of lines) {
      walk(line, SPACING).forEach(({ p, dir }, i) => {
        const sides = i % 2 ? [1, -1] : [-1, 1];
        const spot = (s) => [p[0] - dir[1] * SIDE * s, p[1] + dir[0] * SIDE * s];
        const side = sides.find((s) => !all.some((other) => touches(spot(s), other, SIDE * 0.72)) && !lamps.some((l) => Math.hypot(l.x - spot(s)[0], l.z - spot(s)[1]) < SPACING * 0.5));
        if (side == null) return;
        const [x, z] = spot(side);
        lamps.push({ x, z, height: POLE, color: WHITE, size: 16, pole: Math.atan2(p[0] - x, p[1] - z), pool: [x + (p[0] - x) * 0.62, z + (p[1] - z) * 0.62, 66] });
      });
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
    const ground = await elevations(lamps.map((l) => lngLat([l.x, l.z])));
    return { lines, lamps: lamps.map((l, i) => ({ ...l, ground: ground[i] })).filter((l) => l.ground != null), lngLat };
  }

  // ------------------------------------------------------------------ 地面の明かり (地図の層)

  const hex = (c) => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
  // m を画面の画素にする (北緯 39.5° 付近)
  const PX = (z) => (512 * 2 ** z) / (40075016.7 * Math.cos((39.5 * Math.PI) / 180));
  const meters = (m) => ['interpolate', ['exponential', 2], ['zoom'], 9, ['*', m, PX(9)], 21, ['*', m, PX(21)]];
  const round = { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' };

  const sources = {
    'night-town': { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, maxzoom: 14, buffer: 256 },
    'night-courses': { type: 'image', url: EMPTY, coordinates: [[0, 1], [1, 1], [1, 0], [0, 0]] },
  };
  const layers = [
    {
      id: 'night-town',
      type: 'line',
      source: 'night-town',
      layout: round,
      paint: { 'line-color': ['get', 'color'], 'line-width': meters(['get', 'size']), 'line-blur': meters(['*', ['get', 'size'], 0.95]), 'line-opacity': 0.3 },
    },
    { id: 'night-courses', type: 'raster', source: 'night-courses', layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0, 'raster-opacity': 0.94 } },
  ];

  let shownUrl = null;
  // light: paintLampMap の結果
  async function showOnMap(plan, light) {
    const features = (plan?.lamps || []).filter((l) => l.town).map(({ pool: [x, z, size], color }) => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [plan.lngLat([x - 0.5, z]), plan.lngLat([x + 0.5, z])] }, // 短い線の丸い端で、丸を描く
      properties: { color: hex(color), size },
    }));
    map.getSource('night-town')?.setData({ type: 'FeatureCollection', features });
    shown = light;
    const blob = light?.ground && (await new Promise((resolve) => light.ground.toBlob(resolve)));
    if (shown !== light) return; // 待っている間に、別のエリアに変わった
    const old = shownUrl;
    shownUrl = blob ? URL.createObjectURL(blob) : null;
    const { corners } = light || {};
    map.getSource('night-courses')?.updateImage({ url: shownUrl || EMPTY, coordinates: corners || sources['night-courses'].coordinates });
    if (old) setTimeout(() => URL.revokeObjectURL(old), 10000);
  }
  let shown = null;

  // look: atmosphere.describe の結果。コースの照明は冬だけ点ける
  function applyLook(look) {
    map.setLayoutProperty('night-town', 'visibility', look.night ? 'visible' : 'none');
    map.setLayoutProperty('night-courses', 'visibility', look.night && look.winter ? 'visible' : 'none');
    shared.lampOn.value = look.night && look.winter ? 1 : 0;
    shared.windowsOn.value = look.night ? 1 : 0;
  }

  // ------------------------------------------------------------------ 立体 (明かりの地図・柱・光の点)

  function paintLampMap(plan) {
    const near = plan.lamps.filter((l) => !l.town);
    const list = near.length ? near : plan.lamps;
    const range = (k) => [Math.min(...list.map((l) => l[k])) - MARGIN, Math.max(...list.map((l) => l[k])) + MARGIN];
    const [[x0, x1], [z0, z1]] = [range('x'), range('z')];
    const scale = Math.min(0.34, MAP_SIZE / Math.max(x1 - x0, z1 - z0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((x1 - x0) * scale);
    canvas.height = Math.ceil((z1 - z0) * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = ctx.lineJoin = 'round';
    const rgba = (c, a) => `rgba(${c.map((v) => Math.round(v * 255)).join()},${a})`;
    for (const width of [170, 130, 100, 74, 52]) {
      ctx.strokeStyle = rgba(WHITE, 0.07 * HALF);
      ctx.lineWidth = width * scale;
      for (const line of plan.lines) {
        ctx.beginPath();
        line.forEach(([x, z], i) => ctx[i ? 'lineTo' : 'moveTo']((x - x0) * scale, (z - z0) * scale));
        ctx.stroke();
      }
    }
    const spot = ({ pool, color, town, pole }) => {
      const [x, z, r] = [(pool[0] - x0) * scale, (pool[1] - z0) * scale, pool[2] * (pole == null ? 0.5 : 0.75) * scale];
      const g = ctx.createRadialGradient(x, z, 0, x, z, r);
      g.addColorStop(0, rgba(color, (town ? 0.2 : 0.62) * HALF));
      g.addColorStop(0.45, rgba(color, (town ? 0.08 : 0.3) * HALF));
      g.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = g;
      ctx.fillRect(x - r, z - r, r * 2, r * 2);
    };
    plan.lamps.filter((l) => !l.town).forEach(spot);
    const ground = near.length ? groundImage(soften(ctx)) : null;
    plan.lamps.filter((l) => l.town).forEach(spot);
    return {
      data: soften(ctx).data,
      size: [canvas.width, canvas.height],
      box: [x0, z0, scale / canvas.width, scale / canvas.height],
      ground,
      corners: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(plan.lngLat),
    };
  }

  // 明かりが重なった所が白く飛ばないよう、明るいほどゆるやかに頭打ちにする
  function soften(ctx) {
    const img = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
    const table = Array.from({ length: 256 }, (_, v) => 255 * 0.96 * (1 - Math.exp((-1.9 * v) / 255 / HALF)));
    for (let i = 0; i < img.data.length; i++) if (i % 4 < 3) img.data[i] = table[img.data[i]];
    return img;
  }

  // 地面に重ねる絵: 明るさを不透明度に、色みを色にする
  function groundImage(img) {
    const { width, height } = img;
    for (let i = 0; i < img.data.length; i += 4) {
      const most = Math.max(img.data[i], img.data[i + 1], img.data[i + 2]);
      for (let c = 0; c < 3; c++) img.data[i + c] = most ? (img.data[i + c] / most) * 255 : 255;
      img.data[i + 3] = most;
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').putImageData(img, 0, 0);
    return canvas;
  }

  // 柱 1 本の形。先に 3 つの照明が付く。+z の向きがコース側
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
    const steel = [0.13, 0.15, 0.19];
    box([0, POLE / 2, 0], [0.26, POLE, 0.26], steel);
    box([0, POLE - 0.3, 0.1], [3, 0.14, 0.14], steel);
    for (const x of [-1.25, 0, 1.25]) box([x, POLE - 0.1, 0.35], [0.7, 0.5, 0.3], [1, 0.97, 0.9]);
    return { position, color };
  }

  function create(THREE, plan) {
    setup(THREE);
    const group = new THREE.Group();
    pixels = plan && paintLampMap(plan);
    shared.lampMap.value.dispose();
    if (!plan) {
      shared.lampMap.value = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    } else {
      shared.lampMap.value = new THREE.DataTexture(new Uint8Array(pixels.data), ...pixels.size);
      shared.lampMap.value.magFilter = shared.lampMap.value.minFilter = THREE.LinearFilter;
      shared.lampBox.value.set(...pixels.box);
    }
    shared.lampMap.value.needsUpdate = true;
    showOnMap(plan, pixels);
    const uniforms = { eye: { value: new THREE.Vector3() }, exag: { value: 1 }, focal: { value: 1 }, haze: { value: 0 }, coursesOn: { value: 1 } };
    const made = [];

    if (plan) {
      const poles = plan.lamps.filter((l) => l.pole != null);
      if (poles.length) {
        const shape = poleShape();
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(shape.position, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(shape.color, 3));
        geometry.setAttribute('place', new THREE.InstancedBufferAttribute(new Float32Array(poles.flatMap((l) => [l.x, l.ground, l.z, l.pole])), 4));
        geometry.instanceCount = poles.length;
        const material = new THREE.ShaderMaterial({
          side: THREE.DoubleSide,
          uniforms,
          vertexShader: `
            attribute vec3 color;
            attribute vec4 place; // 東, 標高, 南, 向き
            uniform vec3 eye;
            uniform float exag;
            varying vec3 vColor;
            void main() {
              vec3 root = vec3(place.x, place.y * exag, place.z);
              float s = sin(place.w);
              float c = cos(place.w);
              vec3 p = vec3(c * position.x + s * position.z, position.y, c * position.z - s * position.x) * step(distance(eye, root), 1500.0);
              vColor = color;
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
          uniform vec3 eye;
          uniform float exag;
          uniform float focal;
          uniform float haze;
          uniform float coursesOn;
          varying vec3 vColor;
          void main() {
            vec3 p = vec3(position.x, position.y * exag + lamp.x, position.z);
            float d = distance(eye, p);
            float size = lamp.y * (1.0 + haze) * focal / d;
            float least = focal * 0.0042;
            // 遠くて点より小さくなる明かりは、大きさを保って暗くする
            vColor = color * clamp(size / least, 0.22, 1.0) * smoothstep(2.0, 14.0, d) * max(1.0 - lamp.z, coursesOn) * (1.0 - 0.35 * haze);
            gl_PointSize = clamp(size, least, 220.0);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(p, eye, min(0.5, 1.2 / d)), 1.0);
          }`,
        fragmentShader: `
          varying vec3 vColor;
          void main() {
            float r = length(gl_PointCoord - 0.5) * 2.0;
            if (r > 1.0) discard;
            float light = pow(1.0 - r, 2.6) * 0.75 + smoothstep(0.17, 0.07, r);
            gl_FragColor = vec4(vColor * min(light, 1.0), 1.0);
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

  return { GLSL, shared, setup, withLamps, sample, prepare, create, sources, layers, applyLook };
})();
