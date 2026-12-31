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
  const scripts = ['resorts', 'parks', 'osm-query', 'routes', 'atmosphere', 'app', 'lifts3d',
    'carriers3d', 'snow3d', 'effects3d', 'trees3d', 'juhyo3d', 'landmarks3d', 'park3d', 'buildings', 'compare'];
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
    // 並列で取得し、定義順に実行する。データの追加読込は各機能で扱う。
    startup.ready = Promise.all(scripts.map((name) => new Promise((resolve) => {
      const script = document.createElement('script');
      script.async = false;
      script.src = 'src/' + name + '.js';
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
