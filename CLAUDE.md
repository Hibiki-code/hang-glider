# Hangglider Simulator（ハンググライダーのゲーム）

ブラウザで動く 3D のハンググライダーのゲーム。three.js + Vite。

機能の範囲は docs/ROADMAP.md に従う。MVP の外の機能を頼まれたら、作る前に「今作るか、ROADMAP に入れるか」をユーザーに確認する。

## 公開（オープンソース）
- このリポジトリは**公開**（`Hibiki-code/hang-glider`・MIT ライセンス。2026-12-09 に本人の依頼で公開）。だれでも読めるので、コード・文書・コミットメッセージに、人の名前（本人・知り合い）や個人の情報、鍵を書かない。立っている人は「離陸場スタッフ」「着陸場スタッフ」と呼ぶ
- 遊べる場所：https://hibiki-code.github.io/hang-glider/ （GitHub Pages）。**master に push すると自動で公開される**（`.github/workflows/pages.yml`）。こわれた状態を push しない（push の前に `npx vite build` とブラウザで確かめる）
- どこに置いても動くよう、`vite.config.js` の `base` は `./`。ファイルを読む道は `/` で始めない（`models/…`、`import.meta.env.BASE_URL`）
- 広告は入れない（`docs/PRODUCT.md`）
- 地形・地図のデータ（`src/data/`・`public/terrain/`）は MIT ではなく国土地理院の利用規約（README に書いてある）
- 端末名も書かない（HANDOFF.md の「最後に作業した端末」は日付だけ。コミットの作者名は、このリポジトリだけ `git config user.name "Hibiki-code"` にしてある。別の端末で clone したら同じ設定をする）
- 公開する前の履歴は、private の `Hibiki-code/hang-glider-private` に残してある（公開のほうは 1 つのコミットから始まる）

## アイデアの置き場
- ユーザーは `docs/ideas/memo.md` に自由に書き込む。作業の始めに memo.md に新しい書き込みがあれば読み、ROADMAP か ideas の各ファイルに振り分ける（振り分けたら memo.md から消してよいか聞く）
- 色・雰囲気は `docs/BRAND.md` に合わせる

## 動かし方
- `npm install` → `npm run dev`（http://localhost:5180）。Claude アプリのプレビューでは名前 `hang-glider`
- 飛び方（`src/physics.js`・`src/falcon3.js`）を変えたら、画面なしの試験を回して数値を確かめる
  - `node scripts/polar.mjs`：体の前後の位置ごとの速度・沈下・滑空比、横の操作への反応、手放しの安定
  - `npm run sim`：離陸 → 着陸場へ → フレアして着地。`node scripts/sim.mjs [east|west] [フレアを始める速度 km/h] [1 で細かく出す]`
  - `node scripts/land.mjs`、`node scripts/flaregrid.mjs`：フレアを始める高さ・速度ごとの着地の結果
  - `node scripts/launch.mjs`：離陸直後の様子
  - `npm run cases`：着陸・墜落の種類（足から／ボディー／ツリーラン／スタ沈／墜落）と、強風での構え。場面ごとに来るはずの結果を書いてあり、違えば失敗で終わる。公開の流れ（pages.yml）でもビルドの前に回るので、ここが落ちると公開されない。飛び方を変えて結果が変わるのが正しいときは、`cases.mjs` の来るはずの結果も直す
- プレビューの画面が裏に隠れていると描画が止まる。確かめるときは `window.__game.flight.step()` を自分で回す

## つくり
- `src/falcon3.js` 機体（Wills Wing Falcon 3 170）の寸法。物理と見た目の両方がここを使う
- `src/physics.js` 飛び方の計算。機体＋ぶら下がったパイロットを 1 つの剛体として動かし、翼を左右 6 枚ずつに分けて力を出す。体の位置で重心がずれる（体重移動）。調整する数字は `GP`
  - 地面効果：翼の 1 枚ごとに、地面からの高さ h と翼幅 b から σ = exp(−2.48·(2h/b)^0.768) を出し、揚力の傾きを増やして誘導抵抗を減らす（`GP.groundEffect`・`geK`・`geInd`。0 にすると切れる）
  - `F3.hang`（吊り下げ点）と `GP.thetaT`（トリムのキール角）は組で合わせる：`polar.mjs` の「体が真下になるキール角」が `thetaT` と同じになるまで直す
- `src/glider.js` 機体とパイロット。セイル・骨組み・パイロットの体は Blender のモデル（セイルの形の式は `falcon3.js` の `sailPoint()`。体を横へ寄せたときのねじれの片寄りは、モデルの 2 つの姿 = morph target を混ぜる）。`userData.pose(flight, dt)` が体・腕・脚・ベルトを物理に合わせて動かす（関節の位置を決めて `HumanRig` に渡す）。`userData.setHarness()` でフローター／ハングの体を入れ替える。フローターはいつもアップライトを握る（高さは `GRIP`）
- `src/models.js` Blender で作ったモデル（`public/models/*.glb`）の読みこみ（`loadModels()`。main.js の最初で await）、金属・ガラスに映る空（`makeEnv`）、パイロットの骨を関節の位置から置く `HumanRig`（骨は親子にしていない。パイロットの座標 = 重心が原点・頭が -Z・背中が +Y）
  - モデルは手で作ったファイルではなく、`scripts/blender/*.py` が組み立てる。作り直し：`node scripts/build-models.mjs [名前…]`（Blender を画面なしで動かす。Microsoft Store 版は `blender-launcher.exe`、ほかは環境変数 `BLENDER`）。確かめ用の絵が `.cache/blender/*.png` に出る
  - `human.py` = パイロット 2 種・離陸場と着陸場のスタッフ（色は `LOOKS`）、`frame.py` = 機体の骨組み（つなぎ目は `falcon3.js` の `framePoints()`。寸法を変えたら作り直す）、`sail.py` = セイル（点の並びは `build-models.mjs` が `sailPoint()` から作って渡す。`sailPoint()`・`BATTENS`・`GP.billow` を変えたら作り直す）、`van.py` = 車、`trees.py` = 木、`buildings.py` = 建物、`lib.py` = 形を組み立てる道具
  - 木・建物（`trees.glb`・`buildings.glb`）は `scenery.js` が自分で読む。材質は持たず、頂点に色を持つ（`lib.py` の `Paint`）：4 つ目の値が 1 の所は「明るさ」（半分の値で入っている。ゲームが 2 倍して 1 つごとの色を掛ける）、0 の所は決まった色（幹・窓・土台）。どれも大きさ 1 で作り、置くときに引きのばす
  - 材質の名前でゲームの側が色を塗り替える：`alu`（パイプ）・`sail_le`（前縁の袋）・`wire`・`van_paint`（車の塗装）・`sail_main`／`sail_accent`／`sail_hem`／`sail_batten`／`sail_trim`（セイル。光を通す布の材質に入れ替える）
- `src/settings.js` 飛ぶ前に選ぶ設定（ハーネス・季節・風向・風速）と、その数字。ブラウザに覚える。風向は `windFrom` = 風が来る方位（北から時計回り、16 方位 = 22.5 度ごと。`WIND_DIRS`）。`windRelative()` が離陸場から見た向き（向かい風・横風…）を出す。前の `windDir`（離陸場の正面からの角度）は読むときに読みかえる
- `src/props.js` 離陸台（`deck()`。形は `terrain.js` の `deckProfile`、コンクリート・木の板の絵は `deckTextures`）・ソーラーパネル（`solarFarm()`。範囲は `terrain.js` の `SOLAR`）・機体を運ぶ車・機体の袋・山頂の石と仮設トイレ・ガードレール・金網の柵・電柱と電線。置き場所は `SITES`（東・西それぞれの離陸場・着陸場）と地図の道の形、Google ストリートビューで見た様子から
- `src/terrain.js` 地形の計算だけ（画面なしの試験からも使う）：高さ（`heightAt` = 地面＋離陸台の上の面。走る・歩く・当たるのはこれ。`groundAt` = 台を入れない地面。地面の網・木・建物・風はこれ）・森（`forestAt`・`canopyAt`）。高さは実際の足尾山（`src/data/ashio.js`）。原点は Google マップのテイクオフの地点、x = 東、z = 南、y = 標高
  - `SITES` に東ランディング・西 LD それぞれの離陸の位置と向き（`launch`。`deck` = 台の長さ `len`・幅 `w`・水平な部分 `flat`・先の端が地面から浮く高さ `over`）・木を払った範囲（`clearing`）・着陸場がある。`setSite()` で `LAUNCH`・`FIELD`・`TARGET`・`BASE` が入れ替わる。`SUMMIT_PAD` = 山頂の道の西の駐車スペース（`heightAt` でここだけ平らにしてある）
- 景色のもとになるデータは、国土地理院のタイルから作ったもの（手で直さない。取ったタイルは `.cache/` に残る）。作り直す順番：
  1. `node scripts/fetch-terrain.mjs` → `src/data/ashio.js`（高さ）
  2. `node scripts/fetch-photo.mjs` → `.cache/gsi-photo/near.rgba`（航空写真。森・田畑を読むもと）・`public/terrain/photo-*.jpg`（「航空写真」の見た目で貼る写真）と `src/data/landcover.js`（森の割合）
  3. `node scripts/fetch-vector.mjs` → `src/data/mapvec.js`（道・川・建物の形・地図記号）
  4. `node scripts/build-land.mjs` → `public/terrain/land.png`（2 m ごとの地面の種類と区画の番号）・`parcels.png`（区画ごとのうねの向き・田か畑か）。`SITES` の `clearing`・`field`・`base` を変えたらこれを回し直す
  - 出典の表示（index.html の「地形・地図：国土地理院の地理院タイル…を加工して作成」）を画面から消さない
  - 航空写真の見た目（設定の「見た目」）で使う写真は `public/terrain/photo-near.jpg`・`photo-launch/east/west.jpg`（`fetch-photo.mjs` が書き出す）。選んだときだけ読みこむ
  - Google ストリートビュー・Google マップの写真は見て参考にするだけ。Google の画像・地図をデータとして取りこまない（規約）。ソーラーパネルの範囲 `SOLAR` も、見て手で引いた見当の線
- `src/scenery.js` 景色（ブラウザだけ）：ふだんは写真を貼らず、作りものとして描く（`setLook('photo')` で地面だけ航空写真に替わる。道・川の帯は消す）。地面（`land.png` から季節ごとの色を 1 枚の絵に描いて使う。足元でうねを足す）、道・川の帯、建物（家・小屋・ビニールハウス）、木（下の 4 段＋果樹園・庭木）、ターゲット。`buildScenery()` は地図を読むので await する。季節は `setSeason()` で色だけ変える（作り直さない）
  - 木・建物の形は Blender のモデル（`TG`・`BG`）。材質は `paintMaterial()`（頂点の色の決まりは上の `src/models.js` の項）
  - 木は 6.5 m の格子に 1 本（`latticeTree`）。同じ木を 4 段で描くので、切り替わっても場所・大きさは変わらない：遠く用（格子の 6 本に 1 本・全域・面の少ない形）／中ほど（残りの木・見ている所から 900 m まで・300 m の区画ごとに作り、遠いほどまばら）／そば（330 m まで・100 m の区画・細かい形）／足元（50 m まで・地面から 150 m より低いときだけ・いちばん細かい形。`updateHero`）。庭木・果樹は 300 m で 2 通り。`update(見ている所, true)` で今いる所のぶんを一度に作る（やり直し・読みこみのあと）
  - 木・庭木・足元の草は、建物（軒まで）にかぶせない：`nearBuilding(x, z)` = 2 m のます目ごとの建物までの距離、`treeClear(t)` = 枝葉の広がりの 9 割より離れていれば生やす、草は `insideBuilding()` で建物の中を抜く（本人の指摘。2026-12-09）
  - 建物は、見ている所から 800 m（`BLD_R`）までが Blender の形（区画ごと・形ごとに並べる）、その先は箱と三角屋根（影は箱のほうがいつも落とす）
  - 細かさのちがう形の入れ替え（木の 4 段・庭木・建物）は、**大きさを変えずに溶けこませる**（`lodFade()`：画面の点をまばらに抜く。入れ替える 2 つの形に同じ式を `fadeIn` と `fadeOut` で渡す）。縮める・生やす動きにしない（本人の指摘。2026-12-09）
  - 色は `PAL`（季節ごと）と `FIX`。地面の種類の番号 `LAND` は `scripts/build-land.mjs` の `C` と同じにする
  - `coverAt(x, z)` = 足元に何が生えるか（芝・草むら・稲・作物）、`meshH(x, z)` = 描いている地面の網の高さ（道・小物・草はこれに乗せる。`heightAt` とは数 cm ずれる）
- `src/grass.js` 足元の草・稲・作物（カメラのまわり 50 m、地面から 90 m より低いときだけ。風でゆれる）。何が生えるかは `coverAt` から
- `src/wind.js` 風（斜面に沿って上下にも流れる。`windAngle(度)` = 離陸場の正面から時計回りの風向。main.js は `windFrom − 離陸の向き bearing` を渡す）、`src/windsock.js` 吹き流し、`src/audio.js` 風切り音
- `src/people.js` 立っている人（離陸場スタッフ = 選んだ離陸台の左わき、着陸場スタッフ = 着陸場のまん中）。形と色は `scripts/blender/human.py`
- `src/pins.js` 地図のピン（場所・名前・色。ブラウザの `hg-pins-v1` に覚える）。いつも同じ大きさで画面に出る。着陸場のピン（`pins.landing`・`setLanding()`）は最初から立っていて、覚えない・一覧に出ない・消せない。着陸場への道案内はこのピンだけ（計器の距離と矢印はなくした）
- `src/main.js` 画面・カメラ・計器・入力・ループ。後ろ・横の視点は機体のまわりを回る（`look.yaw`・`pitch` = ドラッグ、`look.zoom` = ホイール）。`mode` = fly（機体と一緒）／walk（機体を置いて歩く。`walker`。W・↑ をすばやく 2 回か Shift で走る＝`walker.sprint`、Space で跳ぶ＝高さ 1 m ほど）／map（真上からの地図でピンを刺す。`mapCam`・`mapView`）。確かめ用に `window.__game`（`orbit = {az, el, dist}` で機体を好きな向きから眺められる。`flight.startAir(x, y, z, 速さ, 向き)` で好きな場所へ。`terrain.setSeason('autumn')` で季節だけ変える。`stepWalk()` で歩く計算を 1 こま進める。プレビューの画面が裏だと描画が止まるので、歩く確かめはこれで）
