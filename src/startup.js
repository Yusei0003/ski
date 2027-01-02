'use strict';

// 地図ライブラリが起動できない場合にも、空の地図だけを残さない。
const startup = (() => {
  const box = document.getElementById('boot');
  const retry = document.getElementById('retry');
  const message = document.getElementById('boot-message');
  let timer;
  let failed = false;
  retry.addEventListener('click', () => location.reload());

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
  show(message.textContent);
  window.addEventListener('error', (event) => {
    if (event.target instanceof HTMLScriptElement && event.target.src.includes('maplibre-gl.js')) {
      unavailable('地図のファイルが届きませんでした。通信環境を確認してください。');
    } else if (event.message && /WebGL|Failed to initialize|requestedAttributes/i.test(event.message)) {
      unavailable('3D地図を起動できません。WebGL 2対応のブラウザで、グラフィックアクセラレーションを有効にしてお試しください。');
    }
  }, true);
  // 先に WebGL を確認し、地図が使えない場合は依存する機能を起動しない。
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
  function loadApp() {
    if (failed || !window.maplibregl) {
      unavailable('地図ライブラリを読み込めませんでした。通信環境を確認してください。');
      return;
    }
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
