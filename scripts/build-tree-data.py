"""木の立体表示に使うデータ data/<id>-trees.js を作る (木はすぐには変わらないので、必要なときに手で動かす)。

    pip install rasterio numpy pillow
    python3 scripts/build-tree-data.py hakuba niseko appi

コースとリフトから REACH m 以内を約 7m のマス目に分け、マスごとに「木の高さ」と「冬も葉のある木か」を記録する。
  高さ     … Meta / World Resources Institute "Global Canopy Height Maps" v1 (CC BY 4.0)
  針葉樹か … Sentinel-2 の 4 月の画像の植生指数。広葉樹が葉を出す前なので、緑なら針葉樹 (Copernicus Sentinel data)
樹氷のできる山 (FIRS) は、高い所の木をすべて針葉樹 (アオモリトドマツ) にする。4 月でも木が雪をかぶっていて、画像では見分けられないため。
マスの値は 0 = 木なし、1〜7 = 広葉樹、9〜15 = 針葉樹 (下の 3 ビットが LEVELS の番号)。

FINE に書いたエリアは、さらに細かく作る。
  spots … まばらに立つ木の、マスの中での位置 (縦横 4 つに割った番号。0 は決めない)。1m の樹高データの頂点から求める。
          樹高データに無い若い並木は、国土地理院の航空写真の暗い点から拾う
  outer … マスの値が 8 の所 (コースから遠く、木を 1 本ずつは調べていない所) の外側まで、もっと広い範囲の、約 60m ごとの森の割合 (0〜7) と針葉樹か (8)。冬の遠くの森を塗るのに使う
"""

import base64
import io
import json
import math
import os
import re
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

os.environ.setdefault('GDAL_DISABLE_READDIR_ON_OPEN', 'EMPTY_DIR')
os.environ.setdefault('GDAL_HTTP_MULTIPLEX', 'YES')

import numpy as np
import rasterio
from PIL import Image, ImageDraw, ImageFilter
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
# アオモリトドマツの林になる標高 (m)。ここから下の値で混じり始め、上の値からは全部。山頂に近い低い木も樹氷になるので拾う
FIRS = {
    'zao': {'from': 1300, 'full': 1400, 'min': 1.5, 'levels': [0, 2.5, 4.5, 7, 10, 13, 17, 21]},
}
# photo: 並木を航空写真から拾う範囲 [西, 南, 東, 北] / outer: 遠くの森を調べる範囲 (エリアの中心からの距離 m)
FINE = {
    'appi': {'photo': [140.9612, 39.9915, 140.9742, 40.0026], 'outer': 15000},
}
PHOTO = 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/18/{}/{}.jpg'
ELEVATION = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/{}/{}.png'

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


def ndvi(resort, c0, r0, w, h, size=SIZE):
    transform = from_origin(c0 * size - HALF, HALF - r0 * size, size, size)

    def band(name):
        with rasterio.open(SENTINEL.format(SCENES[resort], name)) as src:
            with WarpedVRT(src, crs='EPSG:3857', transform=transform, width=w, height=h, resampling=Resampling.bilinear) as vrt:
                return vrt.read(1).astype(np.float32)

    with ThreadPoolExecutor(2) as pool:
        red, nir = pool.map(band, ['B04', 'B08'])
    return (nir - red) / np.maximum(nir + red, 1)


def elevation(c0, r0, w, h):
    out = np.zeros((h, w), np.float32)
    for ty in range(r0 // 256, (r0 + h - 1) // 256 + 1):
        for tx in range(c0 // 256, (c0 + w - 1) // 256 + 1):
            with urllib.request.urlopen(ELEVATION.format(tx, ty), timeout=30) as f:
                px = np.asarray(Image.open(io.BytesIO(f.read())).convert('RGB')).astype(np.float32)
            a0, a1 = max(c0, tx * 256), min(c0 + w, tx * 256 + 256)
            b0, b1 = max(r0, ty * 256), min(r0 + h, ty * 256 + 256)
            tile = px[..., 0] * 256 + px[..., 1] + px[..., 2] / 256 - 32768
            out[b0 - r0 : b1 - r0, a0 - c0 : a1 - c0] = tile[b0 - ty * 256 : b1 - ty * 256, a0 - tx * 256 : a1 - tx * 256]
    return out


def smooth(a, n):
    """n x n 画素の平均"""
    pad = np.pad(a.astype(np.float64), (n // 2 + 1, n // 2), 'edge').cumsum(0).cumsum(1)
    return ((pad[n:, n:] - pad[:-n, n:] - pad[n:, :-n] + pad[:-n, :-n]) / n**2).astype(np.float32)


def peak(a, n):
    """n x n 画素の中でいちばん高い画素か"""
    return a >= np.asarray(Image.fromarray(a).filter(ImageFilter.MaxFilter(n)))


def treetops(c0, r0, w, h):
    """1m の樹高データから、まばらに立つ木の頂点を探す。戻り値は (マスごとの高さ, マスの中の位置, 森の割合)"""
    PX = 8  # 1 マスが何画素か
    span = 2 * HALF / 2**9
    cells = round(span / SIZE)
    block = 128
    tall, spot, share = np.zeros((h, w), np.float32), np.zeros((h, w), np.uint8), np.zeros((h, w), np.float32)

    def read(corner):
        a, b = corner
        n, m = min(block, c0 + w - a, (a // cells + 1) * cells - a), min(block, r0 + h - b, (b // cells + 1) * cells - b)
        with rasterio.open(CANOPY.format(quadkey(a // cells, b // cells, 9))) as src:
            window = from_bounds(a * SIZE - HALF, HALF - (b + m) * SIZE, (a + n) * SIZE - HALF, HALF - b * SIZE, src.transform)
            return a, b, n, m, src.read(1, window=window, out_shape=(m * PX, n * PX))

    def starts(c, size):
        at = c
        while at < c + size:
            yield at
            at = min(at + block, (at // cells + 1) * cells)

    with ThreadPoolExecutor(12) as pool:
        for a, b, n, m, part in pool.map(read, [(a, b) for b in starts(r0, h) for a in starts(c0, w)]):
            soft = np.clip(smooth(np.nan_to_num(part), 3) * 8, 0, 255).astype(np.uint8)
            top = peak(soft, 7) & (soft >= MIN_HEIGHT * 8)
            score = np.where(top, soft, 0).reshape(m, PX, n, PX).transpose(0, 2, 1, 3).reshape(m, n, PX * PX)
            best = score.argmax(-1)
            i, j = b - r0, a - c0
            tall[i : i + m, j : j + n] = score.max(-1) / 8
            spot[i : i + m, j : j + n] = best // PX // 2 * 4 + best % PX // 2
            share[i : i + m, j : j + n] = (part > MIN_HEIGHT).reshape(m, PX, n, PX).mean((1, 3))
    return tall, spot, share


def photo_trees(box):
    """航空写真で、草地の中に黒く写る点 (木とその影) を探す。写真は南から日が当たり影が北へ伸びるので、点の南寄りが木"""
    (x0, y0), (x1, y1) = mercator(box[0], box[1]), mercator(box[2], box[3])
    size = 2 * HALF / 2**18
    a0, a1, b0, b1 = int((x0 + HALF) / size), int((x1 + HALF) / size), int((HALF - y1) / size), int((HALF - y0) / size)
    sheet = Image.new('RGB', ((a1 - a0 + 1) * 256, (b1 - b0 + 1) * 256))

    def read(tile):
        request = urllib.request.Request(PHOTO.format(*tile), headers={'User-Agent': 'map-data-check/1.0'})
        with urllib.request.urlopen(request, timeout=30) as f:
            return tile, Image.open(io.BytesIO(f.read())).convert('RGB')

    with ThreadPoolExecutor(8) as pool:
        for (a, b), image in pool.map(read, [(a, b) for a in range(a0, a1 + 1) for b in range(b0, b1 + 1)]):
            sheet.paste(image, ((a - a0) * 256, (b - b0) * 256))
    gray = np.asarray(sheet.convert('L')).astype(np.float32)
    px = np.asarray(sheet).astype(np.float32)
    soft = smooth(gray, 5)
    around = smooth(gray, 61)
    grass = smooth((px[..., 1] > px[..., 2] + 8).astype(np.float32), 61) > 0.5  # 舗装や屋根の多い所は、影や車と見分けられない
    dark = (soft < around - 24) & (soft < 84) & grass
    mark = np.where(dark, 255 - soft, 0).astype(np.uint8)
    rows, cols = np.nonzero(peak(mark, 11) & (mark > 0))
    found = []
    for r, c in zip(rows, cols):
        if any(abs(r - q) + abs(c - p) < 8 for q, p in found[-6:]):
            continue
        found.append((r, c))
    return [(a0 * 256 + c, b0 * 256 + r + 3) for r, c in found]  # z26 の画素 = マスの 1/16


def canopy_share(c0, r0, w, h, factor):
    """広い範囲の森の割合。factor: 何マスを 1 つにするか"""
    out = np.zeros((h, w), np.float32)
    cells = 2**13 // factor  # z9 の 1 枚が何個分か

    def read(tile):
        tx, ty = tile
        a0, a1 = max(c0, tx * cells), min(c0 + w, (tx + 1) * cells)
        b0, b1 = max(r0, ty * cells), min(r0 + h, (ty + 1) * cells)
        size = SIZE * factor
        with rasterio.open(CANOPY.format(quadkey(tx, ty, 9))) as src:
            window = from_bounds(a0 * size - HALF, HALF - b1 * size, a1 * size - HALF, HALF - b0 * size, src.transform)
            part = src.read(1, window=window, out_shape=((b1 - b0) * 4, (a1 - a0) * 4), resampling=Resampling.average)
        return a0 - c0, a1 - c0, b0 - r0, b1 - r0, (part > MIN_HEIGHT).reshape(b1 - b0, 4, a1 - a0, 4).mean((1, 3))

    tiles = [(x, y) for y in range(r0 // cells, (r0 + h - 1) // cells + 1) for x in range(c0 // cells, (c0 + w - 1) // cells + 1)]
    with ThreadPoolExecutor(4) as pool:
        for a0, a1, b0, b1, part in pool.map(read, tiles):
            out[b0:b1, a0:a1] = part
    return out


def pack(cell):
    image = io.BytesIO()
    Image.fromarray(cell * 17).save(image, 'PNG', optimize=True, bits=4)
    return base64.b64encode(image.getvalue()).decode()


def build(resort):
    south, west, north, east = bbox_of(resort)
    (x0, y0), (x1, y1) = mercator(west, south), mercator(east, north)
    c0, c1 = math.floor((x0 + HALF) / SIZE), math.ceil((x1 + HALF) / SIZE)
    r0, r1 = math.floor((HALF - y1) / SIZE), math.ceil((HALF - y0) / SIZE)
    w, h = c1 - c0, r1 - r0

    height = canopy(c0, r0, w, h)
    evergreen = ndvi(resort, c0, r0, w, h) >= EVERGREEN_NDVI
    firs = FIRS.get(resort)
    levels, low = (firs['levels'], np.full((h, w), MIN_HEIGHT, np.float32)) if firs else (LEVELS, MIN_HEIGHT)
    if firs:
        share = np.clip((elevation(c0, r0, w, h) - firs['from']) / (firs['full'] - firs['from']), 0, 1)
        evergreen |= np.random.default_rng(1).random((h, w)) < share
        low[share == 1] = firs['min']

    # コースとリフトから遠い所は使わないので空にする
    near = Image.new('L', (w, h))
    draw = ImageDraw.Draw(near)
    reach = REACH / (SIZE * math.cos(math.radians((south + north) / 2)))
    for line in lines_of(resort):
        pts = [((x + HALF) / SIZE - c0, (HALF - y) / SIZE - r0) for x, y in line]
        draw.line(pts, fill=1, width=round(reach * 2))
        for x, y in pts:
            draw.ellipse([x - reach, y - reach, x + reach, y + reach], fill=1)

    level = np.abs(height[..., None] - np.array(levels[1:])).argmin(-1) + 1
    cell = np.where((height >= low) & (np.asarray(near) > 0), level + evergreen * 8, 0).astype(np.uint8)
    spots = outer = None
    if resort in FINE:
        fine = FINE[resort]
        tall, spot, share = treetops(c0, r0, w, h)
        sparse = smooth(share, 3) < 0.6
        single = sparse & (tall >= MIN_HEIGHT + 0.5) & (np.asarray(near) > 0)
        size = np.abs(tall[..., None] - np.array(levels[1:])).argmin(-1) + 1
        cell = np.where(sparse, np.where(single, size + evergreen * 8, 0), cell).astype(np.uint8)
        spots = np.where(single, np.maximum(1, spot), 0).astype(np.uint8)
        added = 0
        for x, y in photo_trees(fine['photo']):
            i, j = y // 16 - r0, x // 16 - c0
            if cell[i, j] or share[i, j] > 0.1:
                continue
            cell[i, j] = 2
            spots[i, j] = max(1, y % 16 // 4 * 4 + x % 16 // 4)
            added += 1
        # 隣のマスと同じ木を 2 回数えたものを除く (4m 以内)
        for i, j in zip(*np.nonzero(spots)):
            here = np.array([i * 4 + spots[i, j] // 4, j * 4 + spots[i, j] % 4])
            for di, dj in ((0, -1), (-1, -1), (-1, 0), (-1, 1)):
                other = spots[i + di, j + dj]
                if other and np.hypot(*(here - [(i + di) * 4 + other // 4, (j + dj) * 4 + other % 4])) < 2.2:
                    cell[i, j] = spots[i, j] = 0
                    break
        # 航空写真の範囲: ゲレンデを仕切る並木は針葉樹、ぽつんと立つ木は広葉樹 (公式サイトの冬の空撮)
        (x0, y0), (x1, y1) = mercator(*fine['photo'][:2]), mercator(*fine['photo'][2:])
        for i, j in zip(*np.nonzero(spots)):
            if x0 < (j + c0) * SIZE - HALF < x1 and y0 < HALF - (i + r0) * SIZE < y1:
                row = (spots[i - 2 : i + 3, j - 2 : j + 3] > 0).sum() >= 3 and share[i - 3 : i + 4, j - 3 : j + 4].mean() < 0.35
                cell[i, j] = (cell[i, j] & 7) + 8 * row
        print(f'  1 本ずつ場所を決めた木 {int((spots > 0).sum())} 本 (うち写真から {added} 本)')
        # 遠くの森
        factor = 8
        reach = fine['outer'] / math.cos(math.radians((south + north) / 2)) / (SIZE * factor)
        mx, my = (c0 + w / 2) / factor, (r0 + h / 2) / factor
        ox, oy, n = math.floor(mx - reach), math.floor(my - reach), math.ceil(reach * 2)
        cover = canopy_share(ox, oy, n, n, factor)
        green = ndvi(resort, ox, oy, n, n, SIZE * factor) >= EVERGREEN_NDVI
        value = np.round(cover * 7).astype(np.uint8)
        cell[np.asarray(near) == 0] = 8  # 調べていない所。遠くの森のほうを使う
        outer = {'x': ox, 'y': oy, 'size': n, 'factor': factor, 'png': pack(np.where(value > 0, value + green * 8, 0).astype(np.uint8))}
    body = {
        'source': 'Meta / World Resources Institute Global Canopy Height Maps (CC BY 4.0), Copernicus Sentinel data',
        'x': c0, 'y': r0, 'width': w, 'height': h, 'levels': levels,
        'png': pack(cell),
    }
    if spots is not None:
        body |= {'spots': pack(spots), 'outer': outer}
    text = f'window.SKI_TREES = window.SKI_TREES || {{}};\nwindow.SKI_TREES[{json.dumps(resort)}] = {json.dumps(body, ensure_ascii=False)};\n'
    with open(os.path.join(ROOT, f'data/{resort}-trees.js'), 'w', encoding='utf-8') as f:
        f.write(text)
    trees = (cell & 7) > 0
    print(f'{resort}: {w}x{h} マス, 木 {trees.sum()} マス (針葉樹 {(cell > 8).sum() / trees.sum():.0%}), {len(text) / 1024:.0f} KB')


for name in sys.argv[1:]:
    build(name)
