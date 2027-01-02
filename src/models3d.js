// ---------------------------------------------------------------------------
// 写真に合わせて 1 棟ずつ作り込んだ建物
//
// 形は src/models/<エリアID>.js に書く (そのエリアを開いたときだけ読む)。ここは、形を作る道具と、置く場所の計算。
// 建物ごとの座標は [u, v, z]: u は heading の向き、v はその左、z は基準の地面からの高さ (どれも m)。
//
//   models3d.load(resort)                 … 形のファイルを読む。無ければ何もしない
//   models3d.replaces(resort)             … 代わりに消す OSM の建物の番号
//   models3d.clearings(resort)            … 木を生やさない所
//   models3d.poisOf(resort)               … 名前の札
//   models3d.prepare(resort, elevations)  … 基準の地面の高さを調べる
//   models3d.build(THREE, prepared, project, exag, look) … { group, update(eye), setLook(look), dispose }。描画は buildings.js が受け持つ
//
// 形の書き方は src/models/hakuba.js の先頭を参照。
// ---------------------------------------------------------------------------

const models3d = (() => {
  const NEAR = 700; // 細かい飾りを描く、カメラからの距離 (m)
  const SNOW = '#f5f8fc';
  const listOf = (resort) => window.SKI_MODELS?.[resort?.id] || [];
  const textures = new Map(); // 名前 → { map, glow, size }。作るのに時間がかかるので、エリアを替えても捨てない

  const loading = new Map(); // エリア ID → 読み込み (読んでいる途中で同じエリアに戻っても、終わるまで待てるように覚えておく)
  function load(resort) {
    if (!loading.has(resort.id)) loading.set(resort.id, resort.models ? read(resort) : Promise.resolve());
    return loading.get(resort.id);
  }
  function read(resort) {
    // models: true なら <エリアID>.js だけ。名前の並びなら、その順に読む
    const files = resort.models === true ? [resort.id] : resort.models;
    return Promise.all(
      files.map(
        (name) =>
          new Promise((resolve) => {
            const script = document.createElement('script');
            script.async = false;
            script.src = `src/models/${name}.js`;
            script.onload = () => resolve();
            script.onerror = () => {
              loading.delete(resort.id); // 次にこのエリアを開いたとき、もう一度読む
              resolve();
            };
            document.head.appendChild(script);
          }),
      ),
    );
  }

  // [u, v] → 原点からの [東, 北] (m)
  function turn({ heading }, u, v) {
    const a = (heading * Math.PI) / 180;
    return [u * Math.sin(a) - v * Math.cos(a), u * Math.cos(a) + v * Math.sin(a)];
  }
  function lngLat(model, u, v) {
    const [e, n] = turn(model, u, v);
    return [model.at[0] + e / (111320 * Math.cos((model.at[1] * Math.PI) / 180)), model.at[1] + n / 110990];
  }

  // 1 つの建物の基準の高さ (levels) は、いくつかの点 [u, v] の地面の真ん中の値
  async function prepare(resort, elevations) {
    const list = listOf(resort);
    return Promise.all(
      list.map(async (model) => {
        const entries = Object.entries(model.levels);
        const heights = await elevations(entries.flatMap(([, points]) => points.map(([u, v]) => lngLat(model, u, v))));
        let i = 0;
        const levels = {};
        for (const [name, points] of entries) {
          const found = heights.slice(i, (i += points.length)).filter((h) => h != null).sort((a, b) => a - b);
          if (!found.length) return null;
          levels[name] = found[found.length >> 1];
        }
        return { model, levels };
      }),
    ).then((done) => done.filter(Boolean));
  }

  const replaces = (resort) => listOf(resort).flatMap((m) => m.replaces || []);
  const poisOf = (resort) => listOf(resort).flatMap((m) => (m.pois || []).map(({ kind, name, at }) => ({ kind, name, lngLat: lngLat(m, ...at) })));
  const clearings = (resort) =>
    listOf(resort).flatMap((m) => (m.clear || []).map((ring) => ({ outer: ring.map(([u, v]) => lngLat(m, u, v)) })));

  // ------------------------------------------------------------------ 壁や屋根の絵

  // wash: 夜に外から照らされる壁の色。絵にこの色を掛けて、うっすら光らせる
  // light: 明るさの倍率 (白い壁が灰色に見えないようにする)
  // draw(ctx, rect, random): 絵の座標は m (左下が原点)。rect(x, y, 幅, 高さ, 色)。glow は夜に灯る所だけを、黒い地に描く
  function texture(THREE, key, { size, scale, repeat = true, light = 1, wash, draw, glow }) {
    if (!textures.has(key)) {
      const paint = (fn, factor, color) => {
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(size[0] * scale * factor);
        canvas.height = Math.round(size[1] * scale * factor);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(scale * factor, 0, 0, -scale * factor, 0, canvas.height);
        let seed = 7;
        const random = () => {
          seed = (seed * 16807) % 2147483647;
          return seed / 2147483647;
        };
        const rect = (x, y, w, h, hex) => {
          ctx.fillStyle = hex;
          ctx.fillRect(x, y, w, h);
        };
        if (color) rect(0, 0, size[0], size[1], color);
        fn(ctx, rect, random);
        const made = new THREE.CanvasTexture(canvas);
        made.wrapS = made.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
        made.colorSpace = THREE.SRGBColorSpace;
        made.anisotropy = 8;
        return made;
      };
      const night = (ctx, rect, random) => {
        if (wash) {
          draw(ctx, rect, random);
          ctx.globalCompositeOperation = 'multiply';
          rect(0, 0, size[0], size[1], wash);
          ctx.globalCompositeOperation = 'source-over';
        }
        glow?.(ctx, rect, random);
      };
      textures.set(key, { size, light, map: paint(draw, 1), glow: (glow || wash) && paint(night, 0.5, '#000000') });
    }
    return textures.get(key);
  }

  // ------------------------------------------------------------------ 形を作る道具

  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a) => {
    const l = Math.hypot(...a) || 1;
    return a.map((v) => v / l);
  };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  function kitOf(THREE, { model, levels }, project, exag, look, bucket) {
    const [ox, oy] = project(model.at);
    const [ex, ny] = [turn(model, 1, 0), turn(model, 0, 1)];
    const paints = new Map();
    const rgb = (hex) => {
      if (!paints.has(hex)) paints.set(hex, new THREE.Color(hex).toArray());
      return paints.get(hex);
    };
    const names = Object.keys(levels);
    let base = levels[names[0]] * exag;
    let near = false;
    const world = ([u, v, z]) => [ox + ex[0] * u + ny[0] * v, base + z, -(oy + ex[1] * u + ny[1] * v)];

    // 平らな面 (角は 3 つ以上、へこみ無し)。out は面の外側の向き。uv は角ごとの絵の座標 (m)
    function face(points, { paint = 'plain', color = '#ffffff', out, uv, glossy } = {}) {
      const n = cross(sub(points[1], points[0]), sub(points[2], points[0]));
      const flip = out && dot(n, out) < 0;
      const buf = bucket(near, paint);
      const size = paint === 'plain' ? null : textures.get(paint).size;
      const at = points.map(world);
      const order = points.map((_, i) => i);
      if (flip) order.reverse();
      const w = unit(cross(sub(at[order[1]], at[order[0]]), sub(at[order[2]], at[order[0]])));
      const c = rgb(color);
      for (let i = 1; i < order.length - 1; i++) {
        for (const k of [order[0], order[i], order[i + 1]]) {
          buf.pos.push(...at[k]);
          buf.nor.push(...w);
          buf.col.push(...c);
          if (size) buf.uv.push(uv[k][0] / size[0], uv[k][1] / size[1]);
        }
      }
    }

    // 壁: p から q へ歩いて右手が外。top を [p の上, q の上] にすると斜めに切れる。ref は絵の下端の高さ、shift は横のずれ
    function wall(p, q, bottom, top, { paint, color, ref = 0, shift = 0 } = {}) {
      const [t0, t1] = Array.isArray(top) ? top : [top, top];
      const [b0, b1] = Array.isArray(bottom) ? bottom : [bottom, bottom];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const points = [[...p, b0], [...q, b1], [...q, t1], [...p, t0]];
      const uv = [[shift, b0 - ref], [shift + len, b1 - ref], [shift + len, t1 - ref], [shift, t0 - ref]];
      face(points, { paint, color, uv, out: [q[1] - p[1], -(q[0] - p[0]), 0] });
    }

    // 輪 (反時計回り) を立ち上げた壁
    function walls(ring, bottom, top, options = {}) {
      let shift = options.shift || 0;
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length];
        if (!options.skip?.includes(i)) wall(p, q, bottom, top, { ...options, shift });
        shift += Math.hypot(q[0] - p[0], q[1] - p[1]);
      });
    }

    const rect = (u0, u1, v0, v1) => [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const flat = (ring, z, options = {}) => face(ring.map(([u, v]) => [u, v, z]), { out: [0, 0, 1], uv: ring, ...options });

    // 箱。top は上の面の色
    function box(u0, u1, v0, v1, z0, z1, color, top = color, options = {}) {
      walls(rect(u0, u1, v0, v1), z0, z1, { color, ...options });
      flat(rect(u0, u1, v0, v1), z1, { color: top });
      if (options.under) face(rect(u0, u1, v0, v1).map(([u, v]) => [u, v, z0]), { color, out: [0, 0, -1] });
    }

    // 角材。a から b まで
    function beam(a, b, width, color) {
      const d = unit(sub(b, a));
      const s = unit(cross(d, Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1])).map((x) => (x * width) / 2);
      const t = unit(cross(d, s)).map((x) => (x * width) / 2);
      const ring = (p) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => p.map((x, k) => x + s[k] * i + t[k] * j));
      const [p, q] = [ring(a), ring(b)];
      const mid = mix(a, b, 0.5);
      for (let i = 0; i < 4; i++) {
        const k = (i + 1) % 4;
        const f = [p[i], p[k], q[k], q[i]];
        face(f, { color, out: sub(mix(f[0], f[2], 0.5), mid) });
      }
    }

    // 屋根の面: 軒の 2 点 a, b と、棟の 2 点 c, d (a の上が d)。厚みと、冬の雪を付ける
    //   cap: 棟の側の切り口も描く (片流れの屋根)
    //   snow: 冬に積もる雪の厚み (m)。急な屋根は 0 にして、まだらに残った雪の絵 (snowy) にする
    function slope(a, b, c, d, { paint = 'plain', snowy = paint, color, snow = 0, thick = 0.25, edge = '#2a2a2c', under = '#3a3634', cap = false } = {}) {
      const winter = look.winter;
      const n = unit(cross(sub(b, a), sub(d, a)));
      const out = n[2] < 0 ? n.map((x) => -x) : n;
      const up = (p, h) => [p[0], p[1], p[2] + h / out[2]]; // 真上へずらすと、棟で両側の面がぴったり合う
      const along = unit(sub(b, a));
      const place = (p) => {
        const r = sub(p, a);
        const x = dot(r, along);
        return [x, Math.sqrt(Math.max(0, dot(r, r) - x * x))];
      };
      const loop = [a, b, c, d];
      const uv = loop.map(place);
      const mid = mix(mix(a, b, 0.5), mix(c, d, 0.5), 0.5);
      const band = (from, to, hex) =>
        loop.forEach((p, i) => {
          const q = loop[(i + 1) % 4];
          if ((i === 2 && !cap) || Math.hypot(...sub(p, q)) < 0.05) return; // 棟の側は隠れるので省く
          face([up(p, from), up(q, from), up(q, to), up(p, to)], { color: hex, out: sub(mix(p, q, 0.5), mid) });
        });
      const deep = winter ? snow : 0;
      face(loop.map((p) => up(p, thick + deep)), deep ? { color: SNOW, out } : { paint: winter ? snowy : paint, color, uv, out });
      face(loop, { color: under, out: out.map((x) => -x) });
      band(0, thick, edge);
      if (deep) band(thick, thick + deep, '#e6edf6');
    }

    // 切妻屋根。棟は axis ('u' か 'v') の向きに from〜to。mid は棟の真ん中の位置、half は棟から軒までの水平距離
    function gable({ axis, from, to, mid, half, eave, ridge, ...options }) {
      const at = (along, side, z) => (axis === 'u' ? [along, side, z] : [side, along, z]);
      for (const s of [-1, 1]) {
        const w = Array.isArray(half) ? half[s < 0 ? 0 : 1] : half;
        const e = Array.isArray(eave) ? eave[s < 0 ? 0 : 1] : eave;
        slope(at(from, mid + s * w, e), at(to, mid + s * w, e), at(to, mid, ridge), at(from, mid, ridge), options);
      }
    }

    // 妻の三角の壁。絵は三角を囲む長方形に合わせる。[x0, x1] は壁の横の範囲、at はその面の位置、facing は外の向き (+1 / -1)
    function gableWall({ axis, at, x0, x1, bottom, apex, facing, paint, color, size }) {
      const p = (x, z) => (axis === 'u' ? [at, x, z] : [x, at, z]);
      const out = axis === 'u' ? [facing, 0, 0] : [0, facing, 0];
      const [w, h] = size || (paint ? textures.get(paint).size : [1, 1]);
      face([p(x0, bottom), p(x1, bottom), p((x0 + x1) / 2, apex)], { paint, color, out, uv: [[0, 0], [w, 0], [w / 2, h]] });
    }

    // 帯 (破風板や軒の飾り): a から b へ、下向きに width の幅。絵は長さの向きに繰り返す
    function strip(a, b, width, { paint, color, out, down = [0, 0, -1] }) {
      const len = Math.hypot(...sub(b, a));
      const low = (p) => p.map((x, i) => x + down[i] * width);
      const h = paint ? textures.get(paint).size[1] : 1;
      face([low(a), low(b), b, a], { paint, color, out, uv: [[0, 0], [len, 0], [len, h], [0, h]] });
    }

    return {
      THREE, exag, winter: look.winter, SNOW, mix,
      texture: (key, options) => texture(THREE, key, options),
      // この後の z = 0 を、levels の名前の地面に合わせる。drop: その分だけ下げる (m)
      level: (name, drop = 0) => {
        base = levels[name] * exag - drop;
      },
      // levels の名前の地面が、いまの z = 0 からどれだけ高いか (m)。斜面に沿って長く続く物に使う
      groundAt: (name) => levels[name] * exag - base,
      // この中で作った物は、近いときだけ描く
      close: (fn) => {
        near = true;
        fn();
        near = false;
      },
      face, wall, walls, rect, flat, box, beam, slope, gable, gableWall, strip,
    };
  }

  // ------------------------------------------------------------------ まとめ

  function build(THREE, prepared, project, exag, look) {
    const group = new THREE.Group();
    const parts = []; // { mesh, near, at }
    const materials = new Map(); // 絵の名前 → 材質。建物が違っても同じ絵なら使い回す
    const materialOf = (paint) => {
      if (!materials.has(paint)) {
        const art = textures.get(paint);
        materials.set(
          paint,
          night3d.withLamps(
            new THREE.MeshLambertMaterial({
              vertexColors: true,
              side: THREE.DoubleSide,
              ...(art && { map: art.map, alphaTest: 0.5, color: new THREE.Color().setScalar(art.light) }),
              ...(art?.glow && { emissiveMap: art.glow, emissive: '#ffffff', emissiveIntensity: 0 }),
            }),
          ),
        );
      }
      return materials.get(paint);
    };
    // 描く回数を減らすため、同じ絵の面は 1 つにまとめる。近くだけで描く飾りは、建物ごとに分ける
    const bucketIn = (buckets) => (near, paint) => {
      const key = `${near}|${paint}`;
      if (!buckets.has(key)) buckets.set(key, { near, paint, pos: [], nor: [], col: [], uv: [] });
      return buckets.get(key);
    };
    const flush = (buckets, at) => {
      for (const { near, paint, pos, nor, col, uv } of buckets.values()) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        if (uv.length) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
        const mesh = new THREE.Mesh(geometry, materialOf(paint));
        parts.push({ mesh, near, at });
        group.add(mesh);
      }
    };
    const everywhere = new Map();
    for (const item of prepared || []) {
      const own = new Map();
      const [far, close] = [bucketIn(everywhere), bucketIn(own)];
      item.model.build(kitOf(THREE, item, project, exag, look, (near, paint) => (near ? close : far)(near, paint)));
      const [x, y] = project(item.model.at);
      flush(own, [x, Object.values(item.levels)[0] * exag, -y]);
    }
    flush(everywhere);
    const setLook = (next) => {
      for (const m of materials.values()) if (m.emissiveMap) m.emissiveIntensity = next.night ? 1 : 0;
    };
    setLook(look);
    return {
      group,
      setLook,
      update(eye) {
        for (const { mesh, near, at } of parts) if (near) mesh.visible = Math.hypot(eye.x - at[0], eye.y - at[1], eye.z - at[2]) < NEAR;
      },
      dispose() {
        for (const { mesh } of parts) mesh.geometry.dispose();
        for (const m of materials.values()) m.dispose();
      },
    };
  }

  return { load, replaces, clearings, poisOf, prepare, build };
})();
