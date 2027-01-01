// ---------------------------------------------------------------------------
// 安比高原のふもとの建物
//
// 平面は国土地理院の航空写真と OSM、高さと色は公式サイトの写真から。空撮 2 枚は、撮った場所を計算して軒や棟の高さを測った。
// 座標は models3d.js のとおり: u は heading の向き、v はその左、z は基準の地面からの高さ (m)。
// ---------------------------------------------------------------------------

(window.SKI_MODELS ||= {}).appi = (() => {
  const LIGHT = 1.35;
  const YELLOW = '#efd65a';
  const GREY = '#b4b7ba';
  const WARM = ['#ffd48c', '#ffc673', '#f9ba62', '#ffe2b4'];
  const rectOf = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];

  // ------------------------------------------------------------------ 絵 (何度呼んでも 1 回しか作らない)

  const seams = (base, dark, pale, step) => (ctx, rect, random, w, h) => {
    rect(0, 0, w, h, base);
    for (let i = 0; i < w * 2; i++) {
      ctx.globalAlpha = 0.25;
      rect(Math.floor((random() * w) / step) * step, random() * h, step, 2 + random() * 5, random() < 0.5 ? dark : pale);
    }
    ctx.globalAlpha = 1;
    for (let x = 0; x < w; x += step) rect(x, 0, 0.05, h, dark);
  };
  // 冬の屋根: 雪をかぶり、解けたりすべり落ちたりした所だけ、地の色がまだらに出る。bare は地の見える割合
  const drift = (ctx, random, w, h, bare, color, shade) => {
    ctx.fillStyle = color;
    ctx.globalAlpha = 1 - bare * 0.35;
    ctx.fillRect(0, 0, w, h);
    const bell = () => (random() + random() + random() - 1.5) * 1.3;
    for (let i = 0; i < (w * h * bare) / 5; i++) {
      // 細かい点が集まって、縁のぎざぎざした 1 つの地肌になる
      const [x, y, size] = [random() * w, h * (1 - random() ** 1.4), 0.5 + random()];
      ctx.fillStyle = shade;
      for (let n = 0; n < 70 * size; n++) {
        const [px, py, r] = [x + bell() * 1.3 * size, y + bell() * 1.1 * size, 0.05 + random() * 0.17];
        ctx.globalAlpha = 0.35 + random() * 0.4;
        for (const dx of [0, -w, w]) ctx.fillRect(px + dx, py, r, r * (1 + 2 * random()));
      }
    }
    // ところどころの、うすい影のむら
    for (let i = 0; i < w * 2; i++) {
      ctx.fillStyle = random() < 0.5 ? '#dfe7f0' : '#fbfdff';
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.ellipse(random() * w, random() * h, 0.6 + random() * 2, 0.2 + random() * 0.5, 0, 0, 7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };
  // 横に続く窓の帯
  const ribbon = (rect, random, w, y, h, pane, glass, frame) => {
    rect(0, y, w, h, frame);
    for (let x = 0; x < w - 0.01; x += pane) rect(x + 0.04, y + 0.06, pane - 0.08, h - 0.12, glass[Math.floor(random() * glass.length)]);
  };

  function art(kit) {
    const { texture } = kit;
    const metal = seams('#9da3a8', '#82898f', '#b3b7ba', 0.6);
    texture('ap-metal', { size: [12, 12], scale: 22, draw: (c, r, n) => metal(c, r, n, 12, 12) });
    texture('ap-metal-snow', { size: [24, 12], scale: 22, draw(c, r, n) { metal(c, r, n, 24, 12); drift(c, n, 24, 12, 0.22, '#e6ebf1', '#a4abb2'); r(0, 0, 24, 0.3, '#f2f6fb'); } });
    const plum = seams('#65525c', '#4f3f49', '#77646d', 0.6);
    texture('ap-plum', { size: [12, 12], scale: 22, draw: (c, r, n) => plum(c, r, n, 12, 12) });
    texture('ap-plum-snow', { size: [30, 16], scale: 20, light: 1.15, draw(c, r, n) { plum(c, r, n, 30, 16); drift(c, n, 30, 16, 0.32, '#f1f5fa', '#7d6d78'); r(0, 0, 30, 0.5, '#f4f7fb'); } });

    texture('ap-yellow', { size: [6, 3.35], scale: 24, light: LIGHT, draw(c, r, n) {
      r(0, 0, 6, 3.35, YELLOW);
      for (let i = 0; i < 40; i++) { c.globalAlpha = 0.1; r(n() * 6, n() * 3.35, 1, 0.4, n() < 0.5 ? '#d9bd45' : '#f8e37c'); }
      c.globalAlpha = 0.5;
      r(0, 0, 6, 0.04, '#cdb44a');
      r(0, 0, 0.04, 3.35, '#d8c052');
      c.globalAlpha = 1;
    } });
    // タワー: 明るい水色の窓の帯が 1 階ごとに続く
    const T = [14.4, 13.4];
    texture('ap-tower', {
      size: T, scale: 44, light: LIGHT,
      draw(c, r, n) {
        r(0, 0, ...T, YELLOW);
        for (let f = 0; f < 4; f++) {
          ribbon(r, n, T[0], f * 3.35 + 0.1, 1.75, 1.2, ['#8ba9b6', '#a5bdc5', '#c4d1d2', '#7793a1', '#b4c6ca'], '#e4e6df');
          for (let x = 3.6; x <= T[0]; x += 3.6) r(x - 0.07, f * 3.35 + 0.1, 0.14, 1.75, '#dcd9c8');
          r(0, f * 3.35 + 2.6, T[0], 0.03, '#d6bd4e');
        }
      },
      glow(c, r, n) {
        for (let f = 0; f < 4; f++) for (let x = 0; x < T[0]; x += 3.6) if (n() < 0.45) for (let k = 0; k < 3; k++) r(x + k * 1.2 + 0.05, f * 3.35 + 0.18, 1.1, 1.6, WARM[(f + k) % 4]);
      },
    });
    texture('ap-slot', { size: [2.4, 1.6], scale: 30, light: LIGHT, draw(c, r) { r(0, 0, 2.4, 1.6, YELLOW); r(0, 0.1, 2.4, 1.3, '#4a4a3c'); for (const x of [0, 0.8, 1.6]) r(x, 0.1, 0.1, 1.3, '#8b845a'); } });
    // 本館: 細くて暗い窓の帯
    const M = [14.4, 13.6];
    texture('ap-main', {
      size: M, scale: 44, light: LIGHT,
      draw(c, r, n) {
        r(0, 0, ...M, YELLOW);
        for (let f = 0; f < 4; f++) {
          ribbon(r, n, M[0], f * 3.4 + 0.95, 1.2, 1.2, ['#3f4a50', '#54626a', '#2f383d', '#7b8a90'], '#8c8b74');
          r(0, f * 3.4 + 0.1, M[0], 0.05, '#dfd08a');
        }
      },
      glow(c, r, n) {
        for (let f = 0; f < 4; f++) for (let x = 0; x < M[0]; x += 2.4) if (n() < 0.5) for (let k = 0; k < 2; k++) r(x + k * 1.2 + 0.05, f * 3.4 + 1, 1.1, 1.1, WARM[(f + k) % 4]);
      },
    });
    // 本館の妻: まん中に 2 つずつの四角い窓、上に灰色のがらり
    texture('ap-main-end', {
      size: [20, 32], scale: 26, light: LIGHT, repeat: false,
      draw(c, r, n) {
        r(0, 0, 20, 32, YELLOW);
        for (let f = 1; f < 8; f++) r(0, f * 3.4 + 0.35, 20, 0.14, '#f3efdf');
        for (let f = 2; f < 7; f++) for (const x of [7.6, 10.4]) { r(x - 0.1, f * 3.4 + 0.85, 2.2, 1.6, '#eceade'); r(x, f * 3.4 + 0.95, 2, 1.4, n() < 0.5 ? '#5b7479' : '#43565c'); }
        r(8, 25.6, 4, 2.1, '#a9aca8');
        for (let y = 25.7; y < 27.6; y += 0.25) r(8, y, 4, 0.06, '#878b88');
      },
      glow(c, r) { for (let f = 2; f < 7; f++) if (f % 2) r(7.6, f * 3.4 + 0.95, 2, 1.4, WARM[f % 4]); },
    });
    texture('ap-panel', { size: [7.2, 4.8], scale: 26, light: 1.25, draw(c, r) { r(0, 0, 7.2, 4.8, '#b3b5b7'); for (let y = 0; y < 4.8; y += 1.2) r(0, y, 7.2, 0.05, '#83878b'); for (const x of [0, 2.4, 4.8]) r(x, 0, 0.05, 4.8, '#8f9397'); } });
    // 縦書きの APPI (字は右へ寝かせてある)
    for (const [key, ink] of [['ap-word-dark', '#33383a'], ['ap-word-pale', '#e9eee4']]) {
      texture(key, { size: [7, 13], scale: 24, light: LIGHT, repeat: false, draw(c, r) {
        r(0, 0, 7, 13, YELLOW);
        c.save();
        c.translate(3.5, 11.9);
        c.rotate(-Math.PI / 2);
        c.scale(1, -1);
        c.fillStyle = ink;
        c.font = '900 3.1px Arial, Helvetica, sans-serif';
        c.textBaseline = 'middle';
        c.scale(1.12, 1);
        c.fillText('APPI', 0, 0.1);
        c.restore();
      } });
    }
    // コンクリートの低い建物
    texture('ap-concrete', { size: [6, 3], scale: 24, light: 1.35, draw(c, r, n) { r(0, 0, 6, 3, '#bdbcb7'); for (let i = 0; i < 50; i++) { c.globalAlpha = 0.12; r(n() * 6, n() * 3, 0.9, 0.9, n() < 0.5 ? '#9a9a96' : '#d6d5d0'); } c.globalAlpha = 0.5; r(0, 0, 6, 0.05, '#8d8d89'); r(0, 0, 0.05, 3, '#8d8d89'); c.globalAlpha = 1; } });
    texture('ap-glass', { size: [6, 4], scale: 30, light: 1.1, draw(c, r, n) { r(0, 0, 6, 4, '#c9ccc9'); for (const x of [0, 1.5, 3, 4.5]) for (const y of [0, 2]) r(x + 0.06, y + 0.06, 1.38, 1.88, ['#39464e', '#4a5a63', '#6b7d86'][Math.floor(n() * 3)]); }, glow(c, r) { for (const x of [0, 1.5, 3, 4.5]) r(x + 0.06, 0.06, 1.38, 1.88, '#e8b66a'); } });
    // リゾートセンター: うす紫がかった灰色の壁と、小さな四角い窓
    const wall = (r, w) => { r(0, 0, w, 8, '#c3bec8'); for (let x = 0; x < w; x += 1.5) r(x, 0, 0.04, 8, '#aaa5b1'); r(0, 3.7, w, 0.06, '#a39eaa'); };
    texture('ap-center', {
      size: [18, 8], scale: 30, light: LIGHT,
      draw(c, r) {
        wall(r, 18);
        for (const [x, w] of [[1.4, 1.6], [5, 2], [5.9, 0], [9.4, 0.8], [10.6, 0.8], [13.6, 1.4], [15.6, 1.4]]) if (w) { r(x - 0.08, 4.9, w + 0.16, 1.5, '#e6e2e6'); r(x, 4.98, w, 1.34, '#3e444c'); }
        r(1, 0.4, 5.4, 2.4, '#35373d');
        for (let x = 1; x < 6.4; x += 0.9) r(x, 0.4, 0.07, 2.4, '#8c8a90');
        for (const x of [8.2, 9.8, 13]) r(x, 1.2, 1, 1.3, '#3e444c');
      },
      glow(c, r) { r(1.1, 0.5, 5.2, 2.2, '#c98f45'); for (const x of [5, 13.6]) r(x, 5, 1.4, 1.3, '#f0bd72'); },
    });
    texture('ap-center-plain', { size: [18, 8], scale: 24, light: LIGHT, draw: (c, r) => { wall(r, 18); for (const x of [4, 7, 12]) r(x, 5, 1, 1.1, '#3e444c'); } });
    texture('ap-louver', { size: [1.3, 2.6], scale: 30, draw(c, r) { r(0, 0, 1.3, 2.6, '#3b322f'); r(0.28, 0.35, 0.74, 1.9, '#8d8175'); r(0.34, 0.42, 0.62, 1.76, '#1d1a1b'); } });
    texture('ap-timber', { size: [3, 3], scale: 26, draw(c, r, n) { r(0, 0, 3, 3, '#2a2322'); for (let x = 0; x < 3; x += 0.5) r(x, 0, 0.1, 3, '#51423b'); for (const y of [0, 1.5]) r(0, y, 3, 0.16, '#5c4b42'); for (let i = 0; i < 6; i++) r(0.1 + Math.floor(n() * 6) * 0.5, 0.2, 0.4, 1.2, '#4c5960'); }, glow(c, r) { for (let x = 0.1; x < 3; x += 0.5) r(x, 0.2, 0.36, 1.2, '#d99a4c'); } });
    texture('ap-blue', { size: [6, 6], scale: 22, light: 1.25, draw(c, r) { r(0, 0, 6, 6, '#3f7fc4'); for (let x = 0; x < 6; x += 0.4) r(x, 0, 0.1, 6, '#3571b3'); } });
    // 黄色い別館: 四角い窓が並ぶ
    texture('ap-annex', {
      size: [14, 12.8], scale: 34, light: LIGHT,
      draw(c, r, n) {
        r(0, 0, 14, 12.8, '#ecd650');
        for (let f = 0; f < 4; f++) {
          r(0, f * 3.2 + 0.25, 14, 0.12, '#c9c08a');
          for (let x = 1; x < 14; x += 3.5) { r(x - 0.1, f * 3.2 + 1, 1.75, 1.6, '#eef0ea'); r(x, f * 3.2 + 1.1, 0.72, 1.4, n() < 0.5 ? '#47616c' : '#6f8791'); r(x + 0.82, f * 3.2 + 1.1, 0.72, 1.4, n() < 0.5 ? '#3b5561' : '#8fa3aa'); }
        }
      },
      glow(c, r, n) { for (let f = 0; f < 4; f++) for (let x = 1; x < 14; x += 3.5) if (n() < 0.5) { r(x, f * 3.2 + 1.1, 0.72, 1.4, WARM[f]); r(x + 0.82, f * 3.2 + 1.1, 0.72, 1.4, WARM[f]); } },
    });
    // れんがの棟
    const brick = (c, r, n, w, h) => { r(0, 0, w, h, '#96563f'); for (let y = 0; y < h; y += 0.3) for (let i = 0; i < w / 1.2; i++) { c.globalAlpha = 0.35; r(n() * w, y, 0.5, 0.26, ['#7f4533', '#a8654b', '#8c4f3c'][Math.floor(n() * 3)]); } c.globalAlpha = 1; };
    texture('ap-brick', { size: [12, 9], scale: 22, light: 1.25, draw: (c, r, n) => { brick(c, r, n, 12, 9); for (const y of [0, 3, 6]) r(0, y, 12, 0.13, '#d9c9b8'); } });
    texture('ap-brick-win', {
      size: [14, 12], scale: 34, light: 1.25,
      draw(c, r, n) {
        brick(c, r, n, 14, 12);
        for (let f = 0; f < 4; f++) {
          r(0, f * 3, 14, 0.13, '#d9c9b8');
          for (const x of [1, 8]) { r(x - 0.08, f * 3 + 0.95, 5.16, 1.45, '#e8e6e0'); for (let k = 0; k < 4; k++) r(x + k * 1.25 + 0.04, f * 3 + 1.03, 1.17, 1.29, ['#5d7886', '#7f98a3', '#415964'][Math.floor(n() * 3)]); }
        }
      },
      glow(c, r, n) { for (let f = 0; f < 4; f++) for (const x of [1, 8]) if (n() < 0.35) for (let k = 0; k < 4; k++) r(x + k * 1.25 + 0.04, f * 3 + 1.03, 1.17, 1.29, WARM[k]); },
    });
    const slate = seams('#43474b', '#33373a', '#53575b', 0.9);
    texture('ap-slate', { size: [9, 9], scale: 20, draw: (c, r, n) => slate(c, r, n, 9, 9) });
    texture('ap-slate-snow', { size: [18, 9], scale: 20, draw(c, r, n) { slate(c, r, n, 18, 9); drift(c, n, 18, 9, 0.5, '#eef3f8', '#4d5154'); r(0, 0, 18, 0.4, '#f2f6fb'); } });
    // とがった屋根窓: 白い縁の家形
    texture('ap-dormer', { size: [3, 3.4], scale: 40, light: 1.2, repeat: false, draw(c, r) {
      c.fillStyle = '#eceae4';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(3, 0); c.lineTo(3, 1.6); c.lineTo(1.5, 3.4); c.lineTo(0, 1.6); c.fill();
      r(0.4, 0.3, 2.2, 1.5, '#4b5f6b');
      c.fillStyle = '#4b5f6b';
      c.beginPath(); c.moveTo(0.4, 1.8); c.lineTo(2.6, 1.8); c.lineTo(1.5, 3); c.fill();
      r(1.45, 0.3, 0.1, 2.5, '#eceae4'); r(0.4, 1.7, 2.2, 0.1, '#eceae4');
    }, glow(c, r) { r(0.4, 0.3, 1, 1.4, WARM[0]); r(1.6, 0.3, 1, 1.4, WARM[1]); } });
    // 牧場側の、うす緑の 4 階建て
    texture('ap-mint', {
      size: [9, 6.2], scale: 32, light: LIGHT,
      draw(c, r) { r(0, 0, 9, 6.2, '#c9d9cb'); for (let y = 0; y < 6.2; y += 0.31) r(0, y, 9, 0.03, '#b3c6b7'); for (const y of [0, 3.1]) for (const x of [1, 3.7, 6.6]) { r(x - 0.1, y + 0.9, 1.5, 1.5, '#f1f3ef'); r(x, y + 1, 1.3, 1.3, '#4d6069'); } },
      glow(c, r) { r(1, 1, 1.3, 1.3, WARM[0]); r(6.6, 4.1, 1.3, 1.3, WARM[1]); },
    });
    // 濃い緑のインターコンチネンタル
    texture('ap-ic', {
      size: [10, 11.1], scale: 32, light: 1.25,
      draw(c, r, n) {
        r(0, 0, 10, 11.1, '#2f4743');
        for (let f = 0; f < 3; f++) {
          r(0.15, f * 3.7 + 0.35, 9.7, 2.75, '#1f2a2a');
          for (let x = 0.3; x < 9.6; x += 2.4) { r(x, f * 3.7 + 0.35, 2.2, 2.6, ['#4b5f66', '#627982', '#394c52'][Math.floor(n() * 3)]); r(x + 1.05, f * 3.7 + 0.35, 0.08, 2.6, '#22302f'); }
          r(4.8, f * 3.7 + 0.3, 0.45, 2.9, f === 1 ? '#d9b02e' : '#8a5a3c');
          r(0, f * 3.7 + 1.15, 10, 0.07, '#9fb0ab');
          for (let x = 0; x < 10; x += 0.5) r(x, f * 3.7 + 0.35, 0.03, 0.85, '#7c8f8a');
        }
      },
      glow(c, r, n) { for (let f = 0; f < 3; f++) for (let x = 0.3; x < 9.6; x += 2.4) if (n() < 0.55) r(x, f * 3.7 + 0.45, 2.1, 2.4, WARM[f]); },
    });
    texture('ap-ic-end', { size: [6, 3.7], scale: 30, light: 1.25, draw(c, r, n) { r(0, 0, 6, 3.7, '#2f4743'); for (let x = 0.2; x < 6; x += 1.45) r(x, 0.3, 1.3, 2.8, ['#4b5f66', '#627982', '#394c52'][Math.floor(n() * 3)]); }, glow(c, r) { for (let x = 0.2; x < 6; x += 1.45) r(x, 0.3, 1.3, 2.8, '#d9a050'); } });
  }

  // ------------------------------------------------------------------ よく使う形

  const METAL = { paint: 'ap-metal', snowy: 'ap-metal-snow', edge: '#8d9398', under: '#77766f', thick: 0.3 };
  const PLUM = { paint: 'ap-plum', snowy: 'ap-plum-snow', edge: '#4b3c42', under: '#463c3a', thick: 0.35 };
  const SLATE = { paint: 'ap-slate', snowy: 'ap-slate-snow', edge: '#3a3d40', under: '#3a3330', thick: 0.25 };
  const snowOr = (kit, color) => (kit.winter ? kit.SNOW : color);

  // 切妻の建物。棟は axis の向き。wall は壁の絵、end は妻の絵 (無ければ wall)
  function block(kit, { u0, u1, v0, v1, axis = 'u', eave, ridge, foot = -3, wall, ref = 0, shift = 0, end, over = 0.8, roof }) {
    const { walls, face, gable } = kit;
    walls(rectOf(u0, u1, v0, v1), foot, eave, { paint: wall, ref, shift });
    const [a0, a1, b0, b1] = axis === 'u' ? [u0, u1, v0, v1] : [v0, v1, u0, u1];
    const mid = (b0 + b1) / 2;
    const half = (b1 - b0) / 2;
    const drop = ((ridge - eave) / half) * over;
    gable({ axis, from: a0 - over * 0.6, to: a1 + over * 0.6, mid, half: half + over, eave: eave - drop, ridge, ...roof });
    for (const [a, out] of [[a0, -1], [a1, 1]]) {
      const p = (b, z) => (axis === 'u' ? [a, b, z] : [b, a, z]);
      const paint = end?.paint || wall;
      const uv = end?.uv || ((b, z) => [b - b0, z - ref]);
      face([p(b0, eave), p(b1, eave), p(mid, ridge)], { paint, out: axis === 'u' ? [out, 0, 0] : [0, out, 0], uv: [uv(b0, eave), uv(b1, eave), uv(mid, ridge)] });
    }
    return { mid, half, slope: (ridge - eave) / half };
  }

  // とがった屋根窓: side 側の屋根の、軒から内へ d の所に立つ
  function dormer(kit, { u, side, at, z, back, width = 3, height = 3.4, paint = 'ap-dormer', roof = SLATE, body = '#7d4838' }) {
    const { face, slope } = kit;
    const [w, h] = [width / 2, height];
    const low = h * 0.47;
    face([[u - w, at, z], [u + w, at, z], [u + w, at, z + low], [u, at, z + h], [u - w, at, z + low]], { paint, out: [0, side, 0], uv: [[0, 0], [3, 0], [3, 1.6], [1.5, 3.4], [0, 1.6]] });
    for (const s of [-1, 1]) {
      const inner = at - side * back;
      face([[u + s * w, at, z], [u + s * w, at, z + low], [u + s * w, inner, z + low]], { color: body, out: [s, 0, 0] });
      slope([u + s * (w + 0.25), at + side * 0.3, z + low - 0.25], [u + s * (w + 0.25), inner, z + low - 0.25], [u, inner, z + h], [u, at + side * 0.3, z + h], { ...roof, thick: 0.12 });
    }
  }

  // ------------------------------------------------------------------ 建物

  const tower = {
    name: 'タワー',
    at: [140.969458, 40.002411],
    heading: 120.6,
    replaces: [261303581],
    levels: { ground: [[-15, 14], [0, 14], [15, 14]] },
    clear: [[[-30, -12], [30, -12], [30, 12], [-30, 12]]],
    pois: [{ kind: 'hotel', name: 'ANAクラウンプラザリゾート安比高原', at: [0, 0] }],
    build(kit) {
      art(kit);
      const { wall, slope, box, close, face, beam } = kit;
      const [EAVE, RIDGE] = [66.5, 79];
      const ring = [[27, 0], [17.6, 9.3], [-17.6, 9.3], [-27, 0], [-17.6, -9.3], [17.6, -9.3]];
      const top = (p) => (p[1] ? EAVE : RIDGE);
      let shift = 0;
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % 6];
        const row = { shift };
        wall(p, q, -3, 8.9, { paint: 'ap-yellow', ...row });
        wall(p, q, 8.9, 62.5, { paint: 'ap-tower', ref: 8.9, ...row });
        wall(p, q, 62.5, [top(p), top(q)], { paint: 'ap-yellow', ref: 62.5, ...row });
        // 最上階の細い窓は、広い面と、そのすぐ横だけ
        const wide = i === 1 || i === 4;
        const [a, b] = wide ? [0, 1] : p[1] ? [0, 0.62] : [0.38, 1];
        const off = (t, d = 0.04) => [p[0] + (q[0] - p[0]) * t + ((q[1] - p[1]) * d) / 13, p[1] + (q[1] - p[1]) * t - ((q[0] - p[0]) * d) / 13];
        wall(off(a), off(b), 63, 64.6, { paint: 'ap-slot', ref: 63 });
        shift += Math.hypot(q[0] - p[0], q[1] - p[1]);
      });
      for (const s of [1, -1]) slope([-18, s * 9.8, EAVE - 0.6], [18, s * 9.8, EAVE - 0.6], [27.3, 0, RIDGE], [-27.3, 0, RIDGE], METAL);
      // 足元の入口やひさし
      close(() => {
        box(-12, -4, 9.3, 9.45, 0, 3.4, '#3c3f3c');
        box(9, 11.6, 9.3, 9.4, 1, 5, '#55503a');
        wall([-15, -9.35], [2, -9.35], 0.4, 4.4, { paint: 'ap-glass' });
        box(-16, 3, -12.2, -9.3, 4.4, 5, '#c9c7c0', snowOr(kit, '#a9a8a3'), { under: true });
        for (const u of [-15, -9, -3, 2.4]) beam([u, -11.9, -1], [u, -11.9, 4.4], 0.6, '#d8d4c8');
        face([[-26, 0.3, 0], [-26, -0.3, 0], [-26, -0.3, 3], [-26, 0.3, 3]], { color: '#3c3f3c', out: [-1, 0, 0] });
      });
      // 北西の低い増築
      box(16, 40, 19.5, 31, -3, 4.2, '#c9c5c8', snowOr(kit, '#a3a0a3'));
      box(-2, 22, 18.5, 22, -3, 3.4, '#b9b4b6', snowOr(kit, '#7a6a73'));
    },
  };

  const main = {
    name: '本館',
    at: [140.968166, 40.002288], // OSM の輪郭を、航空写真に合わせて 6m 北西へ
    heading: 303.4,
    replaces: [261303587],
    levels: { front: [[-20, -38], [-35, -37], [0, -38]], back: [[20, 2], [35, 2], [48, 2]] },
    clear: [[[-52, -36], [9, -36], [9, 4], [55, 4], [55, 28], [-2, 28], [-2, 40], [-20, 40], [-28, 18], [-28, 4], [-52, -12]]],
    build(kit) {
      const { wall, walls, flat, box, face, slope, level, close, beam } = kit;
      level('front');
      const end = (b0, b1, low, high) => ({ paint: 'ap-main-end', uv: (b, z) => [((b - b0) / (b1 - b0)) * 20, ((z - low) / (high - low)) * 7 + 24.2] });
      const [A, B] = [{ u0: -50, u1: 5.5, v0: -33.4, v1: -14.2, eave: 23.6, ridge: 31.2 }, { u0: -12, u1: 51.5, v0: 3.8, v1: 24.4, eave: 28.9, ridge: 36.5 }];
      const rows = { paint: 'ap-main' };
      for (const [w, ref] of [[A, 0.6], [B, 4.6]]) {
        // 妻の側の壁は専用の絵にするので、長い側だけ窓の帯
        const g = block(kit, { ...w, wall: 'ap-main', ref, foot: w.eave, roof: METAL, end: end(w.v0, w.v1, w.eave, w.ridge) });
        for (const [p, q] of [[[w.u0, w.v0], [w.u1, w.v0]], [[w.u1, w.v1], [w.u0, w.v1]]]) {
          wall(p, q, -6, ref + 6.6, { paint: 'ap-yellow' });
          wall(p, q, ref + 6.6, w.eave, { ...rows, ref: ref + 6.6 - 3.4 * 2 });
        }
        for (const [u, out] of [[w.u0, -1], [w.u1, 1]]) {
          face([[u, w.v0, -6], [u, w.v1, -6], [u, w.v1, w.eave], [u, w.v0, w.eave]], { paint: 'ap-main-end', out: [out, 0, 0], uv: [[0, 0], [20, 0], [20, 24.2], [0, 24.2]] });
        }
        // 屋根に開いた細い窓
        const side = w === A ? 1 : -1;
        const edge = side > 0 ? w.v1 : w.v0;
        const p = (d, lift) => [edge - side * d, w.eave + g.slope * d + lift];
        for (const u of w === A ? [-45, -38, -30, -22.5, -15] : [8, 15.5, 23, 31, 38.5, 46]) {
          const [[v0, z0], [v1, z1]] = [p(1.1, 0.5), p(2.5, 0.5)];
          face([[u - 1.3, v0, z0], [u + 1.3, v0, z0], [u + 2, v1, z1], [u - 2, v1, z1]], { color: '#24282b', out: [0, side, 1] });
          slope([u - 2.1, edge - side * 1.9, w.eave + g.slope * 1.9 + 0.9], [u + 2.1, edge - side * 1.9, w.eave + g.slope * 1.9 + 0.9], [u + 2.1, edge - side * 3.2, w.eave + g.slope * 3.2 + 0.4], [u - 2.1, edge - side * 3.2, w.eave + g.slope * 3.2 + 0.4], { ...METAL, thick: 0.15, snow: 0.2 });
        }
      }
      box(-7, -2.4, -19.5, -15, 22, 28.6, '#aeb2b3', snowOr(kit, '#9a9fa2')); // 屋根の上の機械室
      box(-46, -44.6, -24.6, -23.2, 28, 33.4, '#8f9294');
      // 2 つの棟のあいだ
      for (const [p, q] of [[[5.5, -14.2], [5.5, 3.8]], [[-7, 3.8], [-7, -14.2]]]) {
        wall(p, q, -6, 7.2, { paint: 'ap-yellow' });
        wall(p, q, 7.2, 26, { ...rows, ref: 0.4 });
      }
      flat(rectOf(-7, 5.5, -14.2, 3.8), 26, { color: snowOr(kit, '#8f979e') });
      // エレベーター塔: 灰色の芯に、黄色い肩が 3 方から付く
      const [u0, u1, v0, v1] = [-16.6, -8.2, 8.4, 15.6];
      walls(rectOf(u0, u1, v0, v1), 0, 52.2, { paint: 'ap-panel' });
      flat(rectOf(u0, u1, v0, v1), 52.2, { color: snowOr(kit, '#85898c') });
      box(u0 + 1.5, u0 + 4.5, v0 - 0.05, v0, 46.5, 51.6, '#3b4038');
      box(u0 - 0.05, u0, v0 + 1.4, v0 + 4, 46.5, 51.6, '#4b4f4a');
      const word = (p, q, paint) => wall(p, q, 27, 40, { paint, ref: 27 });
      const c = 1.2;
      for (const [a, b, paint] of [[[u0 - c, v0 - c], [u1 + c, v0 - c], 'ap-word-pale'], [[u1 + c, v0 - c], [u1 + c, v1 - 1], null], [[u0 - c, v1 - 1], [u0 - c, v0 - c], 'ap-word-dark']]) {
        wall(a, b, 0, 27, { paint: 'ap-yellow' });
        if (!paint) wall(a, b, 27, 40, { paint: 'ap-yellow' });
        else {
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          const at = (d) => [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len];
          const from = paint === 'ap-word-pale' ? len - 7 : Math.max(0, len - 7.6);
          if (from > 0) wall(a, at(from), 27, 40, { paint: 'ap-yellow' });
          word(at(from), at(Math.min(len, from + 7)), paint);
          if (from + 7 < len) wall(at(from + 7), b, 27, 40, { paint: 'ap-yellow' });
        }
      }
      wall([u1 + c, v1 - 1], [u1, v1 - 1], 0, 40, { paint: 'ap-yellow' });
      wall([u0, v1 - 1], [u0 - c, v1 - 1], 0, 40, { paint: 'ap-yellow' });
      for (const [a, b, d, e] of [[[u0 - c, v0 - c], [u1 + c, v0 - c], [u1, v0], [u0, v0]], [[u1 + c, v0 - c], [u1 + c, v1 - 1], [u1, v1 - 1], [u1, v0]], [[u0 - c, v1 - 1], [u0 - c, v0 - c], [u0, v0], [u0, v1 - 1]]]) {
        face([[...a, 40], [...b, 40], [...d, 42.4], [...e, 42.4]], { color: snowOr(kit, '#f0e08e'), out: [0, 0, 1] });
      }
      close(() => {
        beam([u0 + 2, v0 + 3, 52], [u0 + 2, v0 + 3, 58], 0.12, '#8b9093');
        beam([u1 - 2, v0 + 3, 52], [u1 - 2, v0 + 3, 55.5], 0.12, '#8b9093');
      });
      // ゲレンデ側の、コンクリートのロビー
      level('back', 0.5);
      const lobby = [[-28.5, 8], [-19.5, -0.5], [-7, -0.5], [-7, 24.5], [-19.5, 24.5], [-28.5, 15.5]];
      const lounge = rectOf(-19.5, -3, 24.4, 37);
      for (const [ring, h] of [[lobby, 5.6], [lounge, 4.4]]) {
        walls(ring, -5, h, { paint: 'ap-concrete' });
        flat(ring, h, { color: snowOr(kit, '#8d9094') });
      }
      close(() => {
        wall([-28.55, 15.4], [-28.55, 8.1], 0.8, 3.6, { paint: 'ap-glass' });
        wall([-3.5, 37.05], [-19, 37.05], 0.6, 3.4, { paint: 'ap-glass' });
      });
      slope([-21, 24, 5.4], [-4, 24, 5.4], [-4, 18.5, 8.6], [-21, 18.5, 8.6], { color: '#59676f', thick: 0.2, cap: true, edge: '#c6c9c9', snow: 0 });
      // 北東の玄関: 青いガラスのとんがり屋根
      level('front');
      const [cu, cv, r, e, z] = [15, -12, 4, 4.4, 11.4];
      const base = rectOf(cu - r, cu + r, cv - r, cv + r);
      base.forEach((p, i) => face([[...p, e], [...base[(i + 1) % 4], e], [cu, cv, z]], { color: kit.winter ? '#8fb4d8' : '#6a97c4', out: [(p[0] + base[(i + 1) % 4][0]) / 2 - cu, (p[1] + base[(i + 1) % 4][1]) / 2 - cv, 2] }));
      walls(base, 0, e, { paint: 'ap-glass' });
      box(5.5, 20, -14, -5, 0, 4, '#c8c5bd', snowOr(kit, '#a9a7a1'));
    },
  };

  // 温泉とスポーツクラブ (タワーと本館のあいだの低い建物)。向きはタワーと同じ
  const spa = {
    name: '温泉・スポーツクラブ',
    at: [140.9694808, 40.0023985],
    heading: 120.6,
    replaces: [261303582, 261303585],
    levels: { ground: [[-30, -45], [-45, 6], [5, -38]] },
    clear: [[[-76, -40], [-20, -50], [8, -36], [8, -20], [-28, 6], [-60, 2]]],
    build(kit) {
      const { walls, flat, face, box, close } = kit;
      // 四角を斜めに置いた、ゆるい寄せ棟の大屋根
      const ring = [[-38.5, -19.5], [-54, -1], [-72, -16], [-56, -35]];
      walls(ring, -3, 6, { paint: 'ap-concrete' });
      const top = [-55.2, -17.8];
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % 4];
        face([[...p, 6], [...q, 6], [...top, 9]], { color: snowOr(kit, '#a59b9a'), out: [0, 0, 1] });
      });
      // 扇形のスポーツクラブ。南西がガラスの曲面
      const arc = [[3.4, -29], [1.8, -33.2], [-1.4, -37.4], [-5.6, -41], [-10.2, -44], [-15.4, -46.3]];
      const club = [[-15.4, -46.3], [-21, -39.2], [-20.6, -30.8], [-22.4, -28.2], [-14, -20.4], [-12.4, -21.9], [-3.4, -22.1], [3.4, -29]];
      const roof = [...arc].reverse().concat([[-3.4, -22.1], [-12.4, -21.9], [-14, -20.4], [-22.4, -28.2], [-21, -39.2]]);
      flat(roof, 8.4, { color: snowOr(kit, '#9da4a8') });
      for (let i = 0; i + 1 < club.length; i++) kit.wall(club[i + 1], club[i], -3, 8.4, { paint: 'ap-concrete' });
      for (let i = 0; i + 1 < arc.length; i++) {
        kit.wall(arc[i + 1], arc[i], -3, 1, { color: '#b9b8b3' });
        kit.wall(arc[i + 1], arc[i], 1, 5.6, { paint: 'ap-glass', ref: 1 });
        kit.wall(arc[i + 1], arc[i], 5.6, 8.9, { paint: 'ap-panel', ref: 5.6 });
      }
      for (const [x, y] of [[-25.5, -25], [-25.6, -34.5]]) {
        const d = 5.4;
        const r = [[x + d, y], [x, y + d], [x - d, y], [x, y - d]];
        walls(r, -3, 5, { paint: 'ap-concrete' });
        flat(r, 5, { color: snowOr(kit, '#8a8f94') });
      }
      // ゲレンデへ出る、くさび形の白い屋根
      const wedge = [[2.5, -19], [9.4, -30.5], [13, -19]];
      walls([[2.5, -19], [9.4, -30.5], [13, -19]], -2, 4, { paint: 'ap-glass' });
      face(wedge.map((p) => [...p, 4.4]), { color: snowOr(kit, '#e6e3dd'), out: [0, 0, 1] });
      // 連絡通路と、青いとんがり屋根の入口
      box(-39, -28, -10.5, -3, -3, 5, '#c8c6c0', snowOr(kit, '#8a8f94'));
      close(() => box(-39.3, -39, -9.5, -4, 0.5, 3.6, '#3d484d'));
      const c = [-37, -2.5];
      const r = 4;
      const b = [[c[0] + r, c[1]], [c[0], c[1] + r], [c[0] - r, c[1]], [c[0], c[1] - r]];
      walls(b, -3, 4.6, { paint: 'ap-concrete' });
      b.forEach((p, i) => face([[...p, 4.6], [...b[(i + 1) % 4], 4.6], [...c, 9.6]], { color: snowOr(kit, '#7d9ab0'), out: [0, 0, 1] }));
    },
  };

  const center = {
    name: 'リゾートセンター',
    at: [140.970592, 40.002288],
    heading: 125,
    replaces: [261303590],
    levels: { ground: [[-40, 20], [-20, 20], [20, 20], [40, 20]] },
    clear: [[[-60, -24], [66, -24], [66, 30], [-60, 30]]],
    pois: [{ kind: 'info', name: '安比高原リゾートセンター', at: [0, 0] }],
    build(kit) {
      const { walls, wall, flat, box, face, gable, slope, close, beam } = kit;
      const [u0, u1, v0, v1, eave, ridge] = [-55.5, 55.5, -13, 11.6, 7.8, 15];
      const B = { u0, u1, v0, v1, eave, ridge };
      block(kit, { ...B, wall: 'ap-center', roof: PLUM, over: 1 });
      // 屋根の上の、格子の付いた長い箱
      const ridgeBox = (a, b) => {
        walls(rectOf(a, b, -3.4, 1.8), 13.2, 17, { paint: 'ap-louver', ref: 14 });
        box(a - 0.5, b + 0.5, -4, 2.4, 17, 17.5, '#40332f', snowOr(kit, '#4e3f42'), { under: true });
      };
      ridgeBox(-48, -30);
      ridgeBox(26.5, 33);
      // 白い煙突とアンテナ
      box(35.4, 37.2, -0.9, 0.9, 12, 22, '#b9babb', snowOr(kit, '#9c9d9e'));
      close(() => {
        beam([36.3, 0, 22], [36.3, 0, 27.5], 0.18, '#8c9092');
        for (const z of [23.5, 25]) { beam([34.9, 0, z], [37.7, 0, z], 0.12, '#8c9092'); beam([36.3, -1.4, z], [36.3, 1.4, z], 0.12, '#8c9092'); }
      });
      // 棟と直角の、大きな三角屋根の入口
      const c = 3;
      gable({ axis: 'v', from: -18.4, to: 16.5, mid: c, half: 9.9, eave: 6.8, ridge: 16.9, ...PLUM });
      for (const [v, out] of [[14.2, 1], [-15.6, -1]]) {
        face([[c - 8.6, v, 0], [c + 8.6, v, 0], [c + 8.6, v, 7.9], [c, v, 16.5], [c - 8.6, v, 7.9]], { paint: 'ap-timber', out: [0, out, 0], uv: [[0, 0], [17.2, 0], [17.2, 7.9], [8.6, 16.5], [0, 7.9]] });
      }
      for (const s of [-1, 1]) wall(s > 0 ? [c + 8.6, 11] : [c - 8.6, 14.2], s > 0 ? [c + 8.6, 14.2] : [c - 8.6, 11], -3, 7.9, { paint: 'ap-center-plain' });
      // 正面の大階段と、その下の緑の屋根の門
      const step = snowOr(kit, '#8f8b88');
      face([[c - 8, 14, 3.9], [c + 8, 14, 3.9], [c + 8, 29, 0.2], [c - 8, 29, 0.2]], { color: step, out: [0, 0, 1] });
      for (const s of [-1, 1]) face([[c + s * 8, 14, -2], [c + s * 8, 29, -2], [c + s * 8, 29, 0.2], [c + s * 8, 14, 3.9]], { color: '#9d9aa0', out: [s, 0, 0] });
      close(() => {
        for (let i = 1; i < 12; i++) {
          const t = i / 12;
          if (!kit.winter) face([[c - 8, 14 + 15 * t, 3.95 - 3.7 * t], [c + 8, 14 + 15 * t, 3.95 - 3.7 * t], [c + 8, 14.25 + 15 * t, 3.9 - 3.7 * t], [c - 8, 14.25 + 15 * t, 3.9 - 3.7 * t]], { color: '#6d6a69', out: [0, 0, 1] });
        }
        for (const u of [c - 8, c - 3.4, c + 3.4, c + 8]) {
          beam([u, 14, 5], [u, 29, 1.3], 0.12, '#3a3130');
          for (const t of [0, 0.33, 0.66, 1]) beam([u, 14 + 15 * t, 3.9 - 3.7 * t], [u, 14 + 15 * t, 5 - 3.7 * t], 0.1, '#3a3130');
        }
      });
      gable({ axis: 'v', from: 22.5, to: 29.5, mid: c, half: 3.4, eave: 4.2, ridge: 6.6, paint: 'plain', color: '#3e9a72', thick: 0.15, edge: '#2f6f55', snow: 0.3 });
      for (const u of [c - 2.8, c + 2.8]) for (const v of [23.4, 28.6]) beam([u, v, -1], [u, v, 4.4], 0.4, '#3f7d62');
      // 右手前の、窓の多い張り出し
      walls(rectOf(-50.5, -31, 11.4, 14), 3.4, 7.2, { paint: 'ap-glass', ref: 3.4 });
      slope([-51, 15, 6.7], [-30.5, 15, 6.7], [-30.5, 11, 8.4], [-51, 11, 8.4], { ...PLUM, thick: 0.2 });
      box(-50.5, -31, 11.4, 14, 2.8, 3.4, '#aaa5ae', undefined, { under: true });
      for (const u of [-50, -44, -37.5, -31.5]) box(u - 0.4, u + 0.4, 13, 13.8, -2, 2.8, '#b8b3ba');
      // 左手前の小さな入口
      box(16.4, 20.4, 11.6, 14.6, -2, 3, '#cfcad2');
      gable({ axis: 'v', from: 11, to: 15.6, mid: 18.4, half: 2.8, eave: 2.9, ridge: 4.9, ...PLUM, thick: 0.15 });
      // ゲレンデ側の低い廊下と、三角屋根の出入口
      walls(rectOf(-61, -28.5, -22.4, -18), -3, 3.4, { paint: 'ap-center-plain', ref: -3 });
      slope([-61.6, -23.2, 3], [-28, -23.2, 3], [-28, -17.4, 4.6], [-61.6, -17.4, 4.6], { ...PLUM, thick: 0.2, cap: true, snow: 0.35 });
      box(-33, -28.5, -18, -13, -3, 3.4, '#c9c4ce', snowOr(kit, '#6a5862'));
      walls(rectOf(41, 48.6, -15.6, -12.6), -3, 4.4, { paint: 'ap-timber' });
      gable({ axis: 'v', from: -17.6, to: -8, mid: 44.8, half: 6, eave: 4.2, ridge: 9, ...PLUM, thick: 0.2 });
      // プラザへの渡り廊下 (ガラス張り)
      box(55.5, 68, -2.6, 1.8, 2.8, 3.6, '#b9b4bd', undefined, { under: true });
      for (const [p, q] of [[[55.5, -2.6], [68, -2.6]], [[68, 1.8], [55.5, 1.8]]]) wall(p, q, 3.6, 6, { paint: 'ap-glass', ref: 3.6 });
      box(55, 68.4, -3, 2.2, 6, 6.4, '#a9a5ab', snowOr(kit, '#d5d2d0'));
      walls(rectOf(57, 67, -2, 1.4), -3, 2.8, { paint: 'ap-center-plain', ref: -3 });
    },
  };

  const plaza = {
    name: 'APPIプラザ',
    at: [140.971548, 40.001577],
    heading: 124.9,
    replaces: [261303597],
    levels: { ground: [[-25, 32], [0, 33], [20, 32]] },
    clear: [[[-38, -32], [38, -24], [38, 32], [-38, 32]]],
    pois: [{ kind: 'food', name: 'APPIプラザ', at: [0, 0] }],
    build(kit) {
      const { walls, box, gable, face, close } = kit;
      const wall = 'ap-center';
      // まん中の大屋根と、両側の少し低い屋根。棟の位置はそろう
      block(kit, { u0: -19, u1: 19, v0: -23.5, v1: 27.5, eave: 6.6, ridge: 20.6, wall, roof: PLUM, over: 1 });
      block(kit, { u0: -34.5, u1: -19, v0: -13.5, v1: 20.5, eave: 7.6, ridge: 18.4, wall, shift: 5, roof: PLUM, over: 1 });
      block(kit, { u0: 19, u1: 33.5, v0: -12.5, v1: 21, eave: 8, ridge: 18.6, wall, shift: 9, roof: PLUM, over: 1 });
      // 屋根の上の箱
      walls(rectOf(-9.5, 6.5, 0.2, 6), 16, 21.8, { paint: 'ap-louver', ref: 19.2 });
      box(-10, 7, -0.5, 6.7, 21.8, 22.4, '#40332f', snowOr(kit, '#4e3f42'), { under: true });
      // 駐車場側の、明るい緑の三角ひさし
      gable({ axis: 'v', from: 25, to: 31.4, mid: -10, half: 5.6, eave: 4.6, ridge: 9.4, paint: 'plain', color: '#7ec4b6', thick: 0.2, edge: '#5a9a8e', snow: 0.25 });
      face([[-15, 31, 4.6], [-5, 31, 4.6], [-10, 31, 9]], { color: '#8fd0c3', out: [0, 1, 0] });
      for (const u of [-14.6, -5.4]) box(u - 0.35, u + 0.35, 30.2, 30.9, -2, 4.8, '#cdd6d2');
      // 1 階を横切る窓の帯
      close(() => {
        for (const [a, b, v] of [[-4, 18.5, 27.55], [-34, -20, 20.55], [20, 33, 21.05]]) kit.wall([b, v], [a, v], 0.5, 3, { paint: 'ap-glass' });
      });
      // ゲレンデ側の三角屋根と、ガラスのひさし
      walls(rectOf(5, 16, -25, -20), -3, 5.6, { paint: 'ap-timber' });
      gable({ axis: 'v', from: -26, to: -10, mid: 10.5, half: 6.4, eave: 5, ridge: 11, ...PLUM, thick: 0.25 });
      box(5, 16.4, -32, -25, 4, 4.4, '#a9bcc2', snowOr(kit, '#8fa9b2'), { under: true });
      for (const u of [5.4, 16]) box(u - 0.2, u + 0.2, -31.8, -31.4, -2, 4, '#7d8a8f');
      box(-14, 3.6, -28.4, -24, -2, 3.2, '#d8d8d6', snowOr(kit, '#e4e4e2'));
      box(-28.5, -25, -18, -13, -3, 3.4, '#c3bec8');
      gable({ axis: 'v', from: -18.8, to: -12, mid: -26.7, half: 2.6, eave: 3.2, ridge: 5.6, ...PLUM, thick: 0.15 });
    },
  };

  // 青い壁のゴンドラの山麓駅
  const gondolaBase = {
    name: '安比ゴンドラ 山麓駅',
    at: [140.9715881, 40.000837],
    heading: 200.8,
    replaces: [261303599],
    levels: { ground: [[-20, 20], [0, 20], [18, 20], [-32, 0]] },
    clear: [[[-36, -22], [34, -22], [34, 18], [-36, 18]]],
    build(kit) {
      const { box, walls, close, wall } = kit;
      block(kit, { u0: -26, u1: 27, v0: -16.5, v1: 14.5, eave: 7.2, ridge: 9.4, wall: 'ap-blue', over: 0.8, roof: { paint: 'plain', color: '#b3a7a5', snow: 0.7, thick: 0.4, edge: '#e9ecee', under: '#50585e' } });
      box(-30, -22, -19.6, -13.4, -3, 4.4, '#4f86c2', snowOr(kit, '#7b6a80'));
      close(() => {
        // 乗り場の口と、窓の帯
        wall([-26.06, 9], [-26.06, -9], 0.2, 4.6, { color: '#20262c' });
        wall([-26.08, 9], [-26.08, -9], 4.9, 6.3, { paint: 'ap-glass', ref: 4.9 });
        wall([27.06, -11], [27.06, 9], 0.2, 5.6, { color: '#20262c' });
        wall([24, 14.56], [-24, 14.56], 4.6, 6, { paint: 'ap-glass', ref: 4.6 });
        walls(rectOf(-5, 3, 14.5, 17.6), -2, 3.2, { color: '#cdd8df' });
      });
      box(-5.4, 3.4, 14.5, 18, 3.2, 3.6, '#dfe6ea', snowOr(kit, '#dfe6ea'));
    },
  };

  // うす緑の壁と、あずき色の屋根の建物 (ゴンドラ駅の隣)
  const school = {
    name: 'うす緑の建物',
    at: [140.972292, 40.0000853],
    heading: 202.5,
    replaces: [261303600],
    levels: { ground: [[0, 0], [-20, 12], [20, -8]] },
    clear: [[[-36, -17], [36, -17], [36, 17], [-36, 17]]],
    build(kit) {
      const roof = { paint: 'plain', color: '#8f6f7d', snow: 0.45, thick: 0.25, edge: '#eef0ee', under: '#6a6262' };
      const wall = 'ap-mint';
      block(kit, { u0: -33.5, u1: 14, v0: -4.5, v1: 7, eave: 6, ridge: 9.4, wall, roof });
      block(kit, { u0: 15, u1: 34, v0: -7.2, v1: 2.8, eave: 6, ridge: 9, wall, roof });
      block(kit, { u0: -19.2, u1: -11.8, v0: 2, v1: 14.8, axis: 'v', eave: 5.8, ridge: 8.6, wall, roof });
      block(kit, { u0: 12, u1: 23, v0: -2, v1: 14.5, axis: 'v', eave: 6, ridge: 9.8, wall, roof });
      block(kit, { u0: 8.6, u1: 18.8, v0: -15.2, v1: 0, axis: 'v', eave: 6, ridge: 9.8, wall, roof });
    },
  };

  // 黄色い別館 (旧アネックス)。dormers は屋根窓の位置、towers は端の階段室 [中心の u, 灰色の塔か]
  function annex(kit, { u0, u1, v0, v1, side, dormers, ends, eave = 17, ridge = 26 }) {
    const { box, walls } = kit;
    const g = block(kit, { u0, u1, v0, v1, eave, ridge, wall: 'ap-annex', ref: 0.6, roof: METAL, over: 0.7 });
    const edge = side > 0 ? v1 : v0;
    for (const u of dormers) dormer(kit, { u, side, at: edge - side * 1.6, z: eave + g.slope * 1.6 + 0.3, back: 4.5, width: 2.8, height: 3.3, roof: METAL, body: '#cfc9b0' });
    const mid = (v0 + v1) / 2;
    for (const [end, gray] of ends) {
      const s = end > 0 ? 1 : -1;
      const a = end > 0 ? u1 : u0;
      const [x0, x1] = [a + (s > 0 ? 0 : -4.6), a + (s > 0 ? 4.6 : 0)];
      walls(rectOf(x0, x1, mid - 4.6, mid + 4.6), -3, eave + 3.4, { paint: 'ap-yellow' });
      kit.flat(rectOf(x0, x1, mid - 4.6, mid + 4.6), eave + 3.4, { color: snowOr(kit, '#a5a8a8') });
      if (gray) box(a + (s > 0 ? 0.6 : -5.4), a + (s > 0 ? 5.4 : -0.6), mid - 2.9, mid + 2.9, -3, ridge + 2.6, '#a9abb0', snowOr(kit, '#8f9296'));
    }
  }
  const annexes = [
    {
      name: '黄色い別館 東', at: [140.9744698, 40.0010219], heading: 127.9, replaces: [261525402],
      levels: { ground: [[0, 14], [-10, 14], [15, 14]] },
      clear: [[[-34, -17], [34, -17], [34, 18], [-34, 18]]],
      build(kit) {
        annex(kit, { u0: -14, u1: 25, v0: -13.3, v1: 7, side: 1, dormers: [-9, -0.8, 7.4, 15.4, 22], ends: [[1, true]] });
        block(kit, { u0: -30, u1: -14, v0: -10.3, v1: 2.8, eave: 5.6, ridge: 11.4, wall: 'ap-yellow', roof: METAL });
        kit.gable({ axis: 'v', from: 7, to: 16, mid: -0.2, half: 3.4, eave: 3.8, ridge: 6.2, ...METAL, snow: 0.4 });
        for (const u of [-2.8, 2.4]) kit.box(u - 0.4, u + 0.4, 14.4, 15.2, -2, 4, '#c4c3bd');
      },
    },
    {
      name: '黄色い別館 中', at: [140.9752005, 40.0007279], heading: 307.9, replaces: [261525401],
      levels: { ground: [[0, -14], [-10, -14], [15, -14]] },
      clear: [[[-28, -14], [28, -14], [28, 14], [-28, 14]]],
      build(kit) {
        annex(kit, { u0: -10.5, u1: 20.5, v0: -10.2, v1: 10, side: -1, dormers: [-6.5, 1.5, 9.5, 17], ends: [[1, true], [-1, false]] });
      },
    },
    {
      name: '黄色い別館 西', at: [140.9754514, 40.000399], heading: 308.2, replaces: [261525400],
      levels: { ground: [[0, -18], [10, -18], [-10, -18]] },
      clear: [[[-19, -16], [19, -16], [19, 15], [-19, 15]]],
      build(kit) {
        block(kit, { u0: -14.5, u1: 16.5, v0: -13, v1: 12.9, eave: 6, ridge: 13, wall: 'ap-yellow', roof: METAL });
      },
    },
  ];

  // 安比温泉 白樺の湯と、並びの黄色い棟
  const onsen = {
    name: '安比温泉 白樺の湯',
    at: [140.9741252, 40.000059],
    heading: 129.2,
    replaces: [261525399],
    levels: { ground: [[0, 5], [-10, -30], [25, 0]] },
    clear: [[[-60, -34], [58, -34], [58, 16], [0, 30], [-60, 30]]],
    pois: [{ kind: 'onsen', name: '安比温泉 白樺の湯', at: [-33, 0] }],
    build(kit) {
      const { walls, face, box } = kit;
      const c = [-32.5, 0];
      const ring = [[-8, -10], [-8, 10], [-22, 24], [-42, 24], [-57, 10], [-57, -10], [-42, -24], [-22, -24]];
      walls(ring, -3, 5.4, { paint: 'ap-yellow' });
      const inner = ring.map(([u, v]) => [c[0] + (u - c[0]) * 0.34, c[1] + (v - c[1]) * 0.36]);
      ring.forEach((p, i) => {
        const k = (i + 1) % 8;
        face([[...p, 5.4], [...ring[k], 5.4], [...inner[k], 10.4], [...inner[i], 10.4]], { color: snowOr(kit, '#c9cccb'), out: [0, 0, 1] });
        face([[...inner[k], 4], [...inner[i], 4], [...inner[i], 10.4], [...inner[k], 10.4]], { color: '#8d8a80', out: [c[0] - p[0], c[1] - p[1], 0] });
      });
      box(-17, 16, -28, -18.5, -3, 4.6, '#d9c556', snowOr(kit, '#c3c6c5'));
      annex(kit, { u0: 33.5, u1: 54, v0: -16.8, v1: 10.5, side: 1, dormers: [], ends: [], eave: 13.8, ridge: 20 });
      box(38, 48, 10.5, 17, -3, 16.5, '#a9abb0', snowOr(kit, '#8f9296'));
    },
  };

  // れんがの棟。front は屋根窓が並ぶ側 (+1 / -1)、turrets は飛び出た塔 [u0, u1, 三角屋根か]
  function condo(kit, { u0, u1, v0, v1, floors, front, turrets, slab, count }) {
    const { box } = kit;
    const eave = floors * 3 + 1.2;
    const g = block(kit, { u0, u1, v0, v1, eave, ridge: eave + 8, wall: 'ap-brick-win', ref: 1.2, roof: SLATE, over: 0.6 });
    const edge = front > 0 ? v1 : v0;
    for (const side of [1, -1]) {
      const e = side === front ? edge : front > 0 ? v0 : v1;
      for (let i = 0; i < count; i++) dormer(kit, { u: u0 + ((u1 - u0) * (i + 0.5)) / count, side, at: e - side * 0.9, z: eave + g.slope * 0.9 + 0.1, back: 3.6, width: 3, height: 3.5 });
    }
    for (const [a, b, depth, tall] of turrets) {
      const back = front > 0 ? v0 : v1;
      const [p, q] = front > 0 ? [back - depth, back + 5] : [back - 5, back + depth];
      block(kit, { u0: a, u1: b, v0: p, v1: q, axis: 'v', eave: eave + tall, ridge: eave + tall + 3.6, wall: 'ap-brick', ref: 1.2, roof: SLATE, over: 0.5 });
    }
    if (slab) box(...slab, -3, 4.4, '#8d523d', snowOr(kit, '#6c6a69'));
  }
  const condos = [
    { name: 'れんがの棟 南', at: [140.9740941, 39.9971299], heading: 125.2, replaces: [261470892, 261470893], levels: { ground: [[0, 12], [20, 12], [-20, 12]] }, clear: [[[-42, -19], [42, -19], [42, 20], [-42, 20]]],
      build: (kit) => condo(kit, { u0: -36, u1: 31, v0: -15.5, v1: 3.6, floors: 12, front: -1, turrets: [[-31, -21, 3, 3.4], [15, 24, 3, 3.4], [-9, -1.5, 9, 0]], slab: [30, 37, -16, 1], count: 9 }) },
    { name: 'れんがの棟 中', at: [140.9731881, 39.9979543], heading: 304.8, replaces: [261470894], levels: { ground: [[0, -12], [20, -12], [-15, -14]] }, clear: [[[-40, -14], [40, -14], [40, 14], [-40, 14]]],
      build: (kit) => condo(kit, { u0: -36, u1: 36, v0: -4, v1: 9.7, floors: 9, front: 1, turrets: [[-21, -14, 4.5, 3.4], [18, 24, 3.5, 2.6]], count: 10 }) },
    { name: 'れんがの棟 北', at: [140.9721148, 39.998795], heading: 125.1, replaces: [261470898], levels: { ground: [[0, 12], [20, 12], [-10, 12]] }, clear: [[[-40, -14], [40, -14], [40, 14], [-40, 14]]],
      build: (kit) => condo(kit, { u0: -36, u1: 36, v0: -9, v1: 4, floors: 9, front: -1, turrets: [[2, 9.5, 5, 3.4], [-23, -17.3, 3.5, 2.6]], count: 10 }) },
  ];

  // 牧場側のうす緑の 4 階建て
  const ranchRoof = { ...SLATE, paint: 'ap-plum', snowy: 'ap-plum-snow' };
  const ranchBlock = (kit, r) => {
    const g = block(kit, { eave: 12.6, ridge: 17.4, wall: 'ap-mint', ref: 0.4, roof: ranchRoof, over: 0.7, ...r });
    return g;
  };
  const ranch = [
    { name: '牧場側の棟 1', at: [140.9668391, 40.0042753], heading: 242.8, replaces: [261442802], levels: { ground: [[0, 0]] }, clear: [[[-29, -10], [29, -10], [29, 10], [-29, 10]]], build: (kit) => ranchBlock(kit, { u0: -26, u1: 26, v0: -7.5, v1: 7 }) },
    { name: '牧場側の棟 2', at: [140.9674268, 40.0038655], heading: 242.2, replaces: [261442803], levels: { ground: [[0, 0]] }, clear: [[[-38, -20], [38, -14], [38, 20], [-10, 20]]], build(kit) {
      ranchBlock(kit, { u0: -35.7, u1: 1, v0: -17, v1: -6 });
      ranchBlock(kit, { u0: -7, u1: 35.5, v0: 3.7, v1: 17 });
      ranchBlock(kit, { u0: -1.5, u1: 1.5, v0: -8, v1: 5, eave: 9, ridge: 10.5 });
    } },
    { name: '牧場側の棟 3', at: [140.9679186, 40.0044517], heading: 62.8, replaces: [261442804], levels: { ground: [[0, 0]] }, clear: [[[-44, 12], [-16, -14], [-4, -34], [44, -34], [44, -16], [18, 12], [4, 34], [-44, 34]]], build(kit) {
      ranchBlock(kit, { u0: -41.5, u1: 1, v0: 16.4, v1: 31 });
      ranchBlock(kit, { u0: -14.5, u1: 14.8, v0: -10, v1: 10.5, eave: 9.5, ridge: 15 });
      ranchBlock(kit, { u0: -2, u1: 41.5, v0: -31, v1: -19.6 });
    } },
  ];

  // ゲレンデのいちばん近くに建つ、濃い緑の 3 階建て
  const intercontinental = {
    name: 'インターコンチネンタル',
    at: [140.9682666, 40.0014546],
    heading: 103.9,
    replaces: [1469799709],
    levels: { ground: [[0, 0], [-40, 0], [40, 0]] },
    clear: [[[-70, -18], [70, -18], [70, 18], [-70, 18]]],
    pois: [{ kind: 'hotel', name: 'ANAインターコンチネンタル安比高原リゾート', at: [0, 0] }],
    build(kit) {
      const { walls, flat, box, close, beam } = kit;
      const ROOF = snowOr(kit, '#9ea3a9');
      const slab = (ring, h, paint, ref = 0) => {
        walls(ring, -4, h, { paint, ref });
        flat(ring, h, { color: ROOF });
        walls(ring, h, h + 0.7, { color: '#2c423e' });
        walls([...ring].reverse(), h, h + 0.7, { color: '#2c423e' });
      };
      slab([[-22, -5], [22, -6.8], [44.8, -7.8], [44.8, 3], [23.3, 3.9], [-22, 5.6]], 11.1, 'ap-ic');
      slab([[44.8, -9.6], [65.5, -10.4], [66.2, 7.8], [44.8, 8.2]], 12.2, 'ap-ic-end', 1.1);
      slab([[-66.2, 4.2], [-62.2, -14.1], [-23.7, -5.4], [-22, 7], [-24.8, 14]], 8.2, 'ap-ic-end', 0.8);
      box(50, 60, -6, 3, 12.9, 15.8, '#2c423e', ROOF);
      box(-44, -30, -4, 6, 8.9, 12, '#2c423e', ROOF);
      // バルコニーの縁と柱
      close(() => {
        for (const z of [3.75, 7.45]) {
          const side = (p, q) => beam([...p, z], [...q, z], 0.3, '#24332f');
          side([-22, -6.4], [22, -8.2]);
          side([22, -8.2], [44.8, -9.2]);
        }
        for (let u = -22; u <= 44; u += 5) beam([u, -5.6 - (u + 22) * 0.05, -1], [u, -5.6 - (u + 22) * 0.05, 11], 0.35, '#24332f');
      });
    },
  };

  // ------------------------------------------------------------------ リフトの乗り場

  function liftArt(kit) {
    art(kit);
    const { texture } = kit;
    texture('ap-ribs', { size: [4, 4], scale: 20, light: 1.2, draw(c, r) { r(0, 0, 4, 4, '#ffffff'); for (let x = 0; x < 4; x += 0.4) { r(x, 0, 0.12, 4, '#d3d3d3'); r(x + 0.12, 0, 0.06, 4, '#ececec'); } } });
    // セントラルクワッドの乗り場の、文字の入った白い帯
    texture('ap-central', { size: [12.4, 1.4], scale: 60, light: 1.3, repeat: false, draw(c, r) {
      r(0, 0, 12.4, 1.4, '#eef0ee');
      const write = (text, x, y, size, ink) => { c.save(); c.translate(x, y); c.scale(1, -1); c.fillStyle = ink; c.font = `900 ${size}px Arial, Helvetica, sans-serif`; c.textBaseline = 'middle'; c.fillText(text, 0, 0.04); c.restore(); };
      write('CENTRAL', 2.2, 0.72, 0.95, '#6f7677');
      r(8.9, 0.1, 3, 1.2, '#3f9bd2');
      write('セントラルクワッド', 9.1, 0.88, 0.28, '#ffffff');
      write('Central Quad', 9.35, 0.42, 0.34, '#ffffff');
    } });
    texture('ap-tint', { size: [1.9, 1.7], scale: 40, light: 1.1, draw(c, r) { r(0, 0, 1.9, 1.7, '#5f4d58'); r(0, 0.9, 1.9, 0.8, '#7a6774'); r(0, 0, 0.09, 1.7, '#22252a'); r(0, 1.62, 1.9, 0.08, '#22252a'); r(0, 0, 1.9, 0.06, '#22252a'); }, glow(c, r) { r(0.1, 0.1, 1.75, 1.5, '#5d4a30'); } });
  }

  // 屋根の付いた大きな乗り場の建物。線は front 側 (+u) の口から入る。rise: 屋根の傾き (front が低いとき正)
  function shed(kit, { u0, u1, v0, v1, height, rise = 0, color, mouth, roof = '#bcb0ae', gable = 0, door = -1 }) {
    const { wall, walls, face, slope, box, close } = kit;
    liftArt(kit);
    const paint = { paint: 'ap-ribs', color };
    const [low, high] = [height, height + rise];
    wall([u1, v0], [u1, v1], -4, low, paint);
    wall([u1, v1], [u0, v1], -4, [low, high], paint);
    wall([u0, v1], [u0, v0], -4, high, paint);
    wall([u0, v0], [u1, v0], -4, [high, low], paint);
    const skin = { color: roof, snow: 0.6, thick: 0.35, edge: '#d9dcdd', under: '#565b5f', cap: true };
    const mid = (v0 + v1) / 2;
    if (gable) {
      kit.gable({ axis: 'u', from: u0 - 0.5, to: u1 + 0.5, mid, half: (v1 - v0) / 2 + 0.5, eave: height - 0.1, ridge: height + gable, ...skin });
      for (const [u, out] of [[u0, -1], [u1, 1]]) face([[u, v0, height], [u, v1, height], [u, mid, height + gable]], { ...paint, out: [out, 0, 0], uv: [[0, 0], [v1 - v0, 0], [(v1 - v0) / 2, gable]] });
    } else slope([u1 + 0.6, v0 - 0.5, low], [u1 + 0.6, v1 + 0.5, low], [u0 - 0.6, v1 + 0.5, high], [u0 - 0.6, v0 - 0.5, high], skin);
    // 線の入る口と、反対側の人の出入り口。口の下は、斜面に合わせて地面まで開ける
    const [a, b, top] = mouth;
    wall([u1 + 0.05, a], [u1 + 0.05, b], -4, top, { color: '#171b1f' });
    close(() => {
      for (const [p, q] of [[a - 0.3, a], [b, b + 0.3]]) box(u1, u1 + 0.25, p, q, -4, top + 0.3, '#e8eaea');
      box(u1, u1 + 0.25, a - 0.3, b + 0.3, top, top + 0.35, '#e8eaea');
      if (door) {
        wall([u0 - 0.05, v1 - 2], [u0 - 0.05, v0 + 2], 0.1, 3.2, { color: '#20252a' });
        for (let v = v0 + 2; v <= v1 - 2; v += 3) box(u0 - 0.2, u0, v - 0.12, v + 0.12, 0, 3.3, '#dfe3e4');
        wall([u0 - 0.04, v1 - 2], [u0 - 0.04, v0 + 2], 4, 5.2, { paint: 'ap-glass' });
      }
    });
  }

  const TEAL = '#4b9d92';
  const PALE = '#cdd6d3';
  const stations = [
    {
      // 細長いカプセル形。黒っぽい窓の帯の下に、CENTRAL の文字
      name: 'セントラルクワッド 山麓', at: [140.969793, 40.001711], heading: 211.4, replaces: [261598031],
      levels: { ground: [[0, 0], [-10, 0], [-20, 0]] },
      clear: [[[-26, -13], [4, -13], [4, 6], [-26, 6]]],
      build(kit) {
        liftArt(kit);
        const { wall, walls, flat, face, box, beam, close } = kit;
        const at = (grow) => [[1.5, -3.8 - grow], [1.5, 3.8 + grow], [-16.5, 3.8 + grow], [-20.6 - grow * 0.6, 2.7 + grow * 0.8], [-22.6 - grow, 1 + grow * 0.4], [-22.6 - grow, -1 - grow * 0.4], [-20.6 - grow * 0.6, -2.7 - grow * 0.8], [-16.5, -3.8 - grow]];
        const [ring, inner, under] = [at(0), at(-0.7), at(-0.9)];
        const [z0, z1, z2] = [4, 5.4, 7.1];
        walls(under, 3.3, z0, { color: '#a59c83' });
        face(under.map(([u, v]) => [u, v, 3.3]), { color: '#8a826d', out: [0, 0, -1] });
        ring.forEach((p, i) => {
          const q = ring[(i + 1) % 8];
          const open = i === 0;
          if (open) wall(p, q, z0, z1, { color: '#3a3e42' });
          else if (i === 1 || i === 7) {
            // 長い側: 文字の絵は右寄り
            const at2 = (t) => [p[0] + (q[0] - p[0]) * t, p[1]];
            const cut = i === 1 ? 0.28 : 0.03;
            wall(at2(0), at2(cut), z0, z1, { color: '#eceeec' });
            wall(at2(cut), at2(cut + 12.4 / 18), z0, z1, { paint: 'ap-central', ref: z0 });
            wall(at2(cut + 12.4 / 18), at2(1), z0, z1, { color: '#eceeec' });
          } else wall(p, q, z0, z1, { color: '#eceeec' });
          const [a, b] = [inner[i], inner[(i + 1) % 8]];
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          const mid = [(p[0] + q[0]) / 2 + 9, (p[1] + q[1]) / 2];
          face([[...p, z1], [...q, z1], [...b, z2], [...a, z2]], { paint: 'ap-tint', out: [...mid, 3], uv: [[0, 0], [len, 0], [len, 1.7], [0, 1.7]] });
        });
        flat(inner, z2, { color: snowOr(kit, '#34393d') });
        box(-19, -0.5, -1.4, 1.4, z2, z2 + 0.35, '#c9c2ab', snowOr(kit, '#d6d0bb'));
        for (const u of [-3.5, -14.5]) {
          box(u - 0.5, u + 0.5, -0.5, 0.5, -3, 3.4, '#a8a088');
          close(() => { for (const s of [-1, 1]) beam([u, 0, 1.9], [u, s * 2.6, 3.4], 0.35, '#a8a088'); });
        }
        // うす緑の係の小屋
        box(-17.5, -11.5, -11, -6, -2, 1.1, '#cfdccb', undefined);
        walls(rectOf(-17.5, -11.5, -11, -6), 1.1, 2.3, { paint: 'ap-glass' });
        box(-17.5, -11.5, -11, -6, 2.3, 3, '#cfdccb');
        box(-18, -11, -11.5, -5.5, 3, 3.3, '#8d9490', snowOr(kit, '#8d9490'), { under: true });
      },
    },
    {
      // 緑の箱のような建物 (公式の空撮)
      name: 'セントラルクワッド 山頂', at: [140.964205, 39.994647], heading: 31.3, replaces: [261407461],
      levels: { ground: [[0, 0], [-15, -12], [-15, 8]] },
      clear: [[[-33, -18], [5, -18], [5, 13], [-33, 13]]],
      build: (kit) => shed(kit, { u0: -29, u1: 0.4, v0: -15, v1: 9.5, height: 8.2, rise: 1.4, color: TEAL, mouth: [-4.6, 4.6, 6.6], roof: '#c9cdd0' }),
    },
    {
      name: 'ザイラークワッド 山麓', at: [140.9819513, 39.9859261], heading: 239.5, replaces: [261593007],
      levels: { ground: [[0, 0], [10, -24], [-10, 10]] },
      clear: [[[-19, -34], [19, -34], [19, 34], [-19, 34]]],
      build(kit) {
        shed(kit, { u0: -10.6, u1: 15.5, v0: -30.5, v1: 30.5, height: 6.2, rise: 1.2, color: PALE, mouth: [-30.6, -23.6, 5.9], roof: '#b9aaa9', door: 0 });
        kit.box(-15.5, -10.6, 7, 30.5, -4, 5.4, '#c5cecb', snowOr(kit, '#b9aaa9'));
        kit.close(() => kit.wall([-15.56, 29], [-15.56, 9], 0.2, 3, { paint: 'ap-glass' }));
      },
    },
    {
      name: 'ザイラークワッド 山頂', at: [140.9611206, 39.9772698], heading: 62.5, replaces: [261538899],
      levels: { ground: [[12, 0], [0, 0], [-12, 0]] },
      clear: [[[-16, -11], [18, -11], [18, 11], [-16, 11]]],
      build: (kit) => shed(kit, { u0: -12.8, u1: 12.8, v0: -7.5, v1: 7.5, height: 6.8, gable: 1.5, color: PALE, mouth: [-1.8, 7.1, 6.2], roof: '#b6a7a8' }),
    },
    {
      name: 'ビスタクワッド 山麓', at: [140.985932, 39.9777382], heading: 260.4, replaces: [261593008],
      levels: { ground: [[20, 0], [0, 0], [-20, 0]] },
      clear: [[[-25, -17], [26, -17], [26, 17], [-25, 17]]],
      build: (kit) => shed(kit, { u0: -21.3, u1: 21.3, v0: -13.5, v1: 13.5, height: 6.8, rise: 1.3, color: PALE, mouth: [-2.7, 6.5, 6.2], roof: '#cfcbd0' }),
    },
    {
      name: 'ビスタクワッド 山頂', at: [140.9639893, 39.9750155], heading: 80.8, replaces: [261595827],
      levels: { ground: [[13, 0], [0, 0], [-13, 0]] },
      clear: [[[-17, -18], [18, -18], [18, 18], [-17, 18]]],
      build: (kit) => shed(kit, { u0: -13.2, u1: 13.2, v0: -14.8, v1: 14.8, height: 7.6, rise: 1.3, color: PALE, mouth: [-1.6, 7.8, 6.4], roof: '#dedbdb' }),
    },
    {
      // 2 階からゴンドラが出入りする、山頂の大きな駅
      name: '安比ゴンドラ 山頂駅', at: [140.9600482, 39.9779573], heading: 22, replaces: [261538897],
      levels: { ground: [[26, -10], [5, -10], [-10, -10]] },
      clear: [[[-33, -25], [33, -25], [33, 25], [-33, 25]]],
      pois: [{ kind: 'lift', name: '安比ゴンドラ山頂駅', at: [0, 0] }],
      build(kit) {
        shed(kit, { u0: -15.8, u1: 28.5, v0: -20.5, v1: -0.9, height: 9.4, rise: 0.8, color: '#7e8f9c', mouth: [-14.5, -4.5, 8.2], roof: '#b9abab', door: 0 });
        kit.box(-28.4, 1.3, -0.9, 20.5, -4, 6.4, '#b5aeb4', snowOr(kit, '#aa9da0'));
        kit.close(() => {
          kit.wall([1.36, 1], [1.36, 19], 0.6, 3.4, { paint: 'ap-glass' });
          kit.wall([0, 20.56], [-27, 20.56], 0.6, 3.4, { paint: 'ap-glass' });
        });
      },
    },
  ];

  // ------------------------------------------------------------------ ゲレンデのふもとの物

  // 長い物は、線に沿った何点かの地面の高さをつないで、斜面に合わせる
  const along = (name, points) => Object.fromEntries(points.map((p, i) => [`${name}${i}`, [p]]));
  const BELTS = { a: [[-16.2, 6], [-16.5, -8], [-17.2, -20], [-14, -29], [-10.8, -36], [-10.6, -52]], b: [[-9.6, 7], [-9.4, -8], [-9.2, -22], [-9, -37], [-8.9, -52]], c: [[-3, 3], [-3.2, -12], [-3.4, -28], [-3.6, -50]] };
  const grounds = {
    name: 'ふもとのゲレンデ',
    at: [140.9706, 40.0014],
    heading: 120.6,
    levels: { ground: [[0, 0]], sign: [[-76.6, 41.8]], pipe: [[-115, 59]], dome: [[12, 33]], tent: [[-26, 51]], ...along('a', BELTS.a), ...along('b', BELTS.b), ...along('c', BELTS.c) },
    clear: [[[-44, 42], [-8, 42], [-8, 60], [-44, 60]], [[2, 27], [23, 27], [23, 41], [2, 41]], [[-20, 8], [0, 8], [0, -54], [-20, -54]]],
    build(kit) {
      art(kit);
      const { texture, groundAt, level, face, beam, box, close, walls } = kit;
      // 動く歩道 (スノーエスカレーター): 両側に板のある黒いベルト
      for (const [name, points] of Object.entries(BELTS)) {
        const at = points.map((p, i) => [...p, groundAt(`${name}${i}`) + (kit.winter ? 0.35 : 0.1)]);
        for (let i = 0; i + 1 < at.length; i++) {
          const [p, q] = [at[i], at[i + 1]];
          const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
          const n = [((q[1] - p[1]) / len) * 0.45, (-(q[0] - p[0]) / len) * 0.45];
          const side = (s, k, z) => [p, q].map((a) => [a[0] + n[0] * s * k, a[1] + n[1] * s * k, a[2] + z]);
          const [l, r] = [side(1, 1, 0), side(-1, 1, 0)];
          face([l[0], l[1], r[1], r[0]], { color: '#23272a', out: [0, 0, 1] });
          for (const s of [-1, 1]) {
            const [a, b, c] = [side(s, 1, 0.22), side(s, 2.1, 0.22), side(s, 2.1, -0.8)];
            face([a[0], a[1], b[1], b[0]], { color: '#6e7a7c', out: [0, 0, 1] });
            face([b[0], b[1], c[1], c[0]], { color: '#4f5a5c', out: [n[0] * s, n[1] * s, 0] });
          }
        }
        for (const [k, tall] of [[0, 1.1], [at.length - 1, 1.1]]) {
          const [u, v, z] = at[k];
          box(u - 0.9, u + 0.9, v - 1, v + 1, z - 0.8, z + tall * 0.5, '#3c4a50', '#56666c');
          close(() => beam([u + 1.5, v, z - 0.5], [u + 1.5, v, z + 2.2], 0.14, '#e0892e'));
        }
      }
      // 三角のマークが縦に並ぶ、APPI の白い看板の塔
      texture('ap-sign', { size: [1.5, 9.6], scale: 60, light: 1.35, repeat: false, draw(c, r) {
        r(0, 0, 1.5, 9.6, '#f4f5f2');
        const word = (x, y, size, turn, ink) => { c.save(); c.translate(x, y); c.rotate(turn); c.scale(1, -1); c.fillStyle = ink; c.font = `900 ${size}px Arial, Helvetica, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('APPI', 0, 0); c.restore(); };
        const inks = ['#4f9f3e', '#f0b323', '#e07a35', '#3d86c6'];
        for (const [y, k] of [[8.8, 0], [7.95, 1], [7.1, 2], [6.25, 3], [3.9, 3], [3.05, 2], [2.2, 1], [1.35, 0]]) {
          c.fillStyle = inks[k];
          c.beginPath(); c.moveTo(0.28, y); c.lineTo(1.22, y); c.lineTo(0.75, y + 0.62); c.fill();
          word(0.75, y - 0.1, 0.3, 0, '#23262a');
        }
        for (const y of [5.35, 0.55]) word(0.75, y, 0.55, 0.9, '#23262a');
      } });
      level('sign');
      for (const [p, q, out] of [[[-77.35, 41], [-75.85, 41], -1], [[-75.85, 41.5], [-77.35, 41.5], 1]]) face([[...p, 0], [...q, 0], [...q, 9.6], [...p, 9.6]], { paint: 'ap-sign', out: [0, out, 0], uv: [[0, 0], [1.5, 0], [1.5, 9.6], [0, 9.6]] });
      for (const u of [-77.35, -75.85]) face([[u, 41, -1], [u, 41.5, -1], [u, 41.5, 9.6], [u, 41, 9.6]], { color: '#e4e6e3', out: [u < -76 ? -1 : 1, 0, 0] });
      // 茶色い煙突
      level('pipe');
      beam([-115, 59, -2], [-115, 59, 15], 1, '#8a5340');
      beam([-115, 59, 14.6], [-115, 59, 15.1], 1.25, '#4f3027');
      // 丸太の、2 つ並んだ丸屋根
      level('dome');
      for (const u of [8, 16.4]) {
        const arc = Array.from({ length: 9 }, (_, i) => [u - Math.cos((i / 8) * Math.PI) * 3.9, Math.sin((i / 8) * Math.PI) * 3.7]);
        for (let i = 0; i < 8; i++) face([[arc[i][0], 30, arc[i][1]], [arc[i + 1][0], 30, arc[i + 1][1]], [arc[i + 1][0], 36, arc[i + 1][1]], [arc[i][0], 36, arc[i][1]]], { color: kit.winter ? '#eef3f8' : '#96616a', out: [arc[i][0] - u, 0, arc[i][1] + 1] });
        face([...arc.map(([x, z]) => [x, 35.9, z])], { color: '#6d5142', out: [0, 1, 0] });
        face([...arc.map(([x, z]) => [x, 30.3, z])], { color: '#3a2c25', out: [0, -1, 0] });
        close(() => { for (let i = 0; i < 8; i++) beam([arc[i][0], 29.9, arc[i][1]], [arc[i + 1][0], 29.9, arc[i + 1][1]], 0.35, '#c9b28c'); });
      }
      // 緑と黄色の大きなテント
      level('tent');
      const tent = (u, v) => [u, v - (u + 26) * 0.07];
      for (const [u0, u1, color] of [[-41, -30.6, '#8fe39a'], [-30.6, -20.4, '#f3ea8d'], [-20.4, -10.3, '#8fe39a']]) {
        const ring = [[u0, 46.4], [u1, 46.4], [u1, 56.6], [u0, 56.6]].map(([u, v]) => tent(u, v));
        const top = tent((u0 + u1) / 2, 51.5);
        ring.forEach((p, i) => face([[...p, 3], [...ring[(i + 1) % 4], 3], [...top, 5.4]], { color, out: [0, 0, 1] }));
        walls(ring, -1, 3, { color: color === '#f3ea8d' ? '#ece6b4' : '#bfe8c4' });
      }
    },
  };

  // ナイター照明: 木の電柱の先に、お椀形の丸い投光器がばらばらの向きに付く (公式の写真)。場所は data/lamps.js
  const POLE = 11.7;
  const [EAST, NORTH] = [111320 * Math.cos((40 * Math.PI) / 180), 111035];
  const poles = (window.SKI_LAMPS?.appi || []).map(([lng, lat]) => [(lng - 140.968) * EAST, (lat - 40) * NORTH]);
  const lights = {
    name: 'ナイター照明',
    at: [140.968, 40],
    heading: 90, // u = 東, v = 北
    levels: { ground: [poles[0] || [0, 0]], ...Object.fromEntries(poles.map((p, i) => [`pole${i}`, [p]])) },
    build(kit) {
      const { texture, groundAt, beam, face, close } = kit;
      texture('ap-lamp', { size: [1, 1], scale: 16, light: 1.3, draw: (c, r) => r(0, 0, 1, 1, '#e4e8ea'), glow: (c, r) => r(0, 0, 1, 1, '#ffffff') });
      poles.forEach(([u, v], i) => {
        const z = groundAt(`pole${i}`);
        beam([u, v, z - 1], [u, v, z + POLE], 0.3, '#5b463a');
        // コースの向き (東南東) と、反対向き
        const way = (i % 2 ? 300 : 120) * (Math.PI / 180);
        const turned = (a) => [Math.sin(way + a), Math.cos(way + a)];
        const across = turned(Math.PI / 2);
        for (const [down, half] of [[0.35, 0.95], [1.35, 0.7]]) beam([u - across[0] * half, v - across[1] * half, z + POLE - down], [u + across[0] * half, v + across[1] * half, z + POLE - down], 0.1, '#4a5157');
        // [横, 下がり, 向き]
        for (const [side, down, turn] of [[-0.75, 0.05, -0.6], [0, -0.1, 0], [0.75, 0.05, 0.6], [-0.65, 1.05, -1.1], [0.6, 1.05, 0.4]]) {
          const [fx, fy] = turned(turn);
          const [rx, ry] = [-fy, fx];
          const c = [u + across[0] * side, v + across[1] * side, z + POLE - down];
          const rim = Array.from({ length: 8 }, (_, k) => {
            const [a, b] = [Math.cos((k / 8) * 2 * Math.PI) * 0.34, Math.sin((k / 8) * 2 * Math.PI) * 0.34];
            return [c[0] + rx * a + fx * (0.42 + b * 0.4), c[1] + ry * a + fy * (0.42 + b * 0.4), c[2] + b * 0.9 - 0.2];
          });
          face(rim, { paint: 'ap-lamp', out: [fx, fy, -0.5], uv: rim.map((_, k) => [0.5 + Math.cos(k) * 0.4, 0.5 + Math.sin(k) * 0.4]) });
          close(() => rim.forEach((p, k) => face([c, p, rim[(k + 1) % 8]], { color: '#a9aeb2', out: [p[0] - c[0] - fx * 0.5, p[1] - c[1] - fy * 0.5, p[2] - c[2] + 0.3] })));
        }
      });
    },
  };

  // 駐車場の車。R = リゾートセンターの座標で、白線に沿って並べる
  const cars = {
    name: '駐車場', at: center.at, heading: center.heading,
    levels: { ground: [[-40, 55], [0, 55], [40, 55]], far: [[-40, 95], [0, 95], [40, 95]] },
    build(kit) {
      const { box, face, groundAt } = kit;
      const slope = (groundAt('far') - groundAt('ground')) / 40;
      let seed = 11;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const paint = ['#e9ebec', '#f2f3f3', '#23262a', '#2c3036', '#9ba1a7', '#b6bbc0', '#7c1f22', '#274a7d', '#4d5257', '#dfe2e4'];
      for (const v of [47, 53, 66, 72, 85, 91, 104]) {
        for (let u = -62; u < 50; u += 2.75) {
          if (random() < 0.22 || Math.abs(u + 6) < 4) continue;
          const z = (v - 55) * slope + 0.28;
          const [long, tall] = [2.1 + random() * 0.3, 1.35 + random() * 0.55];
          const color = paint[Math.floor(random() * paint.length)];
          const roof = kit.winter && random() < 0.35 ? kit.SNOW : color;
          box(u - 0.85, u + 0.85, v - long, v + long, z, z + 0.72, color, roof);
          const d = v % 2 ? 0.35 : -0.35;
          const ring = (w, a, h) => [[u - w, v + d - a, z + h], [u + w, v + d - a, z + h], [u + w, v + d + a, z + h], [u - w, v + d + a, z + h]];
          const [low, high] = [ring(0.82, 1.5, 0.72), ring(0.68, 1, tall)];
          for (let i = 0; i < 4; i++) face([low[i], low[(i + 1) % 4], high[(i + 1) % 4], high[i]], { color: '#2a3138', out: [[0, -1, 0], [1, 0, 0], [0, 1, 0], [-1, 0, 0]][i] });
          face(high, { color: roof, out: [0, 0, 1] });
        }
      }
    },
  };

  return [tower, main, spa, center, plaza, gondolaBase, school, ...annexes, onsen, ...condos, ...ranch, intercontinental, ...stations, grounds, lights, cars];
})();
