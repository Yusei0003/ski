// 夏油高原のセンターハウス。平面は OSM way 82725412。特徴的な青灰の壁と
// ゲレンデ側の大窓は https://blog.andrewplus.com/geto-kogen/ の外観写真を参照。
// 北端のホールの平面と館内の構成は https://www.getokogen.com/green/9form/04dantai/images/dantai.pdf を参照。
(window.SKI_MODELS ||= {}).geto = [
  {
    name: '夏油高原スキーセンター',
    at: [140.905825, 39.23653],
    heading: 347,
    replaces: [82725412],
    levels: { base: [[-20, 9], [3, 9], [26, 9]] },
    clear: [[[-73, 11.5], [-65.7, -27.6], [46, -9.6], [67, -7.0], [75.8, 4.2], [69, 13], [54, 11.1]]],
    pois: [{ kind: 'info', name: '夏油高原スキーセンター', at: [7, 8] }],
    build({ texture, walls, wall, flat, box, beam, slope, face, close, winter, SNOW }) {
      const west = '#557080';
      const side = '#64777d';
      const roofMetal = '#566467';
      const cladding = '#c6ccd1';
      const main = [[-73, 11.5], [-65.7, -27.6], [52, -8.4], [53.2, 11.1]];
      const hall = [[52, -8.4], [63, -8], [73.2, -2.2], [75.8, 4.2], [74.7, 9.7], [68.6, 13], [60.9, 13.3], [53.2, 11.1]];
      const eave = 10.2;
      const windows = 'geto-ski-center-west';
      const clerestory = 'geto-ski-center-hall';
      const entrance = 'geto-ski-center-door';

      // 写真で見える窓を壁の長さに合わせて配置する。板や窓ごとの立体は作らない。
      texture(windows, {
        size: [127, 11],
        scale: 8,
        repeat: false,
        draw(ctx, rect) {
          rect(0, 0, 127, 11, west);
          rect(0, 0, 127, 1.05, '#42535d');
          for (let x = 0; x < 127; x += 0.54) rect(x, 1.05, 0.065, 9.9, '#4c6676');
          rect(20, 9.18, 2.2, 0.92, '#c8d0c9');
          rect(24, 9.18, 2.2, 0.92, '#c8d0c9');
          rect(28, 9.18, 2.2, 0.92, '#c8d0c9');
          for (const [x, width, clipped] of [[32, 11.5, true], [45, 11.5, false], [58, 10.5, false]]) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(x, 1.15);
            ctx.lineTo(x + width, 1.15);
            ctx.lineTo(x + width, 8.62);
            ctx.lineTo(x + (clipped ? 2.4 : 0), 8.62);
            ctx.lineTo(x, clipped ? 5.7 : 8.62);
            ctx.closePath();
            ctx.clip();
            rect(x, 1.15, width, 7.47, '#8f9d97');
            rect(x, 4.1, width, 4.52, '#66818c');
            for (let i = 0; i < 6; i++) rect(x + i * (width - 0.19) / 5, 1.15, 0.19, 7.47, '#e1e6df');
            for (const y of [1.15, 2.8, 4.6, 6.8, 8.43]) rect(x, y, width, 0.19, '#e1e6df');
            ctx.restore();
          }
          rect(74.5, 1.12, 8.2, 4.1, '#304d55');
          rect(76.1, 1.12, 4.9, 3.35, '#758a86');
          for (let i = 0; i < 8; i++) rect(86 + i * 2.8, 1.12, 1.12, 2.45, '#b0bdb9');
        },
        glow(_ctx, rect) {
          for (const x of [34, 39, 46, 52, 59, 64, 76]) rect(x, 1.42, 2.9, 3.0, '#ba8854');
        },
      });
      texture(clerestory, {
        size: [12, 1.45],
        scale: 24,
        draw(_ctx, rect) {
          rect(0, 0, 12, 1.45, '#718b8d');
          for (let i = 0; i < 8; i++) rect(i * 1.5, 0, 0.1, 1.45, '#c0c9cb');
          rect(0, 0, 12, 0.12, '#cad0d2');
          rect(0, 1.34, 12, 0.11, '#b6c3c7');
        },
        glow(_ctx, rect) {
          for (const x of [0.21, 3.21, 4.71, 7.71, 10.71]) rect(x, 0.14, 1.18, 1.16, '#a6825b');
        },
      });
      texture(entrance, {
        size: [8.8, 4.8],
        scale: 32,
        repeat: false,
        draw(ctx, rect) {
          rect(0, 0, 8.8, 4.8, '#30373c');
          rect(1.15, 0, 6.5, 2.97, '#617376');
          rect(1.15, 0, 6.5, 0.34, '#404c50');
          for (const x of [1.15, 2.73, 4.37, 6.0, 7.59]) rect(x, 0, 0.095, 2.97, '#273234');
          ctx.save();
          ctx.translate(4.4, 3.73);
          ctx.scale(1, -1);
          ctx.fillStyle = '#e4edf1';
          ctx.font = 'bold 0.38px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('GETO KOGEN', 0, 0);
          ctx.restore();
        },
      });

      walls(main, -3.6, eave, { color: side, skip: [2, 3] });
      wall(main[3], main[0], -3.6, eave, { paint: windows, ref: 0 });
      const roofHeight = eave + 0.30;
      flat(main, roofHeight, { color: winter ? SNOW : roofMetal });
      walls(main, eave, roofHeight, { color: '#96a4a6', skip: [2] });

      // スカイドーム。裾が広がる白い壁、上部の連続窓、薄い庇の順に重ねる。
      const ringAt = factor => hall.map(([u, v]) => [65 + (u - 65) * factor, 2.5 + (v - 2.5) * factor]);
      const upper = ringAt(0.88);
      const rim = ringAt(0.93);
      const band = 11.0;
      const top = band + 1.45;
      hall.forEach((p, i) => {
        if (i === 7) return;
        const j = i + 1;
        const q = hall[j];
        face([[...p, -2.9], [...q, -2.9], [...upper[j], band], [...upper[i], band]],
          { color: cladding, out: [q[1] - p[1], p[0] - q[0], 0] });
      });
      walls(upper, band, top, { paint: clerestory, ref: band });
      walls(rim, top, top + 0.26, { color: '#d2dade' });
      flat(rim, top + 0.26, { color: winter ? SNOW : roofMetal });
      flat(rim, top, { color: '#b5c0c5', out: [0, 0, -1] });
      wall(upper[7], upper[0], roofHeight, band, { color: cladding });

      close(() => {
        // 雪面より高い通路と手すり。ゲレンデとの段差が見える位置に置く。
        const front = 11.4;
        slope([-32, front + 3.8, 3.25], [-23, front + 3.8, 3.25],
          [-23, front - 0.13, 3.7], [-32, front - 0.13, 3.7],
          { color: '#566f76', snow: 0.2, cap: true, thick: 0.13 });
        const rail = '#c0c9cc';
        box(-24, 48, front - 0.10, front + 2.95, 0.25, 0.57, '#677882', winter ? '#e2e8ee' : '#a1a8ac');
        for (const x of [-23, -14, -5, 4, 13, 22, 31, 40, 47]) {
          beam([x, front + 2.85, 0.57], [x, front + 2.85, 1.65], 0.08, rail);
        }
        for (const z of [1.11, 1.65]) beam([-23, front + 2.85, z], [47, front + 2.85, z], 0.065, rail);

        // ホール脇の斜めの袖壁を持つ出入口。
        const p = [56.2, 15.6], q = [65, 15.6];
        wall(q, p, 0, 4.8, { paint: entrance });
        face([[...p, 0], [57.0, 12.0, 0], [55.7, 12.0, 4.8], [...p, 4.8]],
          { color: '#323b42', out: [-1, 0, 0] });
        face([[...q, 0], [64.2, 12.0, 0], [65.5, 12.0, 4.8], [...q, 4.8]],
          { color: '#323b42', out: [1, 0, 0] });
        flat([p, q, [65.5, 12.0], [55.7, 12.0]], 4.8, { color: winter ? SNOW : '#475254' });
      });
    },
  },
];
