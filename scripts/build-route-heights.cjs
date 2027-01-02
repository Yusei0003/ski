// Node.js, Playwright, Chromium が必要。例: node scripts/build-route-heights.cjs hakuba zao
const { chromium } = require('playwright');
const { writeFile, rename } = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');

async function sample(page, id) {
  await page.evaluate((key) => selectResort(listed.find((r) => r.id === key)), id);
  await page.waitForFunction(
    (key) => current?.resort.id === key && current.routes !== null, id, { timeout: 90000 },
  );
  return page.evaluate(async () => {
    if (!current.routes.length) throw new Error('ルートがありません。コースや配信タイルを確認してください');
    const stride = 256 * 2 ** DEM_ZOOM;
    const keys = new Set();
    function collect(points) {
      for (const point of points) {
        const [x, y] = buildings3d.tileCoord(point).map((v) => Math.floor(v * 256));
        const key = y * stride + x;
        keys.add(key).add(key + 1).add(key + stride).add(key + stride + 1);
      }
    }
    // 地図に明示されない連絡点も、通常のルート計算に必要。
    await buildRunNetwork(current.features, (points) => {
      collect(points);
      return buildings3d.elevations(points);
    });
    for (const item of [...current.routes, ...current.runs, ...current.lifts]) collect(profilePoints(item));

    const tiles = new Map();
    const sorted = [...keys].sort((a, b) => a - b);
    const heights = await Promise.all(sorted.map(async (key) => {
      const x = key % stride, y = Math.floor(key / stride), col = x >> 8, row = y >> 8;
      const tileKey = row + '/' + col;
      if (!tiles.has(tileKey)) tiles.set(tileKey, ground.heights(DEM_ZOOM, col, row, true));
      return (await tiles.get(tileKey))?.[(y & 255) * 256 + (x & 255)];
    }));
    if (!heights.every(Number.isFinite)) {
      throw new Error('標高に欠損があります。既存ファイルは変更せず中断します');
    }
    return { zoom: DEM_ZOOM, keys: sorted, heights };
  });
}

function pack(keys, heights) {
  const bytes = Buffer.alloc(keys.length * 11);
  let offset = 0, prev = 0;
  keys.forEach((key, i) => {
    let delta = key - prev;
    while (delta >= 128) {
      bytes[offset++] = (delta % 128) | 128;
      delta = Math.floor(delta / 128);
    }
    bytes[offset++] = delta;
    offset = bytes.writeFloatLE(heights[i], offset);
    prev = key;
  });
  return bytes.subarray(0, offset).toString('base64');
}

async function main() {
  const requested = process.argv.slice(2);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined, headless: true });
  try {
    const page = await browser.newPage();
    await page.route('**/*-heights.js*', (route) => route.abort()); // 古い標高キャッシュを生成に使わない
    await page.route('**/three.module.min.js', (route) => route.abort());
    await page.route('**/xyz/seamlessphoto/**', (route) => route.abort());
    const url = pathToFileURL(path.join(root, 'index.html'));
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(
      () => typeof listed !== 'undefined' && typeof map !== 'undefined' && map.getSource('ski'),
      null, { timeout: 60000 },
    );
    // 表示用の雪面は不要。元の標高を読む ground.heights の経路はアプリと同じに保つ。
    await page.evaluate(() => {
      ground.mapTile = async () => { throw new DOMException('地形の描画を省略', 'AbortError'); };
    });
    const available = await page.evaluate(() => listed.map((r) => r.id));
    for (const id of requested.length ? requested : available) {
      if (!available.includes(id)) throw new Error('不明なエリア ' + id);
      const data = await sample(page, id);
      const encoded = { zoom: data.zoom, pixels: pack(data.keys, data.heights) };
      const file = path.join(root, 'data', id + '-heights.js');
      const source = '// 国土地理院の標高タイル（dem5a_png / dem_png、z14）を加工。\n' +
        '// https://maps.gsi.go.jp/development/ichiran.html\n' +
        '(window.SKI_ROUTE_HEIGHTS ||= {})[' + JSON.stringify(id) + '] = ' + JSON.stringify(encoded) + ';\n';
      await writeFile(file + '.tmp', source);
      await rename(file + '.tmp', file);
      console.log(id, data.keys.length, 'pixels', Buffer.byteLength(source), 'bytes');
    }
  } finally {
    await browser.close();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
