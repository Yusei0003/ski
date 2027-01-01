// ---------------------------------------------------------------------------
// カメラの近くの雪面の質感 (冬だけ)
//
// カメラを中心にした細かい地面の板を、地図の地形に重ねて、次の模様だけを薄く描く。
//   圧雪の筋 … コースの線からの距離で決まる縞。圧雪車の 1 回分の幅ごとに、明るさもわずかに変える
//   凹凸     … 圧雪していない雪の、風でできたゆるい波
//   非圧雪   … 圧雪しないコースの、ふかふかの起伏と、滑った人の跡 (シュプール)
//   きらめき … 晴れた日に、見る向きで光ったり消えたりする細かい点
// 描画は buildings.js が受け持つ。
// ---------------------------------------------------------------------------

const snow3d = (() => {
  const STEP = 4; // 板の点の間隔 (m)
  const HALF = 30; // 中心から端までの点の数
  const SIZE = HALF * 2 + 1;
  const SHIFT = 12; // カメラがこれだけ動いたら作り直す (m)
  const EDGE = 5; // コースの端で、これだけかけて筋を消す (m)
  const BIN = 64; // コースの線を探すためのマス目 (m)
  const POWDER = /backcountry|^no$/;

  // 折れ線の角で、筋や滑った跡が折れ曲がらないよう、細かく分けてならす。点は [x, z, 左の幅, 右の幅]
  function smooth(line) {
    let out = [line[0]];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 8));
      for (let k = 1; k <= n; k++) out.push(a.map((v, c) => v + ((b[c] - v) * k) / n));
    }
    for (let pass = 0; pass < 6; pass++) {
      out = out.map((p, i) => (i && i < out.length - 1 ? p.map((v, k) => (out[i - 1][k] + v * 2 + out[i + 1][k]) / 4) : p));
    }
    return out;
  }

  // features: アプリのコースの線 (GeoJSON) / project: [経度, 緯度] → [東 m, 北 m] / elevationsAt: z14 のタイル座標の並び → 標高
  function create(THREE, features, project, origin, elevationsAt) {
    const bins = new Map();
    for (const f of features) {
      if (f.properties.kind !== 'run' || f.properties.difficulty === 'park' || f.properties.grooming === 'mogul') continue;
      const powder = POWDER.test(f.properties.grooming) || f.properties.difficulty === 'freeride';
      let along = 0; // コースの始まりからの長さ (m)
      const sides = pistes.sidesOf(f.geometry.coordinates);
      const pts = smooth(sides.map(({ at, left, right }) => {
        const [x, y] = project(at);
        return [x, -y, left, right];
      }));
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]];
        const line = { a, b, powder, along };
        along += Math.hypot(b[0] - a[0], b[1] - a[1]);
        const reach = Math.max(a[2], a[3], b[2], b[3]);
        const range = (k) => [Math.floor((Math.min(a[k], b[k]) - reach) / BIN), Math.floor((Math.max(a[k], b[k]) + reach) / BIN)];
        const [[x0, x1], [z0, z1]] = [range(0), range(1)];
        for (let bx = x0; bx <= x1; bx++) {
          for (let bz = z0; bz <= z1; bz++) {
            const key = `${bx},${bz}`;
            if (!bins.has(key)) bins.set(key, []);
            bins.get(key).push(line);
          }
        }
      }
    }

    // 一番近いコースの、線からの距離 (進む向きの右が +) と、始まりからの長さ、端までの近さ (端 = 0, EDGE m 内側から = 1)。コースの外なら null
    function courseAt(x, z) {
      let best = null;
      let near = Infinity;
      for (const { a, b, powder, along } of bins.get(`${Math.floor(x / BIN)},${Math.floor(z / BIN)}`) || []) {
        const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
        const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
        const d = (x - a[0] - dx * t) ** 2 + (z - a[1] - dz * t) ** 2;
        if (d >= near) continue;
        const offset = Math.sqrt(d) * Math.sign(dx * (z - a[1]) - dz * (x - a[0]) || 1);
        const side = offset < 0 ? 2 : 3;
        const inside = (a[side] + (b[side] - a[side]) * t - Math.abs(offset)) / EDGE;
        if (inside <= 0) continue;
        near = d;
        best = { offset, along: along + t * Math.hypot(dx, dz), powder, inside: Math.min(1, inside) };
      }
      return best;
    }

    const geometry = new THREE.BufferGeometry();
    const position = new THREE.BufferAttribute(new Float32Array(SIZE * SIZE * 3), 3);
    const piste = new THREE.BufferAttribute(new Float32Array(SIZE * SIZE * 4), 4); // コースの線からの距離, 始まりからの長さ, 圧雪の度合い, 非圧雪の度合い (どちらもコースの端で 0)
    geometry.setAttribute('position', position);
    geometry.setAttribute('piste', piste);
    const index = [];
    for (let r = 0; r < SIZE - 1; r++) {
      for (let c = 0; c < SIZE - 1; c++) {
        const a = r * SIZE + c;
        index.push(a, a + SIZE, a + 1, a + 1, a + SIZE, a + SIZE + 1);
      }
    }
    geometry.setIndex(index);

    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: false, // 建物や木より先に描く
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      uniforms: {
        ...night3d.shared,
        exag: { value: 1 },
        eye: { value: new THREE.Vector3() },
        sun: { value: new THREE.Vector2() },
        shade: { value: new THREE.Color() },
        relief: { value: 1 },
        sparkle: { value: 1 },
      },
      vertexShader: `
        attribute vec4 piste;
        uniform float exag;
        uniform vec3 eye;
        varying vec3 vPos;
        varying vec4 vPiste;
        void main() {
          vec3 p = vec3(position.x, position.y * exag, position.z);
          vPos = p;
          vPiste = piste;
          mat4 m = projectionMatrix * modelViewMatrix;
          gl_Position = m * vec4(p, 1.0);
          // 地図の地形とのわずかなずれで隠れないよう、前後の判定だけ手前にする
          vec4 q = m * vec4(mix(p, eye, 0.08), 1.0);
          if (gl_Position.w > 0.0 && q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
        }`,
      fragmentShader: `
        uniform vec3 eye;
        uniform vec2 sun;
        uniform vec3 shade;
        uniform float relief;
        uniform float sparkle;
        varying vec3 vPos;
        varying vec4 vPiste;
        ${night3d.GLSL}
        float hash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        // 値と傾き (x, z 方向) を返すなめらかなノイズ
        vec3 noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          vec2 du = 6.0 * f * (1.0 - f);
          float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
          float k = a - b - c + d;
          return vec3(a + (b - a) * u.x + (c - a) * u.y + k * u.x * u.y, du * (vec2(b - a, c - a) + k * u.yx));
        }
        void main() {
          float dist = distance(eye, vPos);
          float fade = 1.0 - smoothstep(60.0, 112.0, dist);
          if (fade <= 0.0) discard;
          vec2 g = vPos.xz;
          float footprint = max(length(dFdx(g)), length(dFdy(g))); // 1 画素が地面で何 m か
          float s = vPiste.x;
          float groomed = vPiste.z;
          float powder = vPiste.w;

          // ゆるい波: 太陽と反対を向いた面が暗くなる
          vec2 slope = vec2(0.0);
          slope += noise(g / 9.0).yz * 0.55;
          slope += noise(g / 3.1 + 17.0).yz * 0.4 * (1.0 - smoothstep(0.4, 1.5, footprint));
          slope += noise(g / 0.9 + 41.0).yz * 0.22 * (1.0 - smoothstep(0.12, 0.45, footprint));
          // 非圧雪: 積もった雪のふくらみ
          slope += powder * (noise(g / 4.2 + 71.0).yz * 1.0 + noise(g / 1.7 + 7.0).yz * 1.1 * (1.0 - smoothstep(0.3, 1.0, footprint)));
          // ナイターでは、低い所から横に照らされるので、凹凸がくっきり浮かぶ
          vec3 lamp = lampAt(g);
          float lit = max(lamp.r, max(lamp.g, lamp.b));
          vec2 from = lampFrom(g);
          float wave = mix(dot(slope, sun), dot(slope, from) * 1.7, lit);
          float dark = 0.035 + max(0.0, wave) * 0.2 * relief * (1.0 - 0.75 * groomed * (1.0 - 0.5 * lit));

          // 圧雪: 細かい筋、圧雪車の幅ごとの継ぎ目と明るさの違い
          float fs = fwidth(s);
          float lines = 0.5 + 0.5 * sin(s * 6.2832 / 0.22);
          float coarse = 0.5 + 0.5 * sin(s * 6.2832 / 0.88);
          float ridge = lines * (1.0 - smoothstep(0.05, 0.11, fs)) * 0.085 + coarse * (1.0 - smoothstep(0.2, 0.44, fs)) * 0.04;
          float pass = s / 5.5;
          float seam = 1.0 - smoothstep(0.1, 0.22, abs(fract(pass) - 0.5) * 5.5);
          float band = mod(floor(pass + 0.5), 2.0);
          ridge += seam * 0.1 * (1.0 - smoothstep(0.15, 0.5, fs)) + band * 0.035;
          dark += ridge * groomed * (0.75 + 0.35 * relief);

          // 非圧雪: 滑った跡。左右に曲がりながら下りる溝を、幅 3m ごとに 1 本ずつ描く
          float rim = 0.0;
          if (powder > 0.01) {
            vec2 gx = dFdx(g), gy = dFdy(g);
            float det = gx.x * gy.y - gx.y * gy.x;
            vec2 right = vec2(dFdx(s) * gy.y - dFdy(s) * gx.y, dFdy(s) * gx.x - dFdx(s) * gy.x) / (abs(det) < 1e-9 ? 1e-9 : det); // コースの右の向き
            float light = clamp(mix(dot(right, sun), dot(right, from), lit), -1.0, 1.0);
            for (int i = -2; i <= 2; i++) {
              float lane = floor(s / 3.0) + float(i);
              float h1 = hash(vec2(lane, 3.7)), h2 = hash(vec2(lane, 9.1)), h3 = hash(vec2(lane, 5.3));
              float k = 6.2832 / mix(13.0, 25.0, h1);
              float swing = mix(0.9, 2.4, h2);
              float turn = vPiste.y * k + h3 * 6.2832 + 0.7 * sin(vPiste.y * k * 0.23 + h2 * 9.0);
              float lean = swing * k * cos(turn);
              float d = (s - (lane + 0.2 + 0.6 * h3) * 3.0 - swing * sin(turn)) / sqrt(1.0 + lean * lean);
              // スキーは細い溝が 2 本、スノーボードは太い溝が 1 本
              float board = step(0.6, h1);
              float e = mix(abs(d) - 0.17, abs(d), board);
              float w = mix(0.08, 0.2, board);
              float blur = max(w, footprint * 0.8);
              float cut = exp(-e * e / (blur * blur)) * w / blur;
              float wall = -2.0 * e / blur * exp(-e * e / (blur * blur)) * w / blur * mix(sign(d), 1.0, board);
              float here = smoothstep(0.22, 0.4, noise(vec2(vPiste.y / 90.0, lane * 7.3)).x) * (1.0 - smoothstep(0.35, 1.1, footprint));
              dark += powder * here * (cut * 0.3 + max(0.0, wall * light) * 0.4) * (0.7 + 0.4 * relief) * (1.0 - 0.3 * lit);
              rim += powder * here * max(0.0, -wall * light) * 0.7;
            }
          }

          // きらめき: 画面で 2 画素ほどになる大きさのマスごとに、光る向きを変える
          float grain = min(length(dFdx(g)), length(dFdy(g)));
          float cell = exp2(ceil(log2(max(grain * 2.0, 0.01))));
          vec2 id = floor(g / cell);
          float h = hash(id);
          vec3 view = normalize(eye - vPos);
          float glint = step(0.994, h) * pow(0.5 + 0.5 * sin(h * 9000.0 + dot(view, vec3(61.0, 37.0, 83.0))), 6.0);
          float bright = glint * min(1.0, sparkle * (1.0 + 4.0 * lit)) * (1.0 - smoothstep(25.0, 60.0, dist));
          bright = min(1.0, bright + rim * (1.0 - lit));

          float a = clamp(dark, 0.0, 0.45) * fade * (1.0 - bright);
          gl_FragColor = vec4(shade * a + vec3(bright * fade), a + bright * fade);
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -0.5; // 遠くの山 (-1) の後、建物 (0) の前
    mesh.visible = false;

    const base = maplibregl.MercatorCoordinate.fromLngLat(origin);
    const meter = base.meterInMercatorCoordinateUnits();
    const zoom = 2 ** 14;
    let center = null; // 板の中心 [x, z] (m)
    let pending = false;
    let ready = false;

    async function rebuild(cx, cz) {
      pending = true;
      const points = [];
      const coords = [];
      for (let r = -HALF; r <= HALF; r++) {
        for (let c = -HALF; c <= HALF; c++) {
          const [x, z] = [cx + c * STEP, cz + r * STEP];
          points.push([x, z]);
          coords.push([(base.x + x * meter) * zoom, (base.y + z * meter) * zoom]);
        }
      }
      const ground = await elevationsAt(coords);
      pending = false;
      center = [cx, cz];
      ready = !ground.some((h) => h == null);
      if (!ready) return;
      const courses = points.map(([x, z]) => courseAt(x, z));
      points.forEach(([x, z], i) => {
        position.setXYZ(i, x, ground[i], z);
        // となりの点と急に変わる所 (コースの合流など) では、縞が乱れるので描かない
        const here = courses[i];
        const steady = here && [-1, 1, -SIZE, SIZE].every((d) => {
          const next = courses[i + d];
          return next && Math.abs(next.offset - here.offset) < STEP * 1.1 && Math.abs(next.along - here.along) < STEP * 3;
        });
        const inside = steady ? here.inside : 0;
        piste.setXYZW(i, here?.offset ?? 0, here?.along ?? 0, here?.powder ? 0 : inside, here?.powder ? inside : 0);
      });
      position.needsUpdate = piste.needsUpdate = true;
      map.triggerRepaint();
    }

    // height: 地面からカメラまでのおおよその高さ (m)
    function update({ look, eye, exag, height, wanted }) {
      const active = wanted && look.winter && height < 90;
      mesh.visible = active && ready;
      if (!active) return;
      const [cx, cz] = [eye.x, eye.z].map((v) => Math.round(v / STEP) * STEP);
      if (!pending && (!center || Math.hypot(cx - center[0], cz - center[1]) > SHIFT)) rebuild(cx, cz);
      const u = material.uniforms;
      u.exag.value = exag;
      u.eye.value.copy(eye);
      const flat = Math.hypot(look.sun.dir[0], look.sun.dir[2]) || 1;
      u.sun.value.set(look.sun.dir[0] / flat, look.sun.dir[2] / flat);
      u.shade.value.setRGB(...look.shade);
      u.relief.value = look.relief;
      u.sparkle.value = look.sparkle;
    }

    function dispose() {
      geometry.dispose();
      material.dispose();
    }
    return { mesh, update, dispose };
  }

  return { create };
})();
