// ---------------------------------------------------------------------------
// 夜の星空。明るい星は実際の位置 (赤経・赤緯) から、その土地の緯度で見える向きを計算する。
// 冬は 1 月中旬の午後 7 時ごろ (南東にオリオン座)、夏は 8 月上旬の午後 8 時半ごろ (東の高い所に夏の大三角)。
// 細かい星は、数えきれない感じを出すための飾り (実際の位置ではない)。
// ---------------------------------------------------------------------------

const stars3d = (() => {
  const SIDEREAL = { winter: 3.0, summer: 17.5 }; // 地方恒星時 (時)
  const FAINT = 1300;
  const TINTS = { o: [1, 0.76, 0.52], y: [1, 0.9, 0.7], b: [0.76, 0.86, 1], w: [0.96, 0.97, 1] };
  // [赤経 (時), 赤緯 (度), 等級, 色]
  const BRIGHT = [
    // オリオン・おうし・ぎょしゃ・ふたご・おおいぬ・こいぬ・うさぎ
    [5.919, 7.41, 0.5, 'o'], [5.242, -8.2, 0.1, 'b'], [5.419, 6.35, 1.6, 'b'], [5.533, -0.3, 2.2, 'b'], [5.604, -1.2, 1.7, 'b'], [5.679, -1.94, 1.8, 'b'],
    [5.796, -9.67, 2.1, 'b'], [5.59, -5.91, 2.8, 'b'], [5.586, 9.93, 3.5, 'b'], [4.599, 16.51, 0.9, 'o'], [5.438, 28.61, 1.7, 'b'], [3.791, 24.11, 2.9, 'b'],
    [3.819, 24.05, 3.6, 'b'], [3.748, 24.11, 3.7, 'b'], [3.763, 24.37, 3.9, 'b'], [3.772, 23.95, 4.2, 'b'], [4.33, 15.63, 3.7, 'y'], [4.382, 17.54, 3.8, 'y'],
    [4.477, 19.18, 3.5, 'y'], [4.478, 15.87, 3.4, 'w'], [5.627, 21.14, 3, 'b'], [5.278, 46, 0.1, 'y'], [5.992, 44.95, 1.9, 'w'], [5.995, 37.21, 2.6, 'w'],
    [4.95, 33.17, 2.7, 'o'], [5.033, 43.82, 3, 'w'], [7.577, 31.89, 1.6, 'w'], [7.755, 28.03, 1.1, 'o'], [6.629, 16.4, 1.9, 'w'], [6.732, 25.13, 3, 'y'],
    [6.383, 22.51, 2.9, 'o'], [6.248, 22.51, 3.3, 'o'], [7.335, 21.98, 3.5, 'w'], [6.752, -16.72, -1.5, 'w'], [6.378, -17.96, 2, 'b'], [6.977, -28.97, 1.5, 'b'],
    [7.14, -26.39, 1.8, 'y'], [7.402, -29.3, 2.5, 'b'], [7.655, 5.22, 0.3, 'y'], [7.453, 8.29, 2.9, 'b'], [5.545, -17.82, 2.6, 'w'], [5.471, -20.76, 2.8, 'y'], [5.131, -5.09, 2.8, 'w'],
    // ペルセウス・カシオペヤ・アンドロメダ・ペガスス・おひつじ・くじら・みなみのうお
    [3.405, 49.86, 1.8, 'y'], [3.136, 40.96, 2.1, 'b'], [3.08, 53.51, 2.9, 'y'], [3.715, 47.79, 3, 'b'], [3.964, 40.01, 2.9, 'b'], [3.902, 31.88, 2.9, 'b'],
    [0.675, 56.54, 2.2, 'o'], [0.153, 59.15, 2.3, 'w'], [0.945, 60.72, 2.5, 'b'], [1.43, 60.24, 2.7, 'w'], [1.907, 63.67, 3.4, 'b'], [0.14, 29.09, 2.1, 'b'],
    [1.162, 35.62, 2.1, 'o'], [2.065, 42.33, 2.1, 'o'], [23.079, 15.21, 2.5, 'b'], [23.063, 28.08, 2.4, 'o'], [0.221, 15.18, 2.8, 'b'], [21.736, 9.88, 2.4, 'o'],
    [2.12, 23.46, 2, 'o'], [1.911, 20.81, 2.6, 'w'], [0.726, -17.99, 2, 'o'], [3.038, 4.09, 2.5, 'o'], [22.961, -29.62, 1.2, 'w'],
    // こぐま・おおぐま・しし・うしかい・おとめ・かんむり
    [2.53, 89.26, 2, 'y'], [14.845, 74.16, 2.1, 'o'], [15.345, 71.83, 3, 'w'], [11.062, 61.75, 1.8, 'o'], [11.031, 56.38, 2.4, 'w'], [11.897, 53.69, 2.4, 'w'],
    [12.257, 57.03, 3.3, 'w'], [12.9, 55.96, 1.8, 'w'], [13.399, 54.93, 2.2, 'w'], [13.792, 49.31, 1.9, 'b'], [10.14, 11.97, 1.4, 'b'], [10.333, 19.84, 2, 'o'],
    [11.818, 14.57, 2.1, 'w'], [11.235, 20.52, 2.6, 'w'], [14.261, 19.18, 0, 'o'], [14.75, 27.07, 2.4, 'o'], [13.42, -11.16, 1, 'b'], [15.578, 26.71, 2.2, 'w'],
    // こと・はくちょう・わし・さそり・いて・へびつかい
    [18.616, 38.78, 0, 'w'], [18.835, 33.36, 3.5, 'b'], [18.982, 32.69, 3.3, 'b'], [20.69, 45.28, 1.3, 'w'], [20.371, 40.26, 2.2, 'y'], [20.77, 33.97, 2.5, 'o'],
    [19.75, 45.13, 2.9, 'b'], [19.512, 27.96, 3.1, 'o'], [19.846, 8.87, 0.8, 'w'], [19.771, 10.61, 2.7, 'o'], [19.922, 6.41, 3.7, 'y'], [16.49, -26.43, 1, 'o'],
    [16.006, -22.62, 2.3, 'b'], [16.091, -19.81, 2.6, 'b'], [15.981, -26.11, 2.9, 'b'], [16.836, -34.29, 2.3, 'o'], [17.56, -37.1, 1.6, 'b'], [17.622, -43, 1.9, 'w'],
    [17.708, -39.03, 2.4, 'b'], [18.403, -34.38, 1.9, 'b'], [18.921, -26.3, 2.1, 'b'], [19.043, -29.88, 2.6, 'w'], [18.35, -29.83, 2.7, 'o'], [18.466, -25.42, 2.8, 'o'],
    [18.761, -26.99, 3.2, 'b'], [17.582, 12.56, 2.1, 'w'], [17.173, -15.72, 2.4, 'w'],
  ];

  // 空の向き (x = 東, y = 上, z = 南)
  function direction(ra, dec, hour, lat) {
    const [h, d, f] = [((hour - ra) * Math.PI) / 12, (dec * Math.PI) / 180, (lat * Math.PI) / 180];
    return [
      -Math.cos(d) * Math.sin(h),
      Math.sin(f) * Math.sin(d) + Math.cos(f) * Math.cos(d) * Math.cos(h),
      -(Math.sin(d) * Math.cos(f) - Math.cos(d) * Math.cos(h) * Math.sin(f)),
    ];
  }

  function create(THREE, season, lat) {
    const position = [];
    const color = [];
    const bright = [];
    const put = ([x, y, z], magnitude, tint) => {
      if (y < 0.01) return;
      position.push(x, y, z);
      color.push(...TINTS[tint]);
      bright.push(magnitude);
    };
    for (const [ra, dec, magnitude, tint] of BRIGHT) put(direction(ra, dec, SIDEREAL[season], lat), magnitude, tint);
    const random = trees3d.randomFrom(7);
    for (let i = 0; i < FAINT; i++) {
      const y = random();
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      put([Math.cos(a) * r, y, Math.sin(a) * r], 3.6 + 2.2 * Math.sqrt(random()), 'wbwy'[Math.floor(random() * 4)]);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.setAttribute('magnitude', new THREE.Float32BufferAttribute(bright, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: { eye: { value: new THREE.Vector3() }, ratio: { value: 1 }, time: { value: 0 } },
      vertexShader: `
        attribute vec3 color;
        attribute float magnitude;
        uniform vec3 eye;
        uniform float ratio;
        uniform float time;
        varying vec3 vColor;
        void main() {
          float k = clamp((5.8 - magnitude) / 7.3, 0.0, 1.0);
          float seed = fract(magnitude * 7.31 + position.x * 53.7);
          float twinkle = 1.0 + 0.16 * sin(time * (2.0 + 5.0 * seed) + seed * 40.0);
          // 地平線の近くは、かすんで見えにくい
          vColor = color * (0.3 + 0.9 * k) * twinkle * smoothstep(0.02, 0.3, position.y);
          gl_PointSize = (1.5 + 3.8 * k * k) * ratio;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(eye + position * 30000.0, 1.0);
          if (gl_Position.w > 0.0) gl_Position.z = min(gl_Position.z / gl_Position.w, 0.99999) * gl_Position.w; // 描画範囲より遠くても切れないようにする
        }`,
      fragmentShader: `
        varying vec3 vColor;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(vColor * smoothstep(1.0, 0.35, r), 1.0);
        }`,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.renderOrder = 55;
    return points;
  }

  return { create };
})();
