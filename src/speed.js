// ---------------------------------------------------------------------------
// 動きの重さに合わせて、画質を自動で上げ下げする (滑走中・乗車中・空撮中と、地図を動かしている間の 1 コマの長さで決める)
//
//   ratio  … 画面の 1 点を何画素で描くか。スマホには 3 のものが多いが、2 と見分けがつかず、手間は 2 倍以上かかる
//   reach  … 木を立てる範囲 (いちばん広いときに対する割合)。0.55 より狭めると、雪面の質感と木の影も省く
//   mesh   … 地形の 1 枚を、縦横いくつに割って描くか
//   ground … 地面の写真と雪を焼き付けておく絵の細かさ (1 = 1 枚 512 画素)。進むたびに新しい地面を焼くので、細かいと一瞬止まる
// ---------------------------------------------------------------------------

const speed = (() => {
  const LEVELS = [
    { ratio: 2, reach: 1, mesh: 128, ground: 2 },
    { ratio: 2, reach: 1, mesh: 64, ground: 1.5 },
    { ratio: 1.5, reach: 1, mesh: 64, ground: 1.5 },
    { ratio: 1.5, reach: 0.7, mesh: 64, ground: 1 },
    { ratio: 1.2, reach: 0.6, mesh: 64, ground: 1 },
    { ratio: 1, reach: 0.35, mesh: 48, ground: 1 },
  ];
  const LAST = LEVELS.length - 1;
  const FAST = 21; // 1 コマがこれより短い状態が長く続いたら、1 段だけ戻してみる (ms)
  const SMOOTH = 24; // これより長い状態が続いたら、画質を下げる (ms。1 秒に 40 コマほど)
  const SAVING = 40; // 省電力モードの iPhone は、どんなに軽くても 1 秒 30 コマまでなので、そのときの基準
  const SAVED = 'ski3d:speed'; // この端末でちょうどよかった段

  // スマホは、軽い段から始めて、余裕があれば上げる
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const START = touch ? 3 : 0;
  let best = touch ? 2 : 0; // これより上には上げない (上げてまた重くなった段にもする)
  let level = START;
  try {
    const saved = Number(localStorage.getItem(SAVED) ?? START);
    if (LEVELS[saved]) level = Math.max(best, saved);
  } catch {
    // 保存できない設定のブラウザでは、毎回はじめの段から
  }

  let limit = SMOOTH;
  let last = 0;
  let slow = 0; // 重い状態が続いた時間 (ms)
  let fast = 0; // 軽い状態が続いた時間 (ms)。画質を上げた直後は負にして、様子を見る
  let mean = 16; // 最近の 1 コマの長さの平均 (ms)
  let fine = false; // 画像を作る間だけ、いちばん細かく描く

  const ratioAt = (n) => Math.min(window.devicePixelRatio || 1, LEVELS[n].ratio);
  // 画素の細かさがもともと低い画面では、変わりのない段を飛ばす
  const differs = (a, b) => ratioAt(a) !== ratioAt(b) || ['reach', 'mesh', 'ground'].some((k) => LEVELS[a][k] !== LEVELS[b][k]);

  function apply() {
    trees3d.reach = trees3d.REACH * LEVELS[level].reach;
    // 描いている途中では変えられない
    setTimeout(() => {
      const ratio = fine ? window.devicePixelRatio || 1 : ratioAt(level);
      if (map.getPixelRatio() !== ratio) map.setPixelRatio(ratio);
      fitTerrain();
      map.triggerRepaint();
    });
  }

  function set(next) {
    level = next;
    slow = 0;
    mean = 16;
    apply();
    try {
      localStorage.setItem(SAVED, String(level));
    } catch {
      // 保存できなくても、そのまま使える
    }
  }

  function move(step) {
    let next = level + step;
    while (LEVELS[next + step] && !differs(level, next)) next += step;
    if (!LEVELS[next] || !differs(level, next)) return;
    if (step > 0 && fast < 0) best = next; // 上げてみたら、また重くなった
    fast = step < 0 ? -4000 : 0;
    set(next);
  }

  // 1 コマごとに呼ぶ。moving: 続けて描き直しているか (止まっている間の間隔は数えない)
  function watch(moving) {
    const now = performance.now();
    const dt = now - last;
    last = moving ? now : 0;
    if (!moving || !api.auto || dt > 500) return;
    mean += (dt - mean) * 0.05;
    slow = Math.max(0, slow + (dt > limit ? dt : -dt));
    if (dt < FAST) fast += dt;
    else if (fast > 0) fast = Math.max(0, fast - 10 * dt); // たまに 1 コマ遅れるくらいなら、軽いとみなす
    if (slow > 1200) {
      if (level < LAST) move(1);
      else if (limit === SMOOTH && Math.abs(mean - 33.3) < 3) savePower(); // いちばん軽くしても、ちょうど 30 コマのまま
      else slow = 0;
    } else if (fast > 9000 && level > best) move(-1);
  }

  // 画質を下げても速くならないので、30 コマを普通とみなして、画質を戻す
  function savePower() {
    limit = SAVING;
    if (level > START) set(START);
  }

  // 開いた直後の、まだ描くものが少ないうちに、画面が 1 秒 30 コマに抑えられていないかを見る
  function checkPowerSaving() {
    let before = 0;
    let count = 0;
    let half = 0; // ちょうど 1/30 秒だったコマの数
    const look = (time) => {
      const dt = time - before;
      before = time;
      if (Math.abs(dt - 33.3) < 3) half++;
      if (++count < 60) requestAnimationFrame(look);
      else if (half > 40) limit = SAVING;
    };
    requestAnimationFrame(look);
  }

  // ------------------------------------------------------------------ 地図 (MapLibre) の手間を減らす
  // MapLibre 5.24 の内部の処理に手を入れている。形が変わっていたら何もしない

  // 地形を描く細かさを、今の段に合わせる
  function fitTerrain() {
    const { terrain, painter } = map;
    const rtt = painter?.renderToTexture;
    if (!terrain?._meshCache || !rtt?.pool?._tileSize) return;
    const { mesh, ground } = LEVELS[fine ? 0 : level];
    if (terrain.meshSize !== mesh) {
      for (const old of Object.values(terrain._meshCache)) old.destroy();
      terrain._meshCache = {};
      terrain.meshSize = mesh;
    }
    const size = terrain.tileManager.tileSize * ground;
    if (rtt.pool._tileSize !== size) {
      rtt.pool.destruct();
      rtt.pool = new rtt.pool.constructor(painter.context, rtt.pool._size, size);
      terrain.tileManager.freeRtt();
    }
  }

  // 地形の 1 枚ごとの絵は 30 枚までしか覚えておかれず、見える地形がそれより多いと、毎コマ全部を描き直して 10 倍近く遅くなる。
  // メモリーの許す範囲で、見えている枚数まで増やす
  const MEMORY = (touch ? 200 : 450) * 2 ** 20; // バイト
  function keepGround() {
    const rtt = map.painter?.renderToTexture;
    const prepare = rtt?.prepareForRender;
    if (!prepare || !rtt.pool?._objects || Object.hasOwn(rtt, 'prepareForRender')) return;
    rtt.prepareForRender = function (...args) {
      const groups = this._stacks?.length || 1; // 文字や立体を挟むと、1 枚の地形に絵が何枚か要る
      prepare.apply(this, args);
      const most = Math.floor(MEMORY / (this.pool._tileSize ** 2 * 8)); // 1 画素に、色と奥行きで 8 バイト
      this.pool._size = Math.max(30, this.pool._objects.length, Math.min(most, this._renderableTiles.length * groups));
    };
  }

  // 「どの写真や線が、地形のどの 1 枚に重なるか」を毎コマ計算し直しているので、見える地形が変わらない間は前の答えを使う
  function rememberOverlaps() {
    const tiles = map.terrain?.tileManager;
    const find = tiles?._getTerrainCoordsForRegularTile;
    if (!find || !tiles._renderableTilesKeys) return;
    const known = new Map();
    let keys = null;
    let shown = '';
    tiles._getTerrainCoordsForRegularTile = function (id) {
      if (keys !== this._renderableTilesKeys) {
        keys = this._renderableTilesKeys;
        const now = keys.join();
        if (now !== shown) known.clear();
        shown = now;
      }
      let found = known.get(id.key);
      if (!found) known.set(id.key, (found = find.call(this, id)));
      return found;
    };
  }

  // 山の向こうの文字を隠すために、毎回もう一度地形を描いて奥行きを調べている。文字を消している間は要らないので省く
  function skipLabelDepth() {
    const { painter } = map;
    const draw = painter?.maybeDrawDepth;
    if (!draw) return;
    painter.maybeDrawDepth = function (exact) {
      if (exact || !uiHidden) draw.call(this, exact);
    };
  }

  // 施設やエリアの印が山の陰かどうかを、印ごとに 0.1 秒おきに画面から読み取っていて、そのたびに描き終わるのを待たされる。
  // ときどき、まとめて調べる
  function checkMarkersTogether() {
    const { prototype } = maplibregl.Marker;
    const check = prototype._updateOpacity;
    if (!check) return;
    const waiting = new Set();
    let timer = 0;
    const flush = () => {
      timer = 0;
      if (uiHidden) timer = setTimeout(flush, 800);
      else {
        for (const marker of waiting) if (marker._map) check.call(marker, true);
        waiting.clear();
      }
    };
    prototype._updateOpacity = function () {
      waiting.add(this);
      timer ||= setTimeout(flush, 800);
    };
  }

  // 印の所の奥行きを読む場所が、画面の細かさを端末と変えているとずれて、山の陰でない印まで薄くなるのを直す
  function aimDepth() {
    const { terrain } = map;
    const read = terrain?.depthAtPoint;
    if (!read) return;
    terrain.depthAtPoint = function (p) {
      const k = map.getPixelRatio() / (window.devicePixelRatio || 1);
      return read.call(this, { x: p.x * k, y: p.y * k });
    };
  }

  checkMarkersTogether();
  if (map.loaded()) skipLabelDepth();
  else map.once('load', skipLabelDepth);
  map.on('terrain', () => {
    fitTerrain();
    keepGround();
    rememberOverlaps();
    aimDepth();
  });
  // 動的な読込では DOMContentLoaded が先に終わる。木などの描画機能がそろってから初期画質を適用する。
  if (typeof startup !== 'undefined' && startup.ready) {
    startup.ready.then((ok) => { if (ok) apply(); });
  } else {
    document.addEventListener('DOMContentLoaded', apply);
  }
  checkPowerSaving();

  const api = {
    watch,
    auto: true,
    get ratio() {
      return ratioAt(level);
    },
    get level() {
      return level;
    },
    get low() {
      return LEVELS[level].reach < 0.55;
    },
    // 画像を作る間だけ true にする
    set finest(on) {
      fine = on;
      apply();
    },
  };
  return api;
})();
