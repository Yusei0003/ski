// ---------------------------------------------------------------------------
// リフトのいすとゴンドラを動かす
//
// lifts3d.js が作ったワイヤーに沿って、上り → 山頂の折り返し → 下り → 麓の折り返し、と回り続ける。
//   大きさ … OpenStreetMap の定員 (aerialway:occupancy)。フード付き (aerialway:bubble) はフードも付ける
//   速さ   … 所要時間 (aerialway:duration) があればそこから、無ければ種類ごとの標準
//   間隔   … データに無いので、種類ごとの標準。景色が見やすいように、数は実際の半分ほどにしている (THIN)
// 「乗ってみる」の間は、乗っているリフトのいすを、カメラと同じ速さで動かす。
// 近くのリフトだけを、同じ形をまとめて描く (InstancedMesh)。描画は buildings.js が受け持つ。
// ---------------------------------------------------------------------------

const carriers3d = (() => {
  const REACH = 1200; // いすを描く範囲 (m)
  const THIN = 2; // いすの間隔を標準の何倍にするか
  const LIMIT = 1200; // 1 つの形で一度に描く数の上限
  const PAINTS = ['#d5dbe0', '#c8372d', '#2f6db5', '#e8e4da', '#3a4650', '#e0a526']; // ゴンドラの色 (リフトごと)

  // ------------------------------------------------------------------ 形
  // 進む向きを +x、右を +z、ワイヤーを y = 0 とする

  function shapeOf(THREE, type) {
    const buf = { pos: [], nor: [], col: [] };
    const color = (hex) => new THREE.Color(hex);
    const steel = color('#6d767e');
    const dark = color('#2f353b');
    const box = (x, y, z, length, width, height, c, top) => lifts3d.pushBox(buf, [x, y, z], [1, 0], length, width, height, c, top);
    const pole = (p, q, r, c = steel) => lifts3d.pushPole(buf, p, q, r, r, c, 5);
    box(0, -0.05, 0, 0.45, 0.16, 0.22, dark); // ワイヤーをつかむ金具

    if (type.kind === 'chair') {
      const w = 0.52 * type.seats + 0.12;
      const seat = color(type.hood ? '#33404c' : '#2f4a66');
      pole([0, -2.25, 0], [0, -0.1, 0], 0.045);
      box(-0.05, -2.25, 0, 0.09, w, 0.09, steel); // 横の棒
      for (const s of [-1, 1]) {
        const z = (s * w) / 2;
        pole([-0.38, -3.0, z], [-0.05, -2.25, z], 0.03);
        pole([-0.3, -3.36, z], [-0.38, -3.0, z], 0.03);
        box(0.02, -3.0, z, 0.62, 0.05, 0.05, steel); // ひじ掛け
      }
      box(0, -3.36, 0, 0.52, w, 0.09, seat);
      box(-0.33, -2.98, 0, 0.08, w, 0.56, seat);
      box(0.36, -2.93, 0, 0.05, w, 0.05, dark); // 安全バー
      if (type.hood) {
        // 上げた状態のフード
        const hood = color('#6f93ad');
        const arc = [[-0.62, -2.75], [-0.6, -2.3], [-0.32, -1.98], [0.1, -1.88]];
        for (let i = 1; i < arc.length; i++) {
          const [a, b] = [arc[i - 1], arc[i]];
          lifts3d.pushQuad(buf, [...a, -w / 2], [...b, -w / 2], [...b, w / 2], [...a, w / 2], hood, [0, -3, 0]);
        }
      }
    } else if (type.kind === 't_bar') {
      pole([-0.5, -2.6, 0], [0, -0.1, 0], 0.03);
      box(-0.5, -2.6, 0, 0.07, 1.3, 0.07, dark);
    } else {
      // ゴンドラ・ロープウェイ: 下の胴, 窓, 屋根
      const big = type.kind === 'cable_car';
      const [l, w, h] = big ? [5.4, 2.8, 2.5] : [1.25 + 0.1 * type.seats, 1.95, 2.1];
      const drop = big ? 4.2 : 1.55; // ワイヤーから屋根まで
      const white = color('#ffffff');
      const glass = color('#26323d');
      pole([0, -drop, 0], [0, -0.1, 0], big ? 0.14 : 0.07, dark);
      box(0, -drop - 0.09, 0, l * 0.92, w * 0.92, 0.18, white, type.winter ? color('#f6f9fc') : white);
      box(0, -drop - 0.18 - h * 0.26, 0, l * 0.97, w * 0.97, h * 0.52, glass);
      for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        box((x * l * 0.96) / 2, -drop - 0.18 - h * 0.26, (z * w * 0.96) / 2, 0.1, 0.1, h * 0.52, white); // 窓の柱
      }
      box(0, -drop - 0.18 - h * 0.72, 0, l, w, h * 0.4, white);
      box(0, -drop - 0.18 - h * 0.96, 0, l * 0.86, w * 0.86, h * 0.08, dark);
      if (!big) box(0, -drop - 0.3 - h * 0.6, w / 2 + 0.1, l * 0.5, 0.12, h * 0.3, dark); // スキーを入れる枠
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(buf.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(buf.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(buf.col, 3));
    return geo;
  }

  // ------------------------------------------------------------------ 動き

  function typeOf(profile, winter) {
    const { tags, kind } = profile;
    const seats = parseInt(tags['aerialway:occupancy'], 10);
    if (kind === 'cable_car') return { kind, winter };
    if (kind === 't_bar') return { kind };
    if (kind === 'gondola') return { kind, seats: Math.min(12, Math.max(4, seats || 8)), winter };
    return { kind: 'chair', seats: Math.min(8, Math.max(1, seats || 2)), hood: tags['aerialway:bubble'] === 'yes' };
  }

  // 速さ (m/秒) と間隔 (m)
  function paceOf(profile, type) {
    const minutes = parseFloat(profile.tags['aerialway:duration']);
    const measured = minutes > 0 ? profile.upLength / (minutes * 60) : null;
    const [speed, gap] = { cable_car: [7, null], gondola: [5, 62], t_bar: [2.5, 14] }[type.kind] || (type.seats >= 4 ? [4.5, 27] : [2.2, 13]);
    return { speed: measured ? Math.min(7, Math.max(1.5, measured)) : speed, gap };
  }

  // profiles: lifts3d.build の結果の profiles
  function create(THREE, profiles, winter) {
    const group = new THREE.Group();
    const material = night3d.withLamps(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    const meshes = new Map(); // 形の種類 → InstancedMesh
    const lifts = profiles.map((p, i) => {
      const type = typeOf(p, winter);
      const { speed, gap } = paceOf(p, type);
      const total = p.loop.at(-1).s;
      const count = gap ? Math.max(2, Math.round(total / (gap * THIN))) : 2; // ロープウェイは 2 台
      const xs = p.loop.map((q) => q.x);
      const zs = p.loop.map((q) => q.z);
      const paint = type.kind === 'gondola' || type.kind === 'cable_car' ? PAINTS[i % PAINTS.length] : '#ffffff';
      return {
        key: p.key,
        id: JSON.stringify(type),
        type,
        loop: p.loop,
        upLength: p.upLength,
        speed,
        total,
        count,
        gap: total / count,
        phase: ((i * 0.37) % 1) * (total / count),
        color: new THREE.Color(paint),
        box: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)],
      };
    });

    function meshFor(lift) {
      if (!meshes.has(lift.id)) {
        const mesh = new THREE.InstancedMesh(shapeOf(THREE, lift.type), material, LIMIT);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(LIMIT * 3), 3);
        mesh.frustumCulled = false;
        group.add(mesh);
        meshes.set(lift.id, mesh);
      }
      return meshes.get(lift.id);
    }

    // 上りのワイヤーの上で (x, z) に一番近い所の、乗り場からの距離
    function alongUp(lift, x, z) {
      let [best, along] = [Infinity, 0];
      for (let i = 1; i < lift.loop.length; i++) {
        const [a, b] = [lift.loop[i - 1], lift.loop[i]];
        if (a.s >= lift.upLength) break;
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const d = (x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2;
        if (d < best) [best, along] = [d, a.s + (b.s - a.s) * t];
      }
      return along;
    }

    // eye: カメラの位置 / dt: 前の描画からの秒数 / ride: 乗っているリフト { key, x, z, inside } か null
    function update(eye, dt, ride) {
      const counts = new Map();
      let drawn = 0;
      for (const lift of lifts) {
        const [x0, x1, z0, z1] = lift.box;
        const away = Math.hypot(Math.max(x0 - eye.x, 0, eye.x - x1), Math.max(z0 - eye.z, 0, eye.z - z1));
        const riding = ride?.key === lift.key;
        if (riding) lift.phase = alongUp(lift, ride.x, ride.z);
        else lift.phase += lift.speed * dt;
        lift.phase %= lift.total;
        if (away > REACH) continue;
        const mesh = meshFor(lift);
        const m = mesh.instanceMatrix.array;
        const c = mesh.instanceColor.array;
        let n = counts.get(mesh) || 0;
        const { loop, total } = lift;
        // 先頭のいすの番号 (距離が 0 に一番近いもの) から順に、線の上を一度だけたどる
        const first = Math.ceil(-lift.phase / lift.gap);
        let j = 1;
        for (let i = 0; i < lift.count && n < LIMIT; i++) {
          const s = lift.phase + (first + i) * lift.gap;
          if (s >= total) break;
          while (loop[j].s < s) j++;
          if (riding && ride.inside && first + i === 0) continue; // 自分のいすは視界をふさぐので出さない
          const [a, b] = [loop[j - 1], loop[j]];
          const t = (s - a.s) / (b.s - a.s || 1);
          const x = a.x + (b.x - a.x) * t;
          const y = a.y + (b.y - a.y) * t;
          const z = a.z + (b.z - a.z) * t;
          if ((x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2 > REACH * REACH) continue;
          const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
          const [fx, fz] = [(b.x - a.x) / len, (b.z - a.z) / len];
          m.set([fx, 0, fz, 0, 0, 1, 0, 0, -fz, 0, fx, 0, x, y, z, 1], n * 16);
          c.set([lift.color.r, lift.color.g, lift.color.b], n * 3);
          n++;
          drawn++;
        }
        counts.set(mesh, n);
      }
      for (const mesh of meshes.values()) {
        mesh.count = counts.get(mesh) || 0;
        mesh.visible = mesh.count > 0;
        if (!mesh.visible) continue;
        for (const [attr, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, mesh.count * size);
          attr.needsUpdate = true;
        }
      }
      return drawn;
    }

    function dispose() {
      for (const mesh of meshes.values()) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      material.dispose();
    }
    return { group, update, dispose, lifts };
  }

  return { create };
})();
