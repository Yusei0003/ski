# data/

GitHub Actions(`.github/workflows/update-osm-data.yml`)が週1回、OpenStreetMap から取得したスキー場のコース・リフトのデータを `<エリアID>.js` として保存するフォルダです(ファイルを直接開いても読めるよう、JSON ではなく JavaScript の形式)。
アプリはまずここのファイルを読み、無い場合だけ Overpass API から直接取得します。

データ © OpenStreetMap contributors(ODbL ライセンス)

`<エリアID>-trees.js` は木の場所・高さ・種類のデータです(`scripts/build-tree-data.py` で作成。自動更新の対象外)。
Global Canopy Height Maps © Meta / World Resources Institute(CC BY 4.0)を加工。Contains modified Copernicus Sentinel data 2019, 2024.
