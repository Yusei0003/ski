// ---------------------------------------------------------------------------
// ゲレンデを滑る、ほかのスキーヤーとスノーボーダー (冬だけ)
//
// コースの線ごとに一定の間隔で人を置き、左右にターンしながら上から下へ滑らせる。下まで来た人は、また上から滑る。
// 人の数・服・滑り方は実際の混みぐあいではなく、景色の大きさと動きを伝えるための飾り。
//   天気と時間 … 吹雪は少なく、夜はナイターのコースだけ
//   あり・なし … 画面のボタンで選ぶ (app.js の people)
//   軽さ       … カメラの近くの人だけを、同じ形をまとめて描く (InstancedMesh)。コースの標高も、近づいてから読む
// 描画は buildings.js が受け持つ。
// ---------------------------------------------------------------------------

const skiers3d = (() => {
  const REACH = 520; // 人を描く範囲 (m)
  const LIMIT = 90; // 一度に描く人数の上限
  const SHADOWS = 14; // 影を落とす人数 (スキーとスノーボードで、それぞれ近い順)
  const LIGHT = { reach: 260, limit: 36 }; // 動きが重い端末で使う値
  const GAP = { novice: 32, easy: 32, intermediate: 40, advanced: 70, expert: 110 }; // 1 人あたりのコースの長さ (m)
  const STEP = 8; // コースの線を区切る間隔 (m)
  const SIDE = 12; // 地面の傾きを見る、線からの距離 (m)
  const SPREAD = 16; // コースが広くても、線からこれより遠くは滑らない (m)
  const SKIP = /backcountry|^no$/;
  const JACKETS = ['#c8352e', '#1f3f78', '#e0a21b', '#1e7f86', '#eceff2', '#22262b', '#e0662a', '#6b3f86', '#5f6b3a', '#63a7d6', '#d9527a', '#3a8f4f'];
  const PANTS = ['#23272c', '#23272c', '#5b6168', '#c9b48c', '#243a5e', '#e6e8ea', '#4b3b31'];

  // ------------------------------------------------------------------ 形
  // 滑る向きを +x、右を +z、雪面を y = 0 とする。part: 0 = 決まった色, 1 = 上着, 2 = ズボン

  function shapeOf(THREE, board) {
    const [pos, nor, col, part] = [[], [], [], []];
    const add = (geometry, matrix, color, kind) => {
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      g.applyMatrix4(matrix);
      const c = new THREE.Color().setStyle(color, THREE.LinearSRGBColorSpace);
      pos.push(...g.attributes.position.array);
      nor.push(...g.attributes.normal.array);
      for (let i = 0; i < g.attributes.position.count; i++) {
        col.push(c.r, c.g, c.b);
        part.push(kind);
      }
    };
    const up = new THREE.Vector3(0, 1, 0);
    const limb = (p, q, r, color, kind = 0) => {
      const [a, b] = [new THREE.Vector3(...p), new THREE.Vector3(...q)];
      const dir = b.clone().sub(a);
      const turn = new THREE.Quaternion().setFromUnitVectors(up, dir.clone().normalize());
      add(new THREE.CapsuleGeometry(r, dir.length(), 1, 6), new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new THREE.Vector3(1, 1, 1)), color, kind);
    };
    const box = (x, y, z, l, h, w, color, kind = 0) => add(new THREE.BoxGeometry(l, h, w), new THREE.Matrix4().makeTranslation(x, y, z), color, kind);
    const ball = (x, y, z, r, color) => add(new THREE.SphereGeometry(r, 7, 5), new THREE.Matrix4().makeTranslation(x, y, z), color, 0);
    const [WHITE, SKIN, DARK, STEEL] = ['#ffffff', '#d9a98a', '#23272d', '#8b949c'];

    if (board) {
      // 体は横向き、顔は進む向き
      box(0, 0.035, 0, 1.3, 0.03, 0.27, '#2b2f36');
      for (const s of [-1, 1]) {
        box(s * 0.7, 0.06, 0, 0.18, 0.03, 0.22, '#2b2f36');
        box(s * 0.27, 0.12, 0.02, 0.15, 0.16, 0.32, DARK);
        limb([s * 0.27, 0.24, 0], [s * 0.25, 0.52, 0.16], 0.075, WHITE, 2);
        limb([s * 0.25, 0.52, 0.16], [s * 0.1, 0.82, -0.06], 0.095, WHITE, 2);
        limb([s * 0.17, 1.26, 0.06], [s * 0.42, 1.06, 0.14], 0.06, WHITE, 1);
        limb([s * 0.42, 1.06, 0.14], [s * 0.64, 1.02, 0.2], 0.05, WHITE, 1);
        ball(s * 0.7, 1.01, 0.22, 0.06, DARK);
      }
      limb([0, 0.9, -0.05], [0.02, 1.2, 0.07], 0.18, WHITE, 1);
      ball(0.07, 1.52, 0.1, 0.13, DARK);
      box(0.17, 1.52, 0.11, 0.06, 0.09, 0.17, '#e08a2c');
      box(0.16, 1.43, 0.11, 0.05, 0.07, 0.11, SKIN);
    } else {
      for (const s of [-1, 1]) {
        box(0.02, 0.035, s * 0.15, 1.45, 0.025, 0.09, '#d7dce0');
        box(0.8, 0.075, s * 0.15, 0.2, 0.025, 0.08, '#d7dce0');
        box(0, 0.16, s * 0.15, 0.3, 0.22, 0.11, DARK);
        limb([0.04, 0.3, s * 0.15], [0.2, 0.52, s * 0.14], 0.07, WHITE, 2);
        limb([0.2, 0.52, s * 0.14], [-0.06, 0.82, s * 0.1], 0.09, WHITE, 2);
        limb([0.12, 1.24, s * 0.2], [0.26, 1.02, s * 0.33], 0.055, WHITE, 1);
        limb([0.26, 1.02, s * 0.33], [0.5, 1.03, s * 0.32], 0.048, WHITE, 1);
        ball(0.56, 1.03, s * 0.32, 0.055, DARK);
        limb([0.56, 1.06, s * 0.34], [-0.3, 0.42, s * 0.5], 0.011, STEEL);
      }
      limb([-0.05, 0.9, 0], [0.1, 1.18, 0], 0.18, WHITE, 1);
      ball(0.23, 1.48, 0, 0.13, '#3a4149');
      box(0.33, 1.47, 0, 0.06, 0.09, 0.18, '#5aa0c8');
      box(0.32, 1.38, 0, 0.05, 0.07, 0.11, SKIN);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('tint', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
    for (const name of ['jacket', 'pants', 'slope']) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 3), 3));
    geo.setAttribute('shown', new THREE.InstancedBufferAttribute(new Float32Array(LIMIT), 1));
    return geo;
  }

  const makeMaterial = (THREE) =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { eye: { value: new THREE.Vector3() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, lit: { value: new THREE.Color() }, shade: { value: new THREE.Color() }, ...night3d.shared },
      vertexShader: `
        attribute vec3 tint;
        attribute float part;
        attribute vec3 jacket;
        attribute vec3 pants;
        attribute float shown;
        uniform vec3 eye;
        uniform vec3 sunDir;
        uniform vec3 lit;
        uniform vec3 shade;
        varying vec3 vColor;
        varying float vShown;
        ${night3d.GLSL}
        void main() {
          vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz;
          vec3 n = normalize(mat3(instanceMatrix) * normal);
          vec3 base = part > 1.5 ? pants : part > 0.5 ? jacket : tint;
          vec3 light = mix(shade, lit, max(0.0, dot(n, sunDir))) * (0.86 + 0.14 * n.y);
          vec2 from = lampFrom(p.xz);
          vec3 lampDir = normalize(vec3(from.x, 0.4, from.y));
          vColor = base * (light + lampAt(p.xz) * (0.3 + 0.95 * max(0.0, dot(n, lampDir))));
          vShown = shown;
          mat4 m = projectionMatrix * modelViewMatrix;
          gl_Position = m * vec4(p, 1.0);
          // 地図の地形とのわずかなずれで足が隠れないよう、前後の判定だけ手前にする
          vec4 q = m * vec4(mix(p, eye, 0.02), 1.0);
          if (gl_Position.w > 0.0 && q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vShown;
        void main() {
          // コースの端や、描く範囲の端では、点々と間引いて現れたり消えたりさせる
          if (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > vShown) discard;
          gl_FragColor = vec4(vColor, 1.0);
        }`,
    });

  // 影: 体の形を、日の光の向きに雪面へ押しつぶして描く
  const makeShadow = (THREE) =>
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      depthWrite: false,
      // 重なった所が二重に暗くならないよう、雪と影の色の暗いほうを残す
      blending: THREE.CustomBlending,
      blendEquation: THREE.MinEquation,
      blendEquationAlpha: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      uniforms: { eye: { value: new THREE.Vector3() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, color: { value: new THREE.Color() } },
      vertexShader: `
        attribute vec3 slope;
        attribute float shown;
        uniform vec3 eye;
        uniform vec3 sunDir;
        varying float vShown;
        void main() {
          vec3 foot = instanceMatrix[3].xyz;
          vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz;
          p -= sunDir * max(0.0, dot(p - foot, slope)) / max(0.2, dot(sunDir, slope));
          vShown = shown;
          mat4 m = projectionMatrix * modelViewMatrix;
          gl_Position = m * vec4(p, 1.0);
          vec4 q = m * vec4(mix(p, eye, 0.015), 1.0);
          if (gl_Position.w > 0.0 && q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
        }`,
      fragmentShader: `
        uniform vec3 color;
        varying float vShown;
        void main() {
          if (vShown < 0.5) discard;
          gl_FragColor = vec4(color, 0.0);
        }`,
    });

  // ナイターの影: 近くの照明の柱ごとに、柱と反対の向きへ伸ばす。滑っていくと、影が体のまわりを回る
  const LAMPS = 2; // 1 人の影を落とす柱の数
  const makeLampShadow = (THREE, shape) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', shape.attributes.position);
    for (const name of ['slope', 'ray', 'dim']) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(SHADOWS * LAMPS * 3), 3));
    const material = makeShadow(THREE);
    material.vertexShader = material.vertexShader
      .replace('attribute float shown;', 'attribute vec3 ray;\n        attribute vec3 dim;\n        varying vec3 vDim;')
      .replaceAll('sunDir', 'ray')
      .replace('uniform vec3 ray;', '')
      .replace('varying float vShown;', '')
      .replace('vShown = shown;', 'vDim = dim;');
    material.fragmentShader = 'varying vec3 vDim; void main() { gl_FragColor = vec4(vDim, 0.0); }';
    const mesh = new THREE.InstancedMesh(geometry, material, SHADOWS * LAMPS);
    mesh.frustumCulled = false;
    mesh.renderOrder = -0.4;
    return mesh;
  };

  // ------------------------------------------------------------------ コース

  // 線を STEP ごとの点に分け、角を丸める。点は [x, z, 線から左右へ滑れる幅]
  function resample(pts) {
    const out = [pts[0]];
    let left = STEP;
    for (let i = 1; i < pts.length; i++) {
      let [a, b] = [pts[i - 1], pts[i]];
      let len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (len >= left) {
        a = a.map((v, k) => v + ((b[k] - v) * left) / len);
        len -= left;
        out.push(a);
        left = STEP;
      }
      left -= len;
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < out.length - 1; i++) out[i] = out[i].map((v, k) => (out[i - 1][k] + v * 2 + out[i + 1][k]) / 4);
    }
    return out;
  }

  // features: アプリのコースの線 (GeoJSON) / project: [経度, 緯度] → [東 m, 北 m] / elevationsAt: z14 のタイル座標の並び → 標高
  function create(THREE, features, project, origin, elevationsAt) {
    const base = maplibregl.MercatorCoordinate.fromLngLat(origin);
    const meter = base.meterInMercatorCoordinateUnits();
    const random = trees3d.randomFrom(features.length + 11);
    const between = (a, b) => a + (b - a) * random();
    const pick = (list) => list[Math.floor(random() * list.length)];
    const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const flat = (p) => {
      const [x, y] = project(p);
      return [x, -y];
    };

    const courses = [];
    for (const f of features) {
      const { kind, difficulty, grooming, lit, litClip } = f.properties;
      const gap = GAP[difficulty] || (difficulty ? 0 : 60);
      if (kind !== 'run' || f.geometry.type !== 'LineString' || !gap || SKIP.test(grooming)) continue;
      const pts = resample(pistes.sidesOf(f.geometry.coordinates).map(({ at, left, right }) => [...flat(at), Math.min(left, right, SPREAD) - 2]));
      if (pts.length < 12) continue; // 短すぎる線
      const [xs, zs] = [0, 1].map((k) => pts.map((p) => p[k]));
      const length = (pts.length - 1) * STEP;
      const gentle = gap === GAP.easy;
      const count = Math.max(1, Math.round(length / gap));
      const people = Array.from({ length: count }, (_, i) => {
        const turn = between(2, gentle ? 6 : 4.5); // ターンの幅の半分 (m)
        return {
          at: ((i + random() * 0.9) / count) * length,
          rank: random(), // 人が少ないときに、残す順
          board: random() < 0.38,
          pace: gentle ? between(4, 9) : between(7, 13), // m/秒
          turn,
          wave: turn * between(7, 11), // ターン 1 往復で進む長さ (m)
          phase: between(0, Math.PI * 2),
          lane: between(-1, 1), // コースのどのあたりを滑るか (-1 = 左端, 1 = 右端)
          rest: random() < 0.3 ? between(6, 16) : 0, // 途中で立ち止まる時間 (秒)
          ride: between(18, 45), // 次に立ち止まるまでの時間 (秒)
          clock: between(0, 50),
          go: 1,
          jacket: rgb(pick(JACKETS)),
          pants: rgb(pick(PANTS)),
        };
      });
      courses.push({ pts, length, people, lit: !!lit, clip: litClip && [...flat(litClip), litClip[2]], ground: null, box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)] });
    }

    // コースの線と、その左右の標高を読む。上から下へ並べ直す
    async function readGround(course) {
      course.ground = 'pending';
      const sides = course.pts.map((p, i) => {
        const [a, b] = [course.pts[Math.max(0, i - 1)], course.pts[Math.min(course.pts.length - 1, i + 1)]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [(-(b[1] - a[1]) / len) * SIDE, ((b[0] - a[0]) / len) * SIDE]; // 進む向きの右へ SIDE m
      });
      const spots = course.pts.flatMap(([x, z], i) => [-1, 0, 1].map((s) => [x + sides[i][0] * s, z + sides[i][1] * s]));
      const hs = await elevationsAt(spots.map(([x, z]) => [(base.x + x * meter) * 2 ** 14, (base.y + z * meter) * 2 ** 14]));
      if (hs.some((h) => h == null)) return; // 標高が読めないコースには、人を出さない
      let ground = course.pts.map((_, i) => hs.slice(i * 3, i * 3 + 3));
      if (ground[0][1] < ground.at(-1)[1]) {
        course.pts.reverse();
        ground = ground.reverse().map((g) => g.reverse());
      }
      course.ground = ground;
      map.triggerRepaint();
    }

    // コースの s m の地点を、線から右へ o m 離れた所の位置と、向き・傾き
    function place(course, s, o, exag) {
      const k = Math.min(course.pts.length - 1.001, Math.max(0, s / STEP));
      const i = Math.floor(k);
      const t = k - i;
      const { pts, ground } = course;
      const at = (j) => pts[Math.min(pts.length - 1, Math.max(0, j))];
      const way = (j) => [at(j + 1)[0] - at(j - 1)[0], at(j + 1)[1] - at(j - 1)[1]];
      const [u, v] = [way(i), way(i + 1)];
      const dir = [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t];
      const len = Math.hypot(...dir) || 1;
      const [fx, fz] = [dir[0] / len, dir[1] / len];
      const mix = (c) => ground[i][c] + (ground[i + 1][c] - ground[i][c]) * t;
      const [l, m, r] = [mix(0), mix(1), mix(2)];
      const side = o > 0 ? r - m : m - l;
      return {
        x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t - fz * o,
        y: (m + (side * o) / SIDE) * exag,
        z: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t + fx * o,
        fx,
        fz,
        down: ((ground[i + 1][1] - ground[i][1]) / STEP) * exag, // 進む向きの傾き
        across: ((r - l) / (SIDE * 2)) * exag, // 右へ向かう傾き
      };
    }

    // ターンの幅と、線から右へ離れる距離。狭い所では小さく回る
    function weave(course, person) {
      const room = course.pts[Math.min(course.pts.length - 1, Math.round(person.at / STEP))][2];
      const turn = Math.min(person.turn, Math.max(0.8, room));
      const angle = (person.at / person.wave) * Math.PI * 2 + person.phase;
      return { turn, angle, offset: person.lane * Math.max(0, room - turn) + Math.sin(angle) * turn };
    }

    const group = new THREE.Group();
    const material = makeMaterial(THREE);
    const shadowMaterial = makeShadow(THREE);
    const meshes = [false, true].map((board) => {
      const mesh = new THREE.InstancedMesh(shapeOf(THREE, board), material, LIMIT);
      mesh.frustumCulled = false;
      // 影は同じ形・同じ並びを使い、先頭の何人かだけ描く
      const shadow = new THREE.InstancedMesh(mesh.geometry, shadowMaterial, LIMIT);
      shadow.instanceMatrix = mesh.instanceMatrix;
      shadow.frustumCulled = false;
      shadow.renderOrder = -0.4; // 雪面の質感 (-0.5) の後、建物 (0) の前
      const lampShadow = makeLampShadow(THREE, mesh.geometry);
      group.add(mesh, shadow, lampShadow);
      return Object.assign(mesh, { shadow, lampShadow });
    });
    const [forward, normal, right] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

    function put(mesh, n, p, person, bend, lean, shown) {
      // bend: ターンで横を向く角度の傾き / lean: 内側へ倒れる角度
      const c = 1 / Math.hypot(1, bend);
      const [f, r] = [c, bend * c]; // 進む向きと右向きの割合
      forward.set(p.fx * f - p.fz * r, p.down * f + p.across * r, p.fz * f + p.fx * r).normalize();
      normal.set(-p.down * p.fx + p.across * p.fz, 1, -p.down * p.fz - p.across * p.fx).normalize();
      mesh.geometry.attributes.slope.array.set([normal.x, normal.y, normal.z], n * 3);
      right.crossVectors(forward, normal).normalize();
      normal.crossVectors(right, forward);
      const [cos, sin] = [Math.cos(lean), Math.sin(lean)];
      const [ux, uy, uz] = ['x', 'y', 'z'].map((k) => normal[k] * cos + right[k] * sin);
      const [rx, ry, rz] = ['x', 'y', 'z'].map((k) => right[k] * cos - normal[k] * sin);
      mesh.instanceMatrix.array.set([forward.x, forward.y, forward.z, 0, ux, uy, uz, 0, rx, ry, rz, 0, p.x, p.y, p.z, 1], n * 16);
      const { jacket, pants, shown: fade } = mesh.geometry.attributes;
      jacket.array.set(person.jacket, n * 3);
      pants.array.set(person.pants, n * 3);
      fade.array[n] = shown;
    }

    // 近い人から順に、照明の影を並べる
    function castLamps(mesh, look, eye, slow) {
      const shadow = mesh.lampShadow;
      const { slope, ray, dim } = shadow.geometry.attributes;
      shadow.count = 0;
      for (let n = 0; n < Math.min(mesh.count, SHADOWS) && look.night && !slow; n++) {
        const matrix = mesh.instanceMatrix.array.subarray(n * 16, n * 16 + 16);
        const light = night3d.sample(matrix[12], matrix[14]);
        const level = Math.max(...light);
        if (level < 0.08 || mesh.geometry.attributes.shown.array[n] < 0.5) continue;
        for (const { dir, share } of night3d.strongest(matrix[12], matrix[14], LAMPS)) {
          // その柱の光が届かないときの、雪面の明るさ
          const left = Math.min(1, level / 0.97 - 1e-3);
          const rest = 0.97 * (1 - Math.exp(Math.log(1 - left) * (1 - share * 0.9) ** 0.62));
          const k = shadow.count++;
          shadow.instanceMatrix.array.set(matrix, k * 16);
          slope.array.set(mesh.geometry.attributes.slope.array.subarray(n * 3, n * 3 + 3), k * 3);
          ray.array.set(dir, k * 3);
          dim.array.set(light.map((v, c) => (v / level) * rest + look.tone[c] * (1 - rest)), k * 3);
        }
      }
      shadow.visible = shadow.count > 0;
      if (!shadow.visible) return;
      shadow.material.uniforms.eye.value.copy(eye);
      for (const attr of [shadow.instanceMatrix, slope, ray, dim]) attr.needsUpdate = true;
    }

    // eye: カメラの位置 / dt: 前の描画からの秒数 / height: 地面からカメラまでのおおよその高さ (m)。描いた人数を返す
    function update({ look, eye, exag, height, dt, slow }) {
      const { reach, limit } = slow ? LIGHT : { reach: REACH, limit: LIMIT };
      group.visible = look.winter && height < reach;
      if (!group.visible) return 0;
      const crowd = look.storm ? 0.4 : look.night ? 0.75 : 1;
      const near = [];
      for (const course of courses) {
        if (look.night && !course.lit) continue;
        const [x0, x1, z0, z1] = course.box;
        if (Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x1), Math.max(z0 - eye.z, 0, eye.z - z1)) > reach) continue;
        if (!course.ground) readGround(course);
        if (!Array.isArray(course.ground)) continue;
        for (const person of course.people) {
          // 立ち止まる所と動き出す所は、ゆっくり速さを変える
          person.clock += dt;
          const cycle = person.ride + person.rest;
          const wanted = person.rest && person.clock % cycle > person.ride ? 0 : 1;
          person.go += Math.max(-dt * 0.8, Math.min(dt * 0.5, wanted - person.go));
          person.at = (person.at + person.pace * person.go * dt) % course.length;
          if (person.rank > crowd) continue;
          const way = weave(course, person);
          const p = place(course, person.at, way.offset, exag);
          const d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
          if (d > reach || d < 3.5) continue; // 自分と重なる人は出さない
          if (look.night && course.clip && Math.hypot(p.x - course.clip[0], p.z - course.clip[1]) > course.clip[2]) continue;
          near.push({ course, person, p, d, way });
        }
      }
      near.sort((a, b) => a.d - b.d);
      near.length = Math.min(near.length, limit);
      const counts = [0, 0];
      for (const { course, person, p, d, way: { turn, angle } } of near) {
        const k = (Math.PI * 2) / person.wave;
        const bend = Math.cos(angle) * turn * k * (0.35 + 0.65 * person.go) + (1 - person.go) * 1.6; // 止まるときは横を向く
        const curve = -Math.sin(angle) * turn * k * k; // 曲がる強さ
        const lean = Math.max(-0.6, Math.min(0.6, Math.atan((curve * (person.pace * person.go) ** 2) / 9.8)));
        const ends = Math.min(person.at, course.length - person.at) / 14;
        const shown = Math.min(1, ends, (reach - d) / (reach * 0.15), (d - 3.5) / 2);
        const which = Number(person.board);
        put(meshes[which], counts[which]++, p, person, bend, lean, shown);
      }
      meshes.forEach((mesh, i) => {
        mesh.count = counts[i];
        mesh.visible = mesh.count > 0;
        mesh.shadow.count = Math.min(counts[i], SHADOWS);
        mesh.shadow.visible = mesh.visible && look.shadow > 0 && !slow;
        castLamps(mesh, look, eye, slow);
        if (!mesh.visible) return;
        const { jacket, pants, shown, slope } = mesh.geometry.attributes;
        for (const attr of [mesh.instanceMatrix, jacket, pants, shown, slope]) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, mesh.count * attr.itemSize);
          attr.needsUpdate = true;
        }
      });
      const u = material.uniforms;
      u.eye.value.copy(eye);
      u.sunDir.value.set(...look.sun.dir).normalize();
      const w = shadowMaterial.uniforms;
      w.eye.value.copy(eye);
      w.sunDir.value.copy(u.sunDir.value);
      w.color.value.setRGB(...look.shade.map((v) => 1 - (1 - v) * 0.6));
      const clear = look.sparkle > 0 && !look.night;
      const [lit, shade] = look.night ? [1.1, 0.8] : clear ? [1.12, 0.62] : [0.92, 0.82];
      u.lit.value.setRGB(...(look.sun.low ? [1.12, 0.93, 0.78] : look.tone).map((v) => v * lit));
      u.shade.value.setRGB(...(look.sun.low ? [0.86, 0.9, 1.08] : look.tone).map((v) => v * shade));
      return near.length;
    }

    function dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.dispose();
        mesh.lampShadow.geometry.dispose();
        mesh.lampShadow.material.dispose();
        mesh.lampShadow.dispose();
      }
      material.dispose();
      shadowMaterial.dispose();
    }
    return { group, update, dispose };
  }

  return { create };
})();
