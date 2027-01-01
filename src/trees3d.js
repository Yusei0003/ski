// ---------------------------------------------------------------------------
// 木の立体表示
//
// data/<id>-trees.js (scripts/build-tree-data.py で作る) に、約 7m のマスごとの木の高さと
// 「冬も葉のある針葉樹か」が入っている。カメラの近くのマスにだけ、1 マスに 1 本ずつ木を立てる。
//   形 … 木の絵を描いた板を、いつもカメラに向ける。1 本が三角形 2 枚で済むので、何千本あっても軽い
//   絵 … ここで描く (針葉樹 4 種類・広葉樹 4 種類)。冬は、広葉樹は葉を落とし、針葉樹は雪をかぶる
//   数 … 遠いほどまばらにする。画面の動きが重いときは、表示する範囲を自動で狭める
// 樹氷のできる山では、冬の間、高い所の針葉樹を樹氷 (juhyo3d.js) に置き換える。
// コース・リフト・建物の上には立てない。描画は buildings.js が受け持つ (同じ three.js の画面に重ねる)。
// ---------------------------------------------------------------------------

const trees3d = (() => {
  const CELL = 1 / 2 ** 22; // 1 マスの幅 (世界の幅を 1 とする)。標高タイル z14 の 1 画素と同じ
  const CHUNK = 32; // 何マスごとにまとめて描くか
  const REACH = 1100; // 木を立てる範囲 (m)
  const FULL = 0.4; // 範囲のこの割合までは全部の木を、その先は遠いほどまばらに立てる
  const CLEARANCE = { run: 13, lift: 8, building: 4 }; // 中心線や壁から木までの距離 (m)
  const BUILD_TIME = 6; // 木の用意を続けてよい時間 (ms)
  const SHADOW_REACH = 260; // 影を描く範囲 (m)
  const TILE = 512; // 絵 1 枚の大きさ (画素)
  const KINDS = 4; // 針葉樹・広葉樹それぞれの絵の種類

  // ------------------------------------------------------------------ データ

  function fetchBundled(id) {
    const loaded = () => window.SKI_TREES?.[id] || null;
    if (loaded()) return Promise.resolve(loaded());
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = `data/${id}-trees.js`;
      script.onload = () => resolve(loaded());
      script.onerror = () => resolve(null);
      document.head.appendChild(script);
    });
  }

  // マスの値を読み、コース・リフト・建物と重なるマスを空にする
  async function prepare(id, skiElements, buildings) {
    const data = await fetchBundled(id);
    if (!data) return null;
    const { x, y, width, height, levels } = data;
    const bytes = Uint8Array.from(atob(data.png), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none' });
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const cells = new Uint8Array(width * height);
    // 大きな画像を一度に読み出すとメモリを使うので、帯に分けて読む
    const eachBand = (fn) => {
      for (let top = 0; top < height; top += 256) {
        const rows = Math.min(256, height - top);
        fn(ctx.getImageData(0, top, width, rows).data, top * width);
      }
    };
    eachBand((px, offset) => {
      for (let i = 0; i < px.length; i += 4) cells[offset + i / 4] = Math.round(px[i] / 17);
    });

    const toCell = ([lng, lat]) => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([lng, lat]);
      return [m.x / CELL - x, m.y / CELL - y];
    };
    const center = new maplibregl.MercatorCoordinate((x + width / 2) * CELL, (y + height / 2) * CELL);
    const perMeter = center.meterInMercatorCoordinateUnits() / CELL; // 1m のマス数
    const trace = (coords, close) => {
      coords.forEach((p, i) => ctx[i ? 'lineTo' : 'moveTo'](...toCell(p)));
      if (close) ctx.closePath();
    };
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const el of skiElements) {
      const isRun = !!el.tags?.['piste:type'];
      if (!el.geometry || (!isRun && !el.tags?.aerialway)) continue;
      const [a, b] = [el.geometry[0], el.geometry.at(-1)];
      const closed = a.lat === b.lat && a.lon === b.lon;
      if (isRun && (el.tags.area === 'yes' || (closed && el.tags.area !== 'no'))) continue; // 面のゲレンデ。中に残る林は樹高のデータどおりに出す
      ctx.beginPath();
      trace(el.geometry.map((p) => [p.lon, p.lat]));
      ctx.lineWidth = (isRun ? CLEARANCE.run : CLEARANCE.lift) * 2 * perMeter;
      ctx.stroke();
    }
    ctx.lineWidth = CLEARANCE.building * 2 * perMeter;
    for (const b of buildings) {
      ctx.beginPath();
      trace(b.outer, true);
      ctx.fill();
      ctx.stroke();
    }
    eachBand((px, offset) => {
      for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 90) cells[offset + i / 4] = 0;
    });
    return { x, y, width, height, levels, cells };
  }

  // ------------------------------------------------------------------ 木の絵

  function randomFrom(seed) {
    let s = seed;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rgb = (c, k = 1) => `rgb(${c.map((v) => Math.min(255, Math.round(v * k))).join(',')})`;

  // 根元を (0, 0)、上を -y とする座標に描く。高さは約 480
  function drawConifer(ctx, random, winter) {
    const width = 88 + random() * 34; // 裾の枝の長さ
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#4d4038';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -440);
    ctx.stroke();
    const green = winter ? [44, 66, 56] : [46, 84, 48];
    for (let y = -40; y > -476; y -= 9) {
      const t = (-y - 40) / 436; // 0 = 裾, 1 = てっぺん
      const reach = (width * (1 - t) ** 0.85 + 5) * (0.8 + random() * 0.3);
      for (let n = 0; n < 9; n++) {
        const side = (n / 8) * 2 - 1 + (random() - 0.5) * 0.2; // -1 = 左, 0 = 手前, 1 = 右
        const x = side * reach;
        const drop = 9 + 17 * (1 - t) * Math.abs(side) + (1 - Math.abs(side)) * 10;
        const light = 0.62 + 0.3 * random() - 0.16 * side; // 日は左の上から
        ctx.strokeStyle = rgb(green, light * 1.25);
        ctx.lineWidth = 7 + 5 * (1 - t);
        ctx.beginPath();
        ctx.moveTo(x * 0.25, y);
        ctx.quadraticCurveTo(x * 0.7, y + drop * 0.35, x, y + drop);
        ctx.stroke();
        if (winter && random() < 0.72) {
          ctx.strokeStyle = rgb([236, 242, 250], 0.9 - 0.08 * side + 0.08 * random());
          ctx.lineWidth = 3.5 + 4 * (1 - t) * random();
          ctx.beginPath();
          ctx.moveTo(x * 0.42, y + drop * 0.12 - 3);
          ctx.quadraticCurveTo(x * 0.72, y + drop * 0.35 - 4, x * 0.95, y + drop - 4);
          ctx.stroke();
        }
      }
    }
  }

  // 広葉樹の枝。上まで通った幹から、斜め上に枝を出す (ブナやカンバの形)。tips に枝の途中と先の位置を集める
  function drawBranches(ctx, random, bark, snow, tips) {
    const stroke = (points, thickness, light) => {
      ctx.strokeStyle = rgb(bark, light);
      for (let i = 1; i < points.length; i++) {
        ctx.lineWidth = Math.max(1.6, thickness * (1 - (0.75 * (i - 1)) / (points.length - 1)));
        ctx.beginPath();
        ctx.moveTo(...points[i - 1]);
        ctx.lineTo(...points[i]);
        ctx.stroke();
      }
    };
    // 向き angle (0 = 真上) に伸び、だんだん上を向く枝
    const limb = (x, y, angle, length, thickness, depth) => {
      const steps = depth ? 5 : 7;
      const points = [[x, y]];
      let dir = angle;
      for (let i = 0; i < steps; i++) {
        dir = dir * 0.93 + (random() - 0.5) * 0.3;
        x += (Math.sin(dir) * length) / steps;
        y -= (Math.cos(dir) * length) / steps;
        points.push([x, y]);
      }
      stroke(points, thickness, 0.78 + 0.05 * depth + random() * 0.2);
      if (snow && depth < 3) {
        // 枝の上側に積もった雪
        ctx.strokeStyle = 'rgb(240,245,251)';
        ctx.lineWidth = Math.max(1.4, thickness * 0.45);
        for (let i = 1; i < points.length; i++) {
          if (random() < 0.45) continue;
          ctx.beginPath();
          ctx.moveTo(points[i - 1][0], points[i - 1][1] - thickness * 0.4);
          ctx.lineTo(points[i][0], points[i][1] - thickness * 0.4);
          ctx.stroke();
        }
      }
      tips.push(...points.slice(2));
      if (depth >= 3) return;
      const twigs = [0, 6, 5, 3][depth + 1] ?? 3;
      for (let i = 0; i < twigs; i++) {
        const [tx, ty] = points[1 + Math.floor(random() * (points.length - 1))];
        const side = i % 2 ? 1 : -1;
        limb(tx, ty, angle * 0.7 + side * (0.45 + random() * 0.45), length * (0.3 + random() * 0.22), thickness * 0.5, depth + 1);
      }
    };
    ctx.lineCap = ctx.lineJoin = 'round';
    const lean = (random() - 0.5) * 24;
    const curve = (random() - 0.5) * 26;
    const trunk = (t) => [lean * t + curve * Math.sin(t * Math.PI), -470 * t];
    stroke(Array.from({ length: 13 }, (_, i) => trunk(i / 12)), 15, 0.95);
    const count = 19;
    for (let i = 0; i < count; i++) {
      const t = 0.27 + (0.71 * i) / count + random() * 0.02;
      const crown = Math.sin(Math.min(1, (t - 0.13) / 0.87) * Math.PI) ** 0.7; // 樹冠の中ほどの枝が長い
      const side = i % 2 ? 1 : -1;
      limb(...trunk(t), side * (0.55 + random() * 0.4) * (1.15 - 0.5 * t), 34 + 118 * crown * (0.75 + random() * 0.4), 6.5 * (1.15 - 0.7 * t), 1);
    }
    tips.push(trunk(1), trunk(0.96));
  }

  function drawBroadleaf(ctx, random, winter, birch) {
    const tips = [];
    const bark = birch ? [188, 178, 168] : winter ? [118, 104, 94] : [96, 82, 70];
    drawBranches(ctx, random, bark, winter, tips);
    if (winter) return;
    // 葉のかたまり: 下の暗い所から上の明るい所へ重ねる
    const green = birch ? [100, 134, 62] : [74, 112, 52];
    const leaves = tips.filter(() => random() < 0.34).sort((a, b) => b[1] - a[1]);
    for (const [light, size] of [[0.6, 21], [0.84, 14], [1.08, 8]]) {
      for (const [x, y] of leaves) {
        const shift = (light - 0.6) * 20;
        ctx.fillStyle = rgb(green, light + 0.16 * random() - x / 900 - (y + 300) / 1600);
        ctx.beginPath();
        ctx.ellipse(x - shift + (random() - 0.5) * 20, y - shift + (random() - 0.5) * 20, size * (0.7 + random() * 0.6), size * (0.5 + random() * 0.4), random() * 3, 0, 7);
        ctx.fill();
      }
    }
  }

  // 絵を並べた 1 枚の画像。上の段が針葉樹、下の段が広葉樹
  function drawAtlas(winter) {
    const canvas = document.createElement('canvas');
    canvas.width = TILE * KINDS;
    canvas.height = TILE * 2;
    const ctx = canvas.getContext('2d');
    for (let i = 0; i < KINDS; i++) {
      for (const row of [0, 1]) {
        // 描いてから、マスにちょうど収まる大きさにそろえる (はみ出すと隣の絵に写り込む)
        const sketch = document.createElement('canvas');
        sketch.width = sketch.height = TILE * 2;
        const pen = sketch.getContext('2d', { willReadFrequently: true });
        pen.translate(TILE, TILE * 2 - 20);
        const random = randomFrom(row * 100 + i * 7 + 3);
        if (row === 0) drawConifer(pen, random, winter);
        else drawBroadleaf(pen, random, winter, i % 2 === 1);
        const px = pen.getImageData(0, 0, sketch.width, sketch.height).data;
        let [top, half] = [sketch.height, 0];
        for (let p = 3; p < px.length; p += 4) {
          if (!px[p]) continue;
          const n = (p - 3) / 4;
          top = Math.min(top, Math.floor(n / sketch.width));
          half = Math.max(half, Math.abs((n % sketch.width) - TILE));
        }
        const tall = sketch.height - 20 - top;
        const scale = Math.min((TILE - 24) / tall, (TILE / 2 - 14) / half);
        ctx.drawImage(sketch, TILE - half, top, half * 2, tall + 12, (i + 0.5) * TILE - half * scale, (row + 1) * TILE - (tall + 12) * scale, half * 2 * scale, (tall + 12) * scale);
      }
    }
    return canvas;
  }

  const atlases = {};
  function atlas(THREE, winter) {
    const key = winter ? 'winter' : 'summer';
    if (!atlases[key]) {
      const texture = new THREE.CanvasTexture(drawAtlas(winter));
      texture.premultiplyAlpha = true; // 縁に黒がにじまないようにする
      texture.anisotropy = 2;
      atlases[key] = texture;
    }
    return atlases[key];
  }

  // ------------------------------------------------------------------ 描画

  // 木が伸びてくる途中の大きさ。影も同じ大きさにする。高さが負の木は、樹氷の季節 (rimed) には樹氷のほうを出すので隠す
  const TREE_SIZE = `
        uniform float rimed;
        float treeSize(float height, float share, float d) {
          float range = reach * share;
          return (height < 0.0 ? -height * (1.0 - rimed) : height) * (1.0 - smoothstep(range * 0.8, range, d)) * smoothstep(3.0, 9.0, d);
        }`;
  const TREE_UV = `vec2((mod(look.x, ${KINDS}.0) + 0.5 + position.x * (fract(look.z * 7.0) < 0.5 ? -0.99 : 0.99)) / ${KINDS}.0,
                     (1.0 - floor(look.x / ${KINDS}.0) + position.y) * 0.5)`;

  // 木の影: 木の絵を、太陽と反対の向きに地面へ寝かせる
  function makeShadowMaterial(THREE, { attributes = 'attribute vec3 look;', size = 'treeSize(tree.w, look.y, d)', view = '', uv = TREE_UV } = {}) {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: false, // 建物や木より先に描く
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: {
        atlas: { value: null },
        eye: { value: new THREE.Vector3() },
        exag: { value: 1 },
        reach: { value: REACH },
        rimed: { value: 0 },
        lay: { value: new THREE.Vector2() }, // 高さ 1m の木の影の向きと長さ
        shade: { value: new THREE.Color() },
        strength: { value: 0 },
      },
      vertexShader: `
        attribute vec4 tree;
        ${attributes}
        attribute vec2 slope; // 地面の傾き (東, 南へ 1m 進むと上がる高さ)
        uniform vec3 eye;
        uniform float exag;
        uniform float reach;
        uniform vec2 lay;
        varying vec2 vUv;
        varying float vFade;
        ${TREE_SIZE}
        void main() {
          vec3 root = vec3(tree.x, tree.y * exag, tree.z);
          float d = distance(eye, root);
          float size = ${size};
          vec2 across = normalize(vec2(-lay.y, lay.x));
          vec2 o = (lay * position.y + across * position.x) * size;
          vec3 p = root + vec3(o.x, dot(slope, o) * exag, o.y);
          ${view}
          vUv = ${uv};
          vFade = 1.0 - smoothstep(${SHADOW_REACH}.0 * 0.6, ${SHADOW_REACH}.0, d);
          mat4 m = projectionMatrix * modelViewMatrix;
          gl_Position = m * vec4(p, 1.0);
          vec4 q = m * vec4(mix(p, eye, 0.035), 1.0); // 地面に埋もれないよう、前後の判定だけ手前にする
          if (gl_Position.w > 0.0 && q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
        }`,
      fragmentShader: `
        uniform sampler2D atlas;
        uniform vec3 shade;
        uniform float strength;
        varying vec2 vUv;
        varying float vFade;
        void main() {
          float a = min(1.0, texture2D(atlas, vUv).a * 1.4) * vFade * strength;
          if (a < 0.02) discard;
          // 下の色に掛ける。雪の上の影は青みがかる
          gl_FragColor = vec4(mix(vec3(1.0), shade, a), 1.0);
        }`,
    });
  }

  function makeMaterial(THREE) {
    return new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        atlas: { value: null },
        eye: { value: new THREE.Vector3() },
        exag: { value: 1 },
        reach: { value: REACH },
        rimed: { value: 0 },
        haze: { value: new THREE.Color() },
        sunlight: { value: new THREE.Color(1, 1, 1) },
        ...night3d.shared,
      },
      vertexShader: `
        attribute vec4 tree; // 東, 標高, 南, 木の高さ (m)
        attribute vec3 look; // 絵の番号, 見える距離の割合, 明るさ
        uniform vec3 sunlight;
        varying vec3 vSun;
        ${night3d.GLSL}
        uniform vec3 eye;
        uniform float exag;
        uniform float reach;
        varying vec2 vUv;
        varying float vLight;
        varying float vHaze;
        ${TREE_SIZE}
        void main() {
          vec3 root = vec3(tree.x, tree.y * exag, tree.z);
          vec3 toEye = eye - root;
          float d = length(toEye);
          // 遠くの木は、近づくにつれて伸びてくる。カメラのすぐ前の木は、視界をふさがないよう縮める
          float size = treeSize(tree.w, look.y, d);
          vec2 flat2 = normalize(toEye.xz + vec2(1e-4));
          vec3 right = vec3(flat2.y, 0.0, -flat2.x);
          // 上から見下ろすときは、板を少し寝かせて薄く見えないようにする
          float lean = 0.6 * clamp(toEye.y / d, 0.0, 1.0);
          vec3 up = normalize(vec3(-flat2.x * lean, 1.0, -flat2.y * lean));
          vec3 p = root + right * position.x * size + up * (position.y * size - 0.04 * size);
          vUv = ${TREE_UV};
          vLight = look.z;
          // 照明のある側から見ると明るく、反対側から見ると影絵のように暗い。光は、照明より高い枝先には届きにくい
          vec2 from = lampFrom(tree.xz);
          vec3 lamp = lampAt(tree.xz + from * 4.0);
          vSun = sunlight + lamp * (0.62 + 0.75 * dot(flat2, from)) * (1.0 - 0.75 * smoothstep(9.0, 20.0, position.y * size));
          vHaze = smoothstep(0.15, 1.0, d / ${REACH}.0) * 0.45;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D atlas;
        uniform vec3 haze;
        varying vec3 vSun;
        varying vec2 vUv;
        varying float vLight;
        varying float vHaze;
        void main() {
          vec4 c = texture2D(atlas, vUv);
          // 小さく映るほど細い枝が消えてしまうので、縮小の度合いに合わせて濃くする
          vec2 px = fwidth(vUv) * vec2(${TILE * KINDS}.0, ${TILE * 2}.0);
          float level = max(0.0, log2(max(px.x, px.y)));
          if (c.a * (1.0 + level * 0.3) < 0.5) discard;
          gl_FragColor = vec4(mix(c.rgb / c.a * vLight * vSun, haze, vHaze), 1.0);
        }`,
    });
  }

  // 同じ場所にはいつも同じ木が立つよう、マスの番号から決まる乱数を使う
  function hash(x, y, n) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(n, 2147483647);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // マス (cx, cy) の木。無ければ null
  function treeIn(data, cx, cy) {
    const v = data.cells[cy * data.width + cx];
    if (!v) return null;
    const rnd = (n) => hash(cx + data.x, cy + data.y, n);
    return {
      x: (cx + data.x + 0.1 + 0.8 * rnd(1)) * CELL,
      y: (cy + data.y + 0.1 + 0.8 * rnd(2)) * CELL,
      height: data.levels[v & 7] * (0.8 + 0.4 * rnd(3)),
      kind: (v & 8 ? 0 : KINDS) + Math.floor(rnd(4) * KINDS),
      range: FULL + (1 - FULL) * rnd(5),
      light: 0.86 + 0.2 * rnd(6),
      random: rnd(7),
    };
  }

  // 世界の座標 (x, y) から r 以内のマスの木 [{ x, y, height, conifer }]。夜の照明の影に使う
  function near(data, x, y, r) {
    const range = (c, c0, n) => [Math.max(0, Math.floor((c - r) / CELL - c0)), Math.min(n - 1, Math.floor((c + r) / CELL - c0))];
    const [[x0, x1], [y0, y1]] = [range(x, data.x, data.width), range(y, data.y, data.height)];
    const found = [];
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const tree = treeIn(data, cx, cy);
        if (tree) found.push({ x: tree.x, y: tree.y, height: tree.height, conifer: tree.kind < KINDS });
      }
    }
    return found;
  }

  // data: prepare の結果 / origin: 地図に重ねる座標の原点 / elevationsAt: z14 のタイル座標の並び → 標高
  // juhyo: 樹氷のできる標高と風 { from: 混じり始める標高, full: 全部が樹氷になる標高, wind: 風上の方角 }
  function create(THREE, data, origin, elevationsAt, juhyo) {
    const base = maplibregl.MercatorCoordinate.fromLngLat(origin);
    const meter = base.meterInMercatorCoordinateUnits();
    const group = new THREE.Group();
    const material = makeMaterial(THREE);
    const shadowMaterial = makeShadowMaterial(THREE);
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    const rime = juhyo && juhyo3d.create(THREE, juhyo);
    if (rime) group.add(rime.group);
    const chunks = new Map(); // "列,行" → { mesh, ranges, center, radius } / 準備中は { retryAt }
    const frustum = new THREE.Frustum();
    const sphere = new THREE.Sphere();
    const span = (CHUNK * CELL) / meter; // 1 まとまりの幅 (m)
    let queue = []; // これから用意するまとまり (近い順)
    let pumping = false;
    let waiting = 0; // 標高を待っている数
    let disposed = false;

    async function buildChunk(key, col, row) {
      const chunk = { mesh: null, ranges: [], center: null, retryAt: Infinity };
      chunks.set(key, chunk);
      const found = [];
      for (let cy = row * CHUNK; cy < Math.min(data.height, (row + 1) * CHUNK); cy++) {
        for (let cx = col * CHUNK; cx < Math.min(data.width, (col + 1) * CHUNK); cx++) {
          const tree = treeIn(data, cx, cy);
          if (tree) found.push(tree);
        }
      }
      if (!found.length) return;
      const zoom = 2 ** 14;
      // 根元と、その東と南の地面の高さ (傾きは影を寝かせるのに使う)
      const beside = 6 * meter;
      const ground = await elevationsAt(
        found.flatMap((t) => [[t.x * zoom, t.y * zoom], [(t.x + beside) * zoom, t.y * zoom], [t.x * zoom, (t.y + beside) * zoom]]),
      );
      if (disposed) return;
      if (ground.some((h) => h == null)) {
        chunk.retryAt = performance.now() + 15000; // 標高が読めなかったら、少し待ってやり直す
        return;
      }
      found.forEach((t, i) => {
        t.ground = ground[i * 3];
        t.slope = [(ground[i * 3 + 1] - t.ground) / 6, (ground[i * 3 + 2] - t.ground) / 6];
        t.rimed = rime && t.kind < KINDS && t.ground > juhyo.from + (juhyo.full - juhyo.from) * t.random;
      });
      found.sort((a, b) => b.range - a.range); // 遠くでは先頭の木だけを描けばよい
      const tree = new Float32Array(found.length * 4);
      const look = new Float32Array(found.length * 3);
      const slope = new Float32Array(found.length * 2);
      let [low, high] = [Infinity, -Infinity];
      found.forEach((t, i) => {
        tree.set([(t.x - base.x) / meter, t.ground, (t.y - base.y) / meter, t.rimed ? -t.height : t.height], i * 4);
        look.set([t.kind, t.range, t.light], i * 3);
        slope.set(t.slope, i * 2);
        low = Math.min(low, t.ground);
        high = Math.max(high, t.ground);
      });
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.index = quad.index;
      geometry.setAttribute('position', quad.attributes.position);
      geometry.setAttribute('tree', new THREE.InstancedBufferAttribute(tree, 4));
      geometry.setAttribute('look', new THREE.InstancedBufferAttribute(look, 3));
      geometry.setAttribute('slope', new THREE.InstancedBufferAttribute(slope, 2));
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false; // 下の update で見える範囲を判定する
      mesh.visible = false;
      const shadow = new THREE.Mesh(geometry, shadowMaterial);
      shadow.frustumCulled = false;
      shadow.visible = false;
      shadow.renderOrder = -0.4; // 雪面の後、建物の前
      group.add(mesh, shadow);
      const monsters = found.filter((t) => t.rimed);
      if (monsters.length) {
        // 雪に埋まる分だけ低くなる。背の高い木ほど、枝先まで樹氷に包まれず細く見えるので、少し抑える
        const list = monsters.map((t) => ({ ...t, x: (t.x - base.x) / meter, z: (t.y - base.y) / meter, height: 1.4 + 0.52 * t.height }));
        chunk.rime = rime.layer(list);
        group.add(chunk.rime.mesh, chunk.rime.shadow);
      }
      Object.assign(chunk, {
        mesh,
        shadow,
        ranges: found.map((t) => t.range),
        center: [((col + 0.5) * CHUNK + data.x) * CELL, ((row + 0.5) * CHUNK + data.y) * CELL].map((v, i) => (v - [base.x, base.y][i]) / meter),
        middle: (low + high) / 2,
        rise: (high - low) / 2,
      });
      map.triggerRepaint();
    }

    // BUILD_TIME ごとに一息入れて、画面の動きを止めないようにする
    async function pump() {
      if (pumping) return;
      pumping = true;
      while (queue.length && !disposed) {
        const until = performance.now() + BUILD_TIME;
        while (queue.length && performance.now() < until) {
          const { key, col, row } = queue.shift();
          waiting++;
          buildChunk(key, col, row).finally(() => waiting--);
        }
        await new Promise((resolve) => setTimeout(resolve, 4));
      }
      pumping = false;
    }

    // ranges は大きい順。nearest より遠くまで見える木の本数を二分探索で求める
    function seenFrom(ranges, nearest) {
      let [lo, hi] = [0, ranges.length];
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (ranges[mid] > nearest) lo = mid + 1;
        else hi = mid;
      }
      return lo;
    }

    // 毎フレーム: カメラの近くのまとまりを用意し、見えるものだけを描く
    // eye: カメラの位置 (m) / height: 地面からカメラまでのおおよその高さ (m)
    function update({ matrix, eye, height, exag, reach, look, shadows: allowed }) {
      const [ex, ez] = [eye.x, eye.z];
      const at = { x: base.x + ex * meter, y: base.y + ez * meter };
      group.visible = height < reach;
      if (!group.visible) return;
      const u = material.uniforms;
      u.eye.value.copy(eye);
      u.exag.value = exag;
      u.reach.value = reach;
      u.atlas.value = atlas(THREE, look.winter);
      u.haze.value.setRGB(...look.haze);
      u.sunlight.value.setRGB(...(look.sun.low ? [1.05, 0.98, 0.93] : look.tone));
      u.rimed.value = rime && look.winter ? 1 : 0;
      const shadows = allowed && look.shadow > 0;
      if (shadows) {
        const v = shadowMaterial.uniforms;
        for (const name of ['eye', 'exag', 'reach', 'atlas', 'rimed']) v[name].value = u[name].value;
        const [x, y, z] = look.sun.dir;
        const length = Math.min(3.2, Math.hypot(x, z) / y); // 高さ 1m あたりの影の長さ
        v.lay.value.set(-x, -z).setLength(length);
        v.shade.value.setRGB(...(look.winter ? look.shade.map((c) => 0.45 + 0.55 * c) : [0.74, 0.75, 0.78]));
        v.strength.value = look.shadow;
      }

      const [col0, row0] = [(at.x / CELL - data.x) / CHUNK, (at.y / CELL - data.y) / CHUNK];
      const n = Math.ceil(reach / span);
      const wanted = [];
      for (let row = Math.floor(row0) - n; row <= row0 + n; row++) {
        for (let col = Math.floor(col0) - n; col <= col0 + n; col++) {
          if (row < 0 || col < 0 || row * CHUNK >= data.height || col * CHUNK >= data.width) continue;
          const d = Math.hypot(col + 0.5 - col0, row + 0.5 - row0) * span;
          if (d - span > reach) continue;
          const key = `${col},${row}`;
          const chunk = chunks.get(key);
          if (!chunk || performance.now() > chunk.retryAt) wanted.push({ d, key, col, row });
        }
      }
      queue = wanted.sort((a, b) => a.d - b.d);
      pump();

      frustum.setFromProjectionMatrix(matrix);
      let count = 0;
      const rimeLayers = []; // 近くの樹氷
      for (const [key, c] of chunks) {
        if (!c.mesh) continue;
        const flat = Math.hypot(c.center[0] - ex, c.center[1] - ez);
        if (flat > REACH * 3) {
          // 遠く離れたものは片付ける
          for (const layer of [c, c.rime]) {
            if (!layer) continue;
            group.remove(layer.mesh, layer.shadow);
            layer.mesh.geometry.dispose();
          }
          chunks.delete(key);
          continue;
        }
        const nearest = Math.max(0, flat - span * 0.71) / reach;
        sphere.center.set(c.center[0], c.middle * exag, c.center[1]);
        sphere.radius = Math.hypot(span * 0.71, c.rise * exag) + 25;
        c.mesh.visible = nearest < 1 && frustum.intersectsSphere(sphere);
        // 影は木の外側へ伸びるので、画面の少し外の木の分も描く
        sphere.radius += 40;
        c.shadow.visible = shadows && nearest < 1 && flat - span * 0.71 < SHADOW_REACH && frustum.intersectsSphere(sphere);
        if (c.rime) {
          c.rime.mesh.visible = c.mesh.visible && look.winter;
          c.rime.shadow.visible = c.shadow.visible && look.winter;
          if (flat - span < REACH * 0.2) rimeLayers.push(c.rime);
        }
        if (!c.mesh.visible && !c.shadow.visible) continue;
        c.mesh.geometry.instanceCount = seenFrom(c.ranges, nearest);
        if (c.rime) c.rime.mesh.geometry.instanceCount = seenFrom(c.rime.ranges, nearest);
        count += c.mesh.geometry.instanceCount;
      }
      rime?.update({ eye, exag, reach, look, layers: rimeLayers, shadowUniforms: shadowMaterial.uniforms });
      api.drawn = count;
      api.ready = !wanted.length && !waiting;
    }

    function dispose() {
      disposed = true;
      for (const c of chunks.values()) {
        c.mesh?.geometry.dispose();
        c.rime?.mesh.geometry.dispose();
      }
      rime?.dispose();
      material.dispose();
      shadowMaterial.dispose();
      quad.dispose();
    }
    return { group, update, dispose };
  }

  const api = { prepare, create, near, drawAtlas, randomFrom, makeShadowMaterial, TREE_SIZE, REACH, enabled: true, reach: REACH, drawn: 0, ready: false };
  return api;
})();
