// ---------------------------------------------------------------------------
// 有名な山 (羊蹄山・岩手山・北アルプスなど) を遠くからでもくっきり見せる
//
// 地図の地形は遠いほど粗くなり、霞にも隠れる。そこで resorts.js の landmarks のうち mesh のある山だけ、
// 国土地理院の標高と航空写真から細かい立体を別に作って重ねる。
//   形   … 実際の標高のまま (起伏の強調は地図と同じ倍率)
//   色   … 航空写真に陰影を付けたもの。冬は森林限界から上を雪で白くする
//   境目 … 山裾 (mesh.fade の標高) と周囲 (mesh.radius) に向かって透明にし、下の地図になじませる。
//          カメラが山に近づいたときも、地図の地形の方が細かいので透明にする
// 描画は buildings.js が受け持つ (同じ three.js の画面に重ねる)。
// ---------------------------------------------------------------------------

const landmarks3d = (() => {
  const TILE_ZOOM = 13;
  const GRID = 4; // 何画素ごとに頂点を置くか (約60m)
  const N = 2 ** TILE_ZOOM * 256; // 世界の幅 (画素)

  const smooth = (lo, hi, v) => {
    const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    return t * t * (3 - 2 * t);
  };
  const toPixel = (lngLat) => {
    const m = maplibregl.MercatorCoordinate.fromLngLat(lngLat);
    return [m.x * N, m.y * N];
  };

  async function photoTile(x, y) {
    try {
      const res = await fetch(GSI_PHOTO_URL.replace('{z}', TILE_ZOOM).replace('{x}', x).replace('{y}', y));
      if (!res.ok) return null;
      const bitmap = await createImageBitmap(await res.blob());
      const ctx = new OffscreenCanvas(256, 256).getContext('2d', { willReadFrequently: true });
      ctx.drawImage(bitmap, 0, 0, 256, 256);
      return ctx.getImageData(0, 0, 256, 256).data;
    } catch {
      return null;
    }
  }

  // 山の範囲の標高と航空写真を読み込む。demTile(x, y, z) は 256×256 の標高 (m) を返す
  async function prepare(resort, demTile) {
    const peaks = (resort.landmarks || []).filter((l) => l.mesh);
    if (!peaks.length) return null;
    const meter = maplibregl.MercatorCoordinate.fromLngLat(peaks[0].lngLat).meterInMercatorCoordinateUnits() * N; // 1m の画素数
    const spots = peaks.map((l) => {
      const [x, y] = toPixel(l.lngLat);
      return { x, y, r: l.mesh.radius * meter, fade: l.mesh.fade };
    });
    const x0 = Math.floor(Math.min(...spots.map((s) => s.x - s.r)));
    const y0 = Math.floor(Math.min(...spots.map((s) => s.y - s.r)));
    const w = Math.ceil(Math.max(...spots.map((s) => s.x + s.r))) - x0;
    const h = Math.ceil(Math.max(...spots.map((s) => s.y + s.r))) - y0;

    const height = new Float32Array(w * h);
    const photo = new Uint8Array(w * h * 3).fill(120);
    let failed = false;
    const jobs = [];
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + h - 1) / 256); ty++) {
      for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + w - 1) / 256); tx++) {
        jobs.push(
          Promise.all([demTile(tx, ty, TILE_ZOOM), photoTile(tx, ty)]).then(([dem, rgb]) => {
            if (!dem) failed = true;
            const [ox, oy] = [tx * 256 - x0, ty * 256 - y0];
            for (let py = Math.max(0, -oy); py < Math.min(256, h - oy); py++) {
              for (let px = Math.max(0, -ox); px < Math.min(256, w - ox); px++) {
                const i = (py + oy) * w + px + ox;
                const j = py * 256 + px;
                if (dem) height[i] = dem[j];
                if (rgb) for (let c = 0; c < 3; c++) photo[i * 3 + c] = rgb[j * 4 + c];
              }
            }
          }),
        );
      }
    }
    await Promise.all(jobs);
    if (failed) return null; // 標高が欠けると段差ができるので、地図の地形のままにする

    // 不透明度: 山ごとに、中心からの距離と標高で決め、一番濃いものを使う
    const alpha = new Float32Array(w * h);
    for (const s of spots) {
      for (let y = Math.max(0, Math.floor(s.y - s.r - y0)); y < Math.min(h, s.y + s.r - y0); y++) {
        for (let x = Math.max(0, Math.floor(s.x - s.r - x0)); x < Math.min(w, s.x + s.r - x0); x++) {
          const d = Math.hypot(x + x0 - s.x, y + y0 - s.y) / s.r;
          const i = y * w + x;
          alpha[i] = Math.max(alpha[i], (1 - smooth(0.65, 1, d)) * smooth(s.fade[0], s.fade[1], height[i]));
        }
      }
    }
    // 光は、スキー場から見て斜め横から当てる (正面や真後ろからだと山ひだが見えない)
    const [cx, cy] = toPixel(resort.center);
    const mid = spots.reduce((a, s) => [a[0] + s.x / spots.length, a[1] + s.y / spots.length], [0, 0]);
    const azimuth = Math.atan2(cy - mid[1], cx - mid[0]) + (50 * Math.PI) / 180;
    return { x0, y0, w, h, height, photo, alpha, azimuth, metersPerPixel: 1 / meter, top: Math.max(...peaks.map((l) => l.elevation)) };
  }

  // 航空写真に陰影と雪を付けた画像 (RGBA)
  function paint(d, winter) {
    const { w, h, height, photo, alpha } = d;
    const out = new Uint8Array(w * h * 4);
    const lx = Math.cos(d.azimuth) * 0.77;
    const ly = Math.sin(d.azimuth) * 0.77;
    const lz = 0.64; // 光の高さ (約40度)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const a = alpha[i];
        const xa = Math.max(0, x - 1);
        const xb = Math.min(w - 1, x + 1);
        const ya = Math.max(0, y - 1);
        const yb = Math.min(h - 1, y + 1);
        const gx = (height[y * w + xb] - height[y * w + xa]) / ((xb - xa) * d.metersPerPixel);
        const gy = (height[yb * w + x] - height[ya * w + x]) / ((yb - ya) * d.metersPerPixel);
        const slope = Math.hypot(gx, gy);
        const light = Math.max(0, (-gx * lx - gy * ly + lz) / Math.sqrt(1 + slope * slope)); // 0〜1
        let r = photo[i * 3];
        let g = photo[i * 3 + 1];
        let b = photo[i * 3 + 2];
        if (winter) {
          const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
          const forest = 130 + 110 * lum; // 雪の積もった森
          const snow = smooth(0.35, 0.62, height[i] / d.top);
          const rock = smooth(0.95, 1.7, slope) * 0.45;
          const v = (forest * (1 - snow) + 250 * snow) * (1 - rock) + 120 * rock;
          const t = smooth(0.1, 0.85, light); // 日なたは白く、日かげは青く
          r = v * (0.58 + 0.42 * t);
          g = v * (0.68 + 0.32 * t);
          b = Math.min(255, v * (0.85 + 0.17 * t));
        } else {
          const t = 0.6 + 0.65 * light;
          r = Math.min(255, r * t);
          g = Math.min(255, g * t);
          b = Math.min(255, b * t + 6);
        }
        out[i * 4] = r;
        out[i * 4 + 1] = g;
        out[i * 4 + 2] = b;
        out[i * 4 + 3] = a * 255;
      }
    }
    return out;
  }

  function build(THREE, d, origin, winter) {
    const base = maplibregl.MercatorCoordinate.fromLngLat(origin);
    const unit = base.meterInMercatorCoordinateUnits();
    const cols = Math.floor((d.w - 1) / GRID) + 1;
    const rows = Math.floor((d.h - 1) / GRID) + 1;
    const pos = new Float32Array(cols * rows * 3);
    const uv = new Float32Array(cols * rows * 2);
    const seen = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const [px, py] = [c * GRID, r * GRID];
        pos[i * 3] = ((d.x0 + px + 0.5) / N - base.x) / unit;
        pos[i * 3 + 1] = d.height[py * d.w + px];
        pos[i * 3 + 2] = ((d.y0 + py + 0.5) / N - base.y) / unit;
        uv[i * 2] = (px + 0.5) / d.w;
        uv[i * 2 + 1] = (py + 0.5) / d.h;
        seen[i] = d.alpha[py * d.w + px] > 0 ? 1 : 0;
      }
    }
    const index = [];
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = r * cols + c;
        if (!(seen[a] || seen[a + 1] || seen[a + cols] || seen[a + cols + 1])) continue;
        index.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1); // 上から見て反時計回り
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(index);
    const texture = new THREE.DataTexture(paint(d, winter), d.w, d.h, THREE.RGBAFormat);
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        map: { value: texture },
        exag: { value: 1 },
        eye: { value: new THREE.Vector3() },
        haze: { value: new THREE.Color().setRGB(...(winter ? [0.86, 0.91, 0.96] : [0.8, 0.88, 0.95])) },
      },
      vertexShader: `
        uniform float exag;
        uniform vec3 eye;
        varying vec2 vUv;
        varying float vNear;
        varying float vHaze;
        void main() {
          vUv = uv;
          mat4 m = projectionMatrix * modelViewMatrix;
          vec3 p = vec3(position.x, position.y * exag, position.z);
          float dist = distance(eye, p);
          gl_Position = m * vec4(p, 1.0);
          // 遠くの粗い地形に埋もれないよう前後の判定だけ少し手前にし、地図の描画範囲より遠くても切れないようにする
          vec4 q = m * vec4(mix(p, eye, 0.04), 1.0);
          if (gl_Position.w > 0.0 && q.w > 0.0) gl_Position.z = min(q.z / q.w, 0.99999) * gl_Position.w;
          vNear = smoothstep(2500.0, 5000.0, dist);
          vHaze = 0.35 * smoothstep(6000.0, 45000.0, dist);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform vec3 haze;
        varying vec2 vUv;
        varying float vNear;
        varying float vHaze;
        void main() {
          vec4 c = texture2D(map, vUv);
          gl_FragColor = vec4(mix(c.rgb, haze, vHaze), c.a * vNear);
        }`,
    });
    const mesh = new THREE.Mesh(geo, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1; // 建物やワイヤーより先に描く
    return mesh;
  }

  // 描画の直前に、カメラの位置と起伏の強調を渡す。matrix はローカル座標 → 画面の行列
  function update(THREE, mesh, matrix, exag) {
    const e = new THREE.Vector4(0, 0, 1, 0).applyMatrix4(matrix.clone().invert());
    mesh.material.uniforms.eye.value.set(e.x / e.w, e.y / e.w, e.z / e.w);
    mesh.material.uniforms.exag.value = exag;
  }

  function dispose(mesh) {
    mesh.geometry.dispose();
    mesh.material.uniforms.map.value.dispose();
    mesh.material.dispose();
  }

  return { prepare, build, update, dispose };
})();
