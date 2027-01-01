// ---------------------------------------------------------------------------
// 樹氷 (アイスモンスター) の立体表示 (冬だけ)
//
// アオモリトドマツに、風上から雲の粒と雪が付いて固まり、木がすっぽり隠れたもの。
// 立つ場所と木の高さは trees3d.js が決める (src/resorts.js の juhyo に書いた標高より上の針葉樹)。
//   形 … 計算で作る (VARIANTS 種類)。段になった枝の雪のかたまりを、風上の側ほど大きくふくらませ、頭を風上へ傾ける
//   近く (NEAR m まで) … 立体。まわりを回っても、ゴンドラから見下ろしても形が変わる
//   遠く … その立体を VIEWS 方向から写した絵を、カメラに向けた板に貼る。絵には面の向きを入れてあり、光は同じ計算で当てる
// ---------------------------------------------------------------------------

const juhyo3d = (() => {
  // 樹氷の姿。width = 胴の太さ, blunt = 頭の丸さ (大きいほど寸胴), lean = 風上への傾き, arms = かたまりの大きさ, heavy = 上の段ほど大きくする割合
  const FIGURES = [
    { width: 0.215, blunt: 4.2, lean: 0.12, arms: 1, heavy: 0.25 }, // ずんぐり
    { width: 0.165, blunt: 3, lean: 0.27, arms: 0.95, heavy: 0.5 }, // 前かがみ
    { width: 0.18, blunt: 5, lean: 0.07, arms: 1.3, heavy: 0.7 }, // 肩の張った大きな頭
    { width: 0.2, blunt: 2.5, lean: 0.17, arms: 1.15, heavy: 0 }, // 裾の広い
    { width: 0.15, blunt: 3.6, lean: 0.16, arms: 1.05, heavy: 0.35 }, // ほっそり
    { width: 0.225, blunt: 3.2, lean: 0.03, arms: 1.25, heavy: 0.15 }, // でこぼこ
  ];
  const VARIANTS = FIGURES.length;
  const VIEWS = 8;
  const NEAR = 75; // (m)
  const OVERLAP = 8; // 立体と板が入れ替わる所で、両方を出しておく幅 (m)
  const MAX_NEAR = 90; // 1 種類あたりの、立体で出す数
  const CELL = 192; // 絵 1 枚の大きさ (画素)
  const FRAME = 1.16; // 絵 1 枚に入る範囲 (樹氷の高さを 1 とする)
  const FOOT = 0.05; // 絵の下の端から根元まで
  const VIEW_PITCH = 0.2; // 絵は、少し上から見た形にする (rad)

  // ------------------------------------------------------------------ 形

  // 高さ 1、+x が風上の樹氷。rings × segments の網の頂点の位置・面の向き・くぼみの暗さを返す
  function shape(variant, rings, segments) {
    const figure = FIGURES[variant];
    const random = trees3d.randomFrom(variant * 31 + 11);
    const lumps = [];
    const tiers = 7;
    for (let tier = 0; tier < tiers; tier++) {
      const t = 0.1 + 0.125 * tier;
      const count = 6 - Math.floor(tier / 2.4);
      const turn = random() * 7;
      for (let n = 0; n < count; n++) {
        const angle = turn + ((n + 0.7 * random()) / count) * Math.PI * 2;
        lumps.push({
          angle,
          t: t + (random() - 0.5) * 0.11,
          size: figure.arms * (0.04 + 0.055 * random()) * (1 + 0.28 * Math.cos(angle)) * (1 + figure.heavy * (tier / (tiers - 1) - 0.4)),
          wide: (0.4 + 0.3 * random()) * (1 + 0.5 * t * t),
          tall: 0.05 + 0.04 * random(),
        });
      }
    }
    const [sway, sway2] = [random() * 7, random() * 7];
    const point = (angle, t) => {
      const up = Math.max(0, t);
      const body = figure.width * Math.sqrt(Math.max(0, 1 - up ** figure.blunt)) * (1 - 0.12 * up);
      const foot = 0.05 * Math.exp(-up / 0.05) + (t < 0 ? -t * 0.45 : 0);
      let bump = 0;
      for (const l of lumps) {
        const turn = Math.atan2(Math.sin(angle - l.angle), Math.cos(angle - l.angle)) / l.wide;
        const high = (t - l.t) / (l.tall * (t > l.t ? 1.45 : 0.85)); // 上はなだらか、下はえぐれる
        bump += (l.size * Math.exp(-turn * turn - high * high)) ** 3;
      }
      bump = Math.cbrt(bump); // 重なった所は足し合わせず、丸いかたまりが並んで見えるようにする
      bump *= Math.min(1, Math.sqrt(Math.max(0, 1 - up) / 0.16));
      const r = body + foot + bump;
      return [
        figure.lean * up ** 1.8 + 0.022 * Math.sin(5 * up + sway) + r * Math.cos(angle),
        t - 0.45 * bump * (1 - up * up),
        0.035 * Math.sin(4 * up + sway2) + r * Math.sin(angle),
        Math.min(1, 0.15 + bump / 0.07 + Math.max(0, 1 - up / 0.09)), // かたまりの間ほど暗い。根元は地面の雪になじませる
      ];
    };
    const position = [];
    const normal = [];
    const hollow = [];
    for (let i = 0; i <= rings; i++) {
      const t = -0.18 + 1.18 * (1 - (1 - i / rings) ** 1.55);
      for (let j = 0; j <= segments; j++) {
        const angle = (j / segments) * Math.PI * 2;
        const [x, y, z, ao] = point(angle, t);
        position.push(x, y, z);
        hollow.push(ao);
        // 面の向きは、網の粗さによらないよう、すぐ隣の点から求める
        const h = 0.012;
        const at = Math.min(t, 1 - 2 * h);
        const [a, b] = [point(angle + h * 3, at), point(angle - h * 3, at)];
        const [c, d] = [point(angle, at + h), point(angle, at - h)];
        const [u, v] = [[a[0] - b[0], a[1] - b[1], a[2] - b[2]], [c[0] - d[0], c[1] - d[1], c[2] - d[2]]];
        const n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
        if (t > 0.97) n[1] += Math.hypot(...n) * ((t - 0.97) / 0.03) * 2;
        const length = Math.hypot(...n) || 1;
        normal.push(n[0] / length, n[1] / length, n[2] / length);
      }
    }
    const index = [];
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segments; j++) {
        const a = i * (segments + 1) + j;
        const b = a + segments + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return { position, normal, hollow, index };
  }

  // 横が見る方向、縦が種類。色の R = 面の向き (右), G = 面の向き (上), B = くぼみの暗さ
  function drawFigure(ctx, variant) {
    const [cp, sp] = [Math.cos(VIEW_PITCH), Math.sin(VIEW_PITCH)];
    const { position, normal, hollow, index } = shape(variant, 28, 32);
    for (let view = 0; view < VIEWS; view++) {
      const angle = (view / VIEWS) * Math.PI * 2; // カメラのある方角 (0 = 風上)
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const points = [];
      for (let i = 0; i < position.length; i += 3) {
        const [x, y, z] = position.slice(i, i + 3);
        const near = x * c + z * s;
        points.push([
          (view + 0.5) * CELL + ((x * s - z * c) / FRAME) * CELL,
          (variant + 1) * CELL - ((y * cp - near * sp * 0.6 + FOOT) / FRAME) * CELL,
          near * cp + y * sp,
        ]);
      }
      const faces = [];
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, d] = [points[index[i]], points[index[i + 1]], points[index[i + 2]]];
        if ((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) >= 0) continue; // 裏側
        faces.push([a[2] + b[2] + d[2], i]);
      }
      faces.sort((a, b) => a[0] - b[0]);
      ctx.save();
      ctx.beginPath();
      ctx.rect(view * CELL, variant * CELL, CELL, CELL);
      ctx.clip();
      for (const [, i] of faces) {
        const ids = [index[i], index[i + 1], index[i + 2]];
        const mean = (f) => ids.reduce((sum, n) => sum + f(n), 0) / 3;
        const right = mean((n) => normal[n * 3] * s - normal[n * 3 + 2] * c);
        const up = mean((n) => normal[n * 3 + 1]);
        ctx.fillStyle = ctx.strokeStyle = `rgb(${[right * 0.5 + 0.5, up * 0.5 + 0.5, mean((n) => hollow[n])].map((v) => Math.round(v * 255)).join(',')})`;
        ctx.beginPath();
        ids.forEach((n, k) => ctx[k ? 'lineTo' : 'moveTo'](points[n][0], points[n][1]));
        ctx.closePath();
        ctx.fill();
        ctx.stroke(); // 三角形の継ぎ目を埋める
      }
      ctx.restore();
    }
  }

  // 画面の動きを止めないよう、1 種類ずつ間を空けて描く
  let atlas = null;
  function atlasTexture(THREE) {
    if (atlas) return atlas;
    const canvas = document.createElement('canvas');
    canvas.width = CELL * VIEWS;
    canvas.height = CELL * VARIANTS;
    const ctx = canvas.getContext('2d');
    atlas = new THREE.CanvasTexture(canvas);
    atlas.premultiplyAlpha = true;
    atlas.anisotropy = 2;
    const draw = (variant) => {
      drawFigure(ctx, variant);
      atlas.needsUpdate = true;
      map.triggerRepaint();
      if (variant + 1 < VARIANTS) setTimeout(draw, 30, variant + 1);
    };
    setTimeout(draw, 0, 0);
    return atlas;
  }

  // ------------------------------------------------------------------ 描画

  const LIGHT = `
        varying vec3 vLamp;
        varying vec3 vLampDir;
        uniform vec3 sunDir;
        uniform vec3 lit;
        uniform vec3 shade;
        uniform float power;
        uniform vec3 haze;
        vec3 snowLight(vec3 n, float open, float light, float far) {
          // 雪の中で光が散るので、日の当たらない側へなだらかに暗くなる。暗い所は、青みがかった日かげの色へ寄せる
          float sun = smoothstep(-0.4, 0.75, dot(n, sunDir)) * power;
          float k = (0.16 + 0.16 * n.y + 0.76 * sun) * mix(0.62, 1.0, open);
          vec3 day = mix(shade, lit, clamp(k, 0.0, 1.0));
          // 夜の明かりは、明かりのある側の面と、下のほうをよく照らす
          float toward = 0.4 + 0.6 * smoothstep(-0.5, 0.8, dot(n, vLampDir));
          return mix((day + vLamp * toward * mix(0.55, 1.0, open)) * light, haze, far);
        }`;
  // 足元の明るさと、明るいほうの向き
  const LAMP = `
        varying vec3 vLamp;
        varying vec3 vLampDir;
        ${night3d.GLSL}
        void readLamp(vec2 p) {
          vLamp = lampAt(p) * 1.25;
          float ahead = dot(lampAt(p + vec2(9.0, 0.0)) - lampAt(p - vec2(9.0, 0.0)), vec3(1.0));
          float side = dot(lampAt(p + vec2(0.0, 9.0)) - lampAt(p - vec2(0.0, 9.0)), vec3(1.0));
          vLampDir = normalize(vec3(ahead, 0.12, side));
        }`;
  const TREE = `
        attribute vec4 tree; // 東, 標高, 南, 高さ (m)
        attribute vec4 look; // 種類, 見える距離の割合, 太さ, 風上の向き (rad)
        uniform vec3 eye;
        uniform float exag;
        uniform float near;`;
  const UV = `vec2((view + 0.5 + position.x * 0.98) / ${VIEWS}.0, 1.0 - (look.x + 1.0 - position.y) / ${VARIANTS}.0)`;
  const viewFrom = (x, z) => `floor(mod((atan(${z}, ${x}) - look.w) / 6.2831853 * ${VIEWS}.0 + 0.5, ${VIEWS}.0))`;

  function create(THREE, { wind = 315 }) {
    const toward = ((wind - 90) * Math.PI) / 180; // 風上の向き (x = 東, z = 南 の平面の角度)
    const shared = {
      eye: { value: new THREE.Vector3() },
      exag: { value: 1 },
      reach: { value: 1 },
      near: { value: NEAR },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      lit: { value: new THREE.Color() },
      shade: { value: new THREE.Color() },
      power: { value: 1 },
      haze: { value: new THREE.Color() },
      rimed: { value: 0 },
      ...night3d.shared,
    };
    const atlas = atlasTexture(THREE);
    const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);

    const cardMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { ...shared, atlas: { value: atlas } },
      vertexShader: `
        ${TREE}
        uniform float reach;
        varying vec2 vUv;
        varying vec3 vRight;
        varying vec3 vFront;
        varying float vHaze;
        varying float vLight;
        ${trees3d.TREE_SIZE}
        ${LAMP}
        void main() {
          readLamp(tree.xz);
          vec3 root = vec3(tree.x, tree.y * exag, tree.z);
          vec3 toEye = eye - root;
          float d = length(toEye);
          float size = treeSize(tree.w, look.y, d) * step(near, d) * ${FRAME};
          vec2 flat2 = normalize(toEye.xz + vec2(1e-4));
          vRight = vec3(flat2.y, 0.0, -flat2.x);
          vFront = vec3(flat2.x, 0.0, flat2.y);
          float lean = 0.6 * clamp(toEye.y / d, 0.0, 1.0);
          vec3 up = normalize(vec3(-flat2.x * lean, 1.0, -flat2.y * lean));
          vec3 p = root + vRight * position.x * size * look.z + up * (position.y - ${(FOOT / FRAME + 0.02).toFixed(3)}) * size;
          float view = ${viewFrom('flat2.x', 'flat2.y')};
          vUv = ${UV};
          vLight = 0.965 + 0.06 * fract(look.w * 37.0);
          vHaze = smoothstep(0.15, 1.0, d / ${trees3d.REACH}.0) * 0.3;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D atlas;
        varying vec2 vUv;
        varying vec3 vRight;
        varying vec3 vFront;
        varying float vHaze;
        varying float vLight;
        ${LIGHT}
        void main() {
          vec4 c = texture2D(atlas, vUv);
          if (c.a < 0.5) discard;
          vec3 v = c.rgb / c.a;
          vec2 n = v.xy * 2.0 - 1.0;
          vec3 normal = normalize(vRight * n.x + vec3(0.0, n.y, 0.0) + vFront * sqrt(max(0.0, 1.0 - dot(n, n))));
          gl_FragColor = vec4(snowLight(normal, v.z, vLight, vHaze), 1.0);
        }`,
    });

    const solidMaterial = new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: `
        ${TREE}
        attribute float hollow;
        varying vec3 vNormal;
        varying vec3 vAt;
        varying vec3 vPlace;
        varying float vHollow;
        varying float vLight;
        varying float vFar;
        ${LAMP}
        void main() {
          readLamp(tree.xz);
          vec3 root = vec3(tree.x, tree.y * exag, tree.z);
          float d = distance(eye, root);
          float size = tree.w * step(d, near + ${OVERLAP}.0) * smoothstep(2.0, 6.0, d);
          float c = cos(look.w);
          float s = sin(look.w);
          vec3 p = position * vec3(look.z, 1.0, look.z);
          vec3 n = normalize(normal / vec3(look.z, 1.0, look.z));
          p = vec3(c * p.x - s * p.z, p.y - 0.02, s * p.x + c * p.z);
          vNormal = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
          vAt = position * tree.w + tree.xyz * 0.37;
          vHollow = hollow;
          vLight = 0.965 + 0.06 * fract(look.w * 37.0);
          vFar = d / near;
          vPlace = root + p * size - eye;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(root + p * size, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vAt;
        varying vec3 vPlace;
        varying float vHollow;
        varying float vLight;
        varying float vFar;
        ${LIGHT}
        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float noise(vec3 p) {
          vec3 i = floor(p);
          vec3 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                     mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }
        // 表面のこぶと、えびのしっぽのようなざらつき
        float rough(vec3 p) { return noise(p * 1.9) * 0.62 + noise(p * vec3(5.5, 6.5, 5.5)) * 0.22; }
        void main() {
          vec3 n = normalize(vNormal);
          float amount = 1.0 - smoothstep(0.35, 1.0, vFar);
          float grain = 0.0;
          if (amount > 0.01) {
            float at = rough(vAt);
            // 隣の画素との差から、ざらつきの傾きを求めて面の向きを変える
            vec3 px = dFdx(vPlace);
            vec3 py = dFdy(vPlace);
            vec3 a = cross(py, n);
            vec3 b = cross(n, px);
            float det = dot(px, a);
            n = normalize(abs(det) * n - sign(det) * (dFdx(at) * a + dFdy(at) * b) * 0.3 * amount);
            grain = (at - 0.43) * 0.5 * amount;
          }
          gl_FragColor = vec4(snowLight(n, clamp(vHollow + grain, 0.0, 1.0), vLight, 0.0), 1.0);
        }`,
    });

    const shadowMaterial = trees3d.makeShadowMaterial(THREE, {
      attributes: 'attribute vec4 look;',
      size: `treeSize(tree.w, look.y, d) * ${FRAME}`,
      view: `float view = ${viewFrom('-lay.x', '-lay.y')};`,
      uv: UV,
    });
    shadowMaterial.uniforms.atlas.value = atlas;

    // 近くの立体。カメラが動くたびに、近い順ではなく NEAR 以内のものを詰め直す
    const group = new THREE.Group();
    const solids = Array.from({ length: VARIANTS }, (_, variant) => {
      const { position, normal, hollow, index } = shape(variant, 24, 18);
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.setIndex(index);
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
      geometry.setAttribute('hollow', new THREE.Float32BufferAttribute(hollow, 1));
      for (const name of ['tree', 'look']) {
        const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MAX_NEAR * 4), 4);
        attribute.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute(name, attribute);
      }
      geometry.instanceCount = 0;
      const mesh = new THREE.Mesh(geometry, solidMaterial);
      mesh.frustumCulled = false;
      group.add(mesh);
      return mesh;
    });
    let gathered = null; // 詰め直したときのカメラの位置とまとまりの数

    // list: [{ x, z, ground, height, range, slope, random }]。range の大きい順に並んでいること
    function layer(list) {
      const tree = new Float32Array(list.length * 4);
      const look = new Float32Array(list.length * 4);
      const slope = new Float32Array(list.length * 2);
      list.forEach((t, i) => {
        tree.set([t.x, t.ground, t.z, t.height], i * 4);
        look.set([Math.floor(t.random * VARIANTS), t.range, 0.88 + 0.34 * ((t.random * 91) % 1), toward + (((t.random * 57) % 1) - 0.5) * 0.7], i * 4);
        slope.set(t.slope, i * 2);
      });
      const geometry = new THREE.InstancedBufferGeometry();
      geometry.index = quad.index;
      geometry.setAttribute('position', quad.attributes.position);
      geometry.setAttribute('tree', new THREE.InstancedBufferAttribute(tree, 4));
      geometry.setAttribute('look', new THREE.InstancedBufferAttribute(look, 4));
      geometry.setAttribute('slope', new THREE.InstancedBufferAttribute(slope, 2));
      const mesh = new THREE.Mesh(geometry, cardMaterial);
      const shadow = new THREE.Mesh(geometry, shadowMaterial);
      shadow.renderOrder = -0.4;
      for (const m of [mesh, shadow]) {
        m.frustumCulled = false;
        m.visible = false;
      }
      return { mesh, shadow, ranges: list.map((t) => t.range), tree, look };
    }

    function gather(eye, exag, near, layers) {
      const moved = gathered ? Math.hypot(gathered.x - eye.x, gathered.y - eye.y, gathered.z - eye.z) : Infinity;
      if (moved < OVERLAP * 0.7 && gathered.layers === layers.length && gathered.near === near) return;
      gathered = { x: eye.x, y: eye.y, z: eye.z, layers: layers.length, near };
      const found = solids.map(() => []);
      const reach = near + OVERLAP * 1.7;
      for (const { tree, look } of layers) {
        for (let i = 0; i < tree.length; i += 4) {
          const [dx, dz] = [tree[i] - eye.x, tree[i + 2] - eye.z];
          if (dx * dx + dz * dz > reach * reach) continue;
          const dy = tree[i + 1] * exag - eye.y;
          const d = dx * dx + dy * dy + dz * dz;
          if (d < reach * reach) found[look[i]].push({ d, i, tree, look });
        }
      }
      solids.forEach(({ geometry }, variant) => {
        // 多すぎるときは、近いものを残す
        const list = found[variant].sort((a, b) => a.d - b.d).slice(0, MAX_NEAR);
        list.forEach(({ i, tree, look }, n) => {
          geometry.attributes.tree.array.set(tree.subarray(i, i + 4), n * 4);
          geometry.attributes.look.array.set(look.subarray(i, i + 4), n * 4);
        });
        geometry.instanceCount = list.length;
        geometry.attributes.tree.needsUpdate = true;
        geometry.attributes.look.needsUpdate = true;
      });
      api.near = solids.reduce((sum, m) => sum + m.geometry.instanceCount, 0);
    }

    // layers: 近くにあるまとまり (layer の結果) / shadowUniforms: 木の影と同じ値を使う
    function update({ eye, exag, reach, look, layers, shadowUniforms }) {
      group.visible = look.winter;
      if (!look.winter) return;
      shared.eye.value.copy(eye);
      shared.exag.value = exag;
      shared.reach.value = reach;
      shared.near.value = NEAR * Math.min(1, reach / trees3d.REACH); // 動きが重い端末では、立体の範囲も狭める
      shared.sunDir.value.set(...look.sun.dir);
      const clear = look.weather === 'clear';
      shared.lit.value.setRGB(...(look.sun.low ? look.glow.color.map((v) => 0.3 + 0.7 * v) : clear ? [0.985, 0.99, 1] : [0.93, 0.945, 0.965]).map((v, i) => v * look.tone[i] * (look.night ? 1.15 : 1)));
      shared.shade.value.setRGB(...look.shade.map((c, i) => (look.night ? 0.1 + 0.9 * c : clear ? 0.48 + 0.52 * c : [0.7, 0.73, 0.77][i])));
      shared.power.value = clear ? 1 : 0.35;
      shared.haze.value.setRGB(...look.haze);
      for (const name of ['eye', 'exag', 'reach', 'lay', 'shade', 'strength']) shadowMaterial.uniforms[name].value = shadowUniforms[name].value;
      gather(eye, exag, shared.near.value, layers);
    }

    function dispose() {
      for (const { geometry } of solids) geometry.dispose();
      for (const m of [cardMaterial, solidMaterial, shadowMaterial, quad]) m.dispose();
    }
    return { group, layer, update, dispose };
  }

  const api = { create, near: 0 };
  return api;
})();
