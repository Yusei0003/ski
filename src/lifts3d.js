// ---------------------------------------------------------------------------
// リフト・ゴンドラのワイヤーと支柱の立体表示
//
//   支柱の位置 … OpenStreetMap のリフトの線の折れ点 (まっすぐな線の途中の点は、支柱を写したもの)。
//                点が少なく間隔が空きすぎている所だけ、標準的な間隔で補う
//   支柱の高さ … データに無いので、種類ごとの標準の高さから始めて、ワイヤーが地面に近づきすぎる所を高くする
//   ワイヤー   … 上り・下りの2本。支柱の間は少したるませる。遠くでも見えるよう、画面上の最低の太さを保つ
//   見た目     … resorts.js の liftLooks (支柱の形と色・乗り場の色・フニテルなど)。滑車や足場は、近くの支柱だけに描く
// 描画と標高の取得は buildings.js が受け持つ (同じ three.js の画面に重ねる)。
// ---------------------------------------------------------------------------

const lifts3d = (() => {
  // height 支柱の標準の高さ / max 上限 / clear 地面との最低の間隔 / station 乗り場でのワイヤーの高さ
  // gauge 上りと下りの間隔 / gap これより空いていたら step ごとに支柱を補う / sag たるみ (間隔に対する割合) (単位 m)
  const KINDS = {
    chair_lift: { height: 10, max: 25, clear: 5, station: 4.8, gauge: 5, gap: 250, step: 80, sag: 0.012, radius: 0.4 },
    gondola: { height: 14, max: 45, clear: 7, station: 5.5, gauge: 6, gap: 420, step: 130, sag: 0.015, radius: 0.6 },
    // 左右に 2 本ずつのワイヤーで吊るゴンドラ (OSM では gondola。liftLooks の kind で指定する)
    funitel: { height: 16, max: 40, clear: 8, station: 6, gauge: 9, gap: 420, step: 130, sag: 0.012, radius: 0.7, ropes: 1.6 },
    cable_car: { height: 30, max: 70, clear: 12, station: 8, gauge: 9, gap: Infinity, step: 0, sag: 0.03, radius: 0.5 },
    t_bar: { height: 7, max: 12, clear: 3, station: 4, gauge: 2.5, gap: 200, step: 60, sag: 0.01, radius: 0.25 },
  };
  const ALIASES = { mixed_lift: 'gondola', 't-bar': 't_bar', 'j-bar': 't_bar', platter: 't_bar', drag_lift: 't_bar' };
  const SAMPLE = 15; // 地面の高さを調べる間隔 (m)
  const SPAN_SEGMENTS = 8; // 支柱の間のワイヤーの分割数
  const BURY = 4; // 地形の表示の粗さで支柱が浮かないよう、地面の下まで伸ばす (m)

  // 支柱と乗り場の色 (liftLooks に無いとき)。亜鉛めっきの鉄の色
  const PLAIN = { tower: '#7f878d', station: '#c9ced3' };

  const kindOf = (tags, look) => KINDS[look.kind || ALIASES[tags.aerialway] || tags.aerialway] || null; // 動く歩道などは null

  // そのリフトの見た目。liftLooks のうち ids に入っているもの (ids の無いものはエリア全体) を、書いた順に重ねる
  const lookOf = (looks = [], id) => Object.assign({}, ...looks.filter((l) => !l.ids || l.ids.includes(id)));

  // 定員。データに無ければ、名前から
  function seatsOf(tags) {
    const seats = parseInt(tags['aerialway:occupancy'], 10);
    if (seats) return seats;
    const name = tags.name || '';
    const words = [[/シックス/, 6], [/クワッド|クワトロ|フォー|クアッド/, 4], [/トリプル/, 3], [/ペア|ロマンス/, 2], [/シングル/, 1]];
    return words.find(([re]) => re.test(name))?.[1];
  }

  // 座席が自動で減速して乗り降りする、速いリフトか。乗り場の大きさと、いすの速さ・間隔が変わる
  function isExpress(tags, kind, length) {
    if (kind !== 'chair_lift') return kind !== 't_bar';
    const minutes = parseFloat(tags['aerialway:duration']);
    if (minutes > 0) return length / (minutes * 60) > 3;
    const name = `${tags.name || ''} ${tags['name:en'] || ''}`;
    return seatsOf(tags) >= 4 || tags['aerialway:bubble'] === 'yes' || /高速|express|エクスプレス/i.test(name);
  }

  // 線の折れ点 → 支柱と乗り場の位置 (経度・緯度)。posts があれば、線の始まりからその長さ (m) の所に立てる
  function towerPoints(coords, k, posts) {
    if (posts) {
      const path = makePathSampler(coords);
      return [coords[0], ...posts.map((d) => path.at(d)), coords.at(-1)];
    }
    const out = [coords[0]];
    for (let i = 1; i < coords.length; i++) {
      const prev = out.at(-1);
      const last = i === coords.length - 1;
      const d = distance(prev, coords[i]);
      if (d < 5) {
        if (last && out.length > 1) out[out.length - 1] = coords[i];
        continue;
      }
      if (d > k.gap) {
        const n = Math.round(d / k.step);
        for (let j = 1; j < n; j++) {
          out.push([prev[0] + ((coords[i][0] - prev[0]) * j) / n, prev[1] + ((coords[i][1] - prev[1]) * j) / n]);
        }
      }
      out.push(coords[i]);
    }
    return out;
  }

  // OSM の要素 → 地面の高さ (誇張なし) まで調べたリフトの一覧。looks は resorts.js の liftLooks
  async function prepare(elements, elevations, looks) {
    const lifts = [];
    const points = [];
    for (const el of elements) {
      const look = lookOf(looks, el.id);
      const k = el.type === 'way' && el.tags?.aerialway && el.geometry?.length > 1 ? kindOf(el.tags, look) : null;
      if (!k) continue;
      const towers = towerPoints(el.geometry.map((p) => [p.lon, p.lat]), k, look.posts);
      if (towers.length < 2) continue;
      // 支柱から次の支柱まで、地面の高さを調べる点 (両端を含む)
      const spans = [];
      for (let i = 1; i < towers.length; i++) {
        const [a, b] = [towers[i - 1], towers[i]];
        const n = Math.max(2, Math.ceil(distance(a, b) / SAMPLE));
        spans.push({ from: points.length, n });
        for (let j = 0; j <= n; j++) points.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
      }
      const shape = window.SKI_LIFT_SHAPES?.[look.shape]; // 1 本だけ特別に作り込んだ、支柱といすの形
      lifts.push({ tags: el.tags, name: el.tags.name || '', first: el.geometry[0], last: el.geometry.at(-1), k, look, shape, towers, spans });
    }
    const hs = await elevations(points);
    return lifts
      .map((l) => ({ ...l, spans: l.spans.map((s) => hs.slice(s.from, s.from + s.n + 1)) }))
      .filter((l) => l.spans.every((s) => s.every((h) => h != null))); // 標高が読めなかったリフトは平らな線のまま
  }

  // 支柱ごとのワイヤーの高さ (標高, 起伏の強調込み) を決める
  function cableHeights(lift, lengths, exag) {
    const { k, spans, look } = lift;
    const last = spans.length;
    const ground = [spans[0][0], ...spans.map((s) => s.at(-1))].map((h) => h * exag);
    const platform = look.platform ?? k.station;
    const inner = look.indoor ? 1 : 0; // 両端の区間が、乗り場の建物の中か
    if (inner) [ground[1], ground[last - 1]] = [ground[0], ground[last]]; // 建物の床は平ら
    const isEnd = (i) => i <= inner || i >= last - inner;
    const total = lengths.reduce((a, b) => a + b, 0);
    let along = 0;
    const height = ground.map((_, i) => {
      if (i > 0) along += lengths[i - 1];
      const toEnd = Math.min(along - (inner && lengths[0]), total - along - (inner && lengths.at(-1)));
      return isEnd(i) ? platform : Math.min(k.height, platform + 1 + toEnd * 0.12); // 乗り場の近くは低い
    });
    const limit = ground.map((_, i) => (isEnd(i) ? platform + (inner ? 0.1 : 3) : k.max));
    for (let pass = 0; pass < 60; pass++) {
      let worst = 0;
      spans.forEach((s, i) => {
        if (i < inner || i >= last - inner) return;
        const n = s.length - 1;
        const sag = lengths[i] * k.sag;
        for (let j = 1; j < n; j++) {
          const t = j / n;
          const edge = Math.min(1, (Math.min(i === inner ? t : 1, i === last - 1 - inner ? 1 - t : 1) * lengths[i]) / 40);
          const clear = k.clear * (0.4 + 0.6 * edge); // 乗り場のすぐ前は低くてよい
          const y = (ground[i] + height[i]) * (1 - t) + (ground[i + 1] + height[i + 1]) * t - 4 * sag * t * (1 - t);
          const lack = s[j] * exag + clear - y;
          if (lack <= 0.05) continue;
          worst = Math.max(worst, lack);
          const w = (1 - t) ** 2 + t ** 2;
          height[i] = Math.min(limit[i], height[i] + (lack * (1 - t)) / w);
          height[i + 1] = Math.min(limit[i + 1], height[i + 1] + (lack * t) / w);
        }
      });
      if (worst < 0.1) break;
    }
    return { ground, height };
  }

  // ------------------------------------------------------------------ 形

  // 画面上の太さを保つ線 (両端の点を、画面の上で線と直角に広げる)
  function makeLines() {
    return { a: [], b: [], side: [], size: [] };
  }
  function pushLine(buf, p, q, size) {
    for (const [a, b, side] of [[p, q, 1], [p, q, -1], [q, p, -1], [q, p, -1], [p, q, -1], [q, p, 1]]) {
      buf.a.push(...a);
      buf.b.push(...b);
      buf.side.push(side);
      buf.size.push(size);
    }
  }

  function lineMaterial(THREE, color) {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        color: { value: new THREE.Color(color) },
        viewport: { value: new THREE.Vector2(1, 1) }, // CSS ピクセル
        perMeter: { value: 1 }, // 1m の画面上の長さ (px) × w
        fade: { value: 1 },
      },
      vertexShader: `
        attribute vec3 other;
        attribute float side;
        attribute float size;
        uniform vec2 viewport;
        uniform float perMeter;
        varying float vAlpha;
        void main() {
          mat4 m = projectionMatrix * modelViewMatrix;
          vec4 a = m * vec4(position, 1.0);
          vec4 b = m * vec4(other, 1.0);
          // カメラの後ろに回り込む線は、手前で切る
          const float near = 1.0;
          if (a.w < near && b.w > near) a = mix(a, b, (near - a.w) / (b.w - a.w));
          else if (b.w < near && a.w > near) b = mix(b, a, (near - b.w) / (a.w - b.w));
          vec2 d = (b.xy / b.w - a.xy / a.w) * viewport;
          d = length(d) > 1e-5 ? normalize(d) : vec2(1.0, 0.0);
          float px = perMeter / max(a.w, near);
          float width = max(1.2, size * px);
          a.xy += vec2(-d.y, d.x) * side * width / viewport * a.w;
          vAlpha = mix(0.3, 1.0, smoothstep(0.1, 0.7, px)); // 遠くは薄く
          gl_Position = a;
        }`,
      fragmentShader: `
        uniform vec3 color;
        uniform float fade;
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(color, vAlpha * fade);
          #include <colorspace_fragment>
        }`,
    });
  }

  function linesToMesh(THREE, buf, color) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.a, 3));
    geo.setAttribute('other', new THREE.Float32BufferAttribute(buf.b, 3));
    geo.setAttribute('side', new THREE.Float32BufferAttribute(buf.side, 1));
    geo.setAttribute('size', new THREE.Float32BufferAttribute(buf.size, 1));
    const mesh = new THREE.Mesh(geo, lineMaterial(THREE, color));
    mesh.frustumCulled = false;
    return mesh;
  }

  // 四角形 (面の向きは center から外向きにそろえる)
  function pushQuad(buf, a, b, c, d, color, center) {
    let n = [
      (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]),
      (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]),
      (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]),
    ];
    const len = Math.hypot(...n) || 1;
    const mid = [0, 1, 2].map((i) => (a[i] + b[i] + c[i] + d[i]) / 4 - center[i]);
    const flip = n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0;
    n = n.map((v) => (flip ? -v : v) / len);
    for (const p of flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) {
      buf.pos.push(...p);
      buf.nor.push(...n);
      buf.col.push(color.r, color.g, color.b);
    }
  }

  // 下の中心 p から上の中心 q まで立つ、先細りの柱 (sides 角形)
  function pushPole(buf, p, q, r0, r1, color, sides = 8) {
    const ring = (c, r, i) => {
      const t = ((i + 0.5) / sides) * Math.PI * 2;
      return [c[0] + Math.cos(t) * r, c[1], c[2] + Math.sin(t) * r];
    };
    const center = [0, 1, 2].map((i) => (p[i] + q[i]) / 2);
    for (let i = 0; i < sides; i++) pushQuad(buf, ring(p, r0, i), ring(p, r0, i + 1), ring(q, r1, i + 1), ring(q, r1, i), color, center);
  }

  // 点 p から q への棒。向きは問わない (sides 角形)
  function pushTube(buf, p, q, r, color, sides = 5) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const len = Math.hypot(...d);
    if (len < 1e-4) return;
    const [x, y, z] = d.map((v) => v / len);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = (v) => v.map((n) => n / Math.hypot(...v));
    const u = unit(cross([x, y, z], Math.abs(y) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const v = cross([x, y, z], u);
    const at = (c, i) => {
      const t = ((i + 0.5) / sides) * Math.PI * 2;
      return [0, 1, 2].map((n) => c[n] + (u[n] * Math.cos(t) + v[n] * Math.sin(t)) * r);
    };
    const center = [0, 1, 2].map((n) => (p[n] + q[n]) / 2);
    for (let i = 0; i < sides; i++) pushQuad(buf, at(p, i), at(p, i + 1), at(q, i + 1), at(q, i), color, center);
  }

  // 平たい形を積み上げたもの。layers は下から上へ { y, points: [[x, z], ...], color (この段から次の段までの側面) }。一番上に蓋をする
  function pushLayers(buf, layers, lid) {
    const center = [0, 0, 0];
    for (const { y, points } of [layers[0], layers.at(-1)]) {
      for (const [x, z] of points) {
        center[0] += x / points.length / 2;
        center[1] += y / points.length / 2;
        center[2] += z / points.length / 2;
      }
    }
    const n = layers[0].points.length;
    for (let i = 1; i < layers.length; i++) {
      const [a, b] = [layers[i - 1], layers[i]];
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n;
        pushQuad(buf, [a.points[j][0], a.y, a.points[j][1]], [a.points[k][0], a.y, a.points[k][1]], [b.points[k][0], b.y, b.points[k][1]], [b.points[j][0], b.y, b.points[j][1]], a.color, center);
      }
    }
    const { y, points } = layers.at(-1);
    for (let j = 1; j < n - 1; j++) {
      for (const [x, z] of [points[0], points[j + 1], points[j]]) {
        buf.pos.push(x, y, z);
        buf.nor.push(0, 1, 0);
        buf.col.push(lid.r, lid.g, lid.b);
      }
    }
  }

  // 箱。c = 中心, f = 進む向き [東, 北] (単位ベクトル), 長さ・幅・高さ。topColor で上面だけ別の色にできる
  function pushBox(buf, c, f, length, width, height, color, topColor = color) {
    const at = (l, w, h) => [
      c[0] + f[0] * l * (length / 2) + f[1] * w * (width / 2),
      c[1] + h * (height / 2),
      c[2] - f[1] * l * (length / 2) + f[0] * w * (width / 2),
    ];
    const face = (a, b, d, e, col) => pushQuad(buf, at(...a), at(...b), at(...d), at(...e), col, c);
    face([-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], topColor);
    face([-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], color);
    for (const s of [-1, 1]) {
      face([-1, s, -1], [1, s, -1], [1, s, 1], [-1, s, 1], color);
      face([s, -1, -1], [s, 1, -1], [s, 1, 1], [s, -1, 1], color);
    }
  }

  // いすが回る道のり。上りは進む向きの右側 (乗車中のカメラと同じ側。left なら左側)、折り返しは半円。
  // loop = 点 { x, y, z, s (乗り場からの距離), indoor (乗り場の建物の中か) } の並び, upLength = 上りの長さ
  function loopOf(rails, uphill, { left, indoor } = {}) {
    const [a, b] = left ? [-1, 1] : [1, -1];
    const up = uphill ? rails[a] : [...rails[b]].reverse();
    const down = uphill ? [...rails[b]].reverse() : rails[a];
    const turn = (from, to, before) => {
      const c = [0, 1, 2].map((i) => (from[i] + to[i]) / 2);
      const r = Math.hypot(from[0] - c[0], from[2] - c[2]);
      const len = Math.hypot(from[0] - before[0], from[2] - before[2]) || 1;
      const out = [(from[0] - before[0]) / len, (from[2] - before[2]) / len]; // 進んできた向き
      return Array.from({ length: 7 }, (_, i) => {
        const t = ((i + 1) / 8) * Math.PI;
        return [c[0] + (from[0] - c[0]) * Math.cos(t) + out[0] * r * Math.sin(t), c[1], c[2] + (from[2] - c[2]) * Math.cos(t) + out[1] * r * Math.sin(t)];
      });
    };
    const points = [...up, ...turn(up.at(-1), down[0], up.at(-2)), ...down, ...turn(down.at(-1), up[0], down.at(-2)), up[0]];
    let s = 0;
    const loop = points.map(([x, y, z], i) => {
      if (i) s += Math.hypot(x - points[i - 1][0], y - points[i - 1][1], z - points[i - 1][2]);
      const near = Math.min(i, Math.abs(i - (up.length + 3)) - 3, points.length - 8 - i); // 折り返しの滑車まで、何点離れているか
      return { x, y, z, s, indoor: !!indoor && near <= SPAN_SEGMENTS + 1 };
    });
    return { loop, upLength: loop[up.length - 1].s };
  }

  // ------------------------------------------------------------------ 支柱の上の細かい形

  const DETAIL_REACH = 450; // これより近い支柱だけに、滑車や足場を描く (m)
  const ACE_ARM = 0.76; // エース第3の横梁。ワイヤーの中心から上へ

  // 横梁側の金具と、滑車列と一緒に傾く足場側の金具を、回転軸上の同じ点でつなぐ。
  function hangWalkway(head, train, { half, outerRope, walk, deckY, length, steel }) {
    const joint = outerRope + 0.32; // 最も外のワイヤーより外側
    for (const side of [-1, 1]) {
      pushBox(head, [0, 0.63, side * (half + joint - 0.12)], [1, 0], 0.44, 0.38, 0.22, steel);
      pushTube(head, [0, 0.67, side * (half + joint - 0.06)], [0, 0, side * (half + joint)], 0.08, steel, 4);
      pushTube(head, [0, 0.64, side * (half + joint - 0.48)], [0, 0.12, side * (half + joint)], 0.052, steel, 4);
    }
    for (const x of [-length * 0.32, length * 0.32]) {
      pushTube(train, [0, 0, joint], [x, deckY - 0.01, walk], 0.055, steel, 4);
    }
  }

  // 進む向きを +x、右を +z、ワイヤーの高さを y = 0 とした形。
  // head … 腕の上の枠 (整備のときにワイヤーを持ち上げるもの)。train … 片側の滑車の列と、外側の足場
  function towerParts(THREE, k, steel, dark) {
    const head = { pos: [], nor: [], col: [] };
    const train = { pos: [], nor: [], col: [] };
    const half = k.gauge / 2;
    const edge = half + (k.ropes || 0);
    const rise = k.max > 30 ? 2.5 : 1.9;
    for (const s of [-1, 1]) {
      pushTube(head, [0, 0.8, s * edge * 0.3], [0, rise, s * edge * 1.1], 0.07, steel, 4);
      pushTube(head, [0, 0.8, s * edge * 0.95], [0, rise, s * edge * 0.55], 0.06, steel, 4);
    }
    pushTube(head, [0, rise, -edge * 1.15], [0, rise, edge * 1.15], 0.08, steel, 4);
    const wheels = k.max > 30 ? 8 : 6;
    for (const rope of k.ropes ? [-k.ropes, k.ropes] : [0]) {
      for (let i = 0; i < wheels; i++) {
        const x = (i - (wheels - 1) / 2) * 0.52;
        pushTube(train, [x, -0.24, rope - 0.07], [x, -0.24, rope + 0.07], 0.22, dark, 8);
        // 滑車の面
        for (const z of [-0.07, 0.07]) {
          const ring = (n) => [x + Math.cos((n / 6) * Math.PI * 2) * 0.2, -0.24 + Math.sin((n / 6) * Math.PI * 2) * 0.2, rope + z];
          for (const n of [0, 2, 4]) pushQuad(train, [x, -0.24, rope + z], ring(n), ring(n + 1), ring(n + 2), steel, [x, -0.24, rope]);
        }
      }
      pushBox(train, [0, -0.2, rope], [1, 0], wheels * 0.52, 0.06, 0.16, steel);
    }
    const walk = (k.ropes || 0) + 0.8;
    const length = wheels * 0.55 + 0.6;
    const deckY = -0.55;
    pushBox(train, [0, deckY, walk], [1, 0], length, 0.5, 0.05, steel);
    hangWalkway(head, train, { half, outerRope: k.ropes || 0, walk, deckY, length, steel });
    pushTube(train, [-length / 2, 0.45, walk + 0.25], [length / 2, 0.45, walk + 0.25], 0.03, steel, 3);
    for (const x of [-length / 2, 0, length / 2]) pushTube(train, [x, deckY, walk + 0.25], [x, 0.45, walk + 0.25], 0.03, steel, 3);
    return { head, train };
  }

  // エース第3の架け替えに使われた旧キング第3クワッドの鋼柱を参考にする。
  // ボルトや基礎の寸法、各柱の高さ・位置は実測値ではない。
  function aceTower(THREE, buf, { spot, f, ground, foot, cable, half, winter, pad }) {
    const [steel, flange, concrete, snow] = ['#8c9aa3', '#66777e', '#929596', '#e9eff3'].map((hex) => new THREE.Color(hex));
    const top = cable + ACE_ARM;
    const tall = top - ground;
    const radius = (y) => 0.50 - 0.19 * Math.max(0, Math.min(1, (y - ground) / tall));
    const box = (a, b, y, l, w, h, col, lid) => pushBox(buf, spot(a, b, y), f, l, w, h, col, lid);
    const pier = (y, r) => Array.from({ length: 8 }, (_, i) => {
      const t = (i + 0.5) * Math.PI / 4;
      const [x, , z] = spot(r * Math.cos(t), r * Math.sin(t), y);
      return [x, z];
    });
    pushLayers(buf, [
      { y: foot, points: pier(foot, 0.91), color: concrete },
      { y: ground + 0.21, points: pier(ground, 0.82), color: concrete },
      { y: ground + 0.32, points: pier(ground, 0.73), color: concrete },
    ], winter ? snow : concrete);
    pushPole(buf, spot(0, 0, ground + 0.28), spot(0, 0, top), 0.50, radius(top), steel, 12);
    for (const y of [ground + 0.34, ground + tall * 0.34, ground + tall * 0.68]) {
      const r = radius(y) + 0.075;
      pushLayers(buf, [
        { y: y - 0.055, points: pier(y, r), color: flange },
        { y: y + 0.055, points: pier(y, r), color: flange },
      ], steel);
    }
    if (winter && pad) {
      const cover = new THREE.Color(pad);
      const seam = new THREE.Color('#91752f');
      const lower = ground + 0.32;
      const upper = ground + 2.02;
      pushLayers(buf, [
        { y: lower, points: pier(lower, 0.69), color: cover },
        { y: upper, points: pier(upper, 0.61), color: cover },
      ], cover);
      for (const [y, r] of [[lower + 0.21, 0.686], [upper - 0.23, 0.626]]) {
        pushPole(buf, spot(0, 0, y), spot(0, 0, y + 0.045), r, r, seam, 8);
      }
    }
    // 柱から離して据えたはしご。途中の金具と、横梁の点検口まで連続させる。
    const stepAt = (y, side) => spot(-radius(y) - 0.21, side * 0.20, y);
    for (const side of [-1, 1]) {
      pushTube(buf, stepAt(ground + 1.5, side), stepAt(top + 0.19, side), 0.027, steel, 4);
      for (const y of [ground + tall * 0.28, ground + tall * 0.58, top - 0.32]) {
        pushTube(buf, spot(-radius(y) + 0.035, side * 0.20, y), stepAt(y, side), 0.032, flange, 4);
      }
    }
    for (let y = ground + 1.65; y < top; y += 0.34) {
      pushTube(buf, stepAt(y, -1), stepAt(y, 1), 0.019, steel, 4);
    }
    // 梁の両端と柱頭の斜めの補強材。
    box(0, top, 0, 0.60, half * 2 + 0.82, 0.43, steel, winter ? snow : steel);
    for (const side of [-1, 1]) {
      pushTube(buf, spot(0, side * 0.22, cable + 0.22), spot(0, side * 1.32, cable + 0.70), 0.12, flange, 4);
    }
  }

  function aceTowerParts(THREE, k) {
    const [steel, zinc, rubber] = ['#8798a1', '#bac5ca', '#252d33'].map((hex) => new THREE.Color(hex));
    const head = { pos: [], nor: [], col: [] };
    const train = { pos: [], nor: [], col: [] };
    const half = k.gauge / 2;
    const box = (buf, x, y, z, l, w, h, col) => pushBox(buf, [x, y, z], [1, 0], l, w, h, col);
    // 横梁の点検通路と、ロープを吊り上げる上枠。中央ははしごの出入口。
    box(head, 0, 1.86, 0, 0.14, half * 2 + 0.22, 0.13, zinc);
    for (const side of [-1, 1]) {
      box(head, -0.44, 0.82, side * (half + 0.40) / 2, 0.65, half - 0.08, 0.12, steel);
      for (const end of [half - 0.11, half * 0.24]) {
        pushTube(head, [0, 0.9, side * half * 0.56], [0, 1.86, side * end], 0.060, steel, 4);
      }
      for (const y of [1.19, 1.52]) {
        pushTube(head, [-0.72, y, side * 0.24], [-0.72, y, side * (half + 0.10)], 0.027, steel, 4);
      }
      for (const z of [0.24, half * 0.53, half + 0.10]) {
        pushTube(head, [-0.72, 0.85, side * z], [-0.72, 1.52, side * z], 0.028, steel, 4);
      }
      pushTube(head, [0, 0.65, side * (half - 0.33)], [0, 0, side * (half - 0.33)], 0.1, steel, 4);
    }

    // 溝の中央を既存のワイヤーの軸に合わせ、外側に輪縁と軸受けを並べる。
    for (let i = 0; i < 8; i++) {
      const x = (i - 3.5) * 0.51;
      const y = -0.23;
      pushTube(train, [x, y, -0.063], [x, y, 0.063], 0.218, rubber, 10);
      for (const side of [-1, 1]) {
        const face = side * 0.093;
        pushTube(train, [x, y, side * 0.052], [x, y, face], 0.244, rubber, 10);
        const ring = (n) => [x + 0.20 * Math.cos(n * Math.PI / 4), y + 0.20 * Math.sin(n * Math.PI / 4), face];
        for (const n of [0, 2, 4, 6]) {
          pushQuad(train, [x, y, face], ring(n), ring(n + 1), ring(n + 2), zinc, [x, y, 0]);
        }
      }
      box(train, x, y, -0.125, 0.18, 0.07, 0.16, steel);
      box(train, x, y, 0.107, 0.08, 0.03, 0.08, steel);
    }
    for (const x of [-1.53, -0.51, 0.51, 1.53]) box(train, x, -0.27, -0.137, 0.72, 0.105, 0.23, steel);
    for (const x of [-1.02, 1.02]) box(train, x, -0.31, -0.21, 1.38, 0.12, 0.21, steel);
    box(train, 0, -0.33, -0.31, 2.0, 0.12, 0.24, steel);
    pushTube(train, [0, 0, -0.33], [0, -0.33, -0.33], 0.1, steel, 4);

    const [length, walk, deckY] = [4.1, 0.81, -0.48];
    box(train, 0, deckY, walk, length, 0.54, 0.065, steel);
    hangWalkway(head, train, { half, outerRope: 0, walk, deckY, length, steel });
    for (const x of [-1.74, -1.16, -0.58, 0, 0.58, 1.16, 1.74]) {
      box(train, x, deckY + 0.038, walk, 0.038, 0.51, 0.015, zinc);
    }
    for (const y of [-0.10, 0.32]) pushTube(train, [-1.97, y, 1.05], [1.97, y, 1.05], 0.026, zinc, 4);
    for (const x of [-1.97, -0.65, 0.65, 1.97]) pushTube(train, [x, deckY, 1.05], [x, 0.32, 1.05], 0.03, steel, 4);
    return { head, train };
  }

  function toGeometry(THREE, buf) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
    return geo;
  }

  // 近くの支柱の細かい形。towers は { type (形の種類), x, y, z, f: 向き, half, pitch: ワイヤーの傾き }
  function createDetails(THREE, towers, types, material) {
    const group = new THREE.Group();
    const meshes = types.map(({ k, steel, dark, shape, ace }, i) => {
      const count = towers.filter((t) => t.type === i).length;
      const parts = shape ? shape.towerParts(THREE, k) : ace ? aceTowerParts(THREE, k) : towerParts(THREE, k, steel, dark);
      const { head, train } = parts;
      const made = [[head, count], [train, count * 2]].map(([buf, n]) => {
        const mesh = new THREE.InstancedMesh(toGeometry(THREE, buf), material, n);
        mesh.frustumCulled = false;
        group.add(mesh);
        return mesh;
      });
      return { head: made[0], train: made[1] };
    });
    let at = null; // 最後に選び直したときのカメラの位置
    function update(eye) {
      if (at && (at.x - eye.x) ** 2 + (at.y - eye.y) ** 2 + (at.z - eye.z) ** 2 < 900) return;
      at = { x: eye.x, y: eye.y, z: eye.z };
      for (const { head, train } of meshes) head.count = train.count = 0;
      for (const t of towers) {
        if ((t.x - eye.x) ** 2 + (t.y - eye.y) ** 2 + (t.z - eye.z) ** 2 > DETAIL_REACH ** 2) continue;
        const { head, train } = meshes[t.type];
        const [fx, fz] = [t.f[0], -t.f[1]];
        head.instanceMatrix.array.set([fx, 0, fz, 0, 0, 1, 0, 0, -fz, 0, fx, 0, t.x, t.y, t.z, 1], head.count++ * 16);
        const [c, s] = [Math.cos(t.pitch), Math.sin(t.pitch)];
        // 左の列は、右の列を半回転させて外側をそろえる
        for (const side of [1, -1]) {
          const m = [fx * c * side, s * side, fz * c * side, 0, -fx * s, c, -fz * s, 0, -fz * side, 0, fx * side, 0, t.x - fz * t.half * side, t.y, t.z + fx * t.half * side, 1];
          train.instanceMatrix.array.set(m, train.count++ * 16);
        }
      }
      for (const { head, train } of meshes) {
        for (const mesh of [head, train]) {
          mesh.visible = mesh.count > 0;
          mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
    return { group, update };
  }

  // 全リフトの形を作る。project は [経度, 緯度] → [東 m, 北 m]
  function build(THREE, lifts, project, exag, winter) {
    const solid = { pos: [], nor: [], col: [] };
    const wires = makeLines();
    const poles = makeLines(); // 遠くで支柱が消えないための線
    const color = (hex) => new THREE.Color(hex);
    const dark = color('#2f353a');
    const window = color('#27313b');
    const snow = color('#f4f7fb');
    const profiles = [];
    const details = []; // 細かい形を描く支柱
    const detailTypes = new Map(); // 種類と色 → { k, steel, dark }

    for (const lift of lifts) {
      const { k, look, shape } = lift;
      const kind = Object.keys(KINDS).find((name) => KINDS[name] === k);
      const steel = color(look.tower || PLAIN.tower);
      const housing = color(look.station || PLAIN.station);
      const top = winter ? snow : housing.clone().multiplyScalar(0.8);
      const ropes = k.ropes ? [-k.ropes, k.ropes] : [0]; // 片側のワイヤーの、中心からのずれ
      const pts = lift.towers.map(project);
      const n = pts.length;
      const dirs = [];
      const lengths = [];
      for (let i = 1; i < n; i++) {
        const dx = pts[i][0] - pts[i - 1][0];
        const dy = pts[i][1] - pts[i - 1][1];
        const len = Math.hypot(dx, dy) || 1;
        lengths.push(len);
        dirs.push([dx / len, dy / len]);
      }
      const express = look.express ?? isExpress(lift.tags, kind, lengths.reduce((a, b) => a + b, 0));
      const { ground, height } = cableHeights(lift, lengths, exag);
      // 支柱での向き: 前後の区間の間
      const facing = pts.map((_, i) => {
        const a = dirs[Math.max(0, i - 1)];
        const b = dirs[Math.min(dirs.length - 1, i)];
        const len = Math.hypot(a[0] + b[0], a[1] + b[1]);
        return len > 0.1 ? [(a[0] + b[0]) / len, (a[1] + b[1]) / len] : b;
      });
      const half = k.gauge / 2;
      // i 番目の支柱の、中心から右へ side × half (+ rope) ずれた高さ y の点 (x = 東, y = 上, z = 南)
      const beside = (i, side, y, rope = 0) => {
        const d = half * side + rope;
        return [pts[i][0] + facing[i][1] * d, y, -(pts[i][1] - facing[i][0] * d)];
      };
      const ace = look.towerStyle === 'ace3';
      const typeKey = `${kind}${steel.getHexString()}${look.shape || look.towerStyle || ''}`;
      if (!detailTypes.has(typeKey)) detailTypes.set(typeKey, { k, steel, dark, shape, ace, index: detailTypes.size });

      for (let i = 0; i < n; i++) {
        const [e, nn] = pts[i];
        const cable = ground[i] + height[i];
        const foot = ground[i] - BURY;
        const f = facing[i];
        if (i === 0 || i === n - 1) {
          station(i, i === 0 ? 1 : -1);
          continue;
        }
        if (look.indoor && (i === 1 || i === n - 2)) continue; // 建物の出入り口。滑車の台は建物と一緒に作ってある
        const armY = cable + 0.55;
        // 中心から前へ a、右へ b (m) の点
        const spot = (a, b, y) => [e + f[0] * a + f[1] * b, y, -(nn + f[1] * a - f[0] * b)];
        // ワイヤーを支える滑車の列の傾き。前後のワイヤーにそろえる
        const pitch = Math.atan2((cable - ground[i - 1] - height[i - 1]) / lengths[i - 1] + (ground[i + 1] + height[i + 1] - cable) / lengths[i], 2);
        if (shape || ace) {
          const tower = { spot, f, ground: ground[i], foot, cable, half, winter };
          if (shape) shape.tower(THREE, solid, { ...tower, index: i - (look.indoor ? 1 : 0) });
          else aceTower(THREE, solid, { ...tower, pad: look.pad });
          const beam = cable + (ace ? ACE_ARM : 0);
          pushLine(poles, [e, ground[i], -nn], [e, beam, -nn], 0.7);
          pushLine(poles, beside(i, -1, beam), beside(i, 1, beam), 0.3);
          details.push({ type: detailTypes.get(typeKey).index, x: e, y: cable, z: -nn, f, half, pitch });
          continue;
        }
        if (k === KINDS.cable_car || look.towerShape === 'lattice') {
          // 鉄塔: 4本の脚と、筋交い
          const [wide, narrow] = k === KINDS.cable_car ? [4.5, 1.2] : [1.5, 0.45];
          const thick = k === KINDS.cable_car ? 0.22 : 0.1;
          const tall = armY - ground[i];
          const leg = (j, t) => {
            const r = wide + (narrow - wide) * t;
            const [a, b] = [[1, 1], [1, -1], [-1, -1], [-1, 1]][j % 4];
            return spot(a * r, b * r, ground[i] + tall * t);
          };
          const steps = Math.max(2, Math.round(tall / (wide * 1.6)));
          for (let j = 0; j < 4; j++) {
            pushPole(solid, leg(j, -BURY / tall), leg(j, 1), thick * 1.3, thick, steel, 4);
            for (let m = 0; m < steps; m++) {
              const [a, b] = m % 2 ? [j, j + 1] : [j + 1, j];
              pushTube(solid, leg(a, m / steps), leg(b, (m + 1) / steps), thick * 0.5, steel, 3);
              if (m) pushTube(solid, leg(j, m / steps), leg(j + 1, m / steps), thick * 0.5, steel, 3);
            }
          }
        } else if (look.towerShape === 'twin') {
          // 2 本並んだ柱と、その間の筋交い
          const gap = half * 0.5;
          for (const s of [-1, 1]) pushPole(solid, spot(0, s * gap * 1.5, foot), spot(0, s * gap, armY), k.radius * 0.8, k.radius * 0.5, steel, 6);
          for (const t of [0.35, 0.7]) pushTube(solid, spot(0, -gap * 1.3, ground[i] + height[i] * t), spot(0, gap * 1.3, ground[i] + height[i] * t), 0.14, steel, 4);
        } else {
          pushPole(solid, [e, foot, -nn], [e, armY, -nn], k.radius, k.radius * 0.7, steel);
        }
        if (winter && look.pad) pushPole(solid, [e, foot, -nn], [e, ground[i] + 2.4, -nn], k.radius + 0.35, k.radius + 0.35, color(look.pad), 6); // 滑る人がぶつかったときのためのマット
        pushLine(poles, [e, ground[i], -nn], [e, armY, -nn], k.radius);
        const reach = k.gauge + 0.8 + (k.ropes || 0) * 2;
        pushBox(solid, [e, armY + 0.2, -nn], f, 0.5, reach, 0.45, steel, winter ? snow : steel); // 腕
        pushLine(poles, beside(i, -1.1, armY + 0.2), beside(i, 1.1, armY + 0.2), 0.2);
        // ワイヤーを支える滑車の列
        const arm = k.max > 30 ? 2.2 : 1.5;
        for (const side of [-1, 1]) {
          for (const rope of ropes) {
            const c = beside(i, side, cable - 0.1, rope);
            const to = (s) => [c[0] + f[0] * arm * s * Math.cos(pitch), c[1] + arm * s * Math.sin(pitch), c[2] - f[1] * arm * s * Math.cos(pitch)];
            pushTube(solid, to(-1), to(1), 0.16, dark, 4);
          }
        }
        details.push({ type: detailTypes.get(typeKey).index, x: e, y: cable, z: -nn, f, half, pitch });
      }

      // 乗り場・降り場。inward は線の内側の向き (1 なら進む向き)
      function station(i, inward) {
        const [e, nn] = pts[i];
        const cable = ground[i] + height[i];
        const foot = ground[i] - BURY;
        const f = [facing[i][0] * inward, facing[i][1] * inward];
        // 折り返しの中心から内側へ a、右へ b (m) の点
        const spot = (a, b) => [e + f[0] * a + f[1] * b, -(nn + f[1] * a - f[0] * b)];
        const up = ([x, z], y) => [x, y, z];
        const wide = half + (k.ropes || 0);
        const lower = i === (ground[0] <= ground[n - 1] ? 0 : n - 1);
        const terminal = look.terminal && { ...look.terminal, ...look.terminal[lower ? 'base' : 'summit'] };
        const cover = terminal?.color ? color(terminal.color) : housing;
        const roof = terminal?.color && !winter ? cover.clone().multiplyScalar(0.8) : top;
        if (look.indoor) {
          // 滑車も建物と一緒に作ってある
        } else if (look.housed) {
          // 乗り場は、建物として別に作ってある (src/models)。中の滑車だけ描く
          const wheel = Array.from({ length: 12 }, (_, j) => spot(Math.cos((j / 12) * Math.PI * 2) * half, Math.sin((j / 12) * Math.PI * 2) * half));
          pushLayers(solid, [{ y: cable - 0.15, points: wheel, color: dark }, { y: cable + 0.15, points: wheel, color: dark }], steel);
        } else if (express) {
          // 減速する機械の覆い: 外側の端が丸い、長い屋根
          const length = terminal?.length ?? (k === KINDS.chair_lift ? 13 : 16);
          const outline = (grow) => {
            const r = wide + 1.1 + grow;
            const arc = Array.from({ length: 7 }, (_, j) => {
              const t = Math.PI / 2 + (j / 6) * Math.PI;
              return spot(Math.cos(t) * r * 0.9, Math.sin(t) * r);
            });
            return [...arc, spot(length + grow, -r), spot(length + grow, r)];
          };
          const arched = terminal?.shell === 'arched';
          pushLayers(solid, [
            { y: cable - 0.05, points: outline(-0.5), color: dark },
            { y: cable + 0.35, points: outline(0), color: cover },
            { y: cable + 0.85, points: outline(0), color: window },
            { y: cable + (arched ? 1.65 : 1.45), points: outline(-0.06), color: cover },
            { y: cable + (arched ? 2.45 : 1.85), points: outline(-0.35), color: cover },
            { y: cable + (arched ? 3.0 : 2.1), points: outline(-0.9), color: cover },
            ...(arched ? [{ y: cable + 3.27, points: outline(-1.7), color: cover }] : []),
          ], roof);
          if (arched) {
            // 濃色の覆いに並ぶ縦の補強材と、進入側の梁。
            for (const side of [-1, 1]) {
              for (const a of [0.8, 4.4, 8, 11.6, 15.2]) {
                pushBox(solid, up(spot(a, side * (wide + 1.07)), cable + 0.98), f, 0.14, 0.13, 1.28, steel);
              }
            }
            pushBox(solid, up(spot(length - 0.15, 0), cable + 0.12), f, 0.24, 2 * wide + 1.75, 0.25, steel);
          }
          for (const a of [0.5, length * 0.72]) {
            pushPole(solid, up(spot(a, 0), foot), up(spot(a, 0), cable + 0.1), 0.6, 0.5, steel);
            const [p, q] = [spot(a, -wide * 0.9), spot(a, wide * 0.9)];
            pushTube(solid, up(p, cable - 0.15), up(q, cable - 0.15), 0.25, steel, 4);
          }
        } else {
          // 固定式: 大きな滑車と、それを吊る枠・機械の箱
          const wheel = (r) => Array.from({ length: 14 }, (_, j) => spot(Math.cos((j / 14) * Math.PI * 2) * r, Math.sin((j / 14) * Math.PI * 2) * r));
          pushLayers(solid, [{ y: cable - 0.12, points: wheel(half - 0.1), color: dark }, { y: cable + 0.12, points: wheel(half - 0.1), color: dark }], steel);
          pushBox(solid, up(spot(1.2, 0), cable + 0.75), f, 5.6, 0.7, 0.5, steel);
          if (k !== KINDS.t_bar) {
            const motor = terminal?.motor || [3, 2.2, 1];
            pushBox(solid, up(spot(0.4, 0), cable + 1 + motor[2] / 2), f, ...motor, cover, roof);
          }
          for (const a of [-0.4, 3.6]) pushPole(solid, up(spot(a, 0), foot), up(spot(a, 0), cable + 0.5), 0.4, 0.35, steel);
        }
        // 係の人の小屋。乗り場の横に置く
        if (terminal) {
          const floor = ground[i];
          const along = express ? (lower ? 1.2 : 4.4) : 0.8;
          const side = (wide + (express ? 3.9 : 2.35)) * terminal.hutSide;
          const hut = spot(along, side);
          const length = express && lower ? 5.6 : 3.5;
          pushBox(solid, up(hut, floor + 0.25), f, length, 2.85, 4.15, color(terminal.hut));
          pushBox(solid, up(spot(along, side - terminal.hutSide * 1.436), floor + 1.63), f, length * 0.7, 0.045, 0.87, window);
          if (terminal.pitchedHut) {
            const a = length / 2 + 0.27;
            const b = 1.7;
            const outline = [spot(along - a, side - b), spot(along + a, side - b), spot(along + a, side + b), spot(along - a, side + b)];
            const ridge = [spot(along - a, side - 0.04), spot(along + a, side - 0.04),
              spot(along + a, side + 0.04), spot(along - a, side + 0.04)];
            pushLayers(solid, [
              { y: floor + 2.31, points: outline, color: steel },
              { y: floor + 2.52, points: outline, color: steel },
              { y: floor + 3.22, points: ridge, color: top },
            ], top);
          } else {
            pushBox(solid, up(hut, floor + 2.48), f, length + 0.55, 3.4, 0.28, steel, top);
          }
          if (lower && terminal.fence) {
            const rail = color(terminal.fence);
            const edge = -terminal.hutSide * (wide + 1.1);
            // 柵は搬器の下を空けて、乗車列の外側に置く。
            for (const a of [-4, -1.7, 0.6]) {
              pushPole(solid, up(spot(a, edge), floor - 0.55), up(spot(a, edge), floor + 1), 0.052, 0.052, rail, 4);
            }
            pushTube(solid, up(spot(-4, edge), floor + 0.83), up(spot(0.6, edge), floor + 0.83), 0.043, rail, 4);
          }
        } else if (!look.housed && k !== KINDS.t_bar && k !== KINDS.cable_car) {
          const hut = spot(express ? 9 : 4.5, wide + 3.6);
          const floor = ground[i];
          pushBox(solid, up(hut, floor - 1), f, 2.6, 2.2, 4, housing);
          pushBox(solid, up(hut, floor + 1.55), f, 2.64, 2.24, 0.8, window);
          pushBox(solid, up(hut, floor + 2.55), f, 3.1, 2.7, 0.3, steel, top);
        }
        // 滑車を回るワイヤー (外側へ半周)
        for (const rope of ropes) {
          const at = (t) => {
            const r = half + rope;
            return up(spot(-Math.sin(t) * r, Math.cos(t) * r), cable);
          };
          for (let j = 1; j <= 8; j++) pushLine(wires, at(((j - 1) / 8) * Math.PI), at((j / 8) * Math.PI), 0.05);
        }
      }

      // ワイヤー
      const rails = { '-1': [], 1: [] }; // 左右のワイヤーの点 (いすを動かすのに使う)
      const line = []; // 中心線の高さ (乗車中のカメラに使う)
      for (let i = 0; i < n - 1; i++) {
        const y0 = ground[i] + height[i];
        const y1 = ground[i + 1] + height[i + 1];
        const sag = lengths[i] * k.sag;
        const yAt = (t) => y0 * (1 - t) + y1 * t - 4 * sag * t * (1 - t);
        for (let j = i === 0 ? 0 : 1; j <= SPAN_SEGMENTS; j++) {
          const t = j / SPAN_SEGMENTS;
          line.push([pts[i][0] * (1 - t) + pts[i + 1][0] * t, pts[i][1] * (1 - t) + pts[i + 1][1] * t, yAt(t)]);
        }
        for (const side of [-1, 1]) {
          const along = (rope) => {
            const a = beside(i, side, 0, rope);
            const b = beside(i + 1, side, 0, rope);
            return (t) => [a[0] * (1 - t) + b[0] * t, yAt(t), a[2] * (1 - t) + b[2] * t];
          };
          for (const wire of ropes.map(along)) {
            for (let j = 0; j < SPAN_SEGMENTS; j++) pushLine(wires, wire(j / SPAN_SEGMENTS), wire((j + 1) / SPAN_SEGMENTS), 0.05);
          }
          const at = along(0);
          for (let j = i === 0 ? 0 : 1; j <= SPAN_SEGMENTS; j++) rails[side].push(at(j / SPAN_SEGMENTS));
        }
        // 支柱から支柱へ張った、電話や信号の線
        if (shape && i > 0 && i < n - 2) {
          for (const { side, up, slack, size } of shape.cords) {
            const [a, b] = [beside(i, 0, 0, side), beside(i + 1, 0, 0, side)];
            const [ya, yb] = [i, i + 1].map((m) => ground[m] + height[m] + (m === 1 || m === n - 2 ? 0.4 : up)); // 建物の口では低い
            const at = (t) => [a[0] * (1 - t) + b[0] * t, ya * (1 - t) + yb * t - 4 * lengths[i] * slack * t * (1 - t), a[2] * (1 - t) + b[2] * t];
            for (let j = 0; j < SPAN_SEGMENTS; j++) pushLine(wires, at(j / SPAN_SEGMENTS), at((j + 1) / SPAN_SEGMENTS), size);
          }
        }
      }
      profiles.push({
        key: keyOf([lift.first.lon, lift.first.lat], [lift.last.lon, lift.last.lat]),
        line,
        half: look.left ? -half : half,
        seat: look.seatDrop,
        indoor: !!look.indoor,
        project,
        height,
        max: k.max,
        name: lift.name,
        tags: lift.tags,
        kind,
        look,
        express,
        shape,
        ...loopOf(rails, ground[n - 1] >= ground[0], look),
      });
    }

    const group = new THREE.Group();
    const lines = [linesToMesh(THREE, poles, '#5d666e'), linesToMesh(THREE, wires, '#14171b')];
    const material = night3d.withLamps(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const near = createDetails(THREE, details, [...detailTypes.values()], material);
    group.add(new THREE.Mesh(toGeometry(THREE, solid), material), ...lines, near.group);
    for (const { shape } of lifts) if (shape) group.add(shape.signs(THREE)); // 支柱の番号の札
    return { group, lines, profiles, update: near.update };
  }

  // 同じリフトを見分ける印 (両端の座標。向きは問わない)
  const keyOf = (a, b) => [a, b].map((p) => p.join(',')).sort().join('|');

  // その地点のワイヤーの高さ (標高, 起伏の強調込み) と、中心線から片側のワイヤーまでの距離
  function cableAt(built, coords, lngLat) {
    const key = keyOf(coords[0], coords.at(-1));
    const prof = built?.profiles.find((p) => p.key === key);
    if (!prof) return null;
    const [x, y] = prof.project(lngLat);
    let best = Infinity;
    let alt = 0;
    for (let i = 1; i < prof.line.length; i++) {
      const [ax, ay, ah] = prof.line[i - 1];
      const [bx, by, bh] = prof.line[i];
      const len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2));
      const d = (x - ax - (bx - ax) * t) ** 2 + (y - ay - (by - ay) * t) ** 2;
      if (d < best) {
        best = d;
        alt = ah + (bh - ah) * t;
      }
    }
    return { alt, half: prof.half, seat: prof.seat, indoor: prof.indoor };
  }

  return { prepare, build, cableAt, keyOf, seatsOf, pushBox, pushPole, pushQuad, pushTube };
})();
