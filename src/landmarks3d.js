// ---------------------------------------------------------------------------
// 有名な山 (羊蹄山・岩手山・北アルプスなど) を遠くからでもくっきり見せる
//
// 地図の地形は遠いほど粗くなり、霞にも隠れる。そこで resorts.js の landmarks のうち mesh のある山だけ、
// 国土地理院の標高と航空写真から細かい立体を別に作って重ねる。
//   形   … 実際の標高のまま (起伏の強調は地図と同じ倍率)
//   色   … 航空写真に陰影を付けたもの。冬は森林限界から上を雪で白くする
//   境目 … 山裾 (mesh.fade の標高) と周囲 (mesh.radius) に向かって透明にし、下の地図になじませる。
//          カメラが山に近づいたときも、地図の地形の方が細かいので透明にする
// スキー場のある山 (landmarks の drape) は、コースの線が隠れないよう、雪と陰影だけを線の下に敷く。
// 描画は buildings.js が受け持つ (同じ three.js の画面に重ねる)。
// ---------------------------------------------------------------------------

const landmarks3d = (() => {
  const TILE_ZOOM = 13; // fetchPhotoTile が画素を返すのは z13 まで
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

  // 色を直した 256×256 の写真 (RGBA)。読めなければ null
  const photoTile = (x, y) =>
    fetchPhotoTile(TILE_ZOOM, x, y).then(
      (t) => t.pixels,
      () => null,
    );

  // 範囲が重なる山をまとめる (離れた山を1枚にすると、間の無駄な範囲まで読み込むため)
  function groupPeaks(peaks) {
    const groups = [];
    for (const p of peaks) {
      const near = groups.filter((g) => g.some((q) => distance(p.lngLat, q.lngLat) < p.range.radius + q.range.radius));
      for (const g of near) groups.splice(groups.indexOf(g), 1);
      groups.push([p, ...near.flat()]);
    }
    return groups;
  }

  // エリアの有名な山を読み込む。demTile(x, y, z) は 256×256 の標高 (m) を返す
  async function prepare(resort, demTile) {
    const pick = (key) => (resort.landmarks || []).filter((l) => l[key]).map((l) => ({ ...l, range: l[key] }));
    const load = (key) => Promise.all(groupPeaks(pick(key)).map((g) => loadGroup(resort, g, demTile)));
    const [meshes, drapes] = await Promise.all([load('mesh'), load('drape')]);
    return { meshes: meshes.filter(Boolean), drapes: drapes.filter(Boolean) };
  }

  async function loadGroup(resort, peaks, demTile) {
    const meter = maplibregl.MercatorCoordinate.fromLngLat(peaks[0].lngLat).meterInMercatorCoordinateUnits() * N; // 1m の画素数
    const spots = peaks.map((l) => {
      const [x, y] = toPixel(l.lngLat);
      return { x, y, r: l.range.radius * meter, fade: l.range.fade };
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

  // 画素ごとの傾き (高さ/距離) と光の当たり方 (0〜1)
  // 昼は山ひだがよく見える向きから、朝夕は実際の太陽の向きから照らす
  function shader(d, sun) {
    const { w, h, height } = d;
    const azimuth = sun.low ? ((sun.azimuth - 90) * Math.PI) / 180 : d.azimuth; // 画像の座標 (右 = 0, 下 = 90 度)
    const lz = sun.low ? 0.38 : 0.64; // 光の高さ (約22度 / 約40度)
    const flat = Math.sqrt(1 - lz * lz);
    const lx = Math.cos(azimuth) * flat;
    const ly = Math.sin(azimuth) * flat;
    return (x, y) => {
      const xa = Math.max(0, x - 1);
      const xb = Math.min(w - 1, x + 1);
      const ya = Math.max(0, y - 1);
      const yb = Math.min(h - 1, y + 1);
      const gx = (height[y * w + xb] - height[y * w + xa]) / ((xb - xa) * d.metersPerPixel);
      const gy = (height[yb * w + x] - height[ya * w + x]) / ((yb - ya) * d.metersPerPixel);
      const slope = Math.hypot(gx, gy);
      return { slope, light: Math.max(0, (-gx * lx - gy * ly + lz) / Math.sqrt(1 + slope * slope)) };
    };
  }
  const snowAt = (d, i) => smooth(0.35, 0.62, d.height[i] / d.top); // 森林限界から上ほど 1
  const rockAt = (slope) => smooth(0.95, 1.7, slope) * 0.45; // 雪の付かない急な岩場

  // 航空写真に陰影と雪を付けた画像 (RGBA)
  function paint(d, look) {
    const { winter } = look;
    const warm = look.sun.low ? [1, 0.9, 0.82] : [1, 1, 1]; // 朝日・夕日の当たる面の色
    const { w, h, photo, alpha } = d;
    const out = new Uint8Array(w * h * 4);
    const shade = shader(d, look.sun);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const { slope, light } = shade(x, y);
        let r = photo[i * 3];
        let g = photo[i * 3 + 1];
        let b = photo[i * 3 + 2];
        if (winter) {
          const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
          const forest = 130 + 110 * lum; // 雪の積もった森
          const snow = snowAt(d, i);
          const rock = rockAt(slope);
          const v = (forest * (1 - snow) + 250 * snow) * (1 - rock) + 120 * rock;
          const t = smooth(0.1, 0.85, light); // 日なたは白く、日かげは青く
          r = v * (0.58 + 0.42 * t);
          g = v * (0.68 + (warm[1] - 0.68) * t);
          b = Math.min(255, v * (0.85 + (warm[2] - 0.83) * t));
        } else {
          const t = 0.6 + 0.65 * light;
          r = Math.min(255, r * t);
          g = Math.min(255, g * t);
          b = Math.min(255, b * t + 6);
        }
        out[i * 4] = r * look.tone[0];
        out[i * 4 + 1] = g * look.tone[1];
        out[i * 4 + 2] = b * look.tone[2];
        out[i * 4 + 3] = alpha[i] * 255;
      }
    }
    return out;
  }

  function build(THREE, d, origin, look) {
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
    const texture = new THREE.DataTexture(paint(d, look), d.w, d.h, THREE.RGBAFormat);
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
        haze: { value: new THREE.Color().setRGB(...(look.time !== 'noon' || look.weather !== 'clear' ? look.haze : look.winter ? [0.86, 0.91, 0.96] : [0.8, 0.88, 0.95])) },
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
          vNear = smoothstep(2500.0, 5000.0, dist);
          p.y += 20.0 * vNear; // 尾根で下の地形がはみ出して黒い線に見えないよう、わずかに持ち上げる
          gl_Position = m * vec4(p, 1.0);
          // 遠くの粗い地形に埋もれないよう前後の判定だけ少し手前にし、地図の描画範囲より遠くても切れないようにする
          vec4 q = m * vec4(mix(p, eye, 0.04), 1.0);
          if (gl_Position.w > 0.0 && q.w > 0.0) gl_Position.z = min(q.z / q.w, 0.99999) * gl_Position.w;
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

  // ------------------------------------------------------------------ コースのある山 (drape)
  // スキー場のある山に立体を重ねるとコースの線が隠れるので、地図の写真とコースの間に、雪と陰影だけの半透明の絵を敷く

  function paintDrape(d, look) {
    const { winter } = look;
    const { w, h, alpha } = d;
    const img = new ImageData(w, h);
    const shade = shader(d, look.sun);
    const dark = (winter ? [78, 112, 160] : [10, 25, 35]).map((v, c) => v * look.tone[c] * (look.night ? 0.45 : 1));
    const bright = look.tone.map((v) => 255 * v);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!alpha[i]) continue;
        const { slope, light } = shade(x, y);
        const shadow = (1 - smooth(0.15, 0.75, light)) * (winter ? 0.6 : 0.5);
        const white = winter ? (0.2 + 0.55 * snowAt(d, i)) * (1 - rockAt(slope)) : 0;
        const a = 1 - (1 - white) * (1 - shadow); // 白の上に影を重ねた不透明度
        for (let c = 0; c < 3; c++) img.data[i * 4 + c] = a ? (dark[c] * shadow + bright[c] * white * (1 - shadow)) / a : 255;
        img.data[i * 4 + 3] = a * alpha[i] * 255;
      }
    }
    return img;
  }

  let drapeIds = [];
  let drapeToken = 0;

  function clearDrapes() {
    drapeToken++;
    for (const { id, url } of drapeIds) {
      map.removeLayer(id);
      map.removeSource(id);
      URL.revokeObjectURL(url);
    }
    drapeIds = [];
  }

  async function showDrapes(drapes, look) {
    clearDrapes();
    const my = drapeToken;
    for (const [n, d] of drapes.entries()) {
      const canvas = new OffscreenCanvas(d.w, d.h);
      canvas.getContext('2d').putImageData(paintDrape(d, look), 0, 0);
      const blob = await canvas.convertToBlob();
      if (my !== drapeToken) return;
      const corner = (px, py) => new maplibregl.MercatorCoordinate((d.x0 + px) / N, (d.y0 + py) / N).toLngLat().toArray();
      const id = `landmark-drape-${n}`;
      const url = URL.createObjectURL(blob);
      map.addSource(id, { type: 'image', url, coordinates: [corner(0, 0), corner(d.w, 0), corner(d.w, d.h), corner(0, d.h)] });
      map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0 } }, 'run-areas-snow');
      drapeIds.push({ id, url });
    }
  }

  return { prepare, build, update, dispose, showDrapes, clearDrapes };
})();
