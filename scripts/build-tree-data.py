"""木の立体表示に使うデータ data/<id>-trees.js を作る (木はすぐには変わらないので、必要なときに手で動かす)。

    pip install rasterio numpy pillow
    python3 scripts/build-tree-data.py hakuba niseko appi

コースとリフトから REACH m 以内を約 7m のマス目に分け、マスごとに「木の高さ」と「冬も葉のある木か」を記録する。
  高さ     … Meta / World Resources Institute "Global Canopy Height Maps" v1 (CC BY 4.0)
  針葉樹か … Sentinel-2 の 4 月の画像の植生指数。広葉樹が葉を出す前なので、緑なら針葉樹 (Copernicus Sentinel data)
マスの値は 0 = 木なし、1〜7 = 広葉樹、9〜15 = 針葉樹 (下の 3 ビットが LEVELS の番号)。
"""

import base64
import io
import json
import math
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor

os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('GDAL_HTTP_MULTIPLEX', 'YES')

import numpy as np
import rasterio
from PIL import Image, ImageDraw
from rasterio.enums import Resampling
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.windows import from_bounds

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CANOPY = '/vsicurl/https://dataforgood-fb-data.s3.amazonaws.com/forests/v1/alsgedi_global_v6_float/chm/{}.tif'
SENTINEL = '/vsicurl/https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/{}/{}.tif'
# 雲がほとんど無く、広葉樹がまだ葉を出していない日
SCENES = {
    'hakuba': '53/S/QA/2024/4/S2A_53SQA_20240414_0_L2A',
    'niseko': '54/T/VN/2019/4/S2B_54TVN_20190413_1_L2A',
    'appi': '54/T/VK/2019/4/S2A_54TVK_20190418_1_L2A',
    'rusutsu': '54/T/VN/2019/4/S2B_54TVN_20190413_1_L2A',
    'hachimantai': '54/T/VK/2019/4/S2A_54TVK_20190418_1_L2A',
    'iwatekogen': '54/T/VK/2019/4/S2A_54TVK_20190418_1_L2A',
    'geto': '54/S/VJ/2019/4/S2A_54SVJ_20190418_1_L2A',
    'tazawako': '54/T/VK/2019/4/S2A_54TVK_20190418_1_L2A',
    'zao': '54/S/VH/2019/4/S2B_54SVH_20190423_1_L2A',
    'nekoma': '54/S/VG/2022/4/S2A_54SVG_20220412_0_L2A',
    'nozawa': '54/S/TF/2024/4/S2A_54STF_20240414_0_L2A',
}
LEVELS = [0, 4, 6, 8.5, 11, 14, 17, 21]  # 木の高さ (m)
MIN_HEIGHT = 3  # これより低いものは雪に埋まるやぶとみなす (m)
EVERGREEN_NDVI = 0.45
REACH = 900  # (m)

R = 6378137.0
HALF = math.pi * R
SIZE = 2 * HALF / 2**22  # 1 マス = ウェブメルカトルの z14 タイルの 1/256 (日本では約 7〜7.7m)


def mercator(lng, lat):
    return math.radians(lng) * R, R * math.asinh(math.tan(math.radians(lat)))


def quadkey(x, y, z):
    return ''.join(str((x >> i & 1) | (y >> i & 1) << 1) for i in range(z - 1, -1, -1))


def bbox_of(resort):
    text = open(os.path.join(ROOT, 'src/resorts.js'), encoding='utf-8').read()
    m = re.search(rf"id: '{resort}'.*?bbox: \[([^\]]+)\]", text, re.S)
    return [float(v) for v in m.group(1).split(',')]


def lines_of(resort):
    text = open(os.path.join(ROOT, f'data/{resort}.js'), encoding='utf-8').read()
    body = json.loads(text[text.index('] = ') + 4 : text.rindex(';')])
    for el in body['elements']:
        if el.get('geometry') and ('piste:type' in el['tags'] or 'aerialway' in el['tags']):
            yield [mercator(p['lon'], p['lat']) for p in el['geometry']]


def canopy(c0, r0, w, h):
    """マスを縦横 2 つに割って平均の高さを求め、高いほう 2 つの平均をマスの高さにする"""
    out = np.zeros((h * 2, w * 2), np.float32)
    span = 2 * HALF / 2**9
    cells = round(span / SIZE)

    def read(tile):
        tx, ty = tile
        a0, a1 = max(c0, tx * cells), min(c0 + w, (tx + 1) * cells)
        b0, b1 = max(r0, ty * cells), min(r0 + h, (ty + 1) * cells)
        with rasterio.open(CANOPY.format(quadkey(tx, ty, 9))) as src:
            window = from_bounds(a0 * SIZE - HALF, HALF - b1 * SIZE, a1 * SIZE - HALF, HALF - b0 * SIZE, src.transform)
            part = src.read(1, window=window, out_shape=((b1 - b0) * 2, (a1 - a0) * 2), resampling=Resampling.average)
        return a0 - c0, a1 - c0, b0 - r0, b1 - r0, part

    tiles = [(x, y) for y in range(r0 // cells, (r0 + h - 1) // cells + 1) for x in range(c0 // cells, (c0 + w - 1) // cells + 1)]
    with ThreadPoolExecutor(4) as pool:
        for a0, a1, b0, b1, part in pool.map(read, tiles):
            out[b0 * 2 : b1 * 2, a0 * 2 : a1 * 2] = part
    four = np.sort(np.stack([out[i::2, j::2] for i in (0, 1) for j in (0, 1)]), axis=0)
    return (four[2] + four[3]) / 2


def ndvi(resort, c0, r0, w, h):
    transform = from_origin(c0 * SIZE - HALF, HALF - r0 * SIZE, SIZE, SIZE)

    def band(name):
        with rasterio.open(SENTINEL.format(SCENES[resort], name)) as src:
            with WarpedVRT(src, crs='EPSG:3857', transform=transform, width=w, height=h, resampling=Resampling.bilinear) as vrt:
                return vrt.read(1).astype(np.float32)

    with ThreadPoolExecutor(2) as pool:
        red, nir = pool.map(band, ['B04', 'B08'])
    return (nir - red) / np.maximum(nir + red, 1)


def build(resort):
    south, west, north, east = bbox_of(resort)
    (x0, y0), (x1, y1) = mercator(west, south), mercator(east, north)
    c0, c1 = math.floor((x0 + HALF) / SIZE), math.ceil((x1 + HALF) / SIZE)
    r0, r1 = math.floor((HALF - y1) / SIZE), math.ceil((HALF - y0) / SIZE)
    w, h = c1 - c0, r1 - r0

    height = canopy(c0, r0, w, h)
    evergreen = ndvi(resort, c0, r0, w, h) >= EVERGREEN_NDVI

    # コースとリフトから遠い所は使わないので空にする
    near = Image.new('L', (w, h))
    draw = ImageDraw.Draw(near)
    reach = REACH / (SIZE * math.cos(math.radians((south + north) / 2)))
    for line in lines_of(resort):
        pts = [((x + HALF) / SIZE - c0, (HALF - y) / SIZE - r0) for x, y in line]
        draw.line(pts, fill=1, width=round(reach * 2))
        for x, y in pts:
            draw.ellipse([x - reach, y - reach, x + reach, y + reach], fill=1)

    level = np.abs(height[..., None] - np.array(LEVELS[1:])).argmin(-1) + 1
    cell = np.where((height >= MIN_HEIGHT) & (np.asarray(near) > 0), level + evergreen * 8, 0).astype(np.uint8)
    image = io.BytesIO()
    Image.fromarray(cell * 17).save(image, 'PNG', optimize=True, bits=4)
    body = {
        'source': 'Meta / World Resources Institute Global Canopy Height Maps (CC BY 4.0), Copernicus Sentinel data',
        'x': c0, 'y': r0, 'width': w, 'height': h, 'levels': LEVELS,
        'png': base64.b64encode(image.getvalue()).decode(),
    }
    text = f'window.SKI_TREES = window.SKI_TREES || {{}};\nwindow.SKI_TREES[{json.dumps(resort)}] = {json.dumps(body, ensure_ascii=False)};\n'
    with open(os.path.join(ROOT, f'data/{resort}-trees.js'), 'w', encoding='utf-8') as f:
        f.write(text)
    trees = cell > 0
    print(f'{resort}: {w}x{h} マス, 木 {trees.sum()} マス (針葉樹 {(cell > 8).sum() / trees.sum():.0%}), {len(text) / 1024:.0f} KB')


for name in sys.argv[1:]:
    build(name)
