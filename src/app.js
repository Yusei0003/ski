'use strict';

// ---------------------------------------------------------------------------
// 定数
// ---------------------------------------------------------------------------

const GSI_PHOTO_URL = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg';
const GSI_ATTRIBUTION =
  '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">国土地理院</a>';
const OSM_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap contributors</a>';
const TREE_ATTRIBUTION =
  '木: <a href="https://registry.opendata.aws/dataforgood-fb-forests/" target="_blank">Meta / WRI</a> (CC BY 4.0), Copernicus Sentinel';

const OVERPASS_ENDPOINTS = window.OVERPASS_ENDPOINTS; // osm-query.js
const CACHE_PREFIX = 'ski3d:osm:v2:';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const DIFFICULTY = {
  novice: { label: '初級', color: '#2e9e44', rank: 0 },
  easy: { label: '初級', color: '#2e9e44', rank: 1 },
  intermediate: { label: '中級', color: '#e0312b', rank: 2 },
  advanced: { label: '上級', color: '#111111', rank: 3 },
  expert: { label: '上級', color: '#111111', rank: 4 },
  extreme: { label: '上級', color: '#111111', rank: 5 },
  freeride: { label: '非圧雪', color: '#f08a00', rank: 6 },
  park: { label: 'パーク', color: '#8e24aa', rank: 6.5 }, // OSM には無い値。parks.js の lines に付ける
};
const UNKNOWN_DIFFICULTY = { label: '不明', color: '#7a8796', rank: 7 };

const LIFT_TYPES = {
  cable_car: 'ロープウェイ',
  gondola: 'ゴンドラ',
  mixed_lift: 'ゴンドラ/リフト',
  chair_lift: 'リフト',
  drag_lift: 'Tバー',
  't-bar': 'Tバー',
  'j-bar': 'Jバー',
  platter: 'Tバー',
  rope_tow: 'ロープトウ',
  magic_carpet: 'ムービングベルト',
};

// 地形。国土地理院の標高タイルを、冬は雪で変わった形にして渡す (ground.js)
maplibregl.addProtocol('gsidem', async ({ url }, { signal }) => ({ data: await ground.mapTile(url, signal) }));

// 雪の白さ。コースは実際の幅で、木の無い所はうすく白くする (snowcover.js)
maplibregl.addProtocol('snowcover', async ({ url }) => ({ data: await snowcover.tile(url) }));

// ---------------------------------------------------------------------------
// 国土地理院 シームレス空中写真。縮尺の小さいタイル (z13 以下) は別の衛星画像で、森が青緑色に写っている。
// そのままだと遠くの山だけ色が変わるので、近くの航空写真の緑に寄せる
// ---------------------------------------------------------------------------

const FAR_PHOTO_MAX_ZOOM = 13;

// 写真1枚 (RGBA) の青緑を緑に直す。白・灰色・茶色の所は変わらない
function correctFarPhoto(px) {
  for (let i = 0; i < px.length; i += 4) {
    const teal = Math.min(px[i + 1], px[i + 2]) - px[i];
    if (teal <= 0) continue;
    px[i] += teal * 0.7;
    px[i + 2] -= teal * 0.5;
  }
}

async function fetchPhotoTile(z, x, y, signal) {
  const res = await fetch(GSI_PHOTO_URL.replace('{z}', z).replace('{x}', x).replace('{y}', y), { signal });
  if (!res.ok) throw Object.assign(new Error(`photo tile ${res.status}`), { status: res.status });
  if (z > FAR_PHOTO_MAX_ZOOM) return { data: await res.arrayBuffer() };
  const bitmap = await createImageBitmap(await res.blob());
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  const img = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
  correctFarPhoto(img.data);
  ctx.putImageData(img, 0, 0);
  return { data: await createImageBitmap(canvas), pixels: img.data };
}

maplibregl.addProtocol('gsiphoto', async (params, abortController) => {
  const [z, x, y] = params.url.replace('gsiphoto://', '').split('/').map(Number);
  return { data: (await fetchPhotoTile(z, x, y, abortController.signal)).data };
});

// ---------------------------------------------------------------------------
// 地理計算
// ---------------------------------------------------------------------------

const R_EARTH = 6371008.8;
const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

function distance(a, b) {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(h));
}

function bearing(a, b) {
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x =
    Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) -
    Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return toDeg(Math.atan2(y, x));
}

function destination(p, bearingDeg, meters) {
  const d = meters / R_EARTH;
  const br = toRad(bearingDeg);
  const lat1 = toRad(p[1]);
  const lng1 = toRad(p[0]);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(br));
  const lng2 =
    lng1 + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [toDeg(lng2), toDeg(lat2)];
}

function lineLength(coords) {
  let len = 0;
  for (let i = 1; i < coords.length; i++) len += distance(coords[i - 1], coords[i]);
  return len;
}

function angleDiff(from, to) {
  return ((to - from + 540) % 360) - 180;
}

function boundsOf(coordsList) {
  const b = new maplibregl.LngLatBounds();
  for (const coords of coordsList) for (const c of coords) b.extend(c);
  return b;
}

// 経路上の距離 d [m] の地点を返す
function makePathSampler(coords) {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + distance(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1];
  return {
    total,
    at(d) {
      d = Math.max(0, Math.min(total, d));
      let lo = 0;
      let hi = cum.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= d) lo = mid;
        else hi = mid;
      }
      const seg = cum[hi] - cum[lo] || 1;
      const t = (d - cum[lo]) / seg;
      return [
        coords[lo][0] + (coords[hi][0] - coords[lo][0]) * t,
        coords[lo][1] + (coords[hi][1] - coords[lo][1]) * t,
      ];
    },
  };
}

// ---------------------------------------------------------------------------
// OpenStreetMap からコース・リフトを取得
// ---------------------------------------------------------------------------

const buildQuery = window.buildOsmQuery; // osm-query.js

// 名前の先頭の数字 (「5 温泉第１ペア」。コースマップ上の番号) と、名前の代わりの「*」を消す
function withCleanNames(el) {
  if (!el.tags?.aerialway && !el.tags?.['piste:type']) return el;
  const clean = ([key, value]) => [key, key.startsWith('name') ? value.replace(/^\d+ (?=\D)|^\*$/, '') : value];
  return { ...el, tags: Object.fromEntries(Object.entries(el.tags).map(clean)) };
}

// 公式と違う名前や、名前の無い線に、公式の名前を付ける (resorts.js の names / slopes)。難易度の違い (difficulties) と、圧雪しないコース (groomings) もここで直す
function withOfficialNames({ names = {}, slopes = {}, difficulties = {}, groomings = {} }, elements) {
  const table = new Map();
  for (const [name, sources] of Object.entries(names)) for (const s of sources) table.set(s, { name });
  for (const [name, ids] of Object.entries(slopes)) for (const s of ids) table.set(s, { name, slope: 'yes' });
  const snow = new Map(Object.entries(groomings).flatMap(([kind, sources]) => sources.map((s) => [s, kind])));
  return elements.map((el) => {
    const tags = { ...el.tags, ...(difficulties[el.id] && { 'piste:difficulty': difficulties[el.id] }) };
    if (!tags.aerialway && !tags['piste:type']) return el;
    const old = osmName(tags);
    const fix = table.get(el.id) || table.get(old);
    const grooming = tags['piste:type'] && (snow.get(el.id) || snow.get(fix?.name || old));
    if (grooming) tags['piste:grooming'] = grooming;
    if (!fix) return { ...el, tags };
    // 元の名前が英語なら、英語名として残す
    const en = tags['name:en'] || (/^[A-Z][\x20-\x7e]+$/.test(old) ? old : '');
    return { ...el, tags: { ...tags, name: fix.name, 'name:ja': fix.name, 'name:en': en, 'app:slope': fix.slope || '' } };
  });
}

// OSM にまだ無い新しいリフトを足す (resorts.js の newLifts)
const withNewLifts = ({ newLifts = [] }) =>
  newLifts.map(({ tags, line }, i) => ({
    type: 'way',
    id: -1 - i, // OSM の ID (正の数) と重ならないように
    tags: { aerialway: 'chair_lift', ...tags },
    geometry: line.map(([lon, lat]) => ({ lat, lon })),
  }));

// スノーパークのキッカーを飛ぶ線を、コースとして足す (parks.js の lines)
const withParkLines = ({ park }) =>
  (park?.lines || []).map(({ name, line, curve, note = park.note }, i) => ({
    type: 'way',
    id: -1001 - i,
    tags: { 'piste:type': 'downhill', 'piste:difficulty': 'park', name, 'name:ja': name, description: note },
    geometry: (curve ? smoothLine(line) : line).map(([lon, lat]) => ({ lat, lon })),
    bed: curve && [line[0], ...line.slice(1).map((p, k) => [0, 1].map((n) => (p[n] + line[k][n]) / 2)), line.at(-1)], // 左右の振れをならした線
  }));

// 折れ線の点を通る、なめらかな曲線 (Catmull-Rom)。点の間を 6 つに分ける
function smoothLine(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [a, b, c, d] = [points[i - 2] || points[i - 1], points[i - 1], points[i], points[i + 1] || points[i]];
    for (let k = 1; k <= 6; k++) {
      const t = k / 6;
      out.push([0, 1].map((n) => b[n] + 0.5 * t * (c[n] - a[n] + t * (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n] + t * (3 * (b[n] - c[n]) + d[n] - a[n])))));
    }
  }
  return out;
}

// 今は動いていないリフトを除き、架け替えられたリフトの名前などを直す (resorts.js の closedLifts / renewedLifts)。
// コースの線のつなぎ替え (courseFixes) もここで行う。
// 一覧・地図の線・立体のワイヤーや乗り場の名前がすべて同じ結果になるよう、データを読んだ直後にここを通す。
function withCorrections(id, osm) {
  pistes.add(id, osm.elements);
  const resort = window.RESORTS.find((r) => r.id === id) || {};
  const { closedLifts = {}, renewedLifts = {}, ignoredOutlines = [], liftEnds = {} } = resort;
  const elements = [...withNewLifts(resort), ...withParkLines(resort)];
  for (const el of withOfficialNames(resort, osm.elements.map(withCleanNames))) {
    const tags = el.tags || {};
    if (ignoredOutlines.includes(el.id)) continue;
    if (el.type !== 'way' || !tags.aerialway) {
      elements.push(el);
      continue;
    }
    if (closedLifts[el.id] || tags.disused === 'yes' || tags.abandoned === 'yes') continue;
    const lift = liftEnds[el.id] ? { ...el, geometry: withEnds(el.geometry, liftEnds[el.id]) } : el;
    const renewed = renewedLifts[el.id];
    if (!renewed) {
      elements.push(lift);
      continue;
    }
    const merged = Object.entries({ ...tags, ...renewed }).filter(([, value]) => value !== null);
    elements.push({ ...lift, tags: Object.fromEntries(merged) });
  }
  return { ...osm, elements: withNight(resort, withCourseFixes(id, withSplits(resort, elements))) };
}

// 線の両端を、そのままの向きに [始まり側, 終わり側] m だけ延ばす
function withEnds(geometry, [start, end]) {
  const beyond = (p, q, m) => {
    const k = m / distance([q.lon, q.lat], [p.lon, p.lat]);
    return { lat: p.lat + (p.lat - q.lat) * k, lon: p.lon + (p.lon - q.lon) * k };
  };
  return [beyond(geometry[0], geometry[1], start), ...geometry, beyond(geometry.at(-1), geometry.at(-2), end)];
}

// ナイターのコースに印を付ける。OSM の lit は古いことがあるので使わず、resorts.js の night に書いたものだけにする
function withNight({ night = [] }, elements) {
  return elements.map((el) => {
    if (!el.tags?.['piste:type']) return el;
    const has = (list = []) => list.includes(el.id) || list.includes(osmName(el.tags));
    const plan = night.find((n) => has(n.runs) || has(n.guess));
    const tags = { ...el.tags, lit: plan ? (has(plan.runs) ? 'yes' : 'guess') : '', 'piste:lit': '' };
    return { ...el, tags, ...(plan && { night: plan }) };
  });
}

const courseFixesOf = (id) => window.RESORTS.find((r) => r.id === id)?.courseFixes || {};

// 2 本の線 (点は [経度, 緯度]) が交わる点の番号 [a の何番目, b の何番目]。無ければ null
function junctionOf(a, b) {
  for (const [i, p] of a.entries()) {
    const j = b.findIndex((q) => distance(p, q) < 3);
    if (j >= 0) return [i, j];
  }
  return null;
}

// OSM で 1 本になっているコースを、公式のコースの境目で分ける (resorts.js の splits)。at に一番近い点から先を、別の名前にする
function withSplits({ splits = {} }, elements) {
  return elements.flatMap((el) => {
    const parts = [el];
    (splits[el.id] || []).forEach(({ at, name }, n) => {
      const rest = parts.at(-1);
      const gaps = rest.geometry.map((p) => distance([p.lon, p.lat], at));
      const i = gaps.indexOf(Math.min(...gaps));
      if (i === 0 || i === gaps.length - 1) return;
      parts.splice(
        -1,
        1,
        { ...rest, geometry: rest.geometry.slice(0, i + 1) },
        { ...rest, id: n ? -(el.id * 10 + n) : -el.id, tags: { ...el.tags, name, 'name:ja': name, 'name:en': '' }, geometry: rest.geometry.slice(i) },
      );
    });
    return parts;
  });
}

// resorts.js の courseFixes の turn どおりに、コースの線をつなぎ替える
function withCourseFixes(id, elements) {
  let out = elements;
  const lngLats = (el) => el.geometry.map((p) => [p.lon, p.lat]);
  for (const [courseId, { turn }] of Object.entries(courseFixesOf(id))) {
    const course = out.find((el) => el.id === Number(courseId));
    const branch = out.find((el) => el.id === turn);
    const at = course && branch && junctionOf(lngLats(course), lngLats(branch));
    if (!at) continue; // OSM 側で直ったときは何もしない
    const [i, j] = at;
    const { name, 'name:ja': _ja, 'name:en': _en, ...unnamed } = course.tags;
    out = out.flatMap((el) => {
      if (el === branch) return [];
      if (el !== course) return [el];
      return [
        { ...course, geometry: [...course.geometry.slice(0, i), ...branch.geometry.slice(j)] },
        { ...course, id: -course.id, tags: unnamed, geometry: course.geometry.slice(i) },
      ];
    });
  }
  return out;
}

// courseFixes の finish: 滑るときに、合流先のコースの終わりまで続ける
function withFinishes(id, runs, features) {
  const lineOf = (wayId) => features.find((f) => f.id === wayId)?.geometry.coordinates;
  for (const [courseId, { finish }] of Object.entries(courseFixesOf(id))) {
    const [line, rest] = [lineOf(Number(courseId)), lineOf(finish)];
    const run = line && rest && runs.find((r) => r.coords.at(-1) === line.at(-1));
    const at = run && junctionOf([run.coords.at(-1)], rest);
    if (!at) continue;
    run.coords = run.coords.concat(rest.slice(at[1] + 1));
    run.length = lineLength(run.coords);
  }
  return runs;
}

// GitHub Actions が週1回保存している data/<id>.js を読む (無ければ null)。
// fetch() で JSON を読む方法だとファイルを直接開いた (file://) ときにブラウザに拒否されるため、
// <script> タグで読み込み、data/<id>.js が window.SKI_DATA[id] にデータを入れる形にしている。
// 地図と立体表示が同時に要求しても、同じデータの取得と補正は一度で済ませる。
const pendingBundles = new Map();
function fetchBundledData(id) {
  if (!pendingBundles.has(id)) {
    pendingBundles.set(id, readBundle(id).finally(() => pendingBundles.delete(id)));
  }
  return pendingBundles.get(id);
}

function readBundle(id) {
  const loaded = () => {
    const data = window.SKI_DATA?.[id];
    return data?.elements?.length ? withCorrections(id, data) : null;
  };
  const widths = pistes.load(id); // コースの幅。線と同じときに使うので、一緒に読む
  if (window.SKI_DATA?.[id]) return widths.then(loaded);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    // 公開サーバーでは古いデータがキャッシュされ続けないよう1時間ごとに URL を変える
    const bust = location.protocol === 'file:' ? '' : `?h=${Math.floor(Date.now() / 3600000)}`;
    script.src = `data/${id}.js${bust}`;
    script.onload = () => resolve(widths.then(loaded));
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
  });
}

// 期限切れのキャッシュも、取得に失敗したときの予備として返す
function readCache(id) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + id);
    if (!raw) return null;
    const { time, data } = JSON.parse(raw);
    if (!data?.elements?.length) return null; // 以前の不具合で保存された空データは使わない
    return { data, time, expired: Date.now() - time > CACHE_TTL_MS };
  } catch {
    return null;
  }
}

function writeCache(id, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + id, JSON.stringify({ time: Date.now(), data }));
  } catch {
    // 容量超過などは無視 (次回また取得するだけ)
  }
}

class FetchError extends Error {
  constructor(reason, detail) {
    super(detail);
    this.reason = reason; // 'offline' | 'busy' | 'timeout' | 'other'
  }
}

const FETCH_TIMEOUT_MS = 90 * 1000;

// Overpass API のサーバーを順番に試す。onProgress には何台目を試しているかを渡す
async function fetchOverpass(query, onProgress) {
  if (navigator.onLine === false) throw new FetchError('offline', 'navigator.onLine = false');
  const errors = [];
  for (const [i, endpoint] of OVERPASS_ENDPOINTS.entries()) {
    onProgress?.(i + 1, OVERPASS_ENDPOINTS.length);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal,
      });
      if (res.status === 429 || res.status === 503 || res.status === 504) {
        throw new FetchError(res.status === 504 ? 'timeout' : 'busy', `${endpoint}: HTTP ${res.status}`);
      }
      if (!res.ok) throw new FetchError('other', `${endpoint}: HTTP ${res.status}`);
      const json = await res.json();
      // サーバー側でタイムアウトすると HTTP 200 のまま remark にエラーが入り、データが空で返ってくる
      if (json.remark && /error|timed out|out of memory/i.test(json.remark)) {
        throw new FetchError('timeout', `${endpoint}: ${json.remark}`);
      }
      return json;
    } catch (e) {
      errors.push(
        e instanceof FetchError ? e : new FetchError(e.name === 'AbortError' ? 'timeout' : 'other', `${endpoint}: ${e.message}`),
      );
    } finally {
      clearTimeout(timer);
    }
  }
  if (navigator.onLine === false) throw new FetchError('offline', 'offline');
  // 全サーバーで失敗。混雑・タイムアウトがあればそれを理由として返す
  const reason = errors.find((e) => e.reason === 'busy' || e.reason === 'timeout')?.reason || 'other';
  throw new FetchError(reason, errors.map((e) => e.message).join(' / '));
}

const FETCH_ERROR_MESSAGES = {
  offline: 'インターネットに接続されていません。接続を確認してから再試行してください。',
  busy: 'コースデータのサーバー(OpenStreetMap / Overpass API)が混み合っています。1〜2分おいてから再試行してください。',
  timeout: 'コースデータの取得に時間がかかりすぎて中断されました。サーバーが混んでいる可能性があります。少しおいてから再試行してください。',
  other: 'コースデータを取得できませんでした。少しおいてから再試行してください。',
};

function osmName(tags) {
  return tags['name:ja'] || tags.name || tags['piste:name'] || tags['name:en'] || tags.ref || '';
}

function nameEn(tags, name) {
  const en = tags['name:en'] || '';
  return en && en !== name ? en : '';
}

// guide: コースやリフトの説明に添える文 [{ match: 名前, text }] (src/resorts.js)
function toFeatures(osm, guide = []) {
  const features = [];
  for (const el of osm.elements || []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
    const tags = el.tags || {};
    if (tags.landuse === 'winter_sports') continue; // スキー場の範囲は buildAreas で扱う
    const coords = el.geometry.map((g) => [g.lon, g.lat]);
    const name = osmName(tags);
    const description = [tags.description, guide.find((g) => g.match.test(name))?.text].filter(Boolean).join(' ');

    if (tags.aerialway) {
      features.push({
        type: 'Feature',
        id: el.id,
        geometry: { type: 'LineString', coordinates: coords },
        properties: {
          kind: 'lift',
          name,
          nameEn: nameEn(tags, name),
          liftType: tags.aerialway,
          occupancy: tags['aerialway:occupancy'] || '',
          duration: tags['aerialway:duration'] || '',
          capacity: tags['aerialway:capacity'] || '',
          description,
        },
      });
      continue;
    }

    const diff = DIFFICULTY[tags['piste:difficulty']] || UNKNOWN_DIFFICULTY;
    const closed = coords.length > 3 && coords[0][0] === coords.at(-1)[0] && coords[0][1] === coords.at(-1)[1];
    const isArea = tags.area === 'yes' || (closed && tags.area !== 'no');
    features.push({
      type: 'Feature',
      id: el.id,
      geometry: isArea ? { type: 'Polygon', coordinates: [coords] } : { type: 'LineString', coordinates: coords },
      properties: {
        kind: isArea ? 'run-area' : 'run',
        name,
        nameEn: nameEn(tags, name),
        slope: tags['app:slope'] || '',
        difficulty: tags['piste:difficulty'] || '',
        color: diff.color,
        grooming: tags['piste:grooming'] || '',
        lit: tags.lit || '', // withNight の印
        litHours: el.night?.hours || '',
        ...(el.night?.clip && { litClip: el.night.clip }),
        ...(el.night?.light && { light: el.night.light }),
        description,
        winding: !!el.bed,
      },
    });
    // 小刻みに曲がる線は、太い雪の帯が乱れるので、帯だけならした線に沿わせる
    if (el.bed) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: el.bed }, properties: { kind: 'run-bed' } });
  }
  return features;
}

// 同じ名前のコースが複数の way に分かれていることが多いので、端点が繋がるものを連結する
function chainSegments(segments) {
  const EPS = 8; // m
  const remaining = segments.map((s) => s.slice());
  remaining.sort((a, b) => lineLength(b) - lineLength(a));
  const chains = [];
  while (remaining.length) {
    let chain = remaining.shift();
    let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < remaining.length; i++) {
        const s = remaining[i];
        const head = chain[0];
        const tail = chain.at(-1);
        let joined = null;
        if (distance(tail, s[0]) < EPS) joined = chain.concat(s.slice(1));
        else if (distance(tail, s.at(-1)) < EPS) joined = chain.concat(s.slice(0, -1).reverse());
        else if (distance(head, s.at(-1)) < EPS) joined = s.concat(chain.slice(1));
        else if (distance(head, s[0]) < EPS) joined = s.slice().reverse().concat(chain.slice(1));
        if (joined) {
          chain = joined;
          remaining.splice(i, 1);
          grew = true;
          break;
        }
      }
    }
    chains.push(chain);
  }
  return chains;
}

// ---------------------------------------------------------------------------
// スキー場 (エリア内の個々のスキー場) の判定
// ---------------------------------------------------------------------------

function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
}

// OSM の landuse=winter_sports (way / multipolygon relation) を名前付きの範囲にする
function parseSkiAreaPolygons(osm) {
  const polys = [];
  for (const el of osm.elements || []) {
    const tags = el.tags || {};
    if (tags.landuse !== 'winter_sports') continue;
    let rings = [];
    if (el.type === 'way' && el.geometry) {
      rings = [el.geometry.map((g) => [g.lon, g.lat])];
    } else if (el.type === 'relation' && el.members) {
      const outers = el.members
        .filter((m) => m.type === 'way' && m.geometry && (m.role === 'outer' || m.role === ''))
        .map((m) => m.geometry.map((g) => [g.lon, g.lat]));
      rings = chainSegments(outers);
    }
    rings = rings.filter((r) => r.length >= 4);
    if (!rings.length) continue;
    polys.push({ name: tags['name:ja'] || tags.name || '', nameEn: tags['name:en'] || tags.name || '', rings });
  }
  return polys;
}

// エリア定義 (resorts.js の areas) と OSM の範囲を突き合わせて、スキー場の一覧を作る
function buildAreas(osm, resort, features) {
  const polys = parseSkiAreaPolygons(osm);
  const areas = (resort.areas || []).map((a) => ({
    name: a.name,
    match: a.match,
    liftMatch: a.lifts,
    fallbackCenter: a.center,
    rings: [],
  }));
  for (const poly of polys) {
    if (!poly.name && !poly.nameEn) continue;
    // 「白馬村 / Hakuba Valley」のように複数のスキー場をまとめて囲む範囲は使わない
    const others = polys.filter((p) => p !== poly);
    const contained = others.filter((p) => poly.rings.some((ring) => pointInRing(p.rings[0][0], ring)));
    if (contained.length >= 2) continue;
    const label = poly.name + ' ' + poly.nameEn;
    let area = areas.find((a) => a.match && a.match.test(label));
    if (area) area.curated = true;
    if (!area) {
      // 定義に無い名前付きのスキー場は自動で追加 (同名はまとめる)
      area = areas.find((a) => a.name === poly.name) || { name: poly.name || poly.nameEn, rings: [] };
      if (!areas.includes(area)) areas.push(area);
    }
    area.rings.push(...poly.rings);
  }
  // リフト名で振り分けたリフト (範囲がまとまっているスキー場の判定に使う)
  const anchors = [];
  for (const f of features) {
    if (f.properties.kind !== 'lift') continue;
    const label = `${f.properties.name} ${f.properties.nameEn || ''}`;
    const area = areas.find((a) => a.liftMatch && a.liftMatch.test(label));
    if (area) anchors.push({ area, coords: f.geometry.coordinates });
  }
  areas.anchors = anchors;
  return areas;
}

// 線の中点が含まれるスキー場の範囲 (複数なら一番小さい範囲)、無ければ最寄りのスキー場を返す
function assignArea(coords, areas) {
  const mid = coords[Math.floor(coords.length / 2)];
  let best = null;
  let bestArea = Infinity;
  for (const area of areas) {
    for (const ring of area.rings) {
      if (pointInRing(mid, ring)) {
        const a = ringArea(ring);
        if (a < bestArea) {
          bestArea = a;
          best = area;
        }
      }
    }
  }
  // スキー場ごとの範囲が無い場合は、名前で振り分けたリフトのうち一番近いものに合わせる
  if (!best?.curated && areas.anchors.length) {
    let nearestAnchor = null;
    let anchorDist = 2000;
    for (const a of areas.anchors) {
      for (const c of a.coords) {
        const d = distance(mid, c);
        if (d < anchorDist) {
          anchorDist = d;
          nearestAnchor = a.area;
        }
      }
    }
    if (nearestAnchor) return nearestAnchor;
  }
  if (best) return best;
  let nearest = null;
  let nearestDist = 3000; // 3km 以上離れていれば「その他」
  for (const area of areas) {
    const points = area.rings.length ? area.rings.flat() : area.fallbackCenter ? [area.fallbackCenter] : [];
    for (let i = 0; i < points.length; i += Math.max(1, Math.floor(points.length / 200))) {
      const d = distance(mid, points[i]);
      if (d < nearestDist) {
        nearestDist = d;
        nearest = area;
      }
    }
  }
  return nearest;
}

function buildRunList(features) {
  const groups = new Map();
  for (const f of features) {
    if (f.properties.kind !== 'run') continue;
    // ゲレンデ (面) の中の何本もの線は、つなぐと登り返してしまうので別々に扱う
    const key = f.properties.name + '|' + f.properties.difficulty + '|' + f.properties.area + (f.properties.slope ? '|' + f.id : '');
    if (!groups.has(key)) groups.set(key, { ...f.properties, segments: [] });
    groups.get(key).segments.push(f.geometry.coordinates);
  }
  const runs = [];
  for (const g of groups.values()) {
    for (const coords of chainSegments(g.segments)) {
      const length = lineLength(coords);
      if ((!g.name || g.slope) && length < 250) continue; // 名前の無い短い区間や、ゲレンデの中の短い線は一覧から除外
      runs.push({
        kind: 'run',
        area: g.area,
        name: g.name || '名称なしコース',
        nameEn: g.nameEn,
        difficulty: g.difficulty,
        color: g.color,
        grooming: g.grooming,
        lit: g.lit,
        litHours: g.litHours,
        description: g.description,
        coords,
        length,
      });
    }
  }
  runs.sort((a, b) => {
    const ra = (DIFFICULTY[a.difficulty] || UNKNOWN_DIFFICULTY).rank;
    const rb = (DIFFICULTY[b.difficulty] || UNKNOWN_DIFFICULTY).rank;
    return ra - rb || b.length - a.length;
  });
  return runs;
}

function buildLiftList(features) {
  return features
    .filter((f) => f.properties.kind === 'lift')
    .map((f) => ({
      ...f.properties,
      name: f.properties.name || LIFT_TYPES[f.properties.liftType] || 'リフト',
      coords: f.geometry.coordinates,
      length: lineLength(f.geometry.coordinates),
    }))
    .sort((a, b) => b.length - a.length);
}

// ---------------------------------------------------------------------------
// 地図
// ---------------------------------------------------------------------------

// 季節・時間帯・天気 (見た目の中身は atmosphere.js)
const scenery = { season: 'winter', time: 'noon', weather: 'clear' };

function applyLook(changes = {}) {
  Object.assign(scenery, changes);
  const look = atmosphere.describe({ ...scenery, floodlit: !!current?.resort.night });
  const paint = (layer, props) => Object.entries(props).forEach(([name, value]) => map.setPaintProperty(layer, name, value));
  if (ground.setWinter(look.winter)) {
    showGround();
    if (current) buildings3d.load(current.resort, true); // 木や建物も、新しい地面に置き直す
  }
  paint('background', { 'background-color': look.ground });
  $('map').style.background = look.sky['fog-color']; // 遠くの地形がまだ読めていない所に透けて見える色
  paint('photo', look.photo);
  for (const id of ['snow-cover', 'snow-shade']) map.setLayoutProperty(id, 'visibility', look.winter ? 'visible' : 'none');
  snowcover.setColors(look.piste, look.ground);
  showSnow();
  paint('runs-casing', { 'line-color': look.casing });
  paint('snow-shade', look.snowShade);
  map.setLayoutProperty('sun-shade', 'visibility', look.sunShade ? 'visible' : 'none');
  if (look.sunShade) paint('sun-shade', look.sunShade);
  map.setSky(look.sky);
  night3d.applyLook(look);
  for (const key of ['season', 'time', 'weather']) {
    document.querySelectorAll(`[data-${key}]`).forEach((b) => {
      b.classList.toggle('active', b.dataset[key] === scenery[key]);
      b.setAttribute('aria-pressed', String(b.dataset[key] === scenery[key]));
    });
  }
  document.querySelector('[data-weather=storm]').textContent = look.winter ? '🌨 吹雪' : '🌫 霧';
  $('people').hidden = $('hud-people').hidden = !look.winter; // 人が滑るのは冬だけ
  snowfall.setSeason(scenery.season, scenery.weather === 'storm');
  if (typeof buildings3d !== 'undefined') buildings3d.setLook(look);
}

// 雪の白さを、今のコース・木・色で塗り直す
let shownSnow = snowcover.url; // 地図を作ったときに渡したもの
function showSnow() {
  if (shownSnow === snowcover.url) return;
  shownSnow = snowcover.url;
  map.getSource('snow-cover').setTiles([snowcover.url]);
}

// 地形と陰影を、今のエリアと季節の形で読み直す
let shownGround = ground.url; // 地図を作ったときに渡したもの
let groundTimer = 0;
function showGround() {
  if (shownGround === ground.url) return;
  shownGround = ground.url;
  const reload = () => {
    for (const id of ['dem', 'hillshade-dem']) map.getSource(id).setTiles([ground.url]);
  };
  reload();
  // MapLibre は、タイルを仕上げている最中に読み直すと、新しいほうを捨てることがある。仕上がったころに、もう一度読み直す
  clearTimeout(groundTimer);
  groundTimer = setTimeout(reload, 2000);
}

// 最初に開くエリア。URL に無ければ (ホーム画面から開いたときなど) 前回見ていたエリア。どちらも無ければ undefined
const LAST_RESORT = 'ski:last-resort';
function firstResort() {
  let last = null;
  try {
    last = localStorage.getItem(LAST_RESORT);
  } catch {}
  const asked = new URLSearchParams(location.search).get('resort');
  // iPhone のアプリ (ホーム画面のアイコン) は、追加したときの URL で毎回開くことがあるので、前回のエリアを優先する
  const id = (navigator.standalone && last) || asked || last;
  return RESORTS.find((r) => r.id === id);
}

const initialResort = firstResort() || RESORTS[0];
const MAX_PITCH = 85;
ground.enter(initialResort);
const map = new maplibregl.Map({
  pixelRatio: Math.min(window.devicePixelRatio || 1, 2), // speed.js が、重いときはさらに下げる
  attributionControl: false, // 下で追加 (スマホでは小さく畳んだ表示にする)
  container: 'map',
  center: initialResort.center,
  zoom: 11,
  pitch: 0,
  maxPitch: MAX_PITCH,
  hash: false,
  localIdeographFontFamily: '"Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif',
  style: {
    version: 8,
    glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sky: atmosphere.describe(scenery).sky,
    // 色は一度で切り替える。徐々に変えると、途中の色のまま地形に焼き付いて残ることがある
    transition: { duration: 0, delay: 0 },
    sources: {
      photo: {
        type: 'raster',
        tiles: ['gsiphoto://{z}/{x}/{y}'],
        tileSize: 256,
        maxzoom: 18,
        attribution: GSI_ATTRIBUTION,
      },
      dem: {
        type: 'raster-dem',
        tiles: [ground.url],
        tileSize: 256,
        maxzoom: 14,
        encoding: 'mapbox',
        attribution: GSI_ATTRIBUTION,
      },
      // 陰影用。terrain と同じソースを共有すると解像度が落ちるので別ソースにする
      'hillshade-dem': {
        type: 'raster-dem',
        tiles: [ground.url],
        tileSize: 256,
        maxzoom: 14,
        encoding: 'mapbox',
      },
      'snow-cover': { type: 'raster', tiles: [snowcover.url], tileSize: 256, minzoom: 10, maxzoom: snowcover.MAX_ZOOM },
      ski: {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        attribution: `${OSM_ATTRIBUTION} | ${TREE_ATTRIBUTION}`,
      },
      highlight: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      ...night3d.sources, // 夜の明かり
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f7fa' } },
      { id: 'photo', type: 'raster', source: 'photo', paint: atmosphere.describe(scenery).photo },
      { id: 'snow-cover', type: 'raster', source: 'snow-cover', paint: { 'raster-fade-duration': 0 } },
      {
        id: 'snow-shade',
        type: 'hillshade',
        source: 'hillshade-dem',
        paint: {
          'hillshade-shadow-color': '#5a7ca6',
          'hillshade-highlight-color': '#ffffff',
          'hillshade-accent-color': '#9db8d6',
          'hillshade-exaggeration': 0.45,
          'hillshade-illumination-direction': 315,
        },
      },
      {
        id: 'run-areas',
        type: 'fill',
        source: 'ski',
        filter: ['==', ['get', 'kind'], 'run-area'],
        paint: {
          'fill-color': ['get', 'color'],
          // 上級の黒は、濃いと雪が灰色に見える。圧雪しない面は林の中のツリーランなので、塗らない (押して選ぶことはできる)。
          // 滑っているときのように近くでは、雪の色だけを見せる
          'fill-opacity': ['interpolate', ['linear'], ['zoom'],
            15, ['case', ['==', ['get', 'grooming'], 'backcountry'], 0, ['==', ['get', 'color'], DIFFICULTY.advanced.color], 0.05, 0.18],
            16.5, 0],
        },
      },
      // 朝日・夕日のときの、斜面の日なたと日かげ
      {
        id: 'sun-shade',
        type: 'hillshade',
        source: 'hillshade-dem',
        layout: { visibility: 'none' },
        paint: { 'hillshade-illumination-anchor': 'map', 'hillshade-exaggeration': 0.5 },
      },
      ...night3d.layers,
      {
        id: 'runs-casing',
        type: 'line',
        source: 'ski',
        filter: ['==', ['get', 'kind'], 'run'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2, 16, 7], 'line-opacity': 0.8 },
      },
      {
        id: 'runs',
        type: 'line',
        source: 'ski',
        filter: ['==', ['get', 'kind'], 'run'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1, 16, 4] },
      },
      {
        id: 'lifts',
        type: 'line',
        source: 'ski',
        filter: ['==', ['get', 'kind'], 'lift'],
        paint: { 'line-color': '#222222', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 16, 3.5] },
      },
      {
        id: 'lifts-dash',
        type: 'line',
        source: 'ski',
        filter: ['==', ['get', 'kind'], 'lift'],
        paint: {
          'line-color': '#ffd400',
          'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 16, 2],
          'line-dasharray': [2, 2],
        },
      },
      {
        id: 'highlight',
        type: 'line',
        source: 'highlight',
        filter: ['!has', 'connection'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#00e5ff', 'line-width': 6, 'line-opacity': 0.75, 'line-blur': 1 },
      },
      {
        id: 'connections',
        type: 'line',
        source: 'highlight',
        filter: ['has', 'connection'],
        paint: { 'line-color': '#005872', 'line-width': 4, 'line-opacity': 1, 'line-dasharray': [1, 1] },
      },
      // クリック判定用の透明な太線
      {
        id: 'runs-hit',
        type: 'line',
        source: 'ski',
        filter: ['==', ['get', 'kind'], 'run'],
        paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 },
      },
      {
        id: 'lifts-hit',
        type: 'line',
        source: 'ski',
        filter: ['==', ['get', 'kind'], 'lift'],
        paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 },
      },
      {
        id: 'lift-labels',
        type: 'symbol',
        source: 'ski',
        filter: ['all', ['==', ['get', 'kind'], 'lift'], ['!=', ['get', 'name'], '']],
        minzoom: 13,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 400,
          'text-field': ['get', 'name'],
          'text-font': ['Open Sans Semibold'],
          'text-size': 12,
        },
        paint: { 'text-color': '#222', 'text-halo-color': '#ffd400', 'text-halo-width': 1.5 },
      },
      {
        id: 'run-labels',
        type: 'symbol',
        source: 'ski',
        // パークの名前はアイテムの印で出す (buildings.js)
        filter: ['all', ['==', ['get', 'kind'], 'run'], ['!=', ['get', 'name'], ''], ['!=', ['get', 'difficulty'], 'park']],
        minzoom: 13.5,
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 400,
          'text-field': ['get', 'name'],
          'text-font': ['Open Sans Semibold'],
          'text-size': 12,
        },
        paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#fff', 'text-halo-width': 1.5 },
      },
    ],
  },
});

map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(
  {
    onAdd() {
      const group = document.createElement('div');
      group.className = 'maplibregl-ctrl maplibregl-ctrl-group';
      group.innerHTML =
        '<button id="hide-ui-map" type="button" title="表示を消して景色だけ見る (H)" aria-label="表示を消して景色だけ見る">' +
        '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="#333" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/><path d="M4 20 20 4"/></svg></button>';
      return group;
    },
    onRemove() {},
  },
  'top-right',
);
// 縮尺の目盛り。地図が動くたびに画面全体の奥行きを描き直して読み戻すので、滑走中・乗車中は外し、スマホでは付けない
const scaleControl = isCompactScreen() ? null : new maplibregl.ScaleControl();
function showScale(on) {
  if (!scaleControl || map.hasControl(scaleControl) === on) return;
  if (on) map.addControl(scaleControl, 'bottom-right');
  else map.removeControl(scaleControl);
}
showScale(true);
map.addControl(
  new maplibregl.AttributionControl({
    compact: window.matchMedia('(max-width: 600px), (max-height: 500px)').matches,
  }),
  isCompactScreen() ? 'top-right' : 'bottom-right',
);
// MapLibre の小さい表示は最初だけ開いた状態になるので、読み込み後に畳む (ⓘ で開ける)
const foldAttribution = () =>
  document.querySelectorAll('.maplibregl-ctrl-attrib.maplibregl-compact-show').forEach((el) => el.classList.remove('maplibregl-compact-show'));
map.once('load', foldAttribution);
map.once('idle', foldAttribution);

// MapLibre は移動アニメーション (flyTo / fitBounds など) の間「画面中心の地面の高さ」の更新を止めていて、
// アニメーションが途中で止められる (ドラッグ・jumpTo など) と止めたままになる。すると中心の高さが古いまま
// (読み込み直後は 0m) になり、大きくズームするとカメラが地面の下に入って空しか見えなくなる。
// 移動が終わったときに止めたままなら解除する (MapLibre 内部の値を直接戻す)
map.on('moveend', () => {
  if (!map._elevationFreeze || map.isEasing()) return;
  map._elevationFreeze = false;
  map.triggerRepaint();
});

map.getCanvas().addEventListener('webglcontextlost', () =>
  startup.unavailable('3D表示が中断されました。ほかのタブを閉じてから再試行してください。'));

// スタイルの準備ができたら一覧を作る。背景地図のタイル完了は待たない。
map.once('style.load', async () => {
  if (!(await startup.ready)) return;
  map.setTerrain({ source: 'dem', exaggeration: Number(exagInput.value) });
  applyLook();
  if (!loadToken) selectResort(initialResort);
});

// ---------------------------------------------------------------------------
// 降雪エフェクト (地図の上に重ねたキャンバスに雪を描く)
// ---------------------------------------------------------------------------

const snowfall = (() => {
  const canvas = document.getElementById('snow');
  const ctx = canvas.getContext('2d');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let enabled = !reduceMotion;
  let season = 'winter';
  let storm = false; // 吹雪: 数を増やし、横なぐりに降らせる
  let flakes = [];
  let frame = 0;
  let last = 0;

  function resize() {
    const dpr = 1; // 雪の粒はぼやけていてよいので、細かく描かない
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round((canvas.clientWidth * canvas.clientHeight) / (storm ? 2600 : 9000));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * canvas.clientWidth,
      y: Math.random() * canvas.clientHeight,
      r: 0.8 + Math.random() * 2.2,
      v: 25 + Math.random() * 45,
      phase: Math.random() * Math.PI * 2,
    }));
  }

  function draw(time) {
    const dt = Math.min(0.1, (time - last) / 1000 || 0);
    last = time;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    ctx.clearRect(0, 0, w, h);
    // 夜の雪は、照明の近くでだけ白く光る
    const light = scenery.time === 'night' ? 0.16 + 0.7 * night3d.here : 0.85;
    ctx.fillStyle = ctx.strokeStyle = `rgba(255,255,255,${light})`;
    ctx.lineCap = 'round';
    if (storm) {
      const gust = 260 + 120 * Math.sin(time / 1700) + 60 * Math.sin(time / 610); // 風の強弱
      for (const f of flakes) {
        const [vx, vy] = [-gust * (0.5 + f.r / 3), f.v * 2.4 * (0.6 + f.r / 3)];
        f.x += vx * dt;
        f.y += vy * dt;
        if (f.y > h + 5) f.y = -5;
        if (f.x < -20) {
          f.x = w + 20;
          f.y = Math.random() * h;
        }
        ctx.lineWidth = f.r;
        ctx.beginPath();
        ctx.moveTo(f.x, f.y);
        ctx.lineTo(f.x - vx * 0.022, f.y - vy * 0.022);
        ctx.stroke();
      }
      frame = requestAnimationFrame(draw);
      return;
    }
    ctx.beginPath();
    for (const f of flakes) {
      f.y += f.v * dt * (f.r / 2);
      f.x += Math.sin(time / 1000 + f.phase) * 12 * dt;
      if (f.y > h + 5) {
        f.y = -5;
        f.x = Math.random() * w;
      }
      ctx.moveTo(f.x + f.r, f.y);
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    }
    ctx.fill();
    frame = requestAnimationFrame(draw);
  }

  function update() {
    const on = season === 'winter' && (enabled || (storm && !reduceMotion));
    canvas.hidden = !on;
    cancelAnimationFrame(frame);
    if (on) {
      resize();
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }

  window.addEventListener('resize', () => !canvas.hidden && resize());
  document.getElementById('snow-toggle').checked = enabled;
  return {
    setEnabled(v) {
      enabled = v;
      update();
    },
    setSeason(v, stormy) {
      season = v;
      storm = stormy;
      document.getElementById('snow-toggle').disabled = v !== 'winter' || storm; // 吹雪のときは必ず降る
      update();
    },
  };
})();

// ---------------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const speedInput = $('speed');
const exagInput = $('exag');
const stopBtn = $('stop');

let current = null; // { resort, features, runs, lifts, bounds }
let loadToken = 0;

// スマホ縦向き・横向き (画面が狭い/低い) かどうか
function isCompactScreen() {
  return window.matchMedia('(max-width: 600px), (max-height: 500px)').matches;
}

function setStatus(text) {
  statusEl.classList.remove('error');
  statusEl.textContent = text;
}

// 取得失敗のメッセージと「再試行」ボタンを表示する
function showFetchError(message, retry) {
  statusEl.classList.add('error');
  statusEl.textContent = message;
  const btn = document.createElement('button');
  btn.textContent = '↻ 再試行';
  btn.addEventListener('click', retry);
  statusEl.appendChild(document.createElement('br'));
  statusEl.appendChild(btn);
  startup.show('');
  setPanel(true);
  statusEl.scrollIntoView({ block: 'nearest' });
  $('lifts').innerHTML = '<li class="empty">データを取得できませんでした</li>';
  $('runs').innerHTML = '<li class="empty">データを取得できませんでした</li>';
}

function refreshStatus() {
  if (!current) return;
  const a = current.area;
  if (tour?.kind === 'orbit') setStatus('空撮中: ' + (a || current.resort).name);
  else if (tour && selected) {
    const state = tour.paused ? '一時停止中' : tour.kind !== 'path' ? '準備中' : tour.isLift ? '乗車中' : '滑走中';
    setStatus(state + ': ' + (selected.displayName || selected.name));
  } else setStatus(a ? `${a.name}: コース ${a.runCount} 本 / リフト ${a.liftCount} 本` : current.summary);
}

function setPanel(open) {
  $('panel').classList.toggle('collapsed', !open);
  $('toggle-panel').setAttribute('aria-expanded', String(open));
  $('toggle-panel').querySelector('.switch-label').textContent = open ? '閉じる' : '一覧を開く';
  scheduleLabels();
}
$('toggle-panel').addEventListener('click', () => {
  const open = $('panel').classList.contains('collapsed');
  if (open && isCompactScreen() && tour) stopTour(true);
  setPanel(open);
  if (current && !selected && !tour && !compare.active) fitArea();
});

// 速度はパネルのスライダーと、フライト中の画面下の －/＋ ボタンのどちらからでも変えられる
function updateSpeedLabel() {
  const value = Number(speedInput.value);
  $('speed-label').textContent = $('hud-speed').textContent = '×' + value;
  $('hud-slower').disabled = value <= Number(speedInput.min);
  $('hud-faster').disabled = value >= Number(speedInput.max);
}
function changeSpeed(steps) {
  if (steps > 0) speedInput.stepUp(steps);
  else speedInput.stepDown(-steps);
  updateSpeedLabel();
}
speedInput.addEventListener('input', updateSpeedLabel);
updateSpeedLabel();
exagInput.addEventListener('input', () => {
  $('exag-label').textContent = '×' + exagInput.value;
  map.setTerrain({ source: 'dem', exaggeration: Number(exagInput.value) });
  buildings3d.refresh();
});

for (const key of ['season', 'time', 'weather']) {
  document.querySelectorAll(`[data-${key}]`).forEach((b) => b.addEventListener('click', () => applyLook({ [key]: b.dataset[key] })));
}
$('snow-toggle').addEventListener('change', (e) => snowfall.setEnabled(e.target.checked));
$('trees-toggle').addEventListener('change', (e) => {
  trees3d.enabled = e.target.checked;
  map.triggerRepaint();
});
// 冬のゲレンデを滑るほかの人。パネルと、滑走中・乗車中の画面下のどちらからでも選べる。選んだほうを次回も使う
const PEOPLE = 'ski:people';
let people = true; // buildings.js が描くときに見る
function setPeople(on) {
  people = on;
  document.querySelectorAll('[data-people]').forEach((b) => {
    const active = (b.dataset.people === 'on') === on;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  const hud = $('hud-people');
  hud.classList.toggle('off', !on);
  hud.lastChild.textContent = on ? ' 人あり' : ' 人なし';
  hud.setAttribute('aria-label', on ? 'ほかの人を消す' : 'ほかの人を出す');
  map.triggerRepaint();
}
function choosePeople(on) {
  setPeople(on);
  try {
    localStorage.setItem(PEOPLE, on ? 'on' : 'off');
  } catch {}
}
document.querySelectorAll('[data-people]').forEach((b) => b.addEventListener('click', () => choosePeople(b.dataset.people === 'on')));
$('hud-people').addEventListener('click', () => choosePeople(!people));
try {
  setPeople(localStorage.getItem(PEOPLE) !== 'off');
} catch {
  setPeople(true);
}

// エリアの一覧は地方ごとにまとめ、北から並べる。長いので、エリアを選んだら畳む
$('resort-picker').open = !firstResort();
const listed = RESORTS.filter((r) => !r.draft).sort((a, b) => b.center[1] - a.center[1]);
for (const region of new Set(listed.map((r) => r.region))) {
  const group = document.createElement('div');
  group.className = 'resort-group';
  const title = document.createElement('h3');
  title.textContent = region;
  group.appendChild(title);
  for (const resort of listed.filter((r) => r.region === region)) {
    const btn = document.createElement('button');
    btn.className = 'resort-btn';
    btn.dataset.id = resort.id;
    btn.innerHTML = `${resort.name}<small>${resort.sub}</small>`;
    btn.addEventListener('click', () => {
      $('resort-picker').open = false;
      selectResort(resort);
    });
    group.appendChild(btn);
  }
  $('resorts').appendChild(group);
}

function formatLength(m) {
  return m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
}

function renderList(el, items, describe, onClick, emptyText, groupByArea = false) {
  el.innerHTML = '';
  if (!items.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = emptyText;
    el.appendChild(li);
    return;
  }
  let lastArea = null;
  for (const item of items) {
    if (groupByArea && item.area !== lastArea) {
      lastArea = item.area;
      const header = document.createElement('li');
      header.className = 'group';
      header.textContent = item.area;
      el.appendChild(header);
    }
    const li = document.createElement('li');
    const { color, label, meta } = describe(item);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'item-choice';
    button.innerHTML = `<span class="swatch" style="background:${color}"></span><span class="item-name"></span><span class="meta"></span>`;
    button.children[1].textContent = label;
    button.children[2].textContent = meta;
    if (item.isRoute) {
      const warning = document.createElement('strong');
      warning.className = 'route-level';
      warning.textContent = item.warning;
      button.children[1].appendChild(warning);
    }
    if (item.duplicate) {
      const sub = document.createElement('small');
      sub.textContent = item.band || '';
      button.children[1].appendChild(sub);
      item.bandLabels = (item.bandLabels || []).filter((el) => el.isConnected);
      item.bandLabels.push(sub);
    }
    li.appendChild(button);
    li.addEventListener('click', (event) => onClick(item, button, event.detail === 0));
    el.appendChild(li);
  }
}

async function selectResort(resort) {
  stopTour();
  const token = ++loadToken;
  const routeHeights = buildings3d.loadRouteHeights(resort.id);
  current = null;
  returnTarget = null;
  $('demo').disabled = true;
  clearFilters();
  startup.show(resort.name + 'のコースとリフトを読み込み中…');
  document.querySelectorAll('.resort-btn').forEach((b) => b.classList.toggle('active', b.dataset.id === resort.id));
  $('resort-current').textContent = resort.name;
  history.replaceState(null, '', '?resort=' + resort.id);
  try {
    localStorage.setItem(LAST_RESORT, resort.id);
  } catch {} // 保存できない設定でも動くようにする
  setHighlight(null);
  hideInfo();

  if (token > 1) map.flyTo({ center: resort.center, zoom: 12.5, pitch: 45, bearing: 0, duration: 1000 });
  map.getSource('ski').setData({ type: 'FeatureCollection', features: [] });
  $('lifts').innerHTML = '';
  $('runs').innerHTML = '';
  $('routes').innerHTML = '';
  $('areas').innerHTML = '';
  for (const m of areaMarkers) m.remove();
  areaMarkers = [];
  ground.enter(resort);
  showGround();
  snowcover.setCourses([]);
  snowcover.setWoods(null);
  showSnow();
  buildings3d.load(resort); // 建物の立体表示 (buildings.js、対応エリアのみ)

  const cached = readCache(resort.id);
  let osm = null;
  let notice = '';
  // 1. リポジトリに保存済みのデータ → 2. ブラウザのキャッシュ → 3. Overpass API から直接取得
  setStatus('コース・リフトのデータを読み込み中…');
  const bundled = await fetchBundledData(resort.id);
  if (token !== loadToken) return;
  if (bundled) osm = bundled;
  else if (cached && !cached.expired) osm = cached.data;
  if (!osm) {
    try {
      osm = await fetchOverpass(buildQuery(resort.bbox), (n, total) => {
        if (token === loadToken) setStatus(`OpenStreetMap からコース・リフトを取得中…(サーバー ${n}/${total})`);
      });
      writeCache(resort.id, osm);
    } catch (e) {
      if (token !== loadToken) return;
      console.error(e);
      if (cached) {
        // 古いデータでも無いよりは良いので表示する
        osm = cached.data;
        const date = new Date(cached.time).toLocaleDateString('ja-JP');
        notice = `※最新データを取得できなかったため、${date} に保存したデータを表示しています。`;
      } else {
        showFetchError(FETCH_ERROR_MESSAGES[e.reason] || FETCH_ERROR_MESSAGES.other, () => selectResort(resort));
        return;
      }
    }
  }
  if (token !== loadToken) return;
  if (!bundled) osm = withCorrections(resort.id, osm); // 保存済みデータは読み込み時に済んでいる

  const features = toFeatures(osm, resort.guide);
  ground.setCourses(resort.id, features);
  const areaList = buildAreas(osm, resort, features);
  for (const f of features) {
    const coords = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates;
    const fixed = resort.areas?.find((a) => a.ways?.includes(f.id));
    f.properties.area = (fixed || assignArea(coords, areaList))?.name || 'その他';
  }
  const runs = withFinishes(resort.id, buildRunList(features), features);
  const courses = runs.filter((r) => r.difficulty !== 'park'); // パークの線は、本数に数えない
  const lifts = buildLiftList(features);
  const lineFeatures = features.filter((f) => f.geometry.type === 'LineString');
  const bounds = lineFeatures.length
    ? boundsOf(lineFeatures.map((f) => f.geometry.coordinates))
    : new maplibregl.LngLatBounds([resort.bbox[1], resort.bbox[0]], [resort.bbox[3], resort.bbox[2]]);

  // コース・リフトのあるスキー場だけを、北から順に並べる
  const areas = [];
  for (const a of [...areaList, { name: 'その他', rings: [] }]) {
    const own = lineFeatures.filter((f) => f.properties.area === a.name);
    if (!own.length) continue;
    const areaBounds = boundsOf(own.map((f) => f.geometry.coordinates));
    areas.push({
      name: a.name,
      bounds: areaBounds,
      labelAt: labelPosition(a, own, areaBounds),
      runCount: courses.filter((r) => r.area === a.name).length,
      liftCount: lifts.filter((l) => l.area === a.name).length,
    });
  }
  areas.sort((a, b) => (a.name === 'その他') - (b.name === 'その他') || b.labelAt[1] - a.labelAt[1]);
  // routes: null は計算中。標高を読んでから loadRoutes で入れる
  current = { resort, features, runs, lifts, bounds, areas, area: null, network: null, routes: null, routeHeights };
  if (scenery.time === 'night') applyLook(); // 夜の暗さは、ナイターのあるスキー場かどうかで変わる

  map.getSource('ski').setData({ type: 'FeatureCollection', features });
  snowcover.setCourses(features);
  showSnow();
  nameSections(runs, lifts);
  fitArea();

  renderAreaLabels();
  renderAreaChips();
  renderItemLists();
  startup.show('');
  loadRoutes(token);
  current.summary = `${resort.name}: スキー場 ${areas.filter((a) => a.name !== 'その他').length} か所 / コース ${courses.length} 本 / リフト ${lifts.length} 本 (データ: OpenStreetMap)` +
      (notice ? '\n' + notice : '');
  refreshStatus();
}

// 「頂上から麓まで」: コースをつないだ道のりをスキー場ごとに用意する (routes.js)
async function loadRoutes(token) {
  const own = current;
  try {
    const samples = await own.routeHeights;
    if (token !== loadToken) return;
    const network = await buildRunNetwork(own.features, (points) => buildings3d.elevations(points, samples));
    if (token !== loadToken) return;
    own.network = network;
    for (const run of own.runs.filter((r) => r.duplicate)) {
      const heights = run.coords.map(network.elevation).filter(Number.isFinite);
      if (heights.length < 2) continue;
      run.band = `標高約${Math.round(Math.max(...heights))}〜${Math.round(Math.min(...heights))}m`;
      for (const el of run.bandLabels || []) el.textContent = run.band;
    }
    own.routes = own.areas.flatMap((a) =>
      network.routesFor(a.name).map((r) => routeItem(r, `頂上から麓まで(${r.label})`, a.name)),
    );
  } catch (e) {
    if (token !== loadToken) return;
    console.warn('頂上から麓までの道のりを用意できませんでした', e);
    own.routes = [];
  }
  renderRoutes();
  // 計算中に開いていたコースのカードにも「頂上から麓まで」のボタンを出す
  if (selected && !tour) renderInfo(selected);
}

function routeItem(route, name, area) {
  const share = difficultyShare(route.parts);
  const advanced = share.find((d) => d.label === '上級');
  const hardest = advanced || share.find((d) => d.label === '中級') || share[0];
  const onlyEasy = share.length === 1 && hardest.label === '初級';
  const extra = share.filter((d) => !['初級', '中級', '上級'].includes(d.label));
  const warning = onlyEasy ? '初級のみ' : [hardest, ...extra.filter((d) => d !== hardest)]
    .filter(Boolean).map((d) => `${d.label}区間あり・${Math.round(d.length)}m`).join(' / ') || '難易度不明';
  const style = route.style === 'easy' && !onlyEasy ? '候補内でやさしめ' : route.label;
  if (route.label) name = name.replace(route.label, style);
  return { kind: 'run', isRoute: true, area, name, difficulty: '', color: hardest?.color || UNKNOWN_DIFFICULTY.color, line: route.line,
    coords: route.coords, connections: route.connections, length: route.length, parts: route.parts, style, warning, drop: route.top - route.bottom };
}

// 同じ表示区分（例: advanced と expert）は距離を合算する。
function difficultyShare(parts) {
  const total = new Map();
  for (const p of parts) {
    const level = DIFFICULTY[p.difficulty] || UNKNOWN_DIFFICULTY;
    if (!total.has(level.label)) total.set(level.label, { ...level, length: 0 });
    total.get(level.label).length += p.to - p.from;
  }
  return [...total.values()].sort((a, b) => b.length - a.length);
}

// 指定したコースを通って頂上から麓まで滑る道のり。コース単体とほとんど変わらなければ null
function routeVia(run) {
  if (run.viaRoute !== undefined || !current?.network) return run.viaRoute || null;
  const route = current.network.routeThrough(run);
  run.viaRoute = route && route.length > run.length * 1.15 + 100 ? routeItem(route, `頂上から麓まで(${run.name}経由)`, run.area) : null;
  return run.viaRoute;
}

// ラベルはスキー場の範囲の中心 (無ければリフト・コースの範囲の中心) に置く
function labelPosition(area, own, areaBounds) {
  if (area.rings.length) {
    const biggest = area.rings.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a));
    const c = boundsOf([biggest]).getCenter();
    return [c.lng, c.lat];
  }
  const c = areaBounds.getCenter();
  return [c.lng, c.lat];
}

// ---------------------------------------------------------------------------
// スキー場名の表示と絞り込み
// ---------------------------------------------------------------------------

let areaMarkers = [];

function renderAreaLabels() {
  for (const m of areaMarkers) m.remove();
  areaMarkers = [];
  for (const area of current.areas) {
    if (area.name === 'その他') continue;
    const el = document.createElement('button');
    el.className = 'area-label';
    el.innerHTML = '<span class="area-name"></span><span class="area-meta"></span>';
    el.children[0].textContent = area.name;
    el.children[1].textContent = `コース${area.runCount}・リフト${area.liftCount}`;
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const group = marker.group;
      if (group?.length > 1) {
        const bounds = new maplibregl.LngLatBounds();
        group.forEach((a) => bounds.extend(a.labelAt));
        const padding = mapPadding();
        padding.top += 24;
        padding.bottom += 16;
        padding.left = Math.max(padding.left, Math.min(108, innerWidth * 0.28));
        padding.right = Math.min(142, innerWidth * 0.36);
        map.fitBounds(bounds, { padding, pitch: 0, bearing: 0, duration: 550, maxZoom: 16 });
      } else focusArea(area);
    });
    const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat(area.labelAt);
    if (!document.body.classList.contains('hide-area-labels')) marker.addTo(map);
    marker._area = area;
    areaMarkers.push(marker);
  }
  updateAreaLabelState();
}

function mapPadding(detail = false) {
  const panel = $('panel').getBoundingClientRect();
  const portrait = innerWidth <= 600 && !(innerHeight <= 500 && innerWidth > innerHeight);
  const expanded = !$('panel').classList.contains('collapsed');
  const pad = { top: 68, bottom: 44, left: 46, right: 68 };
  if (portrait) {
    pad.bottom = Math.min(innerHeight * 0.57, panel.height + 22);
    if (detail) pad.top = Math.min(innerHeight * 0.45, $('info').offsetHeight + 20);
  } else {
    if (expanded) pad.left += panel.right;
    if (detail) pad.right += $('info').offsetWidth;
  }
  for (const [a,b,size] of [['left','right',innerWidth],['top','bottom',innerHeight]]) {
    const factor = Math.min(1, (size * 0.83) / (pad[a] + pad[b]));
    pad[a] *= factor;
    pad[b] *= factor;
  }
  return pad;
}

function fitArea() {
  map.fitBounds((current.area || current).bounds, {
    padding: mapPadding(), pitch: current.area ? 42 : 24, bearing: 0, duration: 700, maxZoom: 15,
  });
}

let labelFrame;
function scheduleLabels() {
  if (labelFrame || !areaMarkers.length || tour?.kind === 'path') return;
  labelFrame = requestAnimationFrame(() => {
    labelFrame = null;
    if (!current || tour?.kind === 'path') return;
    // 先に全ラベルの位置を測り、表示変更による再レイアウトを抑える。
    const blocks = ['panel', 'info', 'compare'].map((id) => $(id).getBoundingClientRect());
    const placed = [];
    const overlaps = (a, b) => a.left < b.right + 6 && a.right > b.left - 6 &&
      a.top < b.bottom + 10 && a.bottom > b.top - 10;
    const rows = areaMarkers.map((m) => ({ m, el: m.getElement(), rect: m.getElement().getBoundingClientRect() }))
      .sort((a, b) => Number(b.m._area === current.area) - Number(a.m._area === current.area));
    for (const { m, el, rect } of rows) {
      const blocked = blocks.some((r) => r.width && overlaps(rect, r)) ||
        rect.top < 0 || rect.left < 0 || rect.bottom > innerHeight || rect.right > innerWidth ||
        (rect.right > innerWidth - 48 && rect.top < 193);
      const hit = placed.find((p) => overlaps(rect, p.rect));
      m.group = [m._area];
      if (hit && !blocked) hit.m.group.push(m._area);
      if (!blocked && !hit) placed.push({ m, rect });
      el.classList.toggle('covered', !!hit || blocked);
    }
    for (const { m } of placed) {
      const el = m.getElement();
      const a = m._area;
      const group = m.group.length > 1;
      const text = group ? `ほか${m.group.length - 1}か所・拡大` : `コース${a.runCount}・リフト${a.liftCount}`;
      if (el.children[1].textContent !== text) el.children[1].textContent = text;
      el.title = m.group.map((area) => area.name).join('・');
    }
  });
}
map.on('move', scheduleLabels);
map.on('resize', scheduleLabels);
new ResizeObserver(scheduleLabels).observe($('info'));
new ResizeObserver(scheduleLabels).observe($('panel'));

function updateAreaLabelState() {
  scheduleLabels();
  for (const m of areaMarkers) {
    m.getElement().classList.toggle('active', current.area === m._area);
    m.getElement().classList.toggle('dim', !!current.area && current.area !== m._area);
  }
}

// フライト中はラベルが視界を遮るので隠す。見えなくても、付いているだけで地図の奥行きを読み続けて重いので外す
function setAreaLabelsVisible(visible) {
  document.body.classList.toggle('hide-area-labels', !visible);
  for (const m of areaMarkers) {
    if (visible) m.addTo(map);
    else m.remove();
  }
  if (typeof buildings3d !== 'undefined') buildings3d.updatePois();
  if (visible) scheduleLabels();
}

function renderAreaChips() {
  const el = $('areas');
  el.innerHTML = '';
  const named = current.areas.filter((a) => a.name !== 'その他');
  $('areas-section').hidden = named.length < 2;
  const make = (label, area) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.classList.toggle('active', current.area === area);
    b.addEventListener('click', () => (area ? focusArea(area) : focusArea(null)));
    el.appendChild(b);
  };
  make('すべて', null);
  for (const a of current.areas) make(a.name, a);
}

function focusArea(area) {
  stopTour();
  hideInfo();
  current.area = area;
  renderAreaChips();
  renderItemLists();
  updateAreaLabelState();
  fitArea();
  refreshStatus();
}

function renderRoutes() {
  if (!current.routes) {
    $('routes').innerHTML = '<li class="empty">コースのつながりを調べています…</li>';
    return;
  }
  renderList(
    $('routes'),
    current.routes.filter((r) => !current.area || r.area === current.area.name),
    (r) => ({ color: r.color, label: r.style, meta: `${formatLength(r.length)}・標高差 ${Math.round(r.drop)} m` }),
    selectItem,
    'つながる道のりが見つかりませんでした',
    !current.area,
  );
}

function renderItemLists() {
  renderRoutes();
  const inArea = (item) => !current.area || item.area === current.area.name;
  const order = new Map(current.areas.map((a, i) => [a.name, i]));
  const sortByArea = (items) =>
    current.area ? items : items.slice().sort((a, b) => (order.get(a.area) ?? 99) - (order.get(b.area) ?? 99));
  renderList(
    $('lifts'),
    sortByArea(current.lifts.filter(inArea)),
    (l) => ({ color: '#ffd400', label: l.name, meta: `${LIFT_TYPES[l.liftType] || ''} ${formatLength(l.length)}` }),
    selectItem,
    'リフトのデータがありません',
    !current.area,
  );
  current.visibleRuns = sortByArea(current.runs.filter(inArea));
  $('demo').disabled = !demoRun();
  searchRuns();
  renderList($('runs'), current.visibleRuns, runRow, selectItem, 'コースのデータがありません', !current.area);
}

const levelOf = (r) => (DIFFICULTY[r.difficulty] || UNKNOWN_DIFFICULTY).label;
const normalize = (s) => s.normalize('NFKC').toLowerCase().replace(/\s/g, '')
  .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96));
function nameSections(runs, lifts) {
  const groups = new Map();
  for (const run of runs) {
    const id = run.area + '|' + run.name;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(run);
  }
  for (const group of groups.values()) group.forEach((run, i) => {
    run.displayName = run.name;
    if (run.name === '名称なしコース') {
      const mid = run.coords[Math.floor(run.coords.length / 2)];
      let nearest = null, best = Infinity;
      for (const lift of lifts.filter((l) => l.area === run.area)) {
        for (const p of lift.coords) {
          const d = distance(mid, p);
          if (d < best) { nearest = lift; best = d; }
        }
      }
      run.displayName = `${nearest?.name || run.area}周辺 ${i + 1}（仮称）`;
    } else if (group.length > 1) {
      run.duplicate = true;
      run.displayName += '・区間' + (i + 1);
    }
    run.search = normalize([run.name, run.displayName, run.nameEn, run.area].join(' '));
  });
}
function runRow(r) {
  return { color: r.color, label: r.displayName, meta: levelOf(r) + ' ' + formatLength(r.length) };
}
function searchRuns() {
  const q = normalize($('query').value);
  const level = $('level').value;
  $('results').hidden = !current || !(q || level);
  if ($('results').hidden) { $('matches').replaceChildren(); return; }
  const rows = current.visibleRuns.filter((r) => (!level || levelOf(r) === level) && r.search.includes(q));
  $('hits').textContent = (current.area || current.resort).name + '・' + rows.length + '件';
  renderList($('matches'), rows, runRow, selectItem, '該当なし。名前や難易度を変えてください。', !current.area);
}
function clearFilters() {
  $('query').value = $('level').value = '';
  searchRuns();
}
$('query').addEventListener('input', searchRuns);
$('level').addEventListener('change', searchRuns);
$('clear-filter').addEventListener('click', () => { clearFilters(); $('query').focus(); });
$('query').addEventListener('keydown', (e) => {
  if (!e.isComposing && e.key === 'Enter') $('matches').querySelector('button')?.click();
});

function demoRun() {
  return current?.visibleRuns.filter((r) => r.difficulty !== 'park')
    .sort((a, b) => (levelOf(b) === '初級') - (levelOf(a) === '初級') ||
      a.name.startsWith('名称なし') - b.name.startsWith('名称なし') || b.length - a.length)[0];
}
$('demo').addEventListener('click', () => {
  const run = demoRun();
  if (!run) return;
  if (compare.active) closeCompare();
  returnTarget = $('demo');
  startPathTour(run, 0, true);
});

// 地図上のコース・リフトにマウスを乗せると名前を表示し、クリックで詳細カードを開く
const hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'hover-popup', offset: 10 });

for (const layer of ['runs-hit', 'lifts-hit']) {
  map.on('mousemove', layer, (e) => {
    map.getCanvas().style.cursor = 'pointer';
    const p = e.features[0].properties;
    const sub =
      p.kind === 'lift' ? LIFT_TYPES[p.liftType] || 'リフト' : (DIFFICULTY[p.difficulty] || UNKNOWN_DIFFICULTY).label;
    const label = document.createElement('div');
    label.innerHTML = '<b></b> <span></span><div class="popup-area"></div>';
    label.children[0].textContent = p.name || (p.kind === 'lift' ? 'リフト' : '名称なしコース');
    label.children[1].textContent = sub;
    label.children[2].textContent = p.area;
    hoverPopup.setLngLat(e.lngLat).setDOMContent(label).addTo(map);
  });
  map.on('mouseleave', layer, () => {
    map.getCanvas().style.cursor = '';
    hoverPopup.remove();
  });
  map.on('click', layer, (e) => {
    if (!current || (typeof compare !== 'undefined' && compare.picking)) return;
    if (tour?.kind === 'path') return; // 見回すために触っただけで、滑走・乗車が終わらないようにする
    const f = e.features[0];
    const list = layer === 'runs-hit' ? current.runs : current.lifts;
    const name = f.properties.kind === 'lift' ? f.properties.name || LIFT_TYPES[f.properties.liftType] || 'リフト' : f.properties.name || '名称なしコース';
    const click = [e.lngLat.lng, e.lngLat.lat];
    const nearest = (item) => Math.min(...item.coords.map((c) => distance(c, click)));
    const candidates = list.filter((item) => item.name === name);
    const match = candidates.sort((a, b) => nearest(a) - nearest(b))[0];
    if (match) selectItem(match);
  });
}

// ---------------------------------------------------------------------------
// コース・リフトの詳細 (標高プロファイル・斜度の計算と説明文)
// ---------------------------------------------------------------------------

const GROOMING = {
  classic: '圧雪',
  skating: '圧雪',
  'classic+skating': '圧雪',
  mogul: 'コブ',
  backcountry: '非圧雪',
  no: '非圧雪',
};
// 所要時間の目安に使う平均速度 [m/s]
const LIFT_SPEED = {
  cable_car: 8,
  gondola: 5,
  mixed_lift: 5,
  chair_lift: 2.3,
  drag_lift: 3,
  't-bar': 3,
  'j-bar': 3,
  platter: 3,
  rope_tow: 2,
  magic_carpet: 0.6,
};

let returnTarget = null;
function returnToList() {
  if (isCompactScreen() || returnTarget) setPanel(true);
  if (returnTarget?.isConnected) returnTarget.focus({ preventScroll: true });
}

let selected = null; // 詳細カードに表示中の item

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// 経路を 20m 間隔で標高サンプリングし、向きを揃えて斜度などを計算する。
// 地形タイルが読み込まれている必要があるので、経路を画面に収めて idle を待ってから呼ぶ。
// heightAt([経度, 緯度]) → 標高 m (無ければ null) を渡すと、地図の地形の代わりにそれを使う。
function analyzePath(item, heightAt = null) {
  const exag = heightAt ? 1 : Number(exagInput.value);
  const elevation = heightAt || ((p) => elevationAt(p, null));
  const direction = item.kind === 'lift' ? 'up' : 'down';
  let coords = item.coords;
  const first = elevation(coords[0]);
  const last = elevation(coords.at(-1));
  if (first == null || last == null) return null;
  if ((direction === 'down' && first < last) || (direction === 'up' && first > last)) coords = coords.slice().reverse();

  const path = makePathSampler(coords);
  const n = Math.max(2, Math.min(400, Math.ceil(path.total / 20) + 1));
  const profile = [];
  let prev = first / exag;
  for (let i = 0; i < n; i++) {
    const d = (path.total * i) / (n - 1);
    const e = elevation(path.at(d));
    const h = e == null ? prev : e / exag;
    profile.push({ d, h });
    prev = h;
  }

  // 約40m区間ごとの斜度 (DEM のノイズを抑えるため隣接2点ではなく1つ飛ばしで計算)
  let maxSlope = 0;
  let maxSlopeAt = 0;
  for (let i = 0; i + 2 < profile.length; i++) {
    const dd = profile[i + 2].d - profile[i].d;
    if (dd <= 0) continue;
    const slope = toDeg(Math.atan(Math.abs(profile[i + 2].h - profile[i].h) / dd));
    if (slope > maxSlope) {
      maxSlope = slope;
      maxSlopeAt = (profile[i].d + dd / 2) / path.total;
    }
  }
  const hs = profile.map((p) => p.h);
  // 地形タイルが読み込まれる前は標高が 0 になる (スキー場が海抜0mのことはない) ので、未取得として扱う
  if (hs.every((h) => Math.abs(h) < 1)) return null;
  const top = Math.max(...hs);
  const bottom = Math.min(...hs);
  const drop = Math.abs(profile.at(-1).h - profile[0].h);
  return {
    coords,
    profile,
    total: path.total,
    top,
    bottom,
    drop,
    maxSlope,
    maxSlopeAt,
    avgSlope: toDeg(Math.atan(drop / path.total)),
  };
}

function describe(item, a) {
  const len = formatLength(item.length);
  const drop = Math.round(a.drop);
  if (item.kind === 'lift') {
    const type = LIFT_TYPES[item.liftType] || 'リフト';
    const minutes = Number(item.duration) || Math.max(1, Math.round(item.length / (LIFT_SPEED[item.liftType] || 2.5) / 60));
    return `全長${len}・標高差約${drop}mを上る${type}。乗車時間は約${minutes}分${item.duration ? '' : '(目安)'}。`;
  }
  if (item.isRoute) {
    const share = difficultyShare(item.parts)
      .map((d) => `${d.label} ${formatLength(d.length)}`);
    return `${courseNames(item.parts).length > 1 ? 'コースをつないで' : ''}全長${len}・標高差約${drop}mを一気に滑ります。内訳は${share.join('・')}。`;
  }
  if (item.difficulty === 'park') return `スノーパークのアイテムを順に滑るライン。全長${len}・標高差約${drop}m。`;
  const level = {
    novice: '初心者向け',
    easy: '初級者向け',
    intermediate: '中級者向け',
    advanced: '上級者向け',
    expert: 'エキスパート向け',
    extreme: 'エキスパート向け',
    freeride: '上級者向けの非圧雪',
  }[item.difficulty];
  const size = item.length >= 2500 ? 'ロングコース' : item.length >= 800 ? 'コース' : '短めのコース';
  const parts = [`${level ? level + 'の、' : ''}全長${len}・標高差約${drop}mの${size}。`];
  const m = a.maxSlope;
  if (m < 10) parts.push('全体を通して緩やかで、のんびり滑れます。');
  else if (m < 18) parts.push('適度な斜度で、ターンの練習にぴったりです。');
  else if (m < 25) parts.push('しっかりした斜度の区間があり、滑りごたえがあります。');
  else if (m < 32) parts.push('急斜面があり、確実なターン技術が必要です。');
  else parts.push('かなりの急斜面があり、上級者向けです。');
  if (m >= 10) {
    const where = a.maxSlopeAt < 0.33 ? '上部' : a.maxSlopeAt < 0.67 ? '中盤' : '下部';
    parts.push(`いちばん急なのは${where}で、約${Math.round(m)}°。`);
  }
  if (item.grooming === 'mogul') parts.push('コブ斜面があります。');
  if (item.grooming === 'backcountry' || item.grooming === 'no') parts.push('圧雪されていない非圧雪コースです。');
  if (item.lit === 'yes') parts.push('ナイター営業の対象です。');
  return parts.join('');
}

const partName = (part) => part.name || '名前のないコース';

// 通るコースの名前を順に (同じ名前が続くところはまとめ、ごく短い区間は省く)
function courseNames(parts) {
  const names = [];
  for (const p of parts) {
    if (p.to - p.from < 60 && parts.length > 1) continue;
    if (names.at(-1)?.name !== partName(p)) names.push({ name: partName(p), color: (DIFFICULTY[p.difficulty] || UNKNOWN_DIFFICULTY).color });
  }
  return names;
}

function profileSvg(a, color) {
  const W = 300;
  const H = 96;
  const PAD = { l: 34, r: 6, t: 8, b: 16 };
  const range = Math.max(10, a.top - a.bottom);
  const x = (d) => PAD.l + (d / a.total) * (W - PAD.l - PAD.r);
  const y = (h) => PAD.t + (1 - (h - a.bottom) / range) * (H - PAD.t - PAD.b);
  const line = a.profile.map((p) => `${x(p.d).toFixed(1)},${y(p.h).toFixed(1)}`).join(' ');
  const area = `${x(0)},${H - PAD.b} ${line} ${x(a.total)},${H - PAD.b}`;
  return `<svg viewBox="0 0 ${W} ${H}" class="profile" role="img" aria-label="標高プロファイル">
    <polygon points="${area}" fill="${color}" fill-opacity="0.15"/>
    <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>
    <line x1="${PAD.l}" y1="${H - PAD.b}" x2="${W - PAD.r}" y2="${H - PAD.b}" stroke="#c5cdd6"/>
    <text x="${PAD.l - 4}" y="${y(a.top) + 4}" text-anchor="end">${Math.round(a.top)}</text>
    <text x="${PAD.l - 4}" y="${y(a.bottom) + 4}" text-anchor="end">${Math.round(a.bottom)}</text>
    <text x="${PAD.l}" y="${H - 3}">0</text>
    <text x="${W - PAD.r}" y="${H - 3}" text-anchor="end">${formatLength(a.total)}</text>
    <circle id="profile-marker" r="4.5" cx="${x(0)}" cy="${y(a.profile[0].h)}" fill="#00b8d4" stroke="#fff" stroke-width="1.5" visibility="hidden"/>
  </svg>`;
}

function updateProfileMarker(item, d) {
  const marker = document.getElementById('profile-marker');
  if (!marker || selected !== item || !item.analysis) return;
  const a = item.analysis;
  const svg = marker.ownerSVGElement.viewBox.baseVal;
  const i = Math.min(a.profile.length - 1, Math.round((d / a.total) * (a.profile.length - 1)));
  const range = Math.max(10, a.top - a.bottom);
  marker.setAttribute('cx', 34 + (d / a.total) * (svg.width - 40));
  marker.setAttribute('cy', 8 + (1 - (a.profile[i].h - a.bottom) / range) * (svg.height - 24));
  marker.setAttribute('visibility', 'visible');
  // 最小化中に見える進み具合のバー
  const bar = document.getElementById('info-progress-bar');
  if (bar) bar.style.width = `${Math.min(100, (d / a.total) * 100).toFixed(1)}%`;
  // いま滑っているコースの名前
  const now = document.getElementById('info-now');
  const part = item.parts?.find((p) => d < p.to) || item.parts?.at(-1);
  if (now && part) {
    const diff = DIFFICULTY[part.difficulty] || UNKNOWN_DIFFICULTY;
    const text = `${partName(part)}(${diff.label})`;
    if (now.lastChild.textContent !== text) {
      now.firstChild.style.background = diff.color;
      now.lastChild.textContent = text;
    }
  }
}

// 詳細カードの最小化 (名前と進み具合だけ表示)
function setInfoMinimized(min) {
  $('info').classList.toggle('minimized', min);
  const btn = $('info').querySelector('.minimize');
  if (btn) {
    btn.textContent = min ? '▢' : '—';
    btn.setAttribute('aria-label', min ? '説明を開く' : '説明を最小化');
    btn.title = min ? '説明を開く' : '説明を最小化';
  }
}

function renderInfo(item) {
  const info = $('info');
  const focused = info.contains(document.activeElement) ? document.activeElement.className : null;
  const a = item.analysis;
  const isLift = item.kind === 'lift';
  const diff = DIFFICULTY[item.difficulty] || UNKNOWN_DIFFICULTY;
  const badge = item.isRoute
    ? `<span class="badge" style="background:#1565c0">${item.picked ? '⛷ 選んだ道' : '🏔 ロング'}</span>`
    : isLift
    ? `<span class="badge" style="background:#ffd400;color:#222">${escapeHtml(LIFT_TYPES[item.liftType] || 'リフト')}</span>`
    : `<span class="badge" style="background:${diff.color}">${diff.label}</span>`;

  const stats = [['全長', formatLength(item.length)]];
  if (a) {
    stats.push(['標高差', `${Math.round(a.drop)} m`]);
    stats.push([isLift ? '山頂側' : 'スタート', `${Math.round(isLift ? a.profile.at(-1).h : a.profile[0].h)} m`]);
    stats.push([isLift ? '山麓側' : 'ゴール', `${Math.round(isLift ? a.profile[0].h : a.profile.at(-1).h)} m`]);
    if (!isLift) {
      stats.push(['最大斜度', `約${Math.round(a.maxSlope)}°`]);
      stats.push(['平均斜度', `約${Math.round(a.avgSlope)}°`]);
    }
  }
  const via = !isLift && !item.isRoute && routeVia(item);
  const goryu = current?.resort.id === 'hakuba' &&
    (item.area === 'エイブル白馬五竜' || item.area === 'Hakuba47');
  const aceQuad = current?.resort.id === 'niseko' && isLift && item.name === 'エース第3クワッド';
  let official = '';
  if (goryu) {
    official = isLift
      ? '<a href="https://www.hakubagoryu.jp/ski/gelande/lift-and-gondola-status/" target="_blank" rel="noopener">公式のリフト・ゴンドラ運行状況</a>'
      : '<a href="https://www.hakubagoryu.jp/ski/gelande/slope-conditions/" target="_blank" rel="noopener">公式のゲレンデ状況</a>';
  }
  if (aceQuad) official = '<a href="https://www.grand-hirafu.jp/snow/status/" target="_blank" rel="noopener">公式のリフト運行状況</a>';
  if (isLift && item.occupancy) stats.push(['定員', `${item.occupancy}人乗り`]);
  if (!isLift && GROOMING[item.grooming]) stats.push(['整備', GROOMING[item.grooming]]);
  if (!isLift && item.lit === 'yes') stats.push(['ナイター', item.litHours]);

  info.innerHTML = `
    <div class="info-buttons">
      <button class="minimize" aria-label="説明を最小化" title="説明を最小化">—</button>
      <button class="close" aria-label="閉じる" title="閉じる">×</button>
    </div>
    <div class="info-area">${escapeHtml(item.area || '')}</div>
    <div class="info-head">${badge}<h3>${escapeHtml(item.displayName || item.name)}</h3></div>
    ${item.isRoute ? `<strong class="route-level">${escapeHtml(item.warning)}${item.connections.length ? ' ／ 破線は推定の接続' : ''}</strong>` : ''}
    ${item.isRoute ? '<div id="info-now"><i></i><span></span></div>' : ''}
    ${item.nameEn ? `<div class="name-en">${escapeHtml(item.nameEn)}</div>` : ''}
    <p class="desc">${a ? escapeHtml(describe(item, a)) : item.analyzed ? '標高データを取得できませんでした。' : '地形データを読み込み中…'}</p>
    ${item.description ? `<p class="osm-desc">${escapeHtml(item.description)}</p>` : ''}
    ${item.isRoute ? `<ol class="courses">${courseNames(item.parts).map((c) => `<li><i style="background:${c.color}"></i>${escapeHtml(c.name)}</li>`).join('')}</ol>` : ''}
    <dl class="stats">${stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>
    ${a ? profileSvg(a, isLift ? '#d4a800' : diff.color === '#111111' ? '#333' : diff.color) : ''}
    ${official ? `<p class="simulation-note">3D体験用の地図です。現地の開放・運行状況は公式情報でご確認ください。 ${official}</p>` : ''}
    <button class="go">${isLift ? '🚡 3Dで乗ってみる' : item.picked ? '⛷ 3Dで同じ道を滑る' : item.isRoute ? '⛷ 3Dで頂上から滑る' : '⛷ 3Dでこのコースを滑る'}</button>
    ${via ? `<button class="go-via">🏔 3Dで頂上から麓まで滑る(このコース経由・${formatLength(via.length)})<br>${escapeHtml(via.warning)}</button>` : ''}
    <p class="note">標高・斜度は国土地理院の標高データ(約10mメッシュ)からの推定値。コース情報は OpenStreetMap。</p>
    <div class="info-progress"><div id="info-progress-bar"></div></div>`;
  info.hidden = false;
  setInfoMinimized(info.classList.contains('minimized'));
  info.querySelector('.minimize').addEventListener('click', () => setInfoMinimized(!info.classList.contains('minimized')));
  // 最小化中はヘッダー部分のタップでも開ける
  info.querySelector('.info-head').addEventListener('click', () => {
    if (info.classList.contains('minimized')) setInfoMinimized(false);
  });
  info.querySelector('.close').addEventListener('click', () => {
    stopTour(true);
    hideInfo();
    returnToList();
  });
  if (focused) info.getElementsByClassName(focused)[0]?.focus({ preventScroll: true });
  info.querySelector('.go').addEventListener('click', () => startPathTour(item));
  info.querySelector('.go-via')?.addEventListener('click', () => startPathTour(via));
}

function hideInfo() {
  selected = null;
  $('info').hidden = true;
  setInfoMinimized(false);
  setHighlight(null);
}

async function selectItem(item, source = null, keyboard = false) {
  // 「写真と比べる」を開いている間は、撮影地点の候補として使う
  if (typeof compare !== 'undefined' && compare.active) {
    setCompareCourse(item);
    return;
  }
  stopTour();
  selected = item;
  returnTarget = source;
  setInfoMinimized(false);
  if (isCompactScreen()) setPanel(false);
  setHighlight(item.coords, item.connections);
  renderInfo(item);
  $('info').scrollTop = 0;
  if (keyboard) $('info').querySelector('.go').focus({ preventScroll: true });
  await ensureAnalysis(item);
  if (selected === item && !tour) renderInfo(item);
}

// カードを開いてすぐ滑走を押したときは、選択時の標高読み込みを使う。
const pendingAnalysis = new WeakMap();

function ensureAnalysis(item, focus = true) {
  if (focus) {
    map.fitBounds(boundsOf([item.coords]), {
      padding: mapPadding(true),
      pitch: 35,
      bearing: map.getBearing(),
      duration: 650,
      maxZoom: 15.5,
    });
  }
  if (item.analysis) return item.analysis;
  if (!pendingAnalysis.has(item)) {
    pendingAnalysis.set(item, loadAnalysis(item).finally(() => pendingAnalysis.delete(item)));
  }
  return pendingAnalysis.get(item);
}

async function loadAnalysis(item) {
  await analyzeFromData(item);
  // 標高データが読めなかったときは、画面の地形から計算する (読み込みが間に合わないことがあるので、数回待ち直す)
  for (let attempt = 0; attempt < 4 && !item.analysis; attempt++) {
    await waitForIdle(attempt === 0 ? 6000 : 5000);
    item.analysis = analyzePath(item);
  }
  item.analyzed = true;
  return item.analysis;
}

function profilePoints(item) {
  const path = makePathSampler(item.coords);
  const n = Math.max(2, Math.min(400, Math.ceil(path.total / 20) + 1)); // analyzePath と同じ間隔
  const points = [item.coords[0], item.coords.at(-1)];
  for (let i = 0; i < n; i++) points.push(path.at((path.total * i) / (n - 1)));
  return points;
}

// 画面の地形は、引いているときや読み込みの途中では粗くて標高がずれるので、元の標高データから計算する
async function analyzeFromData(item) {
  const key = (p) => p.join();
  const points = profilePoints(item);
  const heights = await buildings3d.elevations(points, await current?.routeHeights);
  const table = new Map(points.map((p, i) => [key(p), heights[i]]));
  item.analysis = analyzePath(item, (p) => table.get(key(p)) ?? null);
}

// 滑る面の高さを、プロファイルの点ごとに読む。冬は雪面で、数字に出す元の標高とは違う
async function readSurface(analysis) {
  const path = makePathSampler(analysis.coords);
  analysis.surface = await buildings3d.snowElevations(analysis.profile.map((p) => path.at(p.d)));
}

function setHighlight(coords, connections = []) {
  const features = [];
  function line(points, properties) {
    if (points.length > 1) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: points }, properties });
  }
  if (coords) {
    // 経路順に両端の参照を照合。破線の下に実線を重ねない。
    let start = 0;
    let n = 0;
    for (let i = 1; n < connections.length && i < coords.length; i++) {
      const link = connections[n];
      if (link[0] !== coords[i - 1] || link[1] !== coords[i]) continue;
      line(coords.slice(start, i), {});
      line(link, { connection: true });
      start = i;
      n++;
    }
    line(coords.slice(start), {});
  }
  map.getSource('highlight').setData({ type: 'FeatureCollection', features });
}

// ---------------------------------------------------------------------------
// フライト (カメラアニメーション)
// ---------------------------------------------------------------------------

let tour = null; // { frame, onStop }

function stopTour(restore = false) {
  if (!tour) return;
  cancelAnimationFrame(tour.frame);
  const wasPath = tour.kind === 'path';
  tour = null;
  hideFork();
  buildings3d.setRide(null);
  if (wasPath) {
    setFreeLook(false);
    setCameraMode('pov'); // 次の滑走・乗車はまた一人称から
  }
  stopBtn.disabled = true;
  $('orbit').classList.remove('active');
  startup.show('');
  $('demo-clock').hidden = true;
  updatePauseButton();
  refreshStatus();
  if (restore && selected) {
    returnToList();
    map.fitBounds(boundsOf([selected.coords]), {
      padding: mapPadding(true), pitch: 32, bearing: 0, maxZoom: 15, duration: 450,
    });
  }
}

stopBtn.addEventListener('click', () => stopTour(true));
// 空撮中にユーザーが地図を操作したら止める (コース/リフトのフライト中はドラッグで視点を回せる)
for (const ev of ['mousedown', 'touchstart', 'wheel']) {
  map.getCanvasContainer().addEventListener(ev, () => tour?.kind === 'orbit' && stopTour(), { passive: true });
}

function waitForIdle(timeoutMs = 6000) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    map.once('idle', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

// 乗車先へ視点を移した直後に、MapLibre が切替前の DEM タイルを参照することがある。
function terrainTileOutOfRange(error) {
  return error instanceof RangeError && error.message.startsWith('Out of range source coordinates for DEM data.');
}

function elevationAt(lngLat, fallback) {
  try {
    const elevation = map.queryTerrainElevation(lngLat);
    return Number.isFinite(elevation) ? elevation : fallback;
  } catch (error) {
    if (!terrainTileOutOfRange(error)) throw error;
    return fallback;
  }
}

// コースは標高の高い方から低い方へ、リフトは低い方から高い方へ進む。from: 全長のどこから始めるか (0〜1。撮影で使う)
async function startPathTour(item, from = 0, demo = false) {
  stopTour();
  const token = {};
  tour = { frame: 0, token };
  stopBtn.disabled = false;
  const isLift = item.kind === 'lift';
  const alreadySelected = selected === item;
  if (!alreadySelected) {
    selected = item;
    setHighlight(item.coords, item.connections);
    renderInfo(item);
  }
  if (isCompactScreen()) setPanel(false);
  let analysis = item.analysis;
  if (!analysis) {
    refreshStatus();
    startup.show(isLift ? '乗車の準備中…' : '滑走の準備中…');
    analysis = await ensureAnalysis(item, !alreadySelected);
    if (tour?.token !== token) return;
    startup.show('');
    if (selected === item) renderInfo(item);
  }
  const coords = analysis ? analysis.coords : item.coords;
  if (analysis) readSurface(analysis);

  let path = makePathSampler(coords);
  const isPark = item.difficulty === 'park';
  const baseSpeed = isLift ? 12 : isPark ? 10 : item.isRoute ? 26 : 18; // [m/s] パークのほかは実際より速め (頂上から麓までは長いのでさらに速く)
  let hop = isLift ? null : buildings3d.hopAlong(path); // キッカーで飛ぶ高さ
  // 分岐で選んだ道に切り替える。分岐までは同じ線なので、今の位置 (d) はそのまま使える
  const forks = isLift || isPark || demo ? null : forkGuide(item, (next) => {
    if (tour?.token !== token) return; // 標高を読んでいる間に、滑走を終えた
    item = selected = next;
    analysis = next.analysis;
    if (analysis) readSurface(analysis);
    path = makePathSampler(analysis ? analysis.coords : next.coords);
    hop = buildings3d.hopAlong(path);
    lag = 0;
    setHighlight(next.coords, next.connections);
    renderInfo(next);
    setInfoMinimized(true);
    refreshStatus();
  });
  tour.kind = 'path';
  tour.isLift = isLift;
  tour.paused = false;
  updatePauseButton();
  updateRideLines();
  setFreeLook(true);
  // 景色が見えるよう、説明は最小化し、スマホ(縦・横)ではパネルも畳む
  setInfoMinimized(true);
  $('hud-pause').focus({ preventScroll: true });
  refreshStatus();
  let elapsed = 0;
  if (demo) {
    $('demo-clock').textContent = '体験　残り30秒';
    $('demo-clock').hidden = false;
  }
  let d = path.total * from;
  let heading = bearing(path.at(d), path.at(d + 60));
  let cam = null; // 平滑化したカメラ位置 { pos, alt }
  let look = null; // 平滑化した注視点 { pos, alt }
  let lastTime = null;
  let lastGround = analysis ? analysis.profile[0].h * Number(exagInput.value) : elevationAt(coords[0], 0);
  // 細かい地形が読み込まれる前は、画面の地形が実際より何百 m も低いことがある。そのまま進むとカメラが地面に潜り、
  // 地形も読み込まれなくなるので、標高データから求めた高さ (here) との差 (lag) だけ持ち上げる。
  // 細かい地形が先に読み込まれた場所もあるので、持ち上げたほうが here に近い地点だけに使う
  let lag = 0;
  let here = 0;
  const ground = (p, fallback) => {
    const e = elevationAt(p, null);
    if (e == null) return fallback;
    return lag && Math.abs(e + lag - here) < Math.abs(e - here) ? e + lag : e;
  };
  const trueGround = (at) => {
    const { profile, surface } = analysis;
    const i = Math.min(profile.length - 1, (at / path.total) * (profile.length - 1));
    const h = (k) => surface?.[k] ?? profile[k].h;
    const [a, b] = [h(Math.floor(i)), h(Math.ceil(i))];
    return (a + (b - a) * (i % 1)) * Number(exagInput.value);
  };

  const step = (time) => {
    if (!tour || tour.token !== token) return;
    // クリックが描画の直後に来ると、次のコールバックに渡る時刻が初回の時刻より前の場合がある。
    const now = Math.max(time, lastTime ?? time);
    const delta = lastTime == null ? 0 : (now - lastTime) / 1000;
    const dt = Math.min(0.1, delta);
    if (demo && !tour.paused && lastTime != null) {
      elapsed += delta;
      const clock = '体験　残り' + Math.max(0, Math.ceil(30 - elapsed)) + '秒';
      if ($('demo-clock').textContent !== clock) $('demo-clock').textContent = clock;
    }
    lastTime = now;
    applyHeldKeys(dt);
    if (!tour.paused) {
      const speed = baseSpeed * Number(speedInput.value);
      d += (demo ? Math.min(speed, (path.total - d) / Math.max(0.1, 30 - elapsed + dt)) : speed) * dt;
    }
    if (forks) d = forks.update(d, baseSpeed * Number(speedInput.value));
    updateProfileMarker(item, Math.min(d, path.total));

    if (demo ? elapsed >= 30 : d >= path.total) {
      stopTour(true);
      return;
    }

    const pos = path.at(d);
    const desired = bearing(path.at(d - 40), path.at(d + 60));
    heading += angleDiff(heading, desired) * (1 - Math.exp(-dt * 1.8));
    if (analysis) {
      here = trueGround(d);
      const gap = here - elevationAt(pos, here);
      lag = Math.abs(gap) > 25 ? gap : 0;
    }
    const groundHere = ground(pos, lastGround);
    lastGround = groundHere;
    if (isLift) buildings3d.setRide(coords, pos, cameraMode === 'pov');
    const { camPos, camAlt, lookPos, lookAlt } = cameraFor(cameraMode, {
      pos,
      heading,
      groundHere,
      isLift,
      eyeHeight: isPark ? 2 : CAMERA_MODES[cameraMode].height, // パークでは、アイテムの大きさがわかるよう本物の目の高さにする
      cable: isLift ? (p) => buildings3d.cableAt(coords, p) : null,
      ahead: (m) => path.at(d + m),
      ground,
    });

    // モード切替やドラッグ操作でカメラが瞬間移動しないよう、位置をなめらかに追従させる
    const k = cam ? 1 - Math.exp(-dt * 4) : 1;
    const lerp = (from, to) => (from == null ? to : from + (to - from) * k);
    cam = {
      pos: [lerp(cam?.pos[0], camPos[0]), lerp(cam?.pos[1], camPos[1])],
      alt: lerp(cam?.alt, camAlt),
    };
    look = {
      pos: [lerp(look?.pos[0], lookPos[0]), lerp(look?.pos[1], lookPos[1])],
      alt: lerp(look?.alt, lookAlt),
    };
    // 地形にめり込まないようにする
    const lowest = isPark ? 1.5 : isLift && cameraMode === 'pov' && buildings3d.cableAt(coords, pos)?.indoor ? 0.8 : 3; // 建物の中の乗り場は、床のすぐ上
    cam.alt = Math.max(cam.alt, ground(cam.pos, groundHere) + lowest * Number(exagInput.value));
    // カメラはなめらかに追いかける分だけ遅れているので、キッカーの高さもその地点に合わせる
    const air = hop && cameraMode === 'pov' ? hop(d - (tour.paused ? 0 : (baseSpeed * Number(speedInput.value)) / 4)) : 0;

    const opts = map.calculateCameraOptionsFromTo(
      new maplibregl.LngLat(cam.pos[0], cam.pos[1]),
      cam.alt + air,
      new maplibregl.LngLat(look.pos[0], look.pos[1]),
      look.alt + air * 0.5,
    );
    try {
      map.jumpTo(opts);
    } catch (error) {
      if (!terrainTileOutOfRange(error)) throw error;
      // 直前の視点を保ったまま、次のフレームで描画を試す。
      map.triggerRepaint();
    }
    tour.frame = requestAnimationFrame(step);
  };
  // 最初の位置をすぐ適用し、直前の一覧用カメラで地形を描き直すフレームを挟まない。
  step(performance.now());
}

// ---------------------------------------------------------------------------
// 分岐 (滑っている途中で、押した矢印の方のコースへ進む)
// ---------------------------------------------------------------------------

// 向きの矢印。左へ曲がる順。となりの選択肢と同じ矢印にならないよう、順番を保って選ぶ
const FORK_ARROWS = ['⬅', '↖', '⬆', '↗', '➡'];
const FORK_TURNS = ['左へ', '左ななめへ', 'まっすぐ', '右ななめへ', '右へ'];
function forkArrows(angles) {
  const natural = angles.map((a) => (Math.abs(a) < 20 ? 2 : a < -65 ? 0 : a < 0 ? 1 : a > 65 ? 4 : 3));
  let best = null;
  const walk = (picked, cost) => {
    const i = picked.length;
    if (i === angles.length) {
      if (!best || cost < best.cost) best = { picked, cost };
      return;
    }
    for (let k = i ? picked[i - 1] + 1 : 0; k <= FORK_ARROWS.length - (angles.length - i); k++) walk([...picked, k], cost + (k - natural[i]) ** 2);
  };
  walk([], 0);
  return best.picked;
}

// 滑走中の分岐の案内。update(進んだ距離 m, 速さ m/秒) を毎フレーム呼ぶ。返り値は進んでよい距離
function forkGuide(start, go) {
  const LEAD = 8; // 分岐の何秒前から矢印を出すか
  const toBase = !!start.isRoute && !start.picked; // 「頂上から麓まで」は、分かれた先も麓まで続ける
  let list = null; // これから通る分岐。コースのつながりの計算が終わるまで null
  let fork = null; // 矢印を出している分岐
  let waiting = false; // 選んだ道の標高を読んでいる

  const forksOf = (item) => {
    const line = item.line || current.network.lineOf(item);
    return line ? current.network.forksOn(line, toBase) : [];
  };

  function open(next, item) {
    fork = next;
    fork.stay = { item, after: list.filter((f) => f !== next) };
    fork.chosen = fork.options.find((o) => o.stay) || null;
    showFork(fork, choose);
  }

  async function choose(option) {
    const at = fork;
    const undo = at.end && at.chosen === option; // コースの終わりでは、もう一度押すと取り消し
    at.chosen = undo ? null : option;
    markFork(at);
    if (undo || option.stay) {
      waiting = false;
      list = at.stay.after;
      go(at.stay.item);
      return;
    }
    waiting = true;
    if (!option.item) {
      const route = option.route();
      const names = courseNames(route.parts.filter((p) => p.name)).map((c) => c.name);
      const title = names.length > 3 ? [names[0], '…', ...names.slice(-2)] : names;
      option.item = { ...routeItem(route, title.join(' → ') || '選んだ道', start.area), picked: true };
      // 標高が読めないときも、線だけで進めるようにする
      option.ready = Promise.race([analyzeFromData(option.item), new Promise((resolve) => setTimeout(resolve, 5000))])
        .catch(() => {})
        .then(() => (option.item.analyzed = true));
    }
    await option.ready;
    if (fork !== at || at.chosen !== option) return; // 待っている間に、ほかの道を選び直した・終えた
    waiting = false;
    list = forksOf(option.item).filter((f) => f.at > at.at + 45);
    go(option.item);
  }

  return {
    update(d, speed) {
      if (!list) {
        if (!current.network) return d;
        list = forksOf(selected);
      }
      if (fork) {
        if (waiting) return Math.min(d, fork.at - 0.5); // 標高を読み終えるまで、分岐の手前で待つ
        if (d < fork.at - (fork.end ? 1 : 0)) {
          tellFork(fork, fork.at - d);
          return d;
        }
        fork = null;
        hideFork();
      }
      const next = list.find((f) => f.at > d + 2);
      if (next && next.at - d < Math.min(400, Math.max(120, speed * LEAD)) && $('fork-toggle').checked) {
        open(next, selected);
        tellFork(next, next.at - d);
      }
      return d;
    },
  };
}

function showFork(fork, choose) {
  const box = $('fork');
  const buttons = $('fork-options');
  buttons.innerHTML = '';
  const arrows = forkArrows(fork.options.map((o) => o.angle));
  fork.options.forEach((o, i) => {
    const level = DIFFICULTY[o.difficulty] || UNKNOWN_DIFFICULTY;
    const button = document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<b aria-hidden="true"></b><span></span><small></small>';
    button.children[0].textContent = FORK_ARROWS[arrows[i]];
    button.children[1].textContent = o.stay ? 'このまま' : partName(o);
    if (!o.stay) {
      button.children[2].textContent = level.label;
      button.children[2].style.background = level.color;
    }
    button.title = `${i + 1} キー`;
    button.setAttribute('aria-label', `${FORK_TURNS[arrows[i]]}: ${o.stay ? '今のコースのまま' : `${partName(o)}(${level.label})`}`);
    button.addEventListener('click', () => choose(o));
    o.button = button;
    buttons.append(button);
  });
  markFork(fork);
  box.hidden = false;
  // 操作ボタンのすぐ上に出す。操作ボタンは自動で消えるので、見えているうちに高さを覚えておく
  const hud = $('flight-hud').getBoundingClientRect();
  if (hud.height) box.style.bottom = `${Math.round(window.innerHeight - hud.top + 10)}px`;
}
function markFork(fork) {
  for (const o of fork.options) o.button.setAttribute('aria-pressed', String(fork.chosen === o));
}
function tellFork(fork, left) {
  const m = `${Math.ceil(left / 10) * 10}m`;
  const picked = fork.chosen && !fork.chosen.stay;
  const text = picked ? `${m}先で「${partName(fork.chosen)}」へ` : fork.end ? `コースの終わりまで ${m}　押すと続けて滑る` : `分岐まで ${m}`;
  if ($('fork-title').textContent !== text) $('fork-title').textContent = text;
}
function hideFork() {
  $('fork').hidden = true;
}
window.addEventListener('keydown', (e) => {
  if ($('fork').hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
  const n = /^(?:Digit|Numpad)([1-4])$/.exec(e.code)?.[1];
  if (n) $('fork-options').children[n - 1]?.click();
});
window.addEventListener('resize', () => ($('fork').style.bottom = '')); // 覚えた高さは、画面の向きが変わると合わない
$('fork-toggle').addEventListener('change', () => {
  if (!$('fork-toggle').checked) hideFork();
});

// ---------------------------------------------------------------------------
// 表示を消す (パネル・ボタン・名前・コースとリフトの線を隠して景色だけにする。地図の出典 ⓘ は残す)
// ---------------------------------------------------------------------------

// コース・リフトの線と名前 (比較画像でも使う)。圧雪した雪の帯と、リフトの立体は含めない
const SKI_LINE_LAYERS = ['run-areas', 'runs-casing', 'runs', 'lifts', 'lifts-dash', 'highlight', 'connections', 'lift-labels', 'run-labels'];

let uiHidden = false;
let uiHintTimer = 0;
let uiHints = 0;
let shownAgainAt = -Infinity; // 消した表示を、自分で戻した時刻
function setUiHidden(on) {
  if (uiHidden && !on) shownAgainAt = performance.now();
  uiHidden = on;
  document.body.classList.toggle('ui-hidden', on);
  for (const id of SKI_LINE_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'none' : 'visible');
  }
  // 戻し方の案内は、何度も出ると邪魔なので最初の 2 回だけ。スマホでは、戻すボタン (#show-ui) をずっと出しておく
  const touch = window.matchMedia('(pointer: coarse)').matches;
  $('ui-hint').textContent = !on || uiHints >= 2 ? '' : touch ? '画面をタップすると、表示が戻ります' : '画面をクリックするか H キーで、表示が戻ります';
  clearTimeout(uiHintTimer);
  if (on) {
    uiHints++;
    uiHintTimer = setTimeout(() => ($('ui-hint').textContent = ''), 3500);
  } else armAutoHide();
}

// 滑走中・乗車中は、しばらく触らなければ自動で消す。一時停止中や、説明・パネルを開いて読んでいる間は消さない
// 自分で戻したあとは、ボタンを探して押せるよう長めに待つ
const AUTO_HIDE_MS = 4000;
const AUTO_HIDE_AGAIN_MS = 10000;
let autoHideTimer = 0;
const touching = new Set(); // 押している指・マウス
function armAutoHide() {
  clearTimeout(autoHideTimer);
  if (tour?.kind !== 'path' || uiHidden || !$('autohide-toggle').checked) return;
  autoHideTimer = setTimeout(() => {
    const reading = !$('info').classList.contains('minimized') || (isCompactScreen() && !$('panel').classList.contains('collapsed'));
    if (tour?.paused || touching.size || reading) armAutoHide();
    else setUiHidden(true);
  }, performance.now() - shownAgainAt < AUTO_HIDE_AGAIN_MS ? AUTO_HIDE_AGAIN_MS : AUTO_HIDE_MS);
}
window.addEventListener('pointerdown', (e) => {
  if (e.isPrimary) touching.clear(); // 指を離した知らせが届かなかったものを忘れる
  touching.add(e.pointerId);
}, true);
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, (e) => {
    touching.delete(e.pointerId);
    armAutoHide();
  }, true);
}
$('autohide-toggle').addEventListener('change', armAutoHide);

for (const id of ['hide-ui', 'hide-ui-map']) $(id).addEventListener('click', () => setUiHidden(true));

// 消している間は、画面のどこをタップしても表示を戻す。なぞって見回したとき (指が動いたとき) は戻さない。
// スマホでは、指がわずかに動いただけで click が届かないことがあるので、指を離したことを直接見る
{
  const isCredit = (e) => e.target.closest?.('.maplibregl-ctrl-attrib, #fork'); // 地図の出典と分岐の矢印は、消している間も押せる
  let down = null; // 押し始めた所。2 本指のときは null
  let dragged = false;
  let restored = false; // 今のタップで表示を戻した
  window.addEventListener('pointerdown', (e) => {
    down = uiHidden && e.isPrimary && !isCredit(e) ? { x: e.clientX, y: e.clientY } : null;
    dragged = restored = false;
  }, true);
  window.addEventListener('pointerup', (e) => {
    if (!down || !uiHidden) return;
    dragged = Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 16;
    down = null;
    if (dragged) return;
    setUiHidden(false);
    restored = true;
  }, true);
  window.addEventListener('click', (e) => {
    // 表示を戻したタップの click は、あとから届く。指の下に出てきたボタンや、地図のコースを押さないようにする
    const late = restored && e.detail > 0;
    restored = false;
    if (!late && (!uiHidden || isCredit(e))) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (uiHidden && !dragged) setUiHidden(false);
  }, true);
}
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
  if (e.code === 'KeyH') setUiHidden(!uiHidden);
  else if (e.code === 'Escape' && uiHidden) {
    e.stopImmediatePropagation(); // 先に表示を戻す。滑走・乗車は、もう一度押すと終わる
    setUiHidden(false);
  }
});

// ---------------------------------------------------------------------------
// フライト中のカメラ (視点モード + ドラッグによる視点操作)
// ---------------------------------------------------------------------------

const CAMERA_MODES = {
  pov: { label: '一人称', dist: 0, yaw: 0, height: 4 },
  chase: { label: 'ドローン', dist: 160, yaw: 0, height: 50 }, // 後ろの少し上からついて行く
  side: { label: '横から', dist: 230, yaw: 90, height: 60 },
  top: { label: '上空から', dist: 70, yaw: 0, height: 420 },
};
let cameraMode = 'pov'; // 滑走・乗車は一人称で始まる。ほかの視点はボタンで切り替える
// ドラッグ・ホイール・ボタン・キーで加える視点のずれ
//   yaw … 滑走者の周りを回り込む角度 / heightScale … 高さの倍率 / distScale … 距離の倍率
//   tilt … 視線 (+ で遠くの山や空のほう、- で足元のほう)。一人称では 1 で 60° 首を振る
const freeLook = { yaw: 0, heightScale: 1, distScale: 1, tilt: 0 };
const FREE_LOOK_LIMITS = { height: [0.3, 10], dist: [0.3, 8], tilt: [-0.6, 1], povTilt: [-1.2, 1] };
const POV_TILT = 60; // 度
const clamp = (v, [lo, hi]) => Math.min(hi, Math.max(lo, v));

function adjustYaw(deg) {
  freeLook.yaw = (freeLook.yaw + deg) % 360;
}
function adjustHeight(factor) {
  freeLook.heightScale = clamp(freeLook.heightScale * factor, FREE_LOOK_LIMITS.height);
}
function adjustDistance(factor) {
  freeLook.distScale = clamp(freeLook.distScale * factor, FREE_LOOK_LIMITS.dist);
}
function adjustTilt(delta) {
  freeLook.tilt = clamp(freeLook.tilt + delta, cameraMode === 'pov' ? FREE_LOOK_LIMITS.povTilt : FREE_LOOK_LIMITS.tilt);
}
// 上下のドラッグと ↑↓ キー: 一人称では首を上下に振り、ほかの視点ではカメラの高さを変える
function adjustVertical(up) {
  if (cameraMode === 'pov') adjustTilt(up);
  else adjustHeight(Math.exp(up * 2));
}

// 一人称の視線を、カメラの位置はそのままで上下に振る
function tiltView(view) {
  if (freeLook.tilt === 0) return view;
  const { camPos, camAlt, lookPos, lookAlt } = view;
  const flat = distance(camPos, lookPos);
  const dist = Math.hypot(flat, lookAlt - camAlt);
  const angle = toRad(clamp(toDeg(Math.atan2(lookAlt - camAlt, flat)) + freeLook.tilt * POV_TILT, [-85, 75]));
  return { camPos, camAlt, lookPos: destination(camPos, bearing(camPos, lookPos), dist * Math.cos(angle)), lookAlt: camAlt + dist * Math.sin(angle) };
}

const SEAT_DROP = 2.6; // ワイヤーから乗っている人の目までの高さ (m)

function cameraFor(mode, { pos, heading, groundHere, isLift, eyeHeight, cable, ahead, ground }) {
  const m = CAMERA_MODES[mode];
  const exag = Number(exagInput.value);
  const tilt = freeLook.tilt;
  const rope = mode === 'pov' && cable?.(pos);
  if (rope) {
    // リフトの一人称: 右側 (half が負なら左側) のワイヤーの下に座り、ワイヤーに沿って進む
    const lookDist = Math.max(20, 120 * freeLook.distScale);
    const straight = freeLook.yaw === 0;
    const lookCenter = straight ? ahead(lookDist) : destination(pos, heading + freeLook.yaw, lookDist);
    const drop = rope.seat ?? SEAT_DROP;
    const seatAlt = rope.alt - drop;
    const lookAlt = straight ? cable(lookCenter).alt - drop - 2 : ground(lookCenter, groundHere) + 6;
    return tiltView({
      camPos: destination(pos, heading + 90, rope.half),
      camAlt: seatAlt + (freeLook.heightScale - 1) * 12 * exag,
      lookPos: straight ? destination(lookCenter, heading + 90, rope.half) : lookCenter,
      lookAlt,
    });
  }
  if (mode === 'pov') {
    // 自分の目線: 進行方向の先を見る (リフトはワイヤーの高さ)。距離の倍率は見る先の遠さに使う
    const eye = (isLift ? 12 : eyeHeight) * freeLook.heightScale;
    const lookDir = heading + freeLook.yaw;
    const lookDist = Math.max(20, 120 * freeLook.distScale);
    const lookPos = freeLook.yaw === 0 && freeLook.distScale === 1 ? ahead(lookDist) : destination(pos, lookDir, lookDist);
    const lookGround = ground(lookPos, groundHere);
    const baseLookAlt = isLift ? Math.max(lookGround, groundHere) + eye * exag * 0.6 : lookGround + 1.5 * exag;
    return tiltView({ camPos: pos, camAlt: groundHere + eye * exag, lookPos, lookAlt: baseLookAlt });
  }
  const dist = m.dist * freeLook.distScale;
  const camPos = destination(pos, heading + 180 + m.yaw + freeLook.yaw, dist);
  const camGround = ground(camPos, groundHere);
  const camAlt = Math.max(camGround, groundHere) + m.height * freeLook.heightScale * exag;
  // 視線を上げると、注視点を前方の高い位置にずらして遠くの山並みが入るようにする
  const viewDir = heading + m.yaw + freeLook.yaw;
  let lookPos = pos;
  let lookAlt = groundHere;
  if (tilt > 0) {
    lookPos = destination(pos, viewDir, tilt * (600 + dist));
    lookAlt = groundHere + tilt * (camAlt - groundHere);
  } else if (tilt < 0) {
    lookPos = destination(pos, viewDir + 180, -tilt * dist * 0.7);
  }
  return { camPos, camAlt, lookPos, lookAlt };
}

function setCameraMode(mode) {
  cameraMode = mode;
  resetFreeLook();
  document.querySelectorAll('[data-camera]').forEach((b) => b.classList.toggle('active', b.dataset.camera === mode));
  $('hud-drone').classList.toggle('active', mode === 'chase');
  $('hud-drone').setAttribute('aria-pressed', String(mode === 'chase'));
  updateRideLines();
}

// 一人称では足元の線がとても太く見えて雪面を隠すので、滑走・乗車中だけ線を細く薄くする
const RIDE_LINES = {
  connections: { 'line-width': 1.2, 'line-opacity': 0.45 },
  highlight: { 'line-width': 1.2, 'line-opacity': 0.4, 'line-blur': 0.4 },
  runs: { 'line-width': 0.8, 'line-opacity': 0.35 },
  'runs-casing': { 'line-opacity': 0 },
  lifts: { 'line-width': 1.2 },
  'lifts-dash': { 'line-width': 0.7 },
};
let normalLines = null; // 細くする前の見た目
function updateRideLines() {
  const thin = tour?.kind === 'path' && cameraMode === 'pov';
  if (thin === !!normalLines) return;
  if (thin) normalLines = {};
  for (const [layer, paint] of Object.entries(RIDE_LINES)) {
    if (thin) normalLines[layer] = {};
    for (const [name, value] of Object.entries(paint)) {
      if (thin) normalLines[layer][name] = map.getPaintProperty(layer, name);
      map.setPaintProperty(layer, name, thin ? value : normalLines[layer][name]);
    }
  }
  if (!thin) normalLines = null;
}

function resetFreeLook() {
  freeLook.yaw = 0;
  freeLook.heightScale = 1;
  freeLook.distScale = 1;
  freeLook.tilt = 0;
}

function togglePause() {
  if (tour?.kind !== 'path') return;
  tour.paused = !tour.paused;
  refreshStatus();
  updatePauseButton();
}

function updatePauseButton() {
  const paused = !!tour?.paused;
  const label = paused ? '再開' : '一時停止';
  $('hud-pause').firstChild.textContent = paused ? '▶' : '⏸';
  $('hud-pause').lastChild.textContent = ' ' + label;
  $('hud-pause').setAttribute('aria-label', label);
  $('hud-pause').classList.toggle('active', paused);
}

// キーボード (押している間ずっと効く): ←→ 回り込み / ↑↓ 一人称は視線、ほかは高さ / W S 近く・遠く / R F 視線 / Space 一時停止
const heldKeys = new Set();
const KEY_ACTIONS = {
  ArrowLeft: (dt) => adjustYaw(-60 * dt),
  ArrowRight: (dt) => adjustYaw(60 * dt),
  ArrowUp: (dt) => adjustVertical(dt * 0.6),
  ArrowDown: (dt) => adjustVertical(-dt * 0.6),
  KeyW: (dt) => adjustDistance(Math.exp(-dt * 1.2)),
  KeyS: (dt) => adjustDistance(Math.exp(dt * 1.2)),
  KeyR: (dt) => adjustTilt(dt * 0.6),
  KeyF: (dt) => adjustTilt(-dt * 0.6),
};
function applyHeldKeys(dt) {
  for (const code of heldKeys) KEY_ACTIONS[code]?.(dt);
}
window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, select')) return;
  if (e.code === 'Escape') {
    if (tour) stopTour(true);
    else if (selected) { hideInfo(); returnToList(); }
    return;
  }
  if (tour?.kind !== 'path') return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) togglePause();
  } else if (/^[-+;=]$/.test(e.key) && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
    changeSpeed(e.key === '-' ? -1 : 1); // + は配列によって Shift が要るので ; と = でも効く
  } else if (KEY_ACTIONS[e.code]) {
    e.preventDefault();
    heldKeys.add(e.code);
  }
});
window.addEventListener('keyup', (e) => heldKeys.delete(e.code));
window.addEventListener('blur', () => heldKeys.clear());

document.querySelectorAll('[data-camera]').forEach((b) => b.addEventListener('click', () => setCameraMode(b.dataset.camera)));
$('reset-look').addEventListener('click', resetFreeLook);

// フライト中は地図の通常操作を止め、ドラッグをカメラの回り込みに使う
const INTERACTIONS = ['dragPan', 'dragRotate', 'scrollZoom', 'touchZoomRotate', 'touchPitch', 'doubleClickZoom', 'keyboard'];
function setFreeLook(on) {
  for (const h of INTERACTIONS) map[h][on ? 'disable' : 'enable']();
  // 視線を上げると注視点が空中になる。中心を地面に合わせ直す機能があるとカメラの高さがずれるので切る
  map.setCenterClampedToGround(!on);
  // 水平より上も向けるようにする。85° で止めると、登るリフトではカメラのほうが空中へ持ち上がってしまう
  map.setMaxPitch(on ? 175 : MAX_PITCH);
  setAreaLabelsVisible(!on);
  showScale(!on);
  document.body.classList.toggle('free-look', on);
  if (!on && uiHidden) setUiHidden(false); // 滑り終えたら表示を戻す
  armAutoHide(); // 滑り始めたら数え始め、終えたら止める
}

{
  const container = map.getCanvasContainer();
  // 地図は、指やマウスが動くたびに、その下の場所を求めて画面全体を描き直す。フライト中は使わないので、地図へ渡さない
  for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'mousedown', 'mousemove', 'mouseup', 'mouseover', 'mouseout']) {
    container.addEventListener(type, (e) => tour?.kind === 'path' && e.stopImmediatePropagation(), { capture: true, passive: true });
  }
  // 1本指/マウス: 左右で回り込み・上下で視線 (一人称) か高さ、2本指: ピンチで距離
  const pointers = new Map();
  let pinchDist = null;
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  container.addEventListener('pointerdown', (e) => {
    if (tour?.kind !== 'path') return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    container.setPointerCapture(e.pointerId);
    pinchDist = pointers.size === 2 ? spread() : null;
  });
  container.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p || tour?.kind !== 'path') return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size >= 2) {
      const now = spread();
      if (pinchDist) adjustDistance(pinchDist / now);
      pinchDist = now;
      return;
    }
    adjustYaw(-dx * 0.35);
    // 景色をつかんで動かす向き (下へなぞると上を向く)。一人称のほかでは、Shift を押しながらで視線
    if (e.shiftKey) adjustTilt(dy * 0.004);
    else adjustVertical(dy * 0.0033);
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    pinchDist = null;
  };
  container.addEventListener('pointerup', end);
  container.addEventListener('pointercancel', end);
  container.addEventListener(
    'wheel',
    (e) => {
      if (tour?.kind !== 'path') return;
      e.preventDefault();
      adjustDistance(Math.exp(e.deltaY * 0.0015));
    },
    { passive: false },
  );
}

// ---------------------------------------------------------------------------
// 視点プリセット (方角・角度・回転)
// ---------------------------------------------------------------------------

// 「北から見る」= カメラを北側に置いて南を向く
const FROM_DIRECTION = { n: 180, e: 270, s: 0, w: 90 };
const PITCH_PRESET = { top: 0, oblique: 55, low: 78 };

function stopOrbitOnly() {
  if (tour?.kind === 'orbit') stopTour();
}

document.querySelectorAll('[data-from]').forEach((b) =>
  b.addEventListener('click', () => {
    stopTour();
    map.easeTo({ bearing: FROM_DIRECTION[b.dataset.from], duration: 1200 });
  }),
);
document.querySelectorAll('[data-pitch]').forEach((b) =>
  b.addEventListener('click', () => {
    stopTour();
    const pitch = PITCH_PRESET[b.dataset.pitch];
    // 真上から見るときは全体が入るよう少し引く
    const zoom = pitch === 0 ? Math.min(map.getZoom(), 14) : undefined;
    map.easeTo({ pitch, zoom, duration: 1200 });
  }),
);

// 押している間だけ回転・傾ける
function holdButton(btn, onFrame) {
  let frame = 0;
  let last = null;
  const loop = (t) => {
    // 最初のフレームは時間の基準にするだけ (rAF の時刻は押した瞬間より前のことがあり、差が負になる)
    const dt = last == null ? 0 : Math.min(0.1, Math.max(0, (t - last) / 1000));
    last = t;
    onFrame(dt);
    frame = requestAnimationFrame(loop);
  };
  const start = (e) => {
    e.preventDefault();
    stopOrbitOnly();
    last = null;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(loop);
  };
  const stop = () => cancelAnimationFrame(frame);
  btn.addEventListener('pointerdown', start);
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
}

const ROTATE_SPEED = 45; // 度/秒
const TILT_SPEED = 30;
holdButton($('rot-left'), (dt) => {
  if (tour?.kind === 'path') adjustYaw(-ROTATE_SPEED * dt);
  else map.jumpTo({ bearing: map.getBearing() - ROTATE_SPEED * dt });
});
holdButton($('rot-right'), (dt) => {
  if (tour?.kind === 'path') adjustYaw(ROTATE_SPEED * dt);
  else map.jumpTo({ bearing: map.getBearing() + ROTATE_SPEED * dt });
});
holdButton($('tilt-up'), (dt) => {
  if (tour?.kind === 'path') adjustVertical(dt * 0.6);
  else map.jumpTo({ pitch: Math.max(0, map.getPitch() - TILT_SPEED * dt) });
});
holdButton($('tilt-down'), (dt) => {
  if (tour?.kind === 'path') adjustVertical(-dt * 0.6);
  else map.jumpTo({ pitch: Math.min(MAX_PITCH, map.getPitch() + TILT_SPEED * dt) });
});

// フライト中に画面下に出るコントローラー
holdButton($('hud-left'), (dt) => adjustYaw(-ROTATE_SPEED * dt));
holdButton($('hud-right'), (dt) => adjustYaw(ROTATE_SPEED * dt));
holdButton($('hud-up'), (dt) => adjustHeight(Math.exp(dt * 1.2)));
holdButton($('hud-down'), (dt) => adjustHeight(Math.exp(-dt * 1.2)));
holdButton($('hud-near'), (dt) => adjustDistance(Math.exp(-dt * 1.2)));
holdButton($('hud-far'), (dt) => adjustDistance(Math.exp(dt * 1.2)));
holdButton($('hud-look-up'), (dt) => adjustTilt(dt * 0.6));
holdButton($('hud-look-down'), (dt) => adjustTilt(-dt * 0.6));
$('hud-drone').addEventListener('click', () => setCameraMode(cameraMode === 'chase' ? 'pov' : 'chase'));
$('hud-slower').addEventListener('click', () => changeSpeed(-1));
$('hud-faster').addEventListener('click', () => changeSpeed(1));
$('hud-pause').addEventListener('click', togglePause);
$('hud-reset').addEventListener('click', resetFreeLook);
$('hud-stop').addEventListener('click', () => stopTour(true));

$('orbit').addEventListener('click', async () => {
  if (!current) return;
  stopTour();
  const token = {};
  tour = { frame: 0, token };
  stopBtn.disabled = false;
  tour.kind = 'orbit';
  $('orbit').classList.add('active');
  hideInfo();
  refreshStatus();

  const orbitBounds = current.area ? current.area.bounds : current.bounds;
  const center = orbitBounds.getCenter();
  map.fitBounds(orbitBounds, { padding: 40, pitch: 65, bearing: map.getBearing(), duration: 2000 });
  await waitForIdle(3000);
  if (!tour || tour.token !== token) return;
  map.jumpTo({ center });

  let lastTime = null;
  const step = (time) => {
    if (!tour || tour.token !== token) return;
    const dt = lastTime == null ? 0 : Math.min(0.1, (time - lastTime) / 1000);
    lastTime = time;
    map.jumpTo({ bearing: map.getBearing() + dt * 5 * Number(speedInput.value) });
    tour.frame = requestAnimationFrame(step);
  };
  tour.frame = requestAnimationFrame(step);
});

// ---------------------------------------------------------------------------
// ホーム画面に置く (スマホのブラウザで開いているときだけ案内する)
// ---------------------------------------------------------------------------

(() => {
  const opened = navigator.standalone || window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(navigator.userAgent);
  if (opened || !(isIOS || isAndroid)) return;
  // iPhone の手順は、Apple の iPhone ユーザガイド (iOS 26) による。共有ボタンの場所は、Safari のタブの設定と iOS の版で変わる
  const inApp = /Line\/|Instagram|FBAN|FBAV|Twitter/i.test(navigator.userAgent); // ほかのアプリの中のブラウザ。ここからは追加できない
  const steps = isIOS
    ? [
        ...(inApp ? ['このページを Safari で開き直す(アプリの中のブラウザからは追加できません)'] : []),
        'Safari の画面の下にある「…」(または □ から ↑ が出た共有ボタン)を押す',
        '「共有」を押す(共有ボタンから開いたときは、次へ)',
        '下へスクロールして「ホーム画面に追加」を押す(見えなければ「その他」の中)',
        '「Webアプリとして開く」をオンにして「追加」を押す',
      ]
    : [...(inApp ? ['このページを Chrome で開き直す(アプリの中のブラウザからは追加できません)'] : []), 'ブラウザのメニュー(︙)を押す', '「ホーム画面に追加」を押す', '「インストール」を押す'];
  let prompt = null; // Android の Chrome などが用意する、追加の確認画面
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
  });
  window.addEventListener('appinstalled', () => ($('install').hidden = true));
  $('install').hidden = false;
  $('install-button').addEventListener('click', () => {
    if (prompt) {
      prompt.prompt();
      prompt = null;
      return;
    }
    const list = $('install-steps');
    list.hidden = !list.hidden;
    $('install-button').setAttribute('aria-expanded', String(!list.hidden));
    list.replaceChildren(...steps.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  });
})();
