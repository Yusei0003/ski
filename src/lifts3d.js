// ---------------------------------------------------------------------------
// リフト・ゴンドラのワイヤーと支柱の立体表示
//
//   支柱の位置 … OpenStreetMap のリフトの線の折れ点 (まっすぐな線の途中の点は、支柱を写したもの)。
//                点が少なく間隔が空きすぎている所だけ、標準的な間隔で補う
//   支柱の高さ … データに無いので、種類ごとの標準の高さから始めて、ワイヤーが地面に近づきすぎる所を高くする
//   ワイヤー   … 上り・下りの2本。支柱の間は少したるませる。遠くでも見えるよう、画面上の最低の太さを保つ
// 描画と標高の取得は buildings.js が受け持つ (同じ three.js の画面に重ねる)。
// ---------------------------------------------------------------------------

const lifts3d = (() => {
  // height 支柱の標準の高さ / max 上限 / clear 地面との最低の間隔 / station 乗り場でのワイヤーの高さ
  // gauge 上りと下りの間隔 / gap これより空いていたら step ごとに支柱を補う / sag たるみ (間隔に対する割合) (単位 m)
  const KINDS = {
    chair_lift: { height: 10, max: 25, clear: 5, station: 4.8, gauge: 5, gap: 250, step: 80, sag: 0.012, radius: 0.4 },
    gondola: { height: 14, max: 45, clear: 7, station: 5.5, gauge: 6, gap: 420, step: 130, sag: 0.015, radius: 0.6 },
    cable_car: { height: 30, max: 70, clear: 12, station: 8, gauge: 9, gap: Infinity, step: 0, sag: 0.03, radius: 0.5 },
    t_bar: { height: 7, max: 12, clear: 3, station: 4, gauge: 2.5, gap: 200, step: 60, sag: 0.01, radius: 0.25 },
  };
  const ALIASES = { mixed_lift: 'gondola', 't-bar': 't_bar', 'j-bar': 't_bar', platter: 't_bar', drag_lift: 't_bar' };
  const SAMPLE = 15; // 地面の高さを調べる間隔 (m)
  const SPAN_SEGMENTS = 8; // 支柱の間のワイヤーの分割数
  const BURY = 4; // 地形の表示の粗さで支柱が浮かないよう、地面の下まで伸ばす (m)

  const kindOf = (tags) => KINDS[ALIASES[tags.aerialway] || tags.aerialway] || null; // 動く歩道などは null

  // 線の折れ点 → 支柱と乗り場の位置 (経度・緯度)
  function towerPoints(coords, k) {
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

  // OSM の要素 → 地面の高さ (誇張なし) まで調べたリフトの一覧
  async function prepare(elements, elevations) {
    const lifts = [];
    const points = [];
    for (const el of elements) {
      const k = el.type === 'way' && el.tags?.aerialway && el.geometry?.length > 1 ? kindOf(el.tags) : null;
      if (!k) continue;
      const towers = towerPoints(el.geometry.map((p) => [p.lon, p.lat]), k);
      if (towers.length < 2) continue;
      // 支柱から次の支柱まで、地面の高さを調べる点 (両端を含む)
      const spans = [];
      for (let i = 1; i < towers.length; i++) {
        const [a, b] = [towers[i - 1], towers[i]];
        const n = Math.max(2, Math.ceil(distance(a, b) / SAMPLE));
        spans.push({ from: points.length, n });
        for (let j = 0; j <= n; j++) points.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
      }
      lifts.push({ tags: el.tags, name: el.tags.name || '', first: el.geometry[0], last: el.geometry.at(-1), k, towers, spans });
    }
    const hs = await elevations(points);
    return lifts
      .map((l) => ({ ...l, spans: l.spans.map((s) => hs.slice(s.from, s.from + s.n + 1)) }))
      .filter((l) => l.spans.every((s) => s.every((h) => h != null))); // 標高が読めなかったリフトは平らな線のまま
  }

  // 支柱ごとのワイヤーの高さ (標高, 起伏の強調込み) を決める
  function cableHeights(lift, lengths, exag) {
    const { k, spans } = lift;
    const last = spans.length;
    const ground = [spans[0][0], ...spans.map((s) => s.at(-1))].map((h) => h * exag);
    const total = lengths.reduce((a, b) => a + b, 0);
    let along = 0;
    const height = ground.map((_, i) => {
      if (i > 0) along += lengths[i - 1];
      const toEnd = Math.min(along, total - along);
      return i === 0 || i === last ? k.station : Math.min(k.height, k.station + 1 + toEnd * 0.12); // 乗り場の近くは低い
    });
    const limit = ground.map((_, i) => (i === 0 || i === last ? k.station + 3 : k.max));
    for (let pass = 0; pass < 60; pass++) {
      let worst = 0;
      spans.forEach((s, i) => {
        const n = s.length - 1;
        const sag = lengths[i] * k.sag;
        for (let j = 1; j < n; j++) {
          const t = j / n;
          const edge = Math.min(1, (Math.min(i === 0 ? t : 1, i === last - 1 ? 1 - t : 1) * lengths[i]) / 40);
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

  // いすが回る道のり。上りは進む向きの右側 (乗車中のカメラと同じ側)、折り返しは半円。
  // loop = 点 { x, y, z, s (乗り場からの距離) } の並び, upLength = 上りの長さ
  function loopOf(rails, uphill) {
    const up = uphill ? rails[1] : [...rails[-1]].reverse();
    const down = uphill ? [...rails[-1]].reverse() : rails[1];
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
      return { x, y, z, s };
    });
    return { loop, upLength: loop[up.length - 1].s };
  }

  // 全リフトの形を作る。project は [経度, 緯度] → [東 m, 北 m]
  function build(THREE, lifts, project, exag, winter) {
    const solid = { pos: [], nor: [], col: [] };
    const wires = makeLines();
    const poles = makeLines(); // 遠くで支柱が消えないための線
    const steel = new THREE.Color('#737d86');
    const dark = new THREE.Color('#3d444b');
    const housing = new THREE.Color('#c9ced3');
    const snow = new THREE.Color('#f4f7fb');
    const top = winter ? snow : undefined;
    const profiles = [];

    for (const lift of lifts) {
      const { k } = lift;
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
      const { ground, height } = cableHeights(lift, lengths, exag);
      // 支柱での向き: 前後の区間の間
      const facing = pts.map((_, i) => {
        const a = dirs[Math.max(0, i - 1)];
        const b = dirs[Math.min(dirs.length - 1, i)];
        const len = Math.hypot(a[0] + b[0], a[1] + b[1]);
        return len > 0.1 ? [(a[0] + b[0]) / len, (a[1] + b[1]) / len] : b;
      });
      const half = k.gauge / 2;
      // i 番目の支柱の、中心から右へ side × half ずれた高さ y の点 (x = 東, y = 上, z = 南)
      const beside = (i, side, y) => [pts[i][0] + facing[i][1] * half * side, y, -(pts[i][1] - facing[i][0] * half * side)];

      for (let i = 0; i < n; i++) {
        const [e, nn] = pts[i];
        const cable = ground[i] + height[i];
        const foot = ground[i] - BURY;
        const f = facing[i];
        if (i === 0 || i === n - 1) {
          // 乗り場・降り場: 折り返しの滑車と、その上の機械の覆い
          const inward = i === 0 ? 1 : -1;
          const length = k === KINDS.gondola ? 14 : 8;
          const mid = [e + f[0] * inward * (length / 2 - half), nn + f[1] * inward * (length / 2 - half)];
          pushBox(solid, [mid[0], cable + 1.1, -mid[1]], f, length, k.gauge + 1.4, 1.4, housing, top);
          for (const l of [-0.3, 0.3]) {
            const c = [mid[0] + f[0] * l * length, mid[1] + f[1] * l * length];
            pushPole(solid, [c[0], foot, -c[1]], [c[0], cable + 0.5, -c[1]], 0.45, 0.45, steel);
          }
          // 滑車を回るワイヤー (外側へ半周)
          let prev = beside(i, 1, cable);
          for (let j = 1; j <= 8; j++) {
            const t = (j / 8) * Math.PI;
            const s = Math.cos(t);
            const o = -inward * Math.sin(t) * half;
            const p = beside(i, s, cable);
            const next = [p[0] + f[0] * o, cable, p[2] - f[1] * o];
            pushLine(wires, prev, next, 0.05);
            prev = next;
          }
          continue;
        }
        const armY = cable + 0.55;
        if (k === KINDS.cable_car) {
          // 鉄塔: 4本の脚
          for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
            const leg = (r) => [e + f[0] * a * r + f[1] * b * r, nn + f[1] * a * r - f[0] * b * r];
            const [p, q] = [leg(4.5), leg(1.2)];
            pushPole(solid, [p[0], foot, -p[1]], [q[0], armY, -q[1]], 0.35, 0.25, steel, 4);
          }
        } else {
          pushPole(solid, [e, foot, -nn], [e, armY, -nn], k.radius, k.radius * 0.7, steel);
        }
        pushLine(poles, [e, ground[i], -nn], [e, armY, -nn], k.radius);
        pushBox(solid, [e, armY + 0.2, -nn], f, 0.5, k.gauge + 0.8, 0.45, steel, top); // 腕
        pushLine(poles, beside(i, -1.1, armY + 0.2), beside(i, 1.1, armY + 0.2), 0.2);
        for (const side of [-1, 1]) {
          const c = beside(i, side, cable + 0.12);
          pushBox(solid, c, f, k === KINDS.gondola ? 4.5 : 2.8, 0.35, 0.4, dark); // ワイヤーを支える滑車の列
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
          const a = beside(i, side, 0);
          const b = beside(i + 1, side, 0);
          const at = (t) => [a[0] * (1 - t) + b[0] * t, yAt(t), a[2] * (1 - t) + b[2] * t];
          for (let j = 0; j < SPAN_SEGMENTS; j++) pushLine(wires, at(j / SPAN_SEGMENTS), at((j + 1) / SPAN_SEGMENTS), 0.05);
          for (let j = i === 0 ? 0 : 1; j <= SPAN_SEGMENTS; j++) rails[side].push(at(j / SPAN_SEGMENTS));
        }
      }
      profiles.push({
        key: keyOf([lift.first.lon, lift.first.lat], [lift.last.lon, lift.last.lat]),
        line,
        half,
        project,
        height,
        max: k.max,
        name: lift.name,
        tags: lift.tags,
        kind: Object.keys(KINDS).find((name) => KINDS[name] === k),
        ...loopOf(rails, ground[n - 1] >= ground[0]),
      });
    }

    const group = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(solid.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(solid.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(solid.col, 3));
    const lines = [linesToMesh(THREE, poles, '#5d666e'), linesToMesh(THREE, wires, '#14171b')];
    group.add(new THREE.Mesh(geo, night3d.withLamps(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))), ...lines);
    return { group, lines, profiles };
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
    return { alt, half: prof.half };
  }

  return { prepare, build, cableAt, keyOf, pushBox, pushPole, pushQuad };
})();
