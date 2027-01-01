# data/

GitHub Actions(`.github/workflows/update-osm-data.yml`)が週1回、OpenStreetMap から取得したスキー場のコース・リフトのデータを `<エリアID>.js` として保存するフォルダです(ファイルを直接開いても読めるよう、JSON ではなく JavaScript の形式)。
アプリはまずここのファイルを読み、無い場合だけ Overpass API から直接取得します。

データ © OpenStreetMap contributors(ODbL ライセンス)

`<エリアID>-trees.js` は木の場所・高さ・種類のデータです(`scripts/build-tree-data.py` で作成。自動更新の対象外)。
Global Canopy Height Maps © Meta / World Resources Institute(CC BY 4.0)を加工。Contains modified Copernicus Sentinel data 2019, 2024.
安比高原(`appi-trees.js`)は、国土地理院の航空写真(全国最新写真)から読み取った 1 本ずつの木の位置(`spots`)と、遠くの山の森の割合(`outer`)も持っています。

`<エリアID>-courses.js` はコースの幅のデータです(`scripts/build-course-data.py` で作成。自動更新の対象外)。
`jump-ground.js` は蔵王のジャンプ台のまわりの細かい地面です(`scripts/build-jump-ground.py` で作成。自動更新の対象外)。
