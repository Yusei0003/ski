// ---------------------------------------------------------------------------
// 季節・時間帯・天気ごとの見た目
//
// atmosphere.describe({ season, time, weather, floodlit }) が、空・写真・陰影・光・霧の色と強さをまとめて返す。
//   season … winter / summer,  time … morning / noon / evening / night,  weather … clear / cloudy / storm
//   floodlit … ナイターのあるスキー場か。まぶしい照明に目が慣れるので、照らされていない山と空は、月夜より暗く見える
// 地図の色は app.js の applyLook が、立体の光や霧は buildings.js と effects3d.js などが使う。
// ---------------------------------------------------------------------------

const atmosphere = (() => {
  // 地理院の航空写真は雪の無い時期のものなので、冬は写真を白っぽく加工し、
  // 雪面の陰影と圧雪ゲレンデの白い帯を重ねて雪景色を表現する。
  const PHOTO = {
    winter: { 'raster-saturation': -0.85, 'raster-brightness-min': 0.5, 'raster-brightness-max': 1, 'raster-contrast': 0.1, 'raster-opacity': 1 },
    // 朝夕の雪。写真の灰色に日ざしのオレンジが重なると茶色く濁るので、写真を薄くして、下に敷いた雪の色 (snow) を透かす
    lowSun: { 'raster-saturation': -1, 'raster-brightness-min': 0.62, 'raster-brightness-max': 1, 'raster-contrast': 0.12, 'raster-opacity': 0.62 },
    summer: { 'raster-saturation': 0, 'raster-brightness-min': 0, 'raster-brightness-max': 1, 'raster-contrast': 0, 'raster-opacity': 1 },
    // 夜は写真を暗くして、下に敷いた青い地の色を透かす
    winterNight: { 'raster-saturation': -1, 'raster-brightness-min': 0.03, 'raster-brightness-max': 0.42, 'raster-contrast': 0.15, 'raster-opacity': 0.5 },
    floodlit: { 'raster-saturation': -1, 'raster-brightness-min': 0, 'raster-brightness-max': 0.26, 'raster-contrast': 0.2, 'raster-opacity': 0.5 },
    summerNight: { 'raster-saturation': -0.45, 'raster-brightness-min': 0, 'raster-brightness-max': 0.3, 'raster-contrast': 0, 'raster-opacity': 0.62 },
  };
  const SKY_BLEND = {
    winter: { 'sky-horizon-blend': 0.7, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.6 },
    summer: { 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.75 },
  };

  // sun: [方位 (北 = 0, 東 = 90), 高さ] 度 / light: 日なたの色 / shade: 日かげの色 / snow: 雪の地の色 / tint: 画面全体に掛ける色 / gray: くもりのときの明るさ
  const TIMES = {
    morning: {
      sun: { winter: [128, 13], summer: [95, 20] },
      sky: { winter: ['#86aeda', '#ffd9c0', '#f7e7de'], summer: ['#86b4e0', '#ffe2c4', '#f3e8dc'] },
      light: '#ffdcc0',
      shade: '#6680b8',
      snow: '#dfe2f3',
      tint: { winter: [1, 0.98, 0.965], summer: [1, 0.975, 0.955] },
      gray: 0.94,
    },
    noon: {
      sun: { winter: [213, 50], summer: [200, 62] },
      sky: { winter: ['#9fbfdf', '#e9eff5', '#f1f4f7'], summer: ['#7fb4e6', '#dcebf7', '#eaf2f9'] },
      light: '#ffffff',
      shade: '#5a7ca6',
      snow: '#f4f7fa',
      tint: { winter: [1, 1, 1], summer: [1, 1, 1] },
      gray: 1,
    },
    evening: {
      sun: { winter: [236, 9], summer: [278, 13] },
      sky: { winter: ['#5f86c6', '#ffbd8c', '#ecd6cc'], summer: ['#6b97d0', '#ffc28c', '#ecd6c4'] },
      light: '#ffc194',
      shade: '#4c61a0',
      snow: '#dbd6f1',
      tint: { winter: [1, 0.945, 0.925], summer: [1, 0.93, 0.88] },
      gray: 0.82,
    },
    // sun は月。雪や山は、昼の色に tone を掛けて暗く青くする (画面全体に色を掛けると、明かりまで暗くなる)
    night: {
      sun: { winter: [84, 32], summer: [150, 26] },
      sky: { winter: ['#0a1230', '#33457a', '#202c50'], summer: ['#0a1230', '#31426f', '#1d2846'] },
      light: '#cdd9f5',
      shade: '#0b142c',
      snow: '#33456d',
      tint: { winter: [1, 1, 1], summer: [1, 1, 1] },
      gray: 0.15,
      tone: [0.27, 0.34, 0.52],
      piste: '#566a98',
      hill: ['#0a1229', '#7c90c2', '#1b294b'], // 雪面の陰影の、日かげ・日なた・急な所
    },
  };
  const FLOODLIT = {
    sky: { winter: ['#050a20', '#141f45', '#0c1530'] },
    shade: '#050916',
    snow: '#111930',
    gray: 0.1,
    tone: [0.105, 0.14, 0.235],
    piste: '#1c2848',
    hill: ['#040812', '#2f3c60', '#0a1124'],
  };
  const SNOWY_GLOW = [0.29, 0.255, 0.25]; // 雪やくもりの夜に、照明が雲や雪に映る色

  // gray: 色を灰色に寄せる割合 / sun: 日ざしの強さ / haze: 見通せる距離 (m)。この距離で、景色の 6 割が霧に隠れる
  const WEATHERS = {
    clear: { gray: 0, sun: 1, haze: null },
    cloudy: { gray: 0.82, sun: 0.25, haze: 9000 },
    storm: { gray: 0.96, sun: 0.1, haze: 190 },
  };

  const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const toHex = (c) => '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  function describe({ season, time, weather, floodlit }) {
    const winter = season === 'winter';
    const flood = !!floodlit && winter && time === 'night';
    const t = flood ? { ...TIMES.night, ...FLOODLIT } : TIMES[time];
    const w = WEATHERS[weather];
    const [azimuth, altitude] = t.sun[season];
    const [az, al] = [azimuth, altitude].map((d) => (d * Math.PI) / 180);
    const grays = [[0.7, 0.75, 0.8], [0.85, 0.875, 0.9], [0.875, 0.895, 0.915]].map((c) => c.map((v) => v * t.gray));
    const [sky, horizon, fog] = t.sky[season].map((c, i) => mix(parse(c), grays[i], w.gray));
    const night = time === 'night';
    if (flood && weather !== 'clear') horizon.splice(0, 3, ...mix(horizon, SNOWY_GLOW, 0.75));
    const lowSun = !night && time !== 'noon' && weather === 'clear';
    const moon = night && weather === 'clear';
    const tone = (t.tone || [1, 1, 1]).map((v) => (night && !moon ? v * 0.8 : v));
    return {
      season,
      time,
      weather,
      winter,
      night,
      storm: weather === 'storm',
      tone, // 昼に描いた色に掛ける明るさ
      photo: PHOTO[flood ? 'floodlit' : night ? `${season}Night` : winter && lowSun ? 'lowSun' : season],
      ground: lowSun || night ? t.snow : TIMES.noon.snow, // 写真の下に敷く色
      piste: t.piste || '#ffffff', // 圧雪されたゲレンデの帯
      casing: night ? '#0f1830' : '#ffffff', // コースの線の縁
      sky: {
        'sky-color': toHex(sky),
        'horizon-color': toHex(horizon),
        'fog-color': toHex(fog),
        ...SKY_BLEND[season],
        'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 12, 0],
      },
      // 雪面の陰影。昼は地図の左上から、朝夕は実際の太陽の方向から照らす
      snowShade: {
        'hillshade-illumination-anchor': lowSun || night ? 'map' : 'viewport',
        'hillshade-illumination-direction': lowSun || night ? azimuth : 315,
        'hillshade-shadow-color': night ? t.hill[0] : lowSun ? toHex(mix(parse(t.shade), [1, 1, 1], 0.22)) : '#5a7ca6',
        'hillshade-highlight-color': night ? t.hill[1] : lowSun ? toHex(mix(parse(t.light), [1, 1, 1], 0.7)) : '#ffffff',
        'hillshade-accent-color': night ? t.hill[2] : lowSun ? toHex(mix(parse(t.shade), [1, 1, 1], 0.62)) : '#9db8d6',
        'hillshade-exaggeration': weather === 'clear' ? (lowSun ? 0.55 : 0.45) : 0.3,
      },
      // 朝夕と月夜だけ、ゲレンデの白い帯の上にも日なたと日かげを付ける
      sunShade: (lowSun || moon) && {
        'hillshade-illumination-direction': azimuth,
        'hillshade-shadow-color': `${t.shade}${winter ? '98' : '8c'}`,
        'hillshade-highlight-color': `${t.light}${flood ? '24' : winter ? '55' : '66'}`,
        'hillshade-accent-color': `${t.shade}22`,
      },
      sun: {
        azimuth,
        altitude,
        // 太陽の向き (x = 東, y = 上, z = 南)
        dir: [Math.sin(az) * Math.cos(al), Math.sin(al), -Math.cos(az) * Math.cos(al)],
        color: t.light,
        power: (flood ? 0.26 : night ? 0.5 : 2.2) * w.sun,
        low: lowSun,
      },
      ambient: night ? { sky: '#8799cf', power: flood ? 0.3 : 0.5 } : { sky: toHex(mix(parse('#dfe8f5'), sky, lowSun ? 0.35 : 0)), power: 1.5 + 1.1 * (1 - w.sun) },
      tint: night ? [1, 1, 1] : mix(t.tint[season], [0.95 * t.gray, 0.965 * t.gray, 0.985 * t.gray], w.gray),
      haze: mix(horizon, fog, 0.8),
      shade: parse(t.shade),
      shadow: weather === 'clear' && !night ? 1 : 0, // 木の影の濃さ
      sparkle: weather === 'clear' ? (night ? 0.25 : 1) : 0, // 雪のきらめき
      relief: weather === 'clear' ? (lowSun ? 1.35 : 1) : 0.6, // 雪面の凹凸の見え方
      fog: w.haze && { distance: w.haze, color: fog },
      glow: weather === 'clear' && { color: parse(t.light), power: night ? (flood ? 0.7 : 0.95) : time === 'noon' ? 0.5 : 0.85, halo: night ? 0.2 : 0.55 },
      stars: moon,
    };
  }

  return { describe };
})();
