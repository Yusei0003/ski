'use strict';

// 地図ライブラリが起動できない場合にも、空の地図だけを残さない。
const startup = (() => {
  function requestedResort() {
    let last;
    try {
      last = localStorage.getItem('ski:last-resort');
    } catch {}
    const asked = new URLSearchParams(location.search).get('resort');
    // iPhone のホーム画面から開くときは、追加時の URL より前回見ていたエリアを優先する。
    return (navigator.standalone && last) || asked || last;
  }

  let box, retry, message;
  let timer;
  let failed = false;

  function show(text, onRetry) {
    if (failed) return;
    clearTimeout(timer);
    box.hidden = !text;
    message.textContent = text || '';
    retry.hidden = !onRetry;
    if (text && !onRetry) timer = setTimeout(() => { retry.hidden = false; }, 12000);
  }
  function unavailable(text) {
    show(text, true);
    failed = true;
    document.getElementById('panel').hidden = true;
  }
  const scripts = [
    'src/resorts.js',
    'data/lamps.js',
    'data/jump-ground.js',
    'src/parks.js',
    'src/osm-query.js',
    'src/routes.js',
    'src/atmosphere.js',
    'src/pistes.js',
    'src/jumphill3d.js',
    'src/ground.js',
    'src/snowcover.js',
    'src/night3d.js',
    'src/app.js',
    'src/lifts3d.js',
    'src/carriers3d.js',
    'src/snow3d.js',
    'src/stars3d.js',
    'src/skiers3d.js',
    'src/effects3d.js',
    'src/speed.js',
    'src/trees3d.js',
    'src/juhyo3d.js',
    'src/landmarks3d.js',
    'src/park3d.js',
    'src/models3d.js',
    'src/buildings.js',
    'src/compare.js',
  ];

  // ニセコは、ルート用のデータとアプリのスクリプトを地図ライブラリーと並行して取得する。
  // preload は実行せず、WebGL 確認後の読み込みで同じ応答を使う。
  if (/^https?:$/.test(location.protocol) && requestedResort() === 'niseko') {
    const preloadScript = (url) => {
      const link = document.createElement('link');
      link.rel = 'preload';
      link.as = 'script';
      link.href = url;
      document.head.appendChild(link);
    };
    // app.js の readBundle と同じ時間単位の URL にして、取り直しを防ぐ。
    const hour = Math.floor(Date.now() / 3600000);
    [`data/niseko.js?h=${hour}`, 'data/niseko-courses.js', 'data/niseko-heights.js', ...scripts].forEach(preloadScript);
  }

  function loadApp() {
    box = document.getElementById('boot');
    retry = document.getElementById('retry');
    message = document.getElementById('boot-message');
    retry.addEventListener('click', () => location.reload());
    show(message.textContent);
    if (!window.maplibregl) {
      unavailable('地図のファイルが届きませんでした。通信環境を確認してください。');
      return;
    }
    window.addEventListener('error', (event) => {
      if (event.message && /WebGL|Failed to initialize|requestedAttributes/i.test(event.message)) {
        unavailable('3D地図を起動できません。WebGL 2対応のブラウザで、グラフィックアクセラレーションを有効にしてお試しください。');
      }
    }, true);
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) {
      unavailable('3D地図を起動できません。WebGL 2対応のブラウザで、グラフィックアクセラレーションを有効にしてお試しください。');
      return;
    }
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    // MapLibre 5.24: 切替でタイルを中止しても、要求側が次の処理に進むまで signal を参照できるようにする。
    // loadTile が完了時に async 処理の後始末をする。6.1 以降への移行時は削除する。
    // https://github.com/maplibre/maplibre-gl-js/issues/8004
    if (maplibregl.getVersion() === '5.24.2') {
      maplibregl.RasterTileSource.prototype.abortTile = async function (tile) {
        tile.abortController?.abort();
      };
    }
    // 並列で取得し、定義順に実行する。データの追加読込は各機能で扱う。
    startup.ready = Promise.all(scripts.map((name) => new Promise((resolve) => {
      const script = document.createElement('script');
      script.async = false;
      script.src = name;
      script.onload = () => resolve(true);
      script.onerror = () => {
        unavailable('アプリの読み込みに失敗しました。通信環境を確認してください。');
        resolve(false);
      };
      document.body.appendChild(script);
    }))).then((ok) => ok.every(Boolean) && !failed);
  }
  return { show, unavailable, loadApp };
})();
