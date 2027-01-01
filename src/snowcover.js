// ---------------------------------------------------------------------------
// 雪の白さ (冬だけ)
//
// 航空写真は雪の無い時期のものなので、白っぽくしても、草地や畑は灰色に見える。木の無い所は一面の雪になるはずなので、
//   コース … 実際の幅いっぱいに、圧雪の白
//   木の無い所 … 立体の木と同じデータ (trees3d.js) で調べて、うすい白
//   森 … resorts.js で forest: true のエリアだけ。雪の上に、葉の落ちた木と雪をかぶった針葉樹が並ぶ色
// を、地図のタイルとして写真の上に重ねる。
//
//   snowcover.setCourses(features) … コース (GeoJSON)
//   snowcover.setWoods(woods, forest) … trees3d.prepare の結果と、森も塗るか。無ければコースだけを塗る
//   snowcover.setColors(piste, open) … 色 '#rrggbb'。朝夕や夜に変わる
//   snowcover.url                  … タイルの URL。上のどれかが変わると変わる
//   snowcover.tile(url)            … その URL の絵 (ImageBitmap)
//
// 絵は Worker で描く。画面と同じ所で描くと、動きが引っかかり、ほかのタイルの読み込みも待たせるため。
// ---------------------------------------------------------------------------

// 描く部分。Worker にはこの関数の文字のまま渡すので、外の変数は使わない。fillPiste は pistes.fill
function snowPainter(fillPiste) {
  const N = 256;
  const WOODS_ZOOM = 14; // 木のデータの 1 マスが 1 画素になるズーム
  const OPEN = 0.66; // 木の無い所の白の濃さ
  const PISTE = 0.95;
  // 森の色。公式の空撮から測った、幹や枝の色と、見下ろしたときに木が雪を隠す割合 (タイルのズームごと)。
  // 近くでは立体の木がその上に立つので、地面は雪の色に近づける
  const TRUNKS = { bare: [86, 84, 98], evergreen: [44, 60, 62] };
  const COVER = { 12: 0.82, 13: 0.8, 14: 0.62, 15: 0.2 };
  const FOREST = 0.94; // 森の塗りの濃さ
  const FIELD = 0.9; // 森も塗るエリアでの、木の無い所の濃さ
  const THIN = 1.3; // 遠くから見ても分かるよう、コースはこれより細くしない (中心線から端まで。画素)
  const FADE = 48; // データの端では、これだけかけて薄くする (マス)
  const EARTH = 2 * Math.PI * 6371008.8; // 地球の一周 (m)

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

  const hash = (x, y) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };

  // 木の無い所の白と、森の色
  function paintWoods(data, { woods, forest, colors }, z, x, y) {
    const { x: x0, y: y0, width, height, cells, outer } = woods;
    const step = 2 ** (WOODS_ZOOM - z); // 1 画素が何マスか
    const snow = rgb(colors[1]);
    const tone = snow.map((v, i) => v / [244, 247, 250][i]); // 朝夕や夜の暗さ
    const reach = Math.max(1, step) * 0.75; // 縁をなめらかにする
    const taps = [-0.5, 0.5].map((v) => v * 2 * reach);
    const cover = COVER[Math.min(15, Math.max(12, z))];
    // 木が混んで高いほど雪は見えない。画素ごとのむらが、枝と雪の細かい模様に見える
    const grainAt = (i, j) => hash(x * N + i, y * N + j) - 0.5 + 0.6 * (hash((x * N + i) >> 2, (y * N + j) >> 2) - 0.5);
    const put = (n, hidden, evergreen, alpha) => {
      for (let k = 0; k < 3; k++) {
        const trunk = TRUNKS.bare[k] + (TRUNKS.evergreen[k] - TRUNKS.bare[k]) * evergreen;
        data[n + k] = snow[k] + (trunk * tone[k] - snow[k]) * hidden;
      }
      data[n + 3] = 255 * alpha;
    };
    // 木のデータの外: もっと粗い、森の割合だけのデータで塗る
    const paintFar = (i, j) => {
      const [fx, fy] = [((x * N + i + 0.5) * step) / outer.factor - outer.x - 0.5, ((y * N + j + 0.5) * step) / outer.factor - outer.y - 0.5];
      const [gx, gy] = [Math.floor(fx), Math.floor(fy)];
      const edge = Math.min(fx, fy, outer.size - 1 - fx, outer.size - 1 - fy);
      if (edge <= 0) return;
      let share = 0;
      let evergreen = 0;
      for (const v of [0, 1]) {
        for (const u of [0, 1]) {
          const cell = outer.cells[(gy + v) * outer.size + gx + u];
          const weight = (u ? fx - gx : 1 - fx + gx) * (v ? fy - gy : 1 - fy + gy);
          share += ((cell & 7) / 7) * weight;
          if (cell & 8) evergreen += weight;
        }
      }
      const hidden = Math.min(0.95, Math.max(0, share * (COVER[12] + grainAt(i, j) * 0.5)));
      put((j * N + i) * 4, hidden, evergreen, FIELD * Math.min(1, edge / 30));
    };
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const cx = (x * N + i + 0.5) * step - x0;
        const cy = (y * N + j + 0.5) * step - y0;
        const edge = Math.min(cx, cy, width - cx, height - cy);
        if (forest && outer && (edge <= 0 || cells[Math.floor(cy) * width + Math.floor(cx)] === 8)) {
          paintFar(i, j);
          continue;
        }
        if (edge <= 0) continue;
        let open = 0;
        let tall = 0; // 木の高さの番号の合計
        let evergreen = 0;
        for (const v of taps) {
          for (const u of taps) {
            const [gx, gy] = [Math.floor(cx + u), Math.floor(cy + v)];
            const cell = gx < 0 || gy < 0 || gx >= width || gy >= height ? 0 : cells[gy * width + gx];
            if (!(cell & 7)) open++;
            else {
              tall += cell & 7;
              if (cell & 8) evergreen++;
            }
          }
        }
        const n = (j * N + i) * 4;
        const fade = Math.min(1, edge / FADE);
        if (!forest) {
          if (!open) continue;
          for (let k = 0; k < 3; k++) data[n + k] = snow[k];
          data[n + 3] = 255 * OPEN * (open / 4) * fade;
          continue;
        }
        const trees = 4 - open;
        const hidden = trees ? Math.min(0.95, Math.max(0, (trees / 4) * (cover + (tall / trees - 3.5) * 0.05 + grainAt(i, j) * 0.55 + (evergreen / trees) * 0.15))) : 0;
        put(n, hidden, trees ? evergreen / trees : 0, FIELD + (FOREST - FIELD) * (trees / 4));
      }
    }
  }

  // state: { shapes, woods, forest, colors } → タイル z/x/y の絵
  return (state, z, x, y) => {
    const { shapes, woods, colors } = state;
    const canvas = new OffscreenCanvas(N, N);
    const ctx = canvas.getContext('2d');
    if (woods) {
      const image = ctx.createImageData(N, N);
      paintWoods(image.data, state, z, x, y);
      ctx.putImageData(image, 0, 0);
    }
    const size = 2 ** z;
    const box = [x / size, y / size, (x + 1) / size, (y + 1) / size];
    const here = shapes.filter(({ box: b }) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]);
    if (here.length) {
      // 重なったコースが濃くならないよう、別の絵に塗ってから重ねる
      const sheet = new OffscreenCanvas(N, N);
      const pen = sheet.getContext('2d');
      pen.fillStyle = pen.strokeStyle = colors[0];
      pen.lineWidth = 1;
      pen.lineJoin = 'round';
      const toXY = (p) => [(p[0] * size - x) * N, (p[1] * size - y) * N];
      const meter = (Math.cosh(Math.PI * (1 - box[1] - box[3])) / EARTH) * size * N; // 1 m の長さ
      for (const { ring, sides } of here) {
        if (sides) fillPiste(pen, sides, toXY, { per: meter, min: THIN });
        else {
          pen.beginPath();
          ring.forEach((p, i) => pen[i ? 'lineTo' : 'moveTo'](...toXY(p)));
          pen.fill();
        }
      }
      ctx.globalAlpha = PISTE;
      ctx.drawImage(sheet, 0, 0);
    }
    return canvas.transferToImageBitmap();
  };
}

const snowcover = (() => {
  const MAX_ZOOM = 15;
  // shapes: [{ sides, ring, box: [x0, y0, x1, y1] (世界の幅を 1 とする) }]
  const state = { shapes: [], woods: null, forest: false, colors: ['#ffffff', '#f4f7fa'] };
  let version = 0;

  const unit = (p) => {
    const m = maplibregl.MercatorCoordinate.fromLngLat(p);
    return [m.x, m.y];
  };

  function setCourses(features) {
    const shapes = features
      // 圧雪しない「面」は、林の中を滑るツリーランの区域。木の間は、下の森の塗りに任せる
      .filter(({ properties: p }) => (p.kind === 'run-area' && p.grooming !== 'backcountry') || p.kind === 'run-bed' || (p.kind === 'run' && !p.winding))
      .map(({ geometry: g }) => {
        const ring = g.type === 'Polygon' ? g.coordinates[0].map(unit) : null;
        const sides = ring ? null : pistes.sidesOf(g.coordinates).map((s) => ({ ...s, at: unit(s.at) }));
        const pts = ring || sides.map((s) => s.at);
        const reach = ring ? 0 : 100 * maplibregl.MercatorCoordinate.fromLngLat(g.coordinates[0]).meterInMercatorCoordinateUnits();
        const range = (k, sign) => sign * Math.max(...pts.map((p) => sign * p[k])) + sign * reach;
        return { ring, sides, box: [range(0, -1), range(1, -1), range(0, 1), range(1, 1)] };
      });
    change({ shapes });
  }

  const jobs = new Map(); // Worker に頼んだ絵: 番号 → { resolve, reject, at }
  let jobId = 0;
  let worker = null;
  let draw = null; // Worker が使えないときに、ここで描く関数

  // Worker の中で動く部分
  function serve(paint) {
    const state = {};
    onmessage = ({ data: { id, set, at } }) => {
      if (set) Object.assign(state, set);
      else {
        const image = paint(state, ...at);
        postMessage({ id, image }, [image]);
      }
    };
  }

  function startWorker() {
    try {
      const source = `(${serve})((${snowPainter})(${pistes.fill}));`;
      worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
      worker.onmessage = ({ data: { id, image } }) => {
        jobs.get(id)?.resolve(image);
        jobs.delete(id);
      };
      worker.onerror = stopWorker;
      worker.postMessage({ set: state });
    } catch {
      stopWorker();
    }
  }

  function stopWorker() {
    worker?.terminate();
    worker = null;
    draw = snowPainter(pistes.fill);
    for (const { resolve, reject, at } of jobs.values()) {
      try {
        resolve(draw(state, ...at));
      } catch (error) {
        reject(error);
      }
    }
    jobs.clear();
  }

  function change(set) {
    version++;
    Object.assign(state, set);
    worker?.postMessage({ set });
  }

  async function tile(url) {
    const at = url.split('/').slice(-3).map(Number);
    if (!worker && !draw) startWorker();
    if (!worker) return draw(state, ...at);
    return new Promise((resolve, reject) => {
      jobs.set(++jobId, { resolve, reject, at });
      worker.postMessage({ id: jobId, at });
    });
  }

  let given = null; // setWoods に渡された木のデータ

  return {
    MAX_ZOOM,
    setCourses,
    setWoods(next, forest = false) {
      if (given === next && state.forest === forest) return;
      given = next;
      // Worker には、描くのに要るものだけを送る
      const woods = next && { x: next.x, y: next.y, width: next.width, height: next.height, cells: next.cells, outer: next.outer };
      change({ woods, forest });
    },
    setColors(...colors) {
      if (colors.join() !== state.colors.join()) change({ colors });
    },
    get url() {
      return `snowcover://${version}/{z}/{x}/{y}`;
    },
    tile,
  };
})();
