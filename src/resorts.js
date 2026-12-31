// 表示するエリア(スキー場群)の定義。
// bbox は [南, 西, 北, 東]。OpenStreetMap からこの範囲のコース・リフト・スキー場の範囲を取得する。
//
// areas はエリア内の個々のスキー場。
//   match  … OpenStreetMap のスキー場範囲 (landuse=winter_sports) の名前と照合する正規表現
//   center … OSM に範囲が無いときの代わりの位置 (おおよその座標)
// landmarks は「写真と比べる」で向きを合わせる目印の山 (lngLat: [経度, 緯度], elevation: 標高m, 位置はおおよそ)
//   mesh … (任意) 遠くからでもくっきり見せる山。radius: 山頂からの範囲 m, fade: [これより低いと地図のまま, これより高いと全部重ねる] 標高 m
//   drape … (任意) mesh と同じ指定で、スキー場のある山に使う。コースの線が隠れないよう、線の下に雪と陰影だけを敷く
//
//   lifts  … (任意) リフト名と照合する正規表現。OSM の範囲が複数のスキー場をまとめて囲んでいる場合
//            (ニセコユナイテッドなど)、名前で振り分けたリフトに一番近いスキー場へコースを割り当てる
// closedLifts  … (任意) 今は動いていないリフト。アプリのどこにも出さない。{ OSM の way の ID: 理由 }
//   雪不足・時間外・営業期間外で止まっているだけのものは入れない。
//   OSM で disused=yes / abandoned=yes になっているリフトは、ここに書かなくても出ない。
// renewedLifts … (任意) 架け替えられたが OSM が古い名前のままのリフト。{ ID: 上書きするタグ (null で消す) }
// courseFixes … (任意) OSM の線の引き方が実際の滑り方と違うコースの直し。{ コースの way の ID: { turn, finish } }
//   turn   … この ID の線と交わる所で、そちらへ曲がって最後まで進む (元の線の残りは、名前のない別のコースにする)
//   finish … 滑るときは、続けてこの ID のコースに合流して終わりまで進む
// draft        … (任意) true の間は一覧に出さない (準備中のエリア。URL の ?resort= でだけ開ける)
// OSM 上でここに無い名前付きのスキー場が見つかった場合は、その名前で自動的に追加される。
// 新しいエリアはここに追加すれば一覧に表示される。
window.RESORTS = [
  {
    id: 'hakuba',
    name: '白馬バレー',
    sub: '長野県 / 白馬村・小谷村の7スキー場',
    center: [137.835, 36.715],
    bbox: [36.64, 137.73, 36.82, 137.91], // 南は五竜まで
    buildings: true, // 建物を立体表示する (data/hakuba-buildings.js)
    // OSM に高さが無い主な建物の補正 (名前と照合)。階数は宿泊・会場案内サイトの記載による
    buildingOverrides: [{ match: /白馬東急ホテル/, levels: 5 }],
    // 2026-12-31 に各スキー場の公式サイトで確認
    closedLifts: {
      309732717: '栂池第1ペア: 2026-27 シーズンは運行休止',
    },
    renewedLifts: {
      // 旧「ノア」は 2024 年に引退。新ゴンドラはほぼ真横に平行して架けられたので、線はそのまま使う
      309728747: { name: '岩岳ゴンドラリフト', 'name:en': 'Iwatake Gondola', 'aerialway:occupancy': '10' },
      // 旧「ハンの木第3クワッド」を 6 人乗りに架け替え (2026-27)
      206496285: { name: 'T3', 'name:en': 'T3', 'aerialway:occupancy': '6', 'aerialway:duration': '5' },
    },
    areas: [
      { name: '白馬コルチナスキー場', match: /コルチナ|cortina/i, center: [137.882, 36.779] },
      { name: '白馬乗鞍温泉スキー場', match: /乗鞍|norikura/i, center: [137.87, 36.77] },
      { name: '栂池高原スキー場', match: /栂池|tsugaike/i, center: [137.85, 36.755] },
      { name: '白馬岩岳スノーフィールド', match: /岩岳|iwatake/i, center: [137.845, 36.725] },
      { name: '白馬八方尾根スキー場', match: /八方|happo/i, center: [137.818, 36.704] },
      { name: 'Hakuba47', match: /47/, center: [137.82, 36.675] },
      { name: 'エイブル白馬五竜', match: /五竜|goryu/i, center: [137.825, 36.664] },
    ],
    landmarks: [
      { name: '白馬岳', lngLat: [137.7584, 36.7584], elevation: 2932, mesh: { radius: 5000, fade: [1900, 2200] } },
      { name: '唐松岳', lngLat: [137.7547, 36.6855], elevation: 2696, mesh: { radius: 6000, fade: [1900, 2200] } },
      { name: '五竜岳', lngLat: [137.7528, 36.6583], elevation: 2814, mesh: { radius: 5000, fade: [1900, 2200] } },
      { name: '鹿島槍ヶ岳', lngLat: [137.7472, 36.6247], elevation: 2889, mesh: { radius: 5000, fade: [1900, 2200] } },
    ],
  },
  {
    id: 'niseko',
    name: 'ニセコ',
    sub: '北海道 / ニセコユナイテッド・モイワ',
    center: [140.68, 42.87],
    bbox: [42.83, 140.6, 42.91, 140.74],
    buildings: true, // 建物を立体表示する (data/niseko-buildings.js)
    // OSM に高さが無い主な建物の補正 (名前と照合)。階数は宿泊・会場案内サイトの記載による
    buildingOverrides: [
      { match: /Hilton Niseko Village/, levels: 16 }, // 18階とする案内もある
      { match: /パークハイアット/, levels: 9 },
      { match: /Hinode Hills/, levels: 6 },
      { match: /Green Leaf/, levels: 5 },
    ],
    // 2026-12-31 に各スキー場の公式サイトで確認
    closedLifts: {
      194602316: '森のチェア: 2026年12月開業の「新森のゴンドラ」に置き換え',
    },
    renewedLifts: {
      // ペアから 4 人乗りに架け替え (2026-27)
      22650071: {
        name: 'エース第3クワッド',
        'name:ja': 'エース第3クワッド',
        'name:en': 'Ace Quad #3',
        'aerialway:occupancy': '4',
        'aerialway:duration': null,
      },
    },
    areas: [
      // OSM ではユナイテッドの4スキー場が1つの範囲にまとまっているので、リフト名で振り分ける
      { name: 'ニセコHANAZONOリゾート', match: /花園|hanazono/i, center: [140.69, 42.885], lifts: /花園|hanazono/i },
      {
        name: 'ニセコグラン・ヒラフ',
        match: /ひらふ|ヒラフ|hirafu/i,
        center: [140.685, 42.867],
        lifts: /エース|キング|スインギング|ホリデー|ace|king|swinging|holiday/i,
      },
      {
        name: 'ニセコビレッジ',
        match: /ビレッジ|village/i,
        center: [140.675, 42.85],
        lifts: /ビレッジ|ワンダーランド|カントリーロード|バンザイ|森の|コミュニティ|^ニセコゴンドラ|village|wonderland|banzai|mori|community/i,
      },
      {
        name: 'ニセコアンヌプリ国際',
        match: /アンヌプリ国際|annupuri international/i,
        center: [140.652, 42.855],
        lifts: /ジャンボ|ドリーム|アンヌプリゴンドラ|jumbo|dream|annupuri/i,
      },
      { name: 'ニセコモイワ', match: /モイワ|moiwa/i, center: [140.63, 42.853] },
    ],
    landmarks: [
      { name: '羊蹄山', lngLat: [140.8114, 42.8267], elevation: 1898, mesh: { radius: 7000, fade: [350, 750] } },
      { name: 'ニセコアンヌプリ', lngLat: [140.6564, 42.8753], elevation: 1308, drape: { radius: 5500, fade: [350, 700] } },
    ],
  },
  {
    id: 'appi',
    name: '安比高原',
    sub: '岩手県八幡平市',
    center: [140.98, 39.95],
    bbox: [39.94, 140.92, 40.01, 141.05],
    buildings: true, // 建物を立体表示する (data/appi-buildings.js)
    // OSM に高さが無い・足りない主な建物の補正 (名前と照合)
    buildingOverrides: [
      // 安比のランドマークのタワー。OSM は 19 階、紹介記事では高さ約78m
      { match: /Tower Building|タワー/, height: 78, levels: 19, levelHeight: 3.6 },
      // 3階が最上階 (大浴場が最上階の3階にあると紹介されている)
      { match: /InterContinental|インターコンチネンタル/, levels: 3, levelHeight: 4 },
    ],
    // 2026-12-31 に公式サイトで確認
    closedLifts: {
      261598043: 'セントラル第3リフト: 新ゴンドラの建設に伴い撤去',
    },
    courseFixes: {
      // ヤマバト: カッコウの下の分岐を右へ進み、白樺ゲレンデを滑って麓まで (公式の最長滑走ルート「山頂～ヤマバトコース～白樺ゲレンデ」)
      1057255957: { turn: 1469799713, finish: 1057255955 },
    },
    areas: [{ name: '安比高原スキー場', match: /安比|appi/i, center: [140.98, 39.95] }],
    landmarks: [
      { name: '岩手山', lngLat: [141.0011, 39.8522], elevation: 2038, mesh: { radius: 8500, fade: [750, 1200] } },
      { name: '八幡平', lngLat: [140.8542, 39.9578], elevation: 1613, mesh: { radius: 7500, fade: [900, 1200] } },
    ],
  },
  {
    id: 'rusutsu',
    draft: true,
    name: 'ルスツ',
    sub: '北海道 / 留寿都村',
    center: [140.91, 42.745],
    bbox: [42.69, 140.84, 42.8, 140.99],
    buildings: true,
    areas: [{ name: 'ルスツリゾート', match: /ルスツ|rusutsu/i, center: [140.91, 42.745] }],
    landmarks: [],
  },
  {
    id: 'hachimantai',
    draft: true,
    name: '八幡平リゾート',
    sub: '岩手県 / 八幡平市',
    center: [140.97, 39.9],
    bbox: [39.86, 140.9, 39.94, 141.04],
    buildings: true,
    areas: [{ name: '八幡平リゾート', match: /八幡平|hachimantai|パノラマ|下倉/i, center: [140.97, 39.9] }],
    landmarks: [],
  },
  {
    id: 'iwatekogen',
    draft: true,
    name: '岩手高原',
    sub: '岩手県 / 雫石町',
    center: [140.93, 39.8],
    bbox: [39.75, 140.86, 39.85, 141.01],
    buildings: true,
    areas: [{ name: '岩手高原スノーパーク', match: /岩手高原|iwate/i, center: [140.93, 39.8] }],
    landmarks: [],
  },
  {
    id: 'geto',
    draft: true,
    name: '夏油高原',
    sub: '岩手県 / 北上市',
    center: [140.92, 39.21],
    bbox: [39.15, 140.84, 39.26, 141.0],
    buildings: true,
    areas: [{ name: '夏油高原スキー場', match: /夏油|geto/i, center: [140.92, 39.21] }],
    landmarks: [],
  },
  {
    id: 'tazawako',
    draft: true,
    name: '田沢湖',
    sub: '秋田県 / 仙北市',
    center: [140.77, 39.76],
    bbox: [39.71, 140.68, 39.82, 140.85],
    buildings: true,
    areas: [{ name: 'たざわ湖スキー場', match: /(たざわ|田沢)湖|tazawa/i, center: [140.77, 39.76] }],
    landmarks: [],
  },
  {
    id: 'zao',
    draft: true,
    name: '蔵王温泉',
    sub: '山形県 / 山形市',
    center: [140.41, 38.16],
    bbox: [38.1, 140.34, 38.21, 140.48],
    buildings: true,
    areas: [{ name: '蔵王温泉スキー場', match: /蔵王|zao/i, center: [140.41, 38.16] }],
    landmarks: [],
  },
  {
    id: 'nekoma',
    draft: true,
    name: 'ネコママウンテン',
    sub: '福島県 / 磐梯町・北塩原村',
    center: [140.03, 37.64],
    bbox: [37.57, 139.95, 37.71, 140.11],
    buildings: true,
    areas: [{ name: 'ネコママウンテン', match: /ネコマ|猫魔|nekoma|アルツ|alts/i, center: [140.03, 37.64] }],
    landmarks: [],
  },
  {
    id: 'nozawa',
    draft: true,
    name: '野沢温泉',
    sub: '長野県 / 野沢温泉村',
    center: [138.46, 36.92],
    bbox: [36.87, 138.4, 36.98, 138.53],
    buildings: true,
    areas: [{ name: '野沢温泉スキー場', match: /野沢|nozawa/i, center: [138.46, 36.92] }],
    landmarks: [],
  },
];
