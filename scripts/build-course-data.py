"""コースの実際の幅 data/<id>-courses.js を作る (木はすぐには変わらないので、必要なときに手で動かす)。

    pip install numpy pillow scipy
    python3 scripts/build-course-data.py hakuba niseko appi

OSM のコースは幅の無い線なので、線から左右へ進んで、林か建物に当たるまでの長さを測る。
  林   … data/<id>-trees.js (約 7m のマス)。1〜2 マスだけの木は、誤りのことが多いので数えない
  となりのコース … 当たるより先に、となりのコースのほうが近くなったら、そこまで
  森林限界の上など、どこまで行っても当たらない側は OPEN m とする
STEP m ごとの [左, 右] の幅 (m) を 1 文字ずつ (文字コード - 35) で並べる。向きは線の始まりから終わりを見た左右。
"""

import base64
import io
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import cKDTree

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
STEP = 20
REACH = 90  # ここまで探す (m)
OPEN = 35
NARROW = 5  # 林道など、木のデータでは林に埋まっている所 (m)
CENTER = 14  # 線が少しずれて林に掛かっているときに、コースを探す範囲 (m)


def load(name):
    with open(os.path.join(ROOT, f'data/{name}.js'), encoding='utf-8') as f:
        text = f.read()
    return json.loads(text[text.index('] = ') + 4 : text.rindex(';')])


def build(resort):
    trees = load(f'{resort}-trees')
    size = 2**22
    cell = np.asarray(Image.open(io.BytesIO(base64.b64decode(trees['png']))).convert('L')) // 17
    h, w = cell.shape

    def grid(p):
        s = math.sin(math.radians(p['lat']))
        return (p['lon'] + 180) / 360 * size - trees['x'], (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * size - trees['y']

    wood = cell > 0
    label, count = ndimage.label(wood, np.ones((3, 3)))
    wood &= (ndimage.sum_labels(wood, label, np.arange(count + 1)) > 2)[label]
    homes = Image.new('L', (w, h))
    draw = ImageDraw.Draw(homes)
    if os.path.exists(os.path.join(ROOT, f'data/{resort}-buildings.js')):
        for el in load(f'{resort}-buildings')['elements']:
            if el.get('tags', {}).get('building') and len(el.get('geometry') or []) > 3:
                draw.polygon([grid(p) for p in el['geometry']], fill=1)
    wall = np.maximum(wood, np.asarray(homes)).astype(np.float32)

    lines = {}
    for el in load(resort)['elements']:
        tags, g = el.get('tags', {}), el.get('geometry') or []
        if el['type'] != 'way' or 'piste:type' not in tags or len(g) < 2:
            continue
        if tags.get('area') == 'yes' or (len(g) > 3 and g[0] == g[-1] and tags.get('area') != 'no'):
            continue
        lines[el['id']] = np.array([grid(p) for p in g])
    lat = math.atan(math.sinh(math.pi * (1 - 2 * (trees['y'] + h / 2) / size)))
    px = 40075016.7 * math.cos(lat) / size  # 1 マスの大きさ (m)

    def along(line, step):
        cum = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
        n = max(1, round(cum[-1] * px / step))
        at = np.linspace(0, cum[-1], n + 1)
        return np.stack([np.interp(at, cum, line[:, k]) for k in (0, 1)], 1)

    dense = {i: along(line, 6) for i, line in lines.items()}
    owner = np.concatenate([np.full(len(p), i) for i, p in dense.items()])
    tree = cKDTree(np.concatenate(list(dense.values())))

    offsets = np.arange(0, REACH + 1, 2.0)
    out, widths = {}, []
    for i, line in lines.items():
        pts = along(line, STEP)
        flow = np.gradient(ndimage.gaussian_filter1d(pts, 1, axis=0, mode='nearest'), axis=0) if len(pts) > 2 else np.repeat(pts[-1:] - pts[:1], len(pts), 0)
        flow /= np.maximum(np.hypot(*flow.T), 1e-6)[:, None]
        right = np.stack([-flow[:, 1], flow[:, 0]], 1)

        def sample(shift):  # shift: 右へのずれ (m) [点, 探す所]
            q = pts[:, None] + right[:, None] * (shift / px)[..., None]
            return q, ndimage.map_coordinates(wall, [q[..., 1] - 0.5, q[..., 0] - 0.5], order=1, mode='nearest') > 0.5

        # 線が林に掛かっていれば、近くの開けた所を中心にする
        near = np.array(sorted(np.arange(-CENTER, CENTER + 1, 2.0), key=abs))
        _, hit = sample(np.repeat(near[None], len(pts), 0))
        start = near[np.argmin(hit, 1)]
        lost = hit.all(1)
        sides = []
        for s in (-1, 1):
            q, hit = sample(start[:, None] + s * offsets[None])
            dist, idx = tree.query(q.reshape(-1, 2), k=24)
            dist = np.where(owner[idx] == i, np.inf, dist).min(1).reshape(hit.shape) * px
            hit |= dist < 0.7 * offsets[None]
            hit[:, 0] = False
            far = np.where(hit.any(1), offsets[np.argmax(hit, 1)] - 1, OPEN)
            side = np.where(lost, NARROW, np.maximum(NARROW, far + s * start))
            side = ndimage.median_filter(side, 5, mode='nearest')
            # 急に広がったり狭まったりしないようにする
            for k in list(range(1, len(side))) + list(range(len(side) - 2, -1, -1)):
                prev = side[k - 1] if k and side[k - 1] < side[k] else None
                side[k] = side[k] if prev is None else min(side[k], prev + 0.6 * STEP)
            for k in range(len(side) - 2, -1, -1):
                side[k] = min(side[k], side[k + 1] + 0.6 * STEP)
            sides.append(ndimage.gaussian_filter1d(side, 0.7, mode='nearest'))
        both = np.rint(np.stack(sides, 1)).astype(int).clip(0, 90)
        widths.append(both.sum(1))
        out[i] = ''.join(chr(v + 35) for v in both.ravel())
    text = f'window.SKI_COURSES = window.SKI_COURSES || {{}};\nwindow.SKI_COURSES[{json.dumps(resort)}] = {json.dumps(out, separators=(",", ":"))};\n'
    with open(os.path.join(ROOT, f'data/{resort}-courses.js'), 'w', encoding='utf-8') as f:
        f.write(text)
    q = np.percentile(np.concatenate(widths), [10, 50, 90, 99]).round()
    print(f'{resort}: {len(out)} 本, 幅 (m) 狭い1割 {q[0]:.0f} / 中央 {q[1]:.0f} / 広い1割 {q[2]:.0f} / 最大級 {q[3]:.0f}, {len(text) / 1024:.0f} KB')


for name in sys.argv[1:]:
    build(name)
