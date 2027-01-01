"""ジャンプ台のまわりの細かい地面 data/jump-ground.js を作る (地形は変わらないので、必要なときに手で動かす)。

    pip install numpy pillow
    python3 scripts/build-jump-ground.py

地図の地形の網は近くでも約 15m なので、切り立った斜面や擁壁が出ない。国土地理院の 1m ごとのレーザー測量 (dem1a_png) を、
台の座標 (src/jumphill3d.js の at と heading。s: 滑る向き, t: 右) の格子に写す。標高は BASE を引いて 10 倍した整数。
"""

import io
import json
import math
import os
import urllib.request

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
ZOOM = 17
BASE = 900
HILLS = {'zao': {'at': [140.401934, 38.1752136], 'heading': 245.14}}
S = list(range(28, 304, 5))
T = [-26, -22, -18, -15, -12.5, -10, -7, -4, 0, 4, 7, 10, 13, 16, 19, 22, 26]
tiles = {}


def tile(x, y):
    if (x, y) not in tiles:
        url = f'https://cyberjapandata.gsi.go.jp/xyz/dem1a_png/{ZOOM}/{x}/{y}.png'
        request = urllib.request.Request(url, headers={'user-agent': 'map-data-build/1.0'})
        v = np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(request, timeout=30).read())).convert('RGB')).astype(np.int64)
        v = v[..., 0] * 65536 + v[..., 1] * 256 + v[..., 2]
        tiles[x, y] = np.where(v == 8388608, np.nan, np.where(v > 8388608, v - 16777216, v) * 0.01)
    return tiles[x, y]


def height(lon, lat):
    s = math.sin(math.radians(lat))
    size = 2**ZOOM * 256
    x = int((lon + 180) / 360 * size)
    y = int((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * size)
    return tile(x >> 8, y >> 8)[y & 255, x & 255]


def build(at, heading):
    e, n = math.sin(math.radians(heading)), math.cos(math.radians(heading))
    kx, ky = 111320 * math.cos(math.radians(at[1])), 110990
    rows = []
    for s in S:
        row = []
        for t in T:
            # 草や柵の跡に引かれないよう、まわり 3m 四方の中央の値
            near = [height(at[0] + (e * a + n * b) / kx, at[1] + (n * a - e * b) / ky) for a in (s - 1, s, s + 1) for b in (t - 1, t, t + 1)]
            row.append(round((float(np.nanmedian(near)) - BASE) * 10))
        rows.append(row)
    return {'base': BASE, 's': S, 't': T, 'rows': rows}


text = '// scripts/build-jump-ground.py が作る。ジャンプ台のまわりの地面 (国土地理院 1m メッシュのレーザー測量)。標高 = base + rows / 10\nwindow.SKI_JUMP_GROUND = {\n'
for name, hill in HILLS.items():
    data = build(**hill)
    rows = ',\n      '.join(json.dumps(r, separators=(',', ':')) for r in data.pop('rows'))
    text += f'  {name}: {{\n    base: {data["base"]},\n    s: {json.dumps(data["s"])},\n    t: {json.dumps(data["t"])},\n    rows: [\n      {rows},\n    ],\n  }},\n'
with open(os.path.join(ROOT, 'data/jump-ground.js'), 'w', encoding='utf-8') as f:
    f.write(text + '};\n')
