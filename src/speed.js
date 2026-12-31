// ---------------------------------------------------------------------------
// 動きの重さに合わせて、画質を自動で上げ下げする (滑走中・乗車中・空撮中の 1 コマの長さで決める)
//
//   ratio … 画面の 1 点を何画素で描くか。スマホには 3 のものが多いが、2 と見分けがつかず、手間は 2 倍以上かかる
//   reach … 木を立てる範囲 (いちばん広いときに対する割合)。0.55 より狭めると、雪面の質感と木の影も省く
// ---------------------------------------------------------------------------

const speed = (() => {
  const LEVELS = [
    { ratio: 2, reach: 1 },
    { ratio: 1.5, reach: 1 },
    { ratio: 1.5, reach: 0.7 },
    { ratio: 1.2, reach: 0.5 },
    { ratio: 1, reach: 0.35 },
  ];
  const SLOW = 40; // 1 コマがこれより長い状態が続いたら、画質を下げる (ms)
  const FAST = 21; // これより短い状態が長く続いたら、1 段だけ戻してみる (ms)

  let level = 0;
  let best = 0; // これより上には戻さない (戻してまた重くなった段)
  let last = 0;
  let slow = 0; // 重い状態が続いた時間 (ms)
  let fast = 0; // 軽い状態が続いた時間 (ms)。画質を戻した直後は負にして、様子を見る

  const ratioAt = (n) => Math.min(window.devicePixelRatio || 1, LEVELS[n].ratio);
  // 画素の細かさがもともと低い画面では、変わりのない段を飛ばす
  const differs = (a, b) => ratioAt(a) !== ratioAt(b) || LEVELS[a].reach !== LEVELS[b].reach;

  function move(step) {
    let next = level + step;
    while (LEVELS[next + step] && !differs(level, next)) next += step;
    if (!LEVELS[next] || !differs(level, next)) return;
    if (step > 0 && fast < 0) best = next; // 戻してみたら、また重くなった
    level = next;
    slow = 0;
    fast = step < 0 ? -4000 : 0;
    trees3d.reach = trees3d.REACH * LEVELS[level].reach;
    setTimeout(() => map.setPixelRatio(ratioAt(level))); // 描いている途中では変えられない
  }

  // 1 コマごとに呼ぶ
  function watch() {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (!api.auto || dt > 500) return; // 止まっている間は描き直さないので、長い間隔は数えない
    slow = Math.max(0, slow + (dt > SLOW ? dt : -dt));
    fast = dt < FAST ? fast + dt : Math.min(fast, 0);
    if (slow > 1200) move(1);
    else if (fast > 9000 && level > best) move(-1);
  }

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
  };
  return api;
})();
