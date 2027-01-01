// ---------------------------------------------------------------------------
// 霧・日の光・画面全体の色合い (atmosphere.js で決めた時間帯と天気を、立体の画面に反映する)
//
//   霧     … カメラを囲む半透明の球を何重にも置く。遠い物ほど多くの球の向こうになり、かすんで見える。ナイターでは、照明のそばの霧が光る
//   日の光 … 太陽 (夜は月) の方向に、にじんだ光を描く (山に隠れる)
//   星     … 夜、季節の星空 (stars3d.js の明るい星と、細かい星) を、その土地から見える向きに描く
//   色合い … 最後に画面全体へ色を掛ける (夕方は橙、くもりは灰色)
// 描画は buildings.js が受け持つ。
// ---------------------------------------------------------------------------

const effects3d = (() => {
  const SHELLS = [0.12, 0.26, 0.42, 0.6, 0.82, 1.1, 1.45, 1.9, 2.5, 3.4]; // 球の半径 (見通せる距離に対する割合)
  // 奥行きが地図の描画範囲を超えても切れないようにする
  const KEEP_FAR = 'gl_Position.z = min(gl_Position.z / gl_Position.w, 0.99999) * gl_Position.w;';

  function create(THREE) {
    const group = new THREE.Group();

    const sphere = new THREE.SphereGeometry(1, 48, 24);
    const shells = SHELLS.map((r, i) => {
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        uniforms: { color: { value: new THREE.Color() }, alpha: { value: 0 }, inner: { value: (SHELLS[i - 1] ?? 0) / r }, seed: { value: i * 5.588 }, eye: { value: new THREE.Vector3() }, radius: { value: 1 }, ...night3d.shared },
        // 球と地形の境目が縞に見えないよう、球の半径を画素ごとに、1つ内側の球までの間でばらつかせる
        vertexShader: `
          varying vec2 vClip;
          varying float vEye;
          varying vec3 vDir;
          void main() {
            vDir = position;
            mat4 m = projectionMatrix * modelViewMatrix;
            vec4 center = m * vec4(0.0, 0.0, 0.0, 1.0); // 球の中心 = カメラ
            gl_Position = m * vec4(position, 1.0);
            vClip = vec2(gl_Position.z - center.z, gl_Position.w);
            vEye = center.z;
            if (gl_Position.w > 0.0) ${KEEP_FAR}
          }`,
        fragmentShader: `
          uniform vec3 color;
          uniform float alpha;
          uniform float inner;
          uniform float seed;
          varying vec2 vClip;
          varying float vEye;
          varying vec3 vDir;
          uniform vec3 eye;
          uniform float radius;
          ${night3d.GLSL}
          void main() {
            float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy + seed, vec2(0.06711056, 0.00583715))));
            float k = mix(max(inner, 0.02), 1.0, noise);
            float z = (vClip.x + vEye / k) / vClip.y;
            gl_FragDepth = clamp(z * 0.5 + 0.5, 0.0, 0.999995);
            // 照明が霧や雪に映る明るさ。地面に近いほど明るい
            vec3 p = vDir * radius * k;
            vec3 lit = lampAt(eye.xz + p.xz) * exp(-max(0.0, p.y - 0.25 * length(p.xz)) / 20.0);
            gl_FragColor = vec4(color + lit * (1.0 - color) * 0.5, alpha);
          }`,
      });
      const mesh = new THREE.Mesh(sphere, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 100 - i; // 遠い球から順に重ねる
      group.add(mesh);
      return { mesh, r, gap: r - (SHELLS[i - 1] ?? 0) };
    });

    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcColorFactor, // スクリーン合成。明るい空でも白く飛びすぎない
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        uniforms: { color: { value: new THREE.Color() }, power: { value: 0 }, halo: { value: 0.55 }, sun: { value: new THREE.Vector3() }, aspect: { value: 1 } },
        vertexShader: `
          uniform vec3 sun;
          uniform float aspect;
          varying vec2 vPos;
          void main() {
            vPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(sun, 1.0);
            gl_Position.xy += position.xy * vec2(1.0, aspect) * 0.75 * gl_Position.w;
            if (gl_Position.w > 0.0) ${KEEP_FAR}
          }`,
        fragmentShader: `
          uniform vec3 color;
          uniform float power;
          uniform float halo;
          varying vec2 vPos;
          void main() {
            float d = length(vPos);
            float light = pow(max(0.0, 1.0 - d), 3.0) * halo + smoothstep(0.052, 0.035, d);
            gl_FragColor = vec4(color * light * power, 1.0);
          }`,
      }),
    );
    glow.frustumCulled = false;
    glow.renderOrder = 60;
    group.add(glow);

    const grade = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.ZeroFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
        uniforms: { tint: { value: new THREE.Color(1, 1, 1) } },
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform vec3 tint; void main() { gl_FragColor = vec4(tint, 1.0); }',
      }),
    );
    grade.frustumCulled = false;
    grade.renderOrder = 200;
    group.add(grade);

    // eye: カメラの位置 / focus: カメラから地図の中心までの距離 (m) / aspect: 画面の横 ÷ 縦
    let sky = null; // 作ってある星空 { key, points }

    // ratio: 画面の 1 点が何画素か / lat: 緯度
    function update({ look, eye, focus, aspect, ratio, lat }) {
      const { fog } = look;
      for (const { mesh, r, gap } of shells) {
        mesh.visible = !!fog;
        if (!fog) continue;
        // 上空から見渡すときは、見ている所が霧で消えないように薄くする
        const reach = Math.max(fog.distance, focus * 1.1);
        mesh.position.copy(eye);
        mesh.scale.setScalar(reach * r);
        mesh.material.uniforms.color.value.setRGB(...fog.color);
        mesh.material.uniforms.eye.value.copy(eye);
        mesh.material.uniforms.radius.value = reach * r;
        mesh.material.uniforms.alpha.value = 1 - Math.exp(-gap);
      }
      if (look.stars) {
        const key = `${look.season},${lat}`;
        if (sky?.key !== key) {
          if (sky) {
            group.remove(sky.points);
            sky.points.geometry.dispose();
            sky.points.material.dispose();
          }
          sky = { key, points: stars3d.create(THREE, look.season, lat) };
          group.add(sky.points);
        }
        const u = sky.points.material.uniforms;
        u.eye.value.copy(eye);
        u.ratio.value = ratio;
        u.time.value = performance.now() / 1000;
      }
      if (sky) sky.points.visible = !!look.stars;
      glow.visible = !!look.glow;
      if (look.glow) {
        const u = glow.material.uniforms;
        u.color.value.setRGB(...look.glow.color);
        u.power.value = look.glow.power;
        u.halo.value = look.glow.halo;
        u.sun.value.set(...look.sun.dir).multiplyScalar(30000).add(eye);
        u.aspect.value = aspect;
      }
      grade.visible = look.tint.some((v) => v < 0.999);
      grade.material.uniforms.tint.value.setRGB(...look.tint);
    }

    return { group, update };
  }

  return { create };
})();
