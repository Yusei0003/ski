// ---------------------------------------------------------------------------
// 建物の立体表示 (resorts.js で buildings: true のエリア)
//
// OpenStreetMap の建物の形 (data/<id>-buildings.js) を、three.js で屋根付きの立体にして地図に重ねる。
//   高さ … OSM の height / building:levels → resorts.js の buildingOverrides → 種類と面積からの推定 の順
//   地面 … ground.js から地形表示と同じ z14 の地面の高さを求める
//   屋根 … roof:shape があればそれ、無ければ小さい建物は切妻・寄棟、大きい建物は平屋根。冬は雪が積もった色
// 施設 (リフト乗り場・レストラン・ホテルなど) は名前付きのラベルを出す。
// リフトのワイヤーと支柱 (lifts3d.js)・いすとゴンドラ (carriers3d.js)・木 (trees3d.js)・樹氷 (juhyo3d.js)・雪面 (snow3d.js)・
// 遠くの有名な山 (landmarks3d.js)・霧と光 (effects3d.js) も、ここで同じ画面に描く。
// app.js の map / current、ground.js の標高などを使う。
// ---------------------------------------------------------------------------

const THREE_URL = 'https://unpkg.com/three@0.169.0/build/three.module.min.js';
const DEM_ZOOM = 14;
const BURY = 15; // 地形の細かい凸凹で建物が浮かないよう、壁を地面の下まで伸ばす (m)
const EAVE = 0.5; // 傾斜屋根の軒の出 (m)
const POI_MIN_ZOOM = 14.5;
const LIFT_MIN_ZOOM = 13;

const buildings3d = (() => {
  let THREE = null;
  let threePromise = null;
  let renderer = null;
  let scene = null;
  let camera = null;
  let mesh = null; // 現在のエリアの建物 (THREE.Group)
  let origin = null; // ローカル座標 (m) の原点 [経度, 緯度]
  let state = null; // { resort, parsed, ground }
  let liftData = null; // 地面の高さまで調べたリフト (lifts3d.prepare の結果)
  let liftMesh = null; // lifts3d.build の結果
  let parkData = null; // スノーパークのアイテム (park3d.prepare の結果)
  let parkMesh = null;
  let jumpMesh = null; // ジャンプ台
  let modelData = null; // 1 棟ずつ作り込んだ建物 (models3d.prepare の結果)
  let modelMesh = null;
  let shownResort = null; // 表示中のエリア (resorts.js の 1 件)
  let peakData = null; // 有名な山の標高と写真 (landmarks3d.prepare の結果)
  let peakMeshes = [];
  let forest = null; // trees3d.create の結果
  let look = atmosphere.describe({ season: 'winter', time: 'noon', weather: 'clear' }); // 季節・時間帯・天気ごとの見た目
  let sun = null;
  let ambient = null;
  let effects = null; // effects3d.create の結果
  let snowSurface = null; // snow3d.create の結果
  let nightLights = null; // night3d.create の結果
  let skiers = null; // skiers3d.create の結果
  let carriers = null; // carriers3d.create の結果
  let ride = null; // 乗車中のリフト { key, x, z, inside }
  let loadedAt = 0; // エリアを開いた時刻
  let lastRender = 0;
  let token = 0;

  const loadThree = () => (threePromise ||= import(THREE_URL).then((m) => (THREE = m)));

  // ------------------------------------------------------------------ データ

  function fetchBundled(id) {
    const loaded = () => window.SKI_BUILDINGS?.[id] || null;
    if (loaded()) return Promise.resolve(loaded());
    return new Promise((resolve) => {
      const script = document.createElement('script');
      const bust = location.protocol === 'file:' ? '' : `?h=${Math.floor(Date.now() / 3600000)}`;
      script.src = `data/${id}-buildings.js${bust}`;
      script.onload = () => resolve(loaded());
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
    });
  }

  // "12 m" "12.5" "40 ft" → m
  function parseLength(v) {
    if (v == null) return null;
    const m = String(v).match(/^\s*([\d.]+)\s*(m|ft|')?/);
    if (!m) return null;
    const n = parseFloat(m[1]);
    return m[2] === 'ft' || m[2] === "'" ? n * 0.3048 : n;
  }

  // 文字列から決まる 0〜1 の値 (同じ建物はいつも同じ色・屋根になるように)
  function hash01(n) {
    let x = Number(n) % 2147483647;
    x = (x * 16807) % 2147483647;
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  }

  const SMALL_KINDS = /^(shed|garage|garages|hut|cabin|kiosk|toilets|carport|service|storage_tank|bunker)$/;
  const OPEN_KINDS = /^(roof|carport|bridge|pedestrian_overpass)$/; // 壁が無く、下を通れるもの
  const HOUSE_KINDS = /^(house|detached|residential|semidetached_house|chalet|farm|bungalow|terrace)$/;

  // 階数の推定 (タグが無いとき)
  function guessLevels(kind, area, tags) {
    if (SMALL_KINDS.test(kind)) return 1;
    if (kind === 'hotel' || tags.tourism === 'hotel') return area > 2500 ? 6 : area > 1000 ? 4 : 3;
    if (kind === 'apartments' || kind === 'dormitory' || tags.tourism === 'apartment') {
      return area > 800 ? 5 : area > 300 ? 4 : area > 150 ? 3 : 2;
    }
    if (tags.tourism === 'guest_house' || kind === 'hostel') return area > 150 ? 3 : 2;
    if (HOUSE_KINDS.test(kind) || tags.tourism === 'chalet') return 2;
    if (kind === 'train_station' || kind === 'greenhouse' || kind === 'hangar') return 1;
    if (kind === 'school') return 3;
    if (area > 2000) return 3;
    if (area < 40) return 1;
    return 2;
  }

  function ringArea(pts) {
    let a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    return a / 2; // 東・北の座標で反時計回りなら正
  }

  // OSM の要素 → 建物 ({ rings, tags, name, ... }) と施設の点
  function parse(elements, resort, lifts) {
    const toRing = (geom) => {
      const pts = geom.map((p) => [p.lon, p.lat]);
      if (pts.length > 1 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
      return pts;
    };
    const items = [];
    for (const el of elements) {
      const tags = el.tags || {};
      if (!tags.building && !tags['building:part']) continue;
      let outers = [];
      let inners = [];
      if (el.type === 'way' && el.geometry?.length >= 4) outers = [toRing(el.geometry)];
      else if (el.type === 'relation') {
        // 外周が1本の線になっている単純な形だけ扱う
        for (const m of el.members || []) {
          if (!m.geometry || m.geometry.length < 4) continue;
          const first = m.geometry[0];
          const last = m.geometry.at(-1);
          if (first.lat !== last.lat || first.lon !== last.lon) continue;
          (m.role === 'inner' ? inners : outers).push(toRing(m.geometry));
        }
      }
      for (const outer of outers) {
        if (outer.length < 3) continue;
        items.push({ id: el.id, tags, outer, inners: outers.length === 1 ? inners : [], part: !tags.building });
      }
    }

    // building:part がある建物は、外形ではなく部分 (part) の方を描く (OSM の立体建物のきまり)
    const parts = items.filter((b) => b.part);
    const buildings = items.filter((b) => {
      if (b.part) return true;
      return !parts.some((p) => pointInRing(centroidOf(p.outer), b.outer));
    });

    // 施設の点 (建物と同じ名前の点は建物側にまとめる)
    const pois = [];
    const seen = [];
    const addPoi = (lngLat, tags, size = 0) => {
      const kind = poiKind(tags);
      if (!kind) return;
      let name = tags['name:ja'] || tags.name || tags['name:en'] || '';
      if (kind === 'lift') {
        // 乗り場・降り場の多くは名前が無いので、端がすぐ近くにあるリフトの名前を使う
        name ||= lifts.find((l) => l.ends.some((p) => distance(p, lngLat) < 40))?.name || '';
        if (!name || /跡$/.test(name)) return;
      }
      if (!name && !/^(toilet|firstaid)$/.test(kind)) return; // 名前の無い駐車場などは出さない
      if (seen.some((s) => s.name === name && name && distance(s.lngLat, lngLat) < 150)) return;
      seen.push({ name, lngLat });
      pois.push({ lngLat, kind, name, size });
    };
    for (const b of buildings) addPoi(centroidOf(b.outer), b.tags, Math.abs(ringArea(b.outer)));
    for (const el of elements) if (el.type === 'node') addPoi([el.lon, el.lat], el.tags || {});

    const overrides = resort.buildingOverrides || [];
    for (const b of buildings) {
      const names = [b.tags.name, b.tags['name:ja'], b.tags['name:en']].filter(Boolean).join(' / ');
      b.name = b.tags['name:ja'] || b.tags.name || '';
      // 名前か番号に当てはまる指定を、上から順に重ねる
      const own = overrides.filter((o) => (names && o.match?.test(names)) || o.ids?.includes(b.id));
      b.override = own.length ? Object.assign({}, ...own) : null;
    }
    return { buildings, pois };
  }

  function poiKind(tags) {
    if (tags.aerialway === 'station') return 'lift';
    if (/^(restaurant|cafe|fast_food|food_court|bar|pub)$/.test(tags.amenity)) return 'food';
    if (tags.tourism === 'hotel' || tags.building === 'hotel') return 'hotel';
    if (/^(guest_house|hostel|chalet|alpine_hut)$/.test(tags.tourism) || tags.building === 'hostel') return 'lodge';
    if (tags.amenity === 'public_bath' || tags.building === 'bath') return 'onsen';
    if (tags.amenity === 'toilets') return 'toilet';
    if (/^(first_aid|clinic)$/.test(tags.amenity)) return 'firstaid';
    // 案内所だけ (道標・案内板・「立入禁止」の看板などは出さない)
    if (tags.amenity === 'information') return 'info';
    if (tags.tourism === 'information' && /^(office|visitor_centre|)$/.test(tags.information || '')) return 'info';
    if (tags.shop || tags.building === 'retail') return 'shop';
    if (tags.amenity === 'parking') return 'parking';
    return null;
  }

  const POI_ICONS = {
    lift: '🚡', food: '🍴', hotel: '🏨', lodge: '🏡', onsen: '♨️', toilet: '🚻', firstaid: '⛑️', info: 'ℹ️', shop: '🛍️', parking: '🅿️', park: '🏂', jump: '🎿',
  };

  function centroidOf(ring) {
    let x = 0;
    let y = 0;
    for (const p of ring) {
      x += p[0];
      y += p[1];
    }
    return [x / ring.length, y / ring.length];
  }

  function pointInRing([x, y], ring) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  // ------------------------------------------------------------------ 標高

  function tileCoord([lng, lat]) {
    const n = 2 ** DEM_ZOOM;
    const s = Math.sin(toRad(lat));
    return [((lng + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
  }

  // 点の標高 (m) を一度にまとめて求める。読めなかった点は null。冬は雪面の高さ
  const elevations = (points) => elevationsAt(points.map(tileCoord));
  // 雪の無い、元の標高。コースの標高や斜度の数字に使う
  const summerElevations = (points, samples) => elevationsAt(points.map(tileCoord), true, samples);

  // 元の標高のうちコースに必要な画素だけを、通し番号の差分と Float32 の組で保存する。
  // ground.js のレーザー標高と通常の標高の境目にある、1cm 未満の補間値もそのまま使う。
  const stride = 256 * 2 ** DEM_ZOOM;
  function decodeRouteHeights(packed) {
    if (typeof packed !== 'string' || !packed.length || packed.length > 2000000) return null;
    try {
      const bytes = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0));
      const view = new DataView(bytes.buffer);
      const samples = new Map();
      let index = 0, key = 0;
      while (index < bytes.length) {
        let delta = 0, factor = 1, byte;
        do {
          if (index >= bytes.length || factor > stride * stride) return null;
          byte = bytes[index++];
          delta += (byte & 127) * factor;
          factor *= 128;
        } while (byte & 128);
        key += delta;
        if (!delta || key >= stride * stride || index + 4 > bytes.length) return null;
        const height = view.getFloat32(index, true);
        if (!Number.isFinite(height)) return null;
        samples.set(key, height);
        index += 4;
      }
      return samples;
    } catch {
      return null;
    }
  }

  const routeBundles = new Map();
  function loadRouteHeights(id) {
    const cached = routeBundles.get(id);
    if (cached) {
      routeBundles.delete(id);
      routeBundles.set(id, cached);
      return cached;
    }
    const pending = new Promise((resolve) => {
      const script = document.createElement('script');
      // 読めない・遅いときは元の標高タイルで続行する。
      const finish = () => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        script.remove();
        const data = window.SKI_ROUTE_HEIGHTS?.[id];
        if (window.SKI_ROUTE_HEIGHTS) delete window.SKI_ROUTE_HEIGHTS[id];
        const samples = data?.zoom === DEM_ZOOM ? decodeRouteHeights(data.pixels) : null;
        if (!samples && routeBundles.get(id) === pending) routeBundles.delete(id);
        resolve(samples);
      };
      const timer = setTimeout(finish, 1500);
      script.async = true;
      script.src = `data/${id}-heights.js`;
      script.onload = script.onerror = finish;
      document.head.appendChild(script);
    });
    routeBundles.set(id, pending);
    if (routeBundles.size > 3) routeBundles.delete(routeBundles.keys().next().value);
    return pending;
  }

  // coords は z14 のタイル座標 [x, y] (整数部がタイルの番号)
  async function elevationsAt(coords, summer = false, samples = null) {
    // 地図の地形と同じ補間にする (画素の左上の角をその画素の標高とし、右と下の画素とのあいだを補間)。
    // 半画素でもずれると、斜面では 1m 近い差になって、物が地面に埋もれたり浮いたりする
    const tiles = new Map();
    for (const [x, y] of coords) {
      const x0 = Math.floor(x * 256), y0 = Math.floor(y * 256);
      for (let py = y0; py <= y0 + 1; py++) {
        for (let px = x0; px <= x0 + 1; px++) {
          if (!samples?.has(py * stride + px)) tiles.set(`${px >> 8}/${py >> 8}`, null);
        }
      }
    }
    await Promise.all([...tiles.keys()].map(async (k) => tiles.set(k, await ground.heights(DEM_ZOOM, ...k.split('/').map(Number), summer))));
    const at = (px, py) => samples?.get(py * stride + px) ?? tiles.get(`${px >> 8}/${py >> 8}`)?.[(py & 255) * 256 + (px & 255)];
    return coords.map(([x, y]) => {
      const x0 = Math.floor(x * 256);
      const y0 = Math.floor(y * 256);
      const h = at(x0, y0);
      if (h == null) return null;
      const fx = x * 256 - x0;
      const fy = y * 256 - y0;
      const right = at(x0 + 1, y0) ?? h;
      const below = at(x0, y0 + 1) ?? h;
      const corner = at(x0 + 1, y0 + 1) ?? h;
      return (h * (1 - fx) + right * fx) * (1 - fy) + (below * (1 - fx) + corner * fx) * fy;
    });
  }

  // 建物ごとに、頂点と重心の地面の高さ (誇張なし) を求める
  async function groundOf(buildings) {
    const pts = [];
    for (const b of buildings) pts.push(centroidOf(b.outer), ...b.outer);
    const hs = await elevations(pts);
    let i = 0;
    return buildings.map((b) => {
      const center = hs[i++];
      const vs = hs.slice(i, i + b.outer.length).filter((v) => v != null);
      i += b.outer.length;
      if (center == null || !vs.length) return null;
      return { center, min: Math.min(...vs), max: Math.max(...vs) };
    });
  }

  // ------------------------------------------------------------------ 形を作る

  // [経度, 緯度] → 原点からの [東 m, 北 m] (メルカトル座標の差を原点での 1m の長さで割る。地図の描画と同じ平面)
  function makeProjector(o) {
    const base = maplibregl.MercatorCoordinate.fromLngLat(o);
    const scale = base.meterInMercatorCoordinateUnits();
    return ([lng, lat]) => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([lng, lat]);
      return [(m.x - base.x) / scale, -(m.y - base.y) / scale];
    };
  }

  // 最小の外接長方形 (傾斜屋根を架けるのに使う)。凸包の辺の向きを全部試す
  function orientedBox(pts) {
    const hull = convexHull(pts);
    let best = null;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i];
      const b = hull[(i + 1) % hull.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 1e-6) continue;
      const ux = (b[0] - a[0]) / len;
      const uy = (b[1] - a[1]) / len;
      let minU = Infinity;
      let maxU = -Infinity;
      let minV = Infinity;
      let maxV = -Infinity;
      for (const p of hull) {
        const u = p[0] * ux + p[1] * uy;
        const v = -p[0] * uy + p[1] * ux;
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
        minV = Math.min(minV, v);
        maxV = Math.max(maxV, v);
      }
      const area = (maxU - minU) * (maxV - minV);
      if (!best || area < best.area) best = { area, ux, uy, minU, maxU, minV, maxV };
    }
    return best;
  }

  function convexHull(points) {
    const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [];
    for (const p of pts) {
      while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (const p of pts.reverse()) {
      while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
      upper.push(p);
    }
    return lower.slice(0, -1).concat(upper.slice(0, -1));
  }

  // 壁の材質ごとの、壁と屋根の色。OSM に色が無い建物は、この中から建物ごとに決まったものを選ぶ
  const STYLES = {
    concrete: { walls: ['#e6dfd0', '#d8ccb6', '#efece5', '#c9bda9', '#b4937a', '#aaa59c', '#e2d5bd'], roofs: ['#8f8d88', '#a5a29b', '#77787a', '#6a5a50'] }, // ホテル・センターハウス
    wood: { walls: ['#5e4636', '#73543c', '#4b3b30', '#8a6b4c', '#4d4640', '#e3d9c6'], roofs: ['#5b2f2a', '#3a4150', '#3f4a3b', '#4b3d33', '#2c3038'] }, // ロッジ・山小屋
    house: { walls: ['#d8cfbf', '#c6bcab', '#b3a189', '#e4dfd4', '#8d8881', '#a48a6d', '#77675a', '#c9cdcd', '#5b5753'], roofs: ['#6e2f2a', '#3b4658', '#4e5d45', '#5d4b3e', '#2e3440', '#6f7478'] }, // 住宅 (サイディング)
    metal: { walls: ['#8d959c', '#b6bcc0', '#6b7278', '#5a646e', '#a29a8c', '#d3d6d6'], roofs: ['#7b848a', '#4b6884', '#84463c', '#5c6166'] }, // リフトの駅・車庫・倉庫 (鉄板)
  };
  const METAL_KINDS = /^(industrial|warehouse|garage|garages|shed|service|hangar|transportation|train_station|storage_tank|farm_auxiliary|barn|roof|carport)$/;
  const LODGE_NAMES = /ロッジ|ロッヂ|ペンション|ヒュッテ|山荘|小屋|コテージ|ログ|民宿|lodge|chalet|pension|cabin|h[uü]tte/i;
  const STATION_NAMES = /駅|ゴンドラ|ロープウェイ|gondola|station/i;
  const snowy = 0.55; // 冬、屋根に積もった雪の厚み (m)
  const thick = 0.25; // 屋根の厚み (m)

  function styleOf(b, kind, area, levels) {
    const t = b.tags;
    const names = `${t.name || ''} ${t['name:en'] || ''}`;
    if (METAL_KINDS.test(kind) || t.aerialway || STATION_NAMES.test(names)) return 'metal';
    if (/^(chalet|alpine_hut|guest_house|hostel)$/.test(t.tourism) || /^(cabin|hut|hostel)$/.test(kind) || LODGE_NAMES.test(names)) return levels > 3 ? 'concrete' : 'wood';
    if (levels > 3 || area > 600 || /^(hotel|apartments|retail|commercial|public|school|office|hospital|civic|dormitory)$/.test(kind) || t.tourism === 'hotel') return 'concrete';
    return 'house';
  }

  const SNOW_ROOF = '#f4f7fb';

  // 1棟分の形の情報 (高さ・屋根) を決める
  function shapeOf(b, pts, g, exag) {
    const t = b.tags;
    const ov = b.override || {};
    const kind = t.building || t['building:part'] || 'yes';
    const area = Math.abs(ringArea(pts));
    const levels = ov.levels ?? (parseFloat(t['building:levels']) || guessLevels(kind, area, t));
    const levelHeight = ov.levelHeight ?? (kind === 'hotel' || t.tourism === 'hotel' ? 3.3 : 3.0);
    const minHeight = parseLength(t.min_height) ?? (parseFloat(t['building:min_level']) || 0) * levelHeight;

    // 屋根の形
    let roofShape = t['roof:shape'] || ov.roofShape;
    const box = orientedBox(pts);
    const boxW = box.maxU - box.minU;
    const boxD = box.maxV - box.minV;
    const rectangular = area / box.area > 0.82 && !b.inners.length;
    if (!roofShape) {
      const r = hash01(b.id);
      if (OPEN_KINDS.test(kind)) roofShape = 'flat';
      else if (area < 600 && !(kind === 'hotel' || kind === 'apartments' || kind === 'retail')) {
        roofShape = r < 0.6 ? 'gabled' : 'hipped';
      } else roofShape = 'flat';
    }
    if ((roofShape !== 'flat' && !rectangular) || ov.slope) roofShape = 'flat';
    const short = Math.min(boxW, boxD);
    let roofHeight = 0;
    if (roofShape !== 'flat') {
      roofHeight = parseLength(t['roof:height']) ?? (parseFloat(t['roof:levels']) || 0) * levelHeight;
      if (!roofHeight) roofHeight = Math.min(6, Math.max(1.2, short * (roofShape === 'skillion' ? 0.2 : 0.32)));
    }

    if (ov.slope) roofHeight = ov.slope.rise; // 形のとおりの屋根を、1 つの向きへ傾ける
    let height = ov.height ?? parseLength(t.height);
    if (height == null) height = OPEN_KINDS.test(kind) ? 4 : levels * levelHeight + roofHeight;
    height = Math.max(height, minHeight + 1);

    // 斜面の建物は、上側の地面から見ても埋まらないよう少し高めの位置を基準にする
    const ref = g.min + 0.6 * (g.max - g.min);
    const ground = ref * exag;
    const top = Math.max(ground + height, g.max * exag + 2.5 + roofHeight);
    const wallTop = top - roofHeight;
    const base = OPEN_KINDS.test(kind) ? wallTop - 0.6 : minHeight > 0 ? ground + minHeight : g.min * exag - BURY;

    const r1 = hash01(b.id + 7);
    const r2 = hash01(b.id + 13);
    const style = ov.style || styleOf(b, kind, area, levels);
    const { walls, roofs } = STYLES[style];
    const wall = t['building:colour'] || ov.color || walls[Math.floor(r1 * walls.length)];
    const tiles = t['roof:colour'] || ov.roof || roofs[Math.floor(r2 * roofs.length)];
    const roof = look.winter ? SNOW_ROOF : tiles;
    const windows = !SMALL_KINDS.test(kind) && !OPEN_KINDS.test(kind) && kind !== 'greenhouse';
    // 基礎の上端。斜面の建物では、いちばん低い所の地面から測る (高い側に合わせると、低い側の壁が基礎だらけになる)
    const foot = Math.min(ground + 0.28 * levelHeight, g.min * exag + 1.2);
    // 窓の段: 基準の地面から1階ずつ (地面より下の段も地下階として同じ模様)
    return { box, roofShape, slope: ov.slope, foot, roofHeight, wallTop, base, ground, levelHeight, style, wall, tiles, roof, windows, across: t['roof:orientation'] === 'across' };
  }

  const BLANK = [0.02, 0.86]; // 絵の中の、窓も筋も無い白い所

  // 頂点をためる入れ物
  function makeBuffer() {
    return { pos: [], nor: [], col: [], uv: [], foot: [] };
  }

  // 屋根などの三角形。上向き (垂直な面は center から見て外向き) になるよう、頂点の順番と法線をそろえる。
  // 順番が逆だと three.js が裏面とみなして法線を反転し、日の当たる屋根が暗くなってしまう
  function pushTri(buf, a, b, c, color, center) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    const vertical = Math.abs(ny) < 0.01 && center;
    const inward = vertical ? nx * (a[0] - center[0]) + nz * (a[2] - center[2]) < 0 : ny < 0;
    if (inward) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    for (const p of inward ? [a, c, b] : [a, b, c]) {
      buf.pos.push(p[0], p[1], p[2]);
      buf.nor.push(nx, ny, nz);
      buf.col.push(color.r, color.g, color.b);
      buf.uv.push(...BLANK);
      buf.foot.push(0);
    }
  }

  // 壁 (外側向きの法線を明示する)
  // foot: 基礎の上端の高さ
  function pushWall(buf, p, q, bottom, top, color, s0, levelHeight, ground, windows, normal, foot) {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u0 = windows ? s0 / 3.6 : BLANK[0];
    const u1 = windows ? (s0 + len) / 3.6 : BLANK[0];
    const v = (h) => (windows ? (h - ground) / levelHeight : BLANK[1]);
    // ローカル座標: x = 東, y = 上, z = 南
    const A = [p[0], bottom, -p[1]];
    const B = [q[0], bottom, -q[1]];
    const C = [q[0], top, -q[1]];
    const D = [p[0], top, -p[1]];
    const quad = [
      [A, [u0, v(bottom)]],
      [B, [u1, v(bottom)]],
      [C, [u1, v(top)]],
      [A, [u0, v(bottom)]],
      [C, [u1, v(top)]],
      [D, [u0, v(top)]],
    ];
    for (const [pt, uv] of quad) {
      buf.pos.push(...pt);
      buf.nor.push(normal[0], 0, normal[1]);
      buf.col.push(color.r, color.g, color.b);
      buf.uv.push(uv[0], uv[1]);
      buf.foot.push(windows ? v(foot) : 0);
    }
  }

  // 屋根の縁: 点の輪 loop に沿って、屋根の厚みと積もった雪を見せる帯。下は屋根の色、上は雪の色
  function pushRim(buf, loop, height, low, high) {
    loop.forEach((a, i) => {
      const b = loop[(i + 1) % loop.length];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (len < 0.05) return;
      const corners = [[a, 0], [b, 0], [b, height], [a, 0], [b, height], [a, height]];
      for (const [p, up] of corners) {
        buf.pos.push(p[0], p[1] + up, p[2]);
        buf.nor.push(-(b[2] - a[2]) / len, 0, (b[0] - a[0]) / len);
        const c = up ? high : low;
        buf.col.push(c.r, c.g, c.b);
        buf.uv.push(...BLANK);
        buf.foot.push(0);
      }
    });
  }

  // walls: 材質 → 入れ物
  function addBuilding(wallsOf, roofs, b, pts, holes, g, exag) {
    const s = shapeOf(b, pts, g, exag);
    const walls = wallsOf[s.style];
    const rimColor = new THREE.Color(s.tiles).multiplyScalar(0.55);
    const lift = look.winter ? thick + snowy : thick; // 屋根の面を、壁の上端からこれだけ上げる
    const wallColor = new THREE.Color(s.wall);
    const roofColor = new THREE.Color(s.roof);
    if (!Number.isFinite(wallColor.r)) wallColor.set('#e8e2d6');

    // 壁: 外周は反時計回り、穴は時計回りにそろえると、辺の右手側が外になる
    const rings = [ringArea(pts) > 0 ? pts : [...pts].reverse(), ...holes.map((h) => (ringArea(h) < 0 ? h : [...h].reverse()))];
    for (const ring of rings) {
      let s0 = 0;
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i];
        const q = ring[(i + 1) % ring.length];
        const dx = q[0] - p[0];
        const dy = q[1] - p[1];
        const len = Math.hypot(dx, dy);
        if (len < 0.05) continue;
        // 外向きの法線 (東, 北) → ローカル座標 (x, z) = (東, -北)
        pushWall(walls, p, q, s.base, s.wallTop, wallColor, s0, s.levelHeight, s.ground, s.windows, [dy / len, dx / len], s.foot);
        s0 += len;
      }
    }

    if (s.roofShape === 'flat') {
      const contour = rings[0].map(([x, y]) => new THREE.Vector2(x, y));
      const holeVs = rings.slice(1).map((h) => h.map(([x, y]) => new THREE.Vector2(x, y)));
      const all = [...rings[0], ...rings.slice(1).flat()];
      // 屋根の高さ。傾けるときは、slope.toward の方角 (度) へ下がる
      const turn = ((s.slope?.toward ?? 0) * Math.PI) / 180;
      const along = ([x, y]) => x * Math.sin(turn) + y * Math.cos(turn);
      const ends = rings[0].map(along);
      const [far, near] = [Math.max(...ends), Math.min(...ends)];
      const topAt = (p) => s.wallTop + (s.slope ? (s.roofHeight * (far - along(p))) / (far - near) : s.roofHeight);
      const point = (p, h) => [p[0], h, -p[1]];
      pushRim(roofs, rings[0].map((p) => point(p, topAt(p))), lift, rimColor, roofColor);
      if (s.slope) {
        const middle = point([0, 1].map((n) => rings[0].reduce((a, p) => a + p[n], 0) / rings[0].length), 0);
        rings[0].forEach((p, i) => {
          const q = rings[0][(i + 1) % rings[0].length];
          pushTri(walls, point(p, s.wallTop), point(q, s.wallTop), point(q, topAt(q)), wallColor, middle);
          pushTri(walls, point(p, s.wallTop), point(q, topAt(q)), point(p, topAt(p)), wallColor, middle);
        });
      }
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, holeVs)) {
        pushTri(roofs, ...[i, j, k].map((n) => point(all[n], topAt(all[n]) + lift)), roofColor);
      }
      return;
    }

    // 傾斜屋根: 外接長方形 (軒の分だけ広げる) に架ける
    const { box } = s;
    let ux = box.ux;
    let uy = box.uy;
    let minU = box.minU - EAVE;
    let maxU = box.maxU + EAVE;
    let minV = box.minV - EAVE;
    let maxV = box.maxV + EAVE;
    // 棟は長い辺の向き (roof:orientation=across なら短い辺の向き)
    const alongU = maxU - minU >= maxV - minV;
    if (alongU === s.across) {
      [ux, uy] = [-uy, ux];
      [minU, maxU, minV, maxV] = [minV, maxV, -maxU, -minU];
    }
    const at = (u, v, y) => {
      const e = u * ux - v * uy;
      const n = u * uy + v * ux;
      return [e, y, -n];
    };
    const y0 = s.wallTop - EAVE * 0.35; // 軒先は壁の上端より少し下がる
    const y1 = s.wallTop + s.roofHeight;
    const midV = (minV + maxV) / 2;
    const c1 = at(minU, minV, y0);
    const c2 = at(maxU, minV, y0);
    const c3 = at(maxU, maxV, y0);
    const c4 = at(minU, maxV, y0);
    const halfD = (maxV - minV) / 2;
    const up = ([x, y, z]) => [x, y + lift, z];
    const center = at((minU + maxU) / 2, midV, y0);

    if (s.roofShape === 'pyramidal' || s.roofShape === 'dome') {
      const apex = at((minU + maxU) / 2, midV, y1);
      for (const [p, q] of [[c1, c2], [c2, c3], [c3, c4], [c4, c1]]) pushTri(roofs, up(p), up(q), up(apex), roofColor);
      pushRim(roofs, [c1, c2, c3, c4], lift, rimColor, roofColor);
      return;
    }
    if (s.roofShape === 'skillion') {
      const h3 = at(maxU, maxV, y1);
      const h4 = at(minU, maxV, y1);
      pushTri(roofs, up(c1), up(c2), up(h3), roofColor);
      pushTri(roofs, up(c1), up(h3), up(h4), roofColor);
      pushRim(roofs, [c1, c2, h3, h4], lift, rimColor, roofColor);
      pushTri(walls, at(minU, minV, y0), at(minU, maxV, y0), h4, wallColor, center);
      pushTri(walls, at(maxU, minV, y0), at(maxU, maxV, y0), h3, wallColor, center);
      return;
    }
    // 切妻 (gabled) と寄棟 (hipped など)
    const inset = s.roofShape === 'gabled' ? 0 : Math.min(halfD, (maxU - minU) / 2 - 0.1);
    const r1 = at(minU + inset, midV, y1);
    const r2 = at(maxU - inset, midV, y1);
    pushTri(roofs, up(c1), up(c2), up(r2), roofColor);
    pushTri(roofs, up(c1), up(r2), up(r1), roofColor);
    pushTri(roofs, up(c4), up(c3), up(r2), roofColor);
    pushTri(roofs, up(c4), up(r2), up(r1), roofColor);
    pushRim(roofs, s.roofShape === 'gabled' ? [c1, c2, r2, c3, c4, r1] : [c1, c2, c3, c4], lift, rimColor, roofColor);
    if (s.roofShape === 'gabled') {
      // 妻側の三角の壁 (軒の位置まで)
      pushTri(walls, c1, c4, r1, wallColor, center);
      pushTri(walls, c2, c3, r2, wallColor, center);
    } else {
      pushTri(roofs, up(c1), up(c4), up(r1), roofColor);
      pushTri(roofs, up(c2), up(c3), up(r2), roofColor);
    }
  }

  // 壁の絵の窓の場所 [左, 右, 下, 上] (1 階分 × 3.6m の中の割合)。夜に灯る窓も同じ場所になる
  const WINDOWS = { concrete: [0.14, 0.86, 0.34, 0.74], wood: [0.27, 0.73, 0.38, 0.72], house: [0.3, 0.72, 0.4, 0.72], metal: [0.1, 0.9, 0.56, 0.74] };

  // 壁の絵 (1階分 × 3.6m を1枚にして繰り返す)。色は頂点色を掛ける
  function wallTexture(style) {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const rect = (x0, x1, y0, y1, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(x0 * size), Math.round((1 - y1) * size), Math.max(1, Math.round((x1 - x0) * size)), Math.max(1, Math.round((y1 - y0) * size)));
    };
    rect(0, 1, 0, 1, '#ffffff');
    // 板の継ぎ目・鉄板の筋・階の境
    if (style === 'wood') for (let y = 0; y < 1; y += 1 / 12) rect(0, 1, y, y + 0.015, 'rgba(0,0,0,0.3)');
    if (style === 'house') for (let y = 0; y < 1; y += 1 / 8) rect(0, 1, y, y + 0.01, 'rgba(0,0,0,0.13)');
    if (style === 'metal') for (let x = 1 / 24; x < 1; x += 1 / 12) rect(x, x + 0.025, 0, 1, 'rgba(0,0,0,0.2)');
    if (style === 'concrete') {
      rect(0, 1, 0, 0.035, 'rgba(0,0,0,0.25)');
      rect(0, 1, 0.035, 0.07, 'rgba(0,0,0,0.08)');
    }
    const [l, r, b, t] = WINDOWS[style];
    const frame = { concrete: '#8b8f92', wood: '#f2ede2', house: '#dfe2e3', metal: '#5b6166' }[style];
    rect(l - 0.025, r + 0.025, b - 0.03, t + 0.025, frame);
    rect(l, r, b, t, '#56667a');
    rect(l, r, b + (t - b) * 0.62, t, '#8497ab'); // 空が映った上の方
    rect(l, l + (r - l) * 0.16, b, t, 'rgba(235,232,222,0.5)'); // 寄せたカーテン
    const panes = { concrete: [0.33, 0.67], wood: [0.5], house: [0.5], metal: [0.25, 0.5, 0.75] }[style];
    for (const p of panes) rect(l + (r - l) * p - 0.008, l + (r - l) * p + 0.008, b, t, frame);
    if (style === 'wood') rect(l, r, (b + t) / 2 - 0.008, (b + t) / 2 + 0.008, frame);
    rect(l - 0.04, r + 0.04, b - 0.05, b - 0.025, 'rgba(0,0,0,0.28)'); // 窓の下の影
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function toGeometry(buf) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
    if (buf.foot.some(Boolean)) geo.setAttribute('foot', new THREE.Float32BufferAttribute(buf.foot, 1));
    return geo;
  }

  let wallTextures = null; // 材質 → 絵

  function rebuild() {
    if (!THREE || !scene) return;
    if (mesh) {
      scene.remove(mesh);
      mesh.traverse((o) => o.geometry?.dispose());
      mesh = null;
    }
    rebuildLifts();
    rebuildPark();
    rebuildJump();
    rebuildModels();
    rebuildPeaks();
    if (!state?.ground) {
      map.triggerRepaint();
      return;
    }
    const exag = map.getTerrain()?.exaggeration ?? 1;
    const project = makeProjector(origin);
    const walls = Object.fromEntries(Object.keys(STYLES).map((style) => [style, makeBuffer()]));
    const roofs = makeBuffer();
    state.parsed.buildings.forEach((b, i) => {
      const g = state.ground[i];
      if (!g) return;
      const pts = b.outer.map(project);
      const holes = b.inners.map((h) => h.map(project));
      addBuilding(walls, roofs, b, pts, holes, g, exag);
    });
    wallTextures ||= Object.fromEntries(Object.keys(STYLES).map((style) => [style, wallTexture(style)]));
    const group = new THREE.Group();
    group.add(
      ...Object.entries(walls)
        .filter(([, buf]) => buf.pos.length)
        .map(([style, buf]) => new THREE.Mesh(toGeometry(buf), night3d.withLamps(new THREE.MeshLambertMaterial({ vertexColors: true, map: wallTextures[style], side: THREE.DoubleSide }), { windows: WINDOWS[style] }))),
      new THREE.Mesh(toGeometry(roofs), night3d.withLamps(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))),
    );
    mesh = group;
    scene.add(mesh);
    map.triggerRepaint();
  }

  let peakKey = null; // 作ってある山の [データ, 見た目]。起伏の強調は描くときに渡すので、作り直さない
  function rebuildPeaks() {
    // 光の向きが変わるときだけ描き直す
    const light = [look.season, (look.sun.low || look.night) && look.time, look.haze].join();
    if (peakKey?.[0] === peakData && peakKey?.[1] === light) return;
    peakKey = [peakData, light];
    for (const m of peakMeshes) {
      scene.remove(m);
      landmarks3d.dispose(m);
    }
    peakMeshes = (peakData?.meshes || []).map((d) => landmarks3d.build(THREE, d, origin, look));
    if (peakMeshes.length) scene.add(...peakMeshes);
    if (peakData?.drapes.length) landmarks3d.showDrapes(peakData.drapes, look);
    else landmarks3d.clearDrapes();
  }

  function rebuildLifts() {
    if (liftMesh) {
      scene.remove(liftMesh.group);
      liftMesh.group.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
      liftMesh = null;
      scene.remove(carriers.group);
      carriers.dispose();
      carriers = null;
    }
    if (liftData?.length) {
      const exag = map.getTerrain()?.exaggeration ?? 1;
      liftMesh = lifts3d.build(THREE, liftData, makeProjector(origin), exag, look.winter);
      scene.add(liftMesh.group);
      carriers = carriers3d.create(THREE, liftMesh.profiles, look.winter);
      scene.add(carriers.group);
    }
    // 立体のワイヤーが見える距離では、地面の線は影のように薄くする
    const opacity = liftMesh ? ['interpolate', ['linear'], ['zoom'], 14, 1, 15.5, 0.3] : 1;
    for (const id of ['lifts', 'lifts-dash']) map.setPaintProperty(id, 'line-opacity', opacity);
  }

  function rebuildPark() {
    if (parkMesh) {
      scene.remove(parkMesh.group);
      parkMesh.dispose();
      parkMesh = null;
    }
    if (!parkData || !look.winter) return;
    parkMesh = park3d.build(THREE, parkData, makeProjector(origin), map.getTerrain()?.exaggeration ?? 1, look);
    scene.add(parkMesh.group);
  }

  function rebuildJump() {
    if (jumpMesh) {
      scene.remove(jumpMesh.group);
      jumpMesh.dispose();
      jumpMesh = null;
    }
    const hill = jumphill3d.of(shownResort);
    if (!hill) return;
    jumpMesh = jumphill3d.build(THREE, hill, makeProjector(origin), map.getTerrain()?.exaggeration ?? 1, look);
    scene.add(jumpMesh.group);
  }

  function rebuildModels() {
    if (modelMesh) {
      scene.remove(modelMesh.group);
      modelMesh.dispose();
      modelMesh = null;
    }
    if (!modelData?.length) return;
    modelMesh = models3d.build(THREE, modelData, makeProjector(origin), map.getTerrain()?.exaggeration ?? 1, look);
    scene.add(modelMesh.group);
  }

  function setSnowSurface(next) {
    if (snowSurface) {
      scene.remove(snowSurface.mesh);
      snowSurface.dispose();
    }
    snowSurface = next;
    if (snowSurface) scene.add(snowSurface.mesh);
  }

  function setSkiers(next) {
    if (skiers) {
      scene.remove(skiers.group);
      skiers.dispose();
    }
    skiers = next;
    if (skiers) scene.add(skiers.group);
  }

  function applyLight() {
    if (!sun) return;
    sun.position.set(...look.sun.dir);
    sun.color.set(look.sun.color);
    sun.intensity = look.sun.power;
    ambient.color.set(look.ambient.sky);
    ambient.groundColor.set(look.winter && !look.night ? '#cfd7e2' : '#8a8f96'); // 下からの照り返し。昼の雪は明るい
    ambient.intensity = look.ambient.power;
  }

  let startNight = null; // 夜の明かりを用意する処理。まだ夜を選んでいないときだけ入っている
  function prepareNight() {
    startNight?.();
    startNight = null;
  }

  // 夜の明かり。plan: night3d.prepare の結果 (明かりが無いエリアは null)
  function setNight(plan) {
    if (nightLights) {
      scene.remove(nightLights.group);
      nightLights.dispose();
    }
    nightLights = night3d.create(THREE, plan);
    scene.add(nightLights.group);
    if (look.night) rebuildPark(); // 照らされたパークの色を付け直す
    map.triggerRepaint();
  }

  function setForest(next) {
    if (forest) {
      scene.remove(forest.group);
      forest.dispose();
    }
    forest = next;
    if (forest) scene.add(forest.group);
    map.triggerRepaint();
  }

  // ------------------------------------------------------------------ 地図への重ね方

  const layer = {
    id: 'buildings-3d',
    type: 'custom',
    renderingMode: '3d',
    onAdd(m, gl) {
      camera = new THREE.Camera();
      scene = new THREE.Scene();
      sun = new THREE.DirectionalLight(0xffffff, 1);
      ambient = new THREE.HemisphereLight(0xffffff, 0x8a8f96, 1);
      applyLight();
      night3d.setup(THREE);
      effects = effects3d.create(THREE);
      scene.add(sun, ambient, effects.group);
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
      rebuild();
    },
    render(gl, args) {
      const zoom = map.getZoom();
      if (!origin || zoom < 9) return;
      const now = performance.now();
      const dt = Math.min(0.2, (now - lastRender) / 1000);
      lastRender = now;
      // カメラの位置 (ローカル座標 m, 高さは起伏の強調込み)
      const base = maplibregl.MercatorCoordinate.fromLngLat(origin);
      const meter = base.meterInMercatorCoordinateUnits();
      const at = maplibregl.MercatorCoordinate.fromLngLat(map.transform.getCameraLngLat());
      const eye = new THREE.Vector3((at.x - base.x) / meter, map.transform.getCameraAltitude(), (at.y - base.y) / meter);
      const height = eye.y - map.transform.elevation;
      if (mesh) mesh.visible = zoom > 11.5;
      if (jumpMesh) jumpMesh.group.visible = zoom > 13;
      if (modelMesh) {
        modelMesh.group.visible = zoom > 11.5;
        modelMesh.update(eye);
      }
      if (parkMesh) {
        parkMesh.group.visible = zoom > 13.5;
        parkMesh.update(eye);
      }
      const { clientWidth, clientHeight } = map.getContainer();
      if (liftMesh) {
        liftMesh.group.visible = zoom > LIFT_MIN_ZOOM;
        if (liftMesh.group.visible) liftMesh.update(eye);
        const perMeter = map.transform.cameraToCenterDistance * 512 * 2 ** zoom * meter;
        for (const { material } of liftMesh.lines) {
          material.uniforms.viewport.value.set(clientWidth, clientHeight);
          material.uniforms.perMeter.value = perMeter;
          material.uniforms.fade.value = Math.min(1, zoom - LIFT_MIN_ZOOM);
        }
      }
      const vp = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix);
      const model = new THREE.Matrix4().fromArray(map.transform.getMatrixForModel(origin, 0));
      // 地図は高さの縮尺を「画面の中心の緯度」で決める。原点の緯度のままだと、南北に離れるほど地形から上下にずれる
      const rise = maplibregl.MercatorCoordinate.fromLngLat(map.getCenter()).meterInMercatorCoordinateUnits() / meter;
      camera.projectionMatrix = vp.multiply(model).scale(new THREE.Vector3(1, rise, 1));
      const exag = map.getTerrain()?.exaggeration ?? 1;
      for (const m of peakMeshes) landmarks3d.update(THREE, m, camera.projectionMatrix, exag);
      speed.watch(!!tour || (map.isMoving() && now - loadedAt > 10000)); // エリアを開いた直後は、読み込みで遅いので見ない
      const slow = speed.low; // 動きが重い端末では、雪面と木の影を省く
      if (forest) {
        forest.group.visible = trees3d.enabled;
        if (trees3d.enabled) {
          forest.update({ matrix: camera.projectionMatrix, eye, height, exag, reach: trees3d.reach, look, shadows: !slow });
        }
      }
      snowSurface?.update({ look, eye, exag, height, wanted: !slow });
      let moving = 0; // 動いているものの数
      if (carriers) {
        carriers.group.visible = zoom > LIFT_MIN_ZOOM;
        if (carriers.group.visible) moving += carriers.update(eye, dt, ride, people);
      }
      if (skiers) {
        if (people) moving += skiers.update({ look, eye, exag, height, dt, slow });
        else skiers.group.visible = false;
      }
      // いすや人が見えている間は、地図を動かしていなくても描き続ける (端末で動きを減らす設定にしていれば止めておく)
      if (moving && !tour && !reduceMotion.matches) animate();
      const pixelsHigh = map.getCanvas().height;
      nightLights?.update({ look, eye, exag, focal: pixelsHigh / 2 / Math.tan((map.transform.fov * Math.PI) / 360) });
      effects.update({ look, eye, lat: origin[1], ratio: pixelsHigh / clientHeight, focus: map.transform.cameraToCenterDistance / (512 * 2 ** zoom * meter), aspect: clientWidth / clientHeight });
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let animateTimer = 0;
  function animate() {
    animateTimer ||= setTimeout(() => {
      animateTimer = 0;
      map.triggerRepaint();
    }, map.areTilesLoaded() ? 33 : 300); // 地図の読み込み中は、そちらを優先する
  }

  function ensureLayer() {
    if (!map.getLayer(layer.id)) map.addLayer(layer, map.getLayer('lift-labels') ? 'lift-labels' : undefined);
  }

  // ------------------------------------------------------------------ 施設のラベル

  const POI_PRIORITY = ['jump', 'park', 'lift', 'onsen', 'food', 'hotel', 'info', 'firstaid', 'toilet', 'lodge', 'shop', 'parking'];
  const POI_MAX = 40;
  let pois = []; // 大事な順
  const poiMarkers = new Map(); // 表示中のもの (施設 → Marker)

  function setPois(list) {
    for (const m of poiMarkers.values()) m.remove();
    poiMarkers.clear();
    pois = list.sort((a, b) => POI_PRIORITY.indexOf(a.kind) - POI_PRIORITY.indexOf(b.kind) || b.size - a.size);
    updatePois();
  }

  function makePoiMarker(p) {
    const el = document.createElement('div');
    el.className = `poi-marker poi-${p.kind}`;
    el.innerHTML = '<span class="poi-icon"></span><span class="poi-name"></span>';
    el.children[0].textContent = POI_ICONS[p.kind];
    el.children[1].textContent = p.name;
    return new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(p.lngLat).addTo(map);
  }

  // 施設は数百件あるので、画面内の近いものだけを大事な順に置き、重なるものは出さない
  function updatePois() {
    const zoom = map.getZoom();
    const show = zoom >= POI_MIN_ZOOM && pois.length > 0;
    document.body.classList.toggle('show-pois', show);
    const keep = new Set();
    // フライト中などは出さない (隠すだけだと、札が地図の奥行きを読み続けて重い)
    if (show && !document.body.classList.contains('hide-area-labels')) {
      const { clientWidth: w, clientHeight: h } = map.getContainer();
      const c = map.getCenter();
      const reach = 3000 * 2 ** (15 - zoom);
      const placed = [];
      for (const p of pois) {
        if (keep.size >= POI_MAX) break;
        if (p.kind === 'park' && (!look.winter || zoom < (p.minZoom ?? 0) || zoom >= (p.maxZoom ?? 99))) continue;
        if (distance(p.lngLat, [c.lng, c.lat]) > reach) continue;
        const { x, y } = map.project(p.lngLat);
        if (x < 0 || x > w || y < 0 || y > h) continue;
        const half = 16 + [...p.name].reduce((n, ch) => n + (ch > '\u00ff' ? 5.5 : 3.2), 0); // 文字数からの幅の目安
        const box = [x - half, y - 25, x + half, y];
        if (placed.some((q) => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1])) continue;
        placed.push(box);
        keep.add(p);
      }
    }
    for (const [p, m] of poiMarkers) {
      if (keep.has(p)) continue;
      m.remove();
      poiMarkers.delete(p);
    }
    for (const p of keep) if (!poiMarkers.has(p)) poiMarkers.set(p, makePoiMarker(p));
  }

  // フライト中は毎フレーム moveend が来るので間引く
  let poiTimer = 0;
  map.on('moveend', () => {
    poiTimer ||= setTimeout(() => {
      poiTimer = 0;
      updatePois();
    }, 150);
  });

  // ------------------------------------------------------------------ 公開する操作

  // keep: 同じエリアを季節だけ変えて読み直す。できたものから入れ替え、それまでは前のものを出しておく
  async function load(resort, keep = false) {
    const my = ++token;
    startNight = null;
    if (!keep) {
      setPois([]);
      state = null;
      liftData = null;
      parkData = null;
      peakData = null;
      modelData = null;
      ride = null;
      loadedAt = performance.now();
      if (scene) {
        setForest(null);
        setSnowSurface(null);
        setNight(null);
        setSkiers(null);
      }
      rebuild();
    }
    let data;
    let osm;
    try {
      [data, osm] = await Promise.all([resort.buildings ? fetchBundled(resort.id) : null, fetchBundledData(resort.id), loadThree(), models3d.load(resort)]);
    } catch (e) {
      console.warn('立体表示を準備できませんでした', e);
      return;
    }
    if (my !== token) return;
    origin = resort.center;
    shownResort = resort;
    ensureLayer();
    const features = toFeatures(osm || { elements: [] });
    ground.setCourses(resort.id, features);
    for (const [set, { create }] of [[setSnowSurface, snow3d], [setSkiers, skiers3d]]) set(create(THREE, features, makeProjector(origin), origin, elevationsAt));
    lifts3d.prepare(osm?.elements || [], elevations, resort.liftLooks).then((prepared) => {
      if (my !== token) return;
      liftData = prepared;
      rebuildLifts();
      map.triggerRepaint();
    });
    park3d.prepare(resort, elevations).then((prepared) => {
      if (my !== token) return;
      parkData = prepared;
      rebuildPark();
      map.triggerRepaint();
    });
    models3d.prepare(resort, elevations).then((prepared) => {
      if (my !== token) return;
      modelData = prepared;
      rebuildModels();
      map.triggerRepaint();
    });
    // 遠くの山は、雪で変わる形が見えないので、いつも元の標高で作る
    if (!peakData) {
      landmarks3d.prepare(resort, (x, y, z) => ground.heights(z, x, y, true)).then((prepared) => {
        if (my !== token) return;
        peakData = prepared;
        rebuildPeaks();
        map.triggerRepaint();
      });
    }
    let woods = null; // 木のデータ。夜の照明の影にも使う
    const showForest = async (buildings) => {
      woods = trees3d.prepare(resort.id, [...(osm?.elements || []), ...park3d.clearings(resort), ...jumphill3d.clearings(resort)], [...buildings, ...models3d.clearings(resort)], resort.larches);
      const prepared = await woods;
      if (my !== token) return;
      snowcover.setWoods(prepared, !!resort.forest);
      showSnow();
      if (prepared && my === token) setForest(trees3d.create(THREE, prepared, origin, elevationsAt, resort.juhyo));
    };
    const forestFailed = (e) => console.warn('木を表示できませんでした', e);
    const showNight = async (buildings) => {
      const trees = await woods.catch(() => null);
      const plan = await night3d.prepare(resort, features, buildings, makeProjector(resort.center), elevations, trees);
      if (my === token) setNight(plan);
    };
    // 照明の光は計算が多いので、夜を選んだときに初めて用意する
    const nightLater = (buildings) => {
      startNight = () => showNight(buildings).catch((e) => console.warn('夜の明かりを準備できませんでした', e));
      if (look.night) prepareNight();
    };
    if (!data?.elements?.length) {
      showForest([]).catch(forestFailed);
      nightLater([]);
      return;
    }
    const lifts = (osm?.elements || [])
      .filter((el) => el.tags?.aerialway && (el.tags['name:ja'] || el.tags.name) && el.geometry?.length > 1)
      .map((el) => ({
        id: el.id,
        name: el.tags['name:ja'] || el.tags.name,
        ends: [el.geometry[0], el.geometry.at(-1)].map((p) => [p.lon, p.lat]),
      }));
    const replaced = new Set([...jumphill3d.replaces(resort), ...models3d.replaces(resort)]); // 別に描く建物
    for (const { ids, stationBuildings } of resort.liftLooks || []) {
      if (stationBuildings && lifts.some((lift) => ids.includes(lift.id))) {
        for (const building of stationBuildings) replaced.add(building);
      }
    }
    const parsed = parse(data.elements.filter((el) => !replaced.has(el.id)), resort, lifts);
    if (!keep) state = { resort, parsed, ground: null };
    setPois([...parsed.pois, ...park3d.poisOf(resort), ...jumphill3d.poisOf(resort), ...models3d.poisOf(resort)]);
    showForest(parsed.buildings).catch(forestFailed);
    nightLater(parsed.buildings);
    const levels = await groundOf(parsed.buildings);
    if (my !== token) return;
    state = { resort, parsed, ground: levels };
    rebuild();
  }

  let refreshTimer = 0;

  return {
    load,
    updatePois,
    loadRouteHeights,
    tileCoord, // scripts/build-route-heights.cjs でも同じ画素を読む
    elevations: summerElevations, // [経度, 緯度] の並び → 元の標高 (m) の並び。コースの数字と、頂上から麓までの道のり探しに使う
    snowElevations: elevations, // 同じ形で、立体の物を置く高さ。冬は雪面
    // 地形の誇張を変えたとき (スライダーを動かしている間は作り直さない)
    refresh() {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(rebuild, 120);
    },
    // 季節・時間帯・天気。next は atmosphere.describe の結果
    setLook(next) {
      const rebuildAll = next.season !== look.season;
      look = next;
      applyLight();
      modelMesh?.setLook(look);
      if (look.night) prepareNight();
      if (rebuildAll) {
        rebuild();
        updatePois();
      } else if (scene) {
        rebuildPark();
        rebuildPeaks();
      }
      map.triggerRepaint();
    },
    // 乗車中のリフトの線 coords と今の地点。inside は一人称か。降りたら null
    setRide(coords, lngLat, inside) {
      if (!coords || !origin) {
        ride = null;
        return;
      }
      const [x, y] = makeProjector(origin)(lngLat);
      ride = { key: lifts3d.keyOf(coords[0], coords.at(-1)), x, z: -y, inside };
    },
    // リフトの線 coords の上の地点 lngLat での、ワイヤーの高さ { alt, half }。立体が無ければ null
    cableAt: (coords, lngLat) => lifts3d.cableAt(liftMesh, coords, lngLat),
    // コースの道のり path (makePathSampler) に沿って滑るとき、キッカーで浮く高さ。キッカーが無ければ null
    hopAlong: (path) => (look.winter && parkData ? park3d.hopAlong(shownResort, path) : null),
    get parkReady() {
      return !!parkMesh;
    },
    // 立体にしたリフト (支柱の高さ height は撮影時の確認用)
    get lifts() {
      return liftMesh ? liftMesh.profiles : [];
    },
    get peaksReady() {
      return !!peakData;
    },
    get count() {
      return state?.ground ? state.ground.filter(Boolean).length : 0;
    },
  };
})();
