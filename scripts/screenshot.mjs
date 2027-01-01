// 本物の地図タイルでアプリの画面を撮影する (GitHub Actions の「画面の撮影」から実行)。
//   node scripts/screenshot.mjs <URL> <出力フォルダ> <撮影内容 JSON>
// 撮影内容: [{ "name": "appi-base", "resort": "appi", "center": [経度, 緯度], "zoom": 16, "pitch": 60, "bearing": 0,
//              "season": "winter", "time": "morning|noon|evening|night", "weather": "clear|cloudy|storm", "width": 1280, "height": 800 }]
//   "eye" / "look": [経度, 緯度, 高さ] … center などの代わりに、カメラの位置と見る点を指定 (高さは起伏の強調込みの標高 m)
//   "highlight": "ヤマバト" … その名前のコースを水色で目立たせる
//   "lifts" / "peaks" / "trees": true … リフト / 有名な山 / (滑走中・乗車中の) 木の立体表示を待つ, "ride": "ビスタ" / "run": "ハヤブサ" … その名前のリフトに乗車中 / コースを滑走中 / "route": "やさしめ" (+ "area": "八方") … 頂上から麓までを滑走中の画面 (camera: pov・chase など。無ければアプリの既定, wait: 乗ってからの秒数, at: 秒数の代わりに、全長の何 % まで進んだ所か, yaw / tilt: at と一緒に使う、見回す向き)
//   "clean": true … ボタンや説明を隠す, "bare": true … アプリの「表示を消す」(名前と線も消える), "park": true … スノーパークのアイテムを待つ
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const [base, outDir, specJson] = process.argv.slice(2);
const shots = JSON.parse(specJson);
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const idle = (page, ms) =>
  page.evaluate((ms) => new Promise((r) => { const t = setTimeout(r, ms); map.once('idle', () => { clearTimeout(t); r(); }); map.triggerRepaint(); }), ms);

async function shoot(s) {
  const page = await (await browser.newContext({ viewport: { width: s.width || 1280, height: s.height || 800 }, reducedMotion: 'reduce' })).newPage();
  page.on('pageerror', (e) => console.log(`  [${s.name}] pageerror: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && console.log(`  [${s.name}] console: ${m.text()}`));
  console.log(`撮影: ${s.name}`);
  await page.goto(`${base}/index.html?resort=${s.resort}`, { timeout: 120000 });
  await page.waitForFunction(() => /スキー場 \d+ か所/.test(document.querySelector('#status')?.textContent || ''), null, { timeout: 180000 });
  if (s.buildings) await page.waitForFunction(() => buildings3d.count > 0, null, { timeout: 120000 });
  if (s.lifts) await page.waitForFunction(() => buildings3d.lifts.length > 0, null, { timeout: 120000 });
  if (s.park) await page.waitForFunction(() => buildings3d.parkReady, null, { timeout: 120000 });
  if (s.peaks) await page.waitForFunction(() => buildings3d.peaksReady, null, { timeout: 120000 });
  await page.evaluate(() => { document.getElementById('autohide-toggle').checked = false; }); // 撮影では表示を残す
  await page.evaluate(() => { speed.auto = false; }); // ソフトウェア描画は遅いので、木の範囲を自動で狭めさせない
  for (const key of ['season', 'time', 'weather']) if (s[key]) await page.$eval(`[data-${key}=${s[key]}]`, (b) => b.click());
  if (s.hidePanel) await page.evaluate(() => document.getElementById('panel').classList.add('collapsed'));
  await page.evaluate((s) => {
    const at = ([lng, lat]) => new maplibregl.LngLat(lng, lat);
    if (s.eye) {
      // 麓から山を見上げる向きでも撮れるようにする
      map.setCenterClampedToGround(false);
      map.setMaxPitch(170);
      map.jumpTo(map.calculateCameraOptionsFromTo(at(s.eye), s.eye[2], at(s.look), s.look[2]));
    } else map.jumpTo({ center: s.center, zoom: s.zoom, pitch: s.pitch ?? 60, bearing: s.bearing ?? 0 });
    if (s.highlight) setHighlight(current.runs.find((r) => r.name.includes(s.highlight)).coords);
  }, s);
  // タイルの読み込みを待つ (ソフトウェア描画なので遅い)
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(4000);
    await idle(page, 90000);
  }
  if (s.buildings) console.log(`  建物 ${await page.evaluate(() => buildings3d.count)} 棟`);
  if (s.lifts) {
    const log = await page.evaluate(() => buildings3d.lifts.map((l) => {
      const h = l.height.slice(1, -1);
      return { name: l.name, max: Math.round(Math.max(0, ...h)), over: h.filter((v) => v >= l.max - 0.1).length, n: h.length };
    }));
    console.log(`  リフト ${log.length} 本, 支柱 ${log.reduce((a, l) => a + l.n, 0)} 本`);
    console.log(`  高い支柱: ${log.sort((a, b) => b.max - a.max).slice(0, 12).map((l) => `${l.name} ${l.max}m (上限 ${l.over}/${l.n})`).join(', ')}`);
  }
  if (s.ride || s.run || s.route) {
    if (s.route) await page.waitForFunction(() => current.routes, null, { timeout: 120000 });
    await page.evaluate((s) => {
      if (s.area) focusArea(current.areas.find((a) => a.name.includes(s.area)));
      const list = s.ride ? '#lifts li' : s.route ? '#routes li' : '#runs li';
      [...document.querySelectorAll(list)].find((l) => l.textContent.includes(s.ride || s.route || s.run)).click();
    }, s);
    await page.waitForTimeout(8000);
    await idle(page, 60000);
    if (s.camera) await page.evaluate((s) => setCameraMode(s.camera), s);
    if (s.at) {
      // 描画が遅くてなかなか進まないので、指定の地点から始めて、すぐに止める。
      // カメラの真下は画面の外なので、先に真上から見て細かい地形を読み込んでおく
      await page.evaluate((s) => {
        const path = makePathSampler(selected.coords);
        map.jumpTo({ center: path.at((path.total * s.at) / 100), zoom: 15, pitch: 0 });
      }, s);
      await idle(page, 60000);
      await page.evaluate((s) => startPathTour(selected, s.at / 100).then(() => {
        tour.paused = true;
        Object.assign(freeLook, { yaw: s.yaw || 0, tilt: s.tilt || 0 }); // 見回す向き (yaw: 度, tilt: 1 で 60° 上)
      }), s);
    } else {
      await page.evaluate((s) => { speedInput.value = speedInput.max; if (!s.cardOnly) document.querySelector('.go').click(); }, s);
      await page.waitForTimeout((s.wait || 20) * 1000);
      await page.evaluate(() => tour?.kind === 'path' && !tour.paused && togglePause());
    }
    await page.waitForTimeout(15000);
    if (s.trees) await page.waitForFunction(() => trees3d.ready, null, { timeout: 120000 }).catch(() => console.log('  木の用意が終わっていません'));
    if (s.trees) console.log(`  木 ${await page.evaluate(() => trees3d.drawn)} 本`);
  }
  // 滑走中は一時停止していても描き続けるので、止めてから撮る (描画が遅いと、画面の保存が時間切れになる)
  await page.evaluate(() => { if (tour) tour.token = null; });
  await idle(page, 60000);
  if (s.bare) {
    await page.evaluate(() => { setUiHidden(true); document.getElementById('ui-hint').textContent = ''; });
    await idle(page, 60000);
  }
  if (s.clean) await page.addStyleTag({ content: '#panel, #info, #flight-hud, .maplibregl-ctrl-top-right { display: none !important; }' });
  await page.screenshot({ path: `${outDir}/${s.name}.png`, timeout: 120000 });
  await page.close();
}

// 2枚ずつ並行して撮る。1枚失敗しても残りは続け、最後に失敗を知らせる
const queue = [...shots];
let failures = 0;
const worker = async () => {
  for (let s = queue.shift(); s; s = queue.shift()) {
    await shoot(s).catch((e) => {
      failures++;
      console.log(`  [${s.name}] 失敗: ${e.message}`);
    });
  }
};
await Promise.all([worker(), worker()]);
await browser.close();
if (failures) process.exitCode = 1;
