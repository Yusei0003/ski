# data/

GitHub Actions(`.github/workflows/update-osm-data.yml`)が週1回、OpenStreetMap から取得したスキー場のコース・リフトのデータを `<エリアID>.js` として保存するフォルダです(ファイルを直接開いても読めるよう、JSON ではなく JavaScript の形式)。
アプリはまずここのファイルを読み、無い場合だけ Overpass API から直接取得します。

データ © OpenStreetMap contributors(ODbL ライセンス)

`<エリアID>-trees.js` は木の場所・高さ・種類のデータです(`scripts/build-tree-data.py` で作成。自動更新の対象外)。
Global Canopy Height Maps © Meta / World Resources Institute(CC BY 4.0)を加工。Contains modified Copernicus Sentinel data 2019, 2024.
安比高原(`appi-trees.js`)は、国土地理院の航空写真(全国最新写真)から読み取った 1 本ずつの木の位置(`spots`)と、遠くの山の森の割合(`outer`)も持っています。

`<エリアID>-courses.js` はコースの幅のデータです(`scripts/build-course-data.py` で作成。自動更新の対象外)。
`jump-ground.js` は蔵王のジャンプ台のまわりの細かい地面です(`scripts/build-jump-ground.py` で作成。自動更新の対象外)。

## 初回ルート表示と標高グラフ用の標高

`<エリアID>-heights.js` は国土地理院の[標高タイル一覧](https://maps.gsi.go.jp/development/ichiran.html)の `dem5a_png` と `dem_png` を加工したデータです。`ground.js` が計算した積雪前の標高から、ルートの接続と標高グラフに必要なズーム14の画素だけを記録します。画素番号の差分と Float32 の標高を Base64 で保存し、境目の補間値も保持します。

- 開いたエリアだけで読みます。建物、リフト、滑走時の雪面と地形の表示には従来どおり配信タイルを使います。
- 配信タイルから補うのは、新設・変更されたコースなどで画素が足りないとき、ファイルが読めないとき、または1.5秒以内に届かないときです。これまでどおり現在のコース情報から経路を組み立てます。
- 標高の算出方法や対象コースが大きく変わったときは、リポジトリのルートで下記を実行してください。Node.js、Playwright、Chromium、インターネット接続が必要です。既存ファイルは、そのエリアの必要な標高をすべて取得できたときだけ更新します。

```sh
node scripts/build-route-heights.cjs hakuba zao
node scripts/build-route-heights.cjs
```
