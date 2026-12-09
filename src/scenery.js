// 景色の見た目：地面（森・田畑の区画・草地・家のまわり）、道、川、家、木、ターゲット。高さや森の場所の計算は src/terrain.js
// 写真は貼らない。航空写真と地図データから読み取った「地面の種類と区画」（public/terrain/land.png・parcels.png、scripts/build-land.mjs）と
// 道・川・建物の形（src/data/mapvec.js、scripts/fetch-vector.mjs）をもとに、作りものとして描く
// 出典：国土地理院の地理院タイル（標高タイル・全国最新写真（シームレス）・最適化ベクトルタイル）を加工して作成
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { NEAR, SITES, SUMMIT_PAD, groundAt as heightAt, forestAt, forestMask, decidAt, smoothstep, hash, vnoise, fbm, rng } from './terrain.js';
import { MAPVEC } from './data/mapvec.js';

const FAR = { size: 36000, seg: 260 };
const ALL = Object.values(SITES);
// 3 m ごとの細かい網で作る範囲（離陸場・東西の着陸場のまわり 600 m。高さのデータが 5 m ごとにある所）
const PATCHES = [
  { x0: -300, z0: -300, size: 600, photo: 'launch' },
  { x0: 1878 - 300, z0: 2090 - 300, size: 600, photo: 'east' },
  { x0: -2734 - 300, z0: -867 - 300, size: 600, photo: 'west' },
];
// 地面の種類の番号（scripts/build-land.mjs と同じ）
export const LAND = { FOREST: 0, GRASS: 1, FIELD: 2, BARE: 3, YARD: 4, ROAD: 5, WATER: 6, MOWN: 7, DIRT: 8 };
const RES = 2, LW = Math.round(NEAR.w / RES), LH = Math.round(NEAR.d / RES); // land.png の 1 点の大きさと、縦横の点の数

// --- 色（sRGB の 0〜1）。季節ごと ---
// con 針葉樹・dec 落葉樹・evg 常緑の広葉樹・grass 草むら・mown 刈った芝・paddy 田（paddy2 = 一部の田の別の状態。mix = その割合）
// soil 畑の土・crop 畑の作物（cover = 作物のある畑の割合）・rowP / rowU = 足元で見える田・畑のうねの濃さ
export const PAL = {
  spring: { con: [0.17, 0.31, 0.15], dec: [0.44, 0.58, 0.22], evg: [0.21, 0.36, 0.15], grass: [0.40, 0.52, 0.22], mown: [0.44, 0.57, 0.24], paddy: [0.42, 0.50, 0.52], paddy2: [0.42, 0.34, 0.25], mix: 0.3, soil: [0.45, 0.36, 0.26], crop: [0.34, 0.50, 0.20], cover: 0.35, rowP: 0.3, rowU: 0.35 },
  summer: { con: [0.16, 0.29, 0.14], dec: [0.24, 0.40, 0.14], evg: [0.20, 0.34, 0.14], grass: [0.30, 0.46, 0.16], mown: [0.36, 0.53, 0.19], paddy: [0.36, 0.55, 0.17], paddy2: [0.31, 0.50, 0.16], mix: 0.4, soil: [0.44, 0.35, 0.25], crop: [0.24, 0.44, 0.14], cover: 0.6, rowP: 0.2, rowU: 0.35 },
  autumn: { con: [0.17, 0.28, 0.14], dec: [0.68, 0.40, 0.14], evg: [0.20, 0.32, 0.14], grass: [0.52, 0.50, 0.25], mown: [0.56, 0.54, 0.28], paddy: [0.74, 0.62, 0.25], paddy2: [0.60, 0.52, 0.33], mix: 0.5, soil: [0.45, 0.36, 0.26], crop: [0.36, 0.48, 0.18], cover: 0.4, rowP: 0.25, rowU: 0.3 },
  winter: { con: [0.17, 0.26, 0.14], dec: [0.44, 0.37, 0.29], evg: [0.19, 0.29, 0.14], grass: [0.62, 0.54, 0.34], mown: [0.69, 0.60, 0.39], paddy: [0.56, 0.48, 0.32], paddy2: [0.48, 0.40, 0.28], mix: 0.5, soil: [0.47, 0.38, 0.28], crop: [0.36, 0.46, 0.22], cover: 0.15, rowP: 0.3, rowU: 0.3 },
};
const FIX = { bare: [0.60, 0.55, 0.47], yard: [0.55, 0.53, 0.47], road: [0.37, 0.37, 0.38], water: [0.24, 0.35, 0.38], dirt: [0.52, 0.44, 0.33] };
const LAKE = [0.38, 0.49, 0.56];
const inRect = (x, z, r, pad = 0) => Math.abs(x - r.x) < r.hw + pad && Math.abs(z - r.z) < r.hl + pad;
const mix3 = (a, b, t, out = [0, 0, 0]) => { for (let k = 0; k < 3; k++) out[k] = a[k] + (b[k] - a[k]) * t; return out; };

// --- 地面の色を作るシェーダー：地面の種類と区画から、2 m ごとの色を 1 枚の絵に描く（季節を変えるたびに描き直す） ---
const BAKE_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const BAKE_FRAG = `
uniform sampler2D landMap; uniform sampler2D parcelMap; uniform sampler2D detailMap; uniform sampler2D decidMap;
uniform vec4 uNear;
uniform vec3 cCon; uniform vec3 cDec; uniform vec3 cGrass; uniform vec3 cMown; uniform vec3 cPaddy; uniform vec3 cPaddy2; uniform vec3 cSoil; uniform vec3 cCrop;
uniform vec3 cBare; uniform vec3 cYard; uniform vec3 cRoad; uniform vec3 cWater; uniform vec3 cDirt;
uniform float uMix; uniform float uCover;
varying vec2 vUv;
void main() {
  vec2 w = uNear.xy + vUv * uNear.zw;
  vec3 L = floor(texture2D(landMap, vUv).rgb * 255.0 + 0.5);
  float cls = L.r, id = L.g * 256.0 + L.b;
  vec3 P = texture2D(parcelMap, (vec2(mod(id, 256.0), floor(id / 256.0)) + 0.5) / 256.0).rgb;
  float kind = floor(P.g * 255.0 + 0.5), rnd = P.b, rnd2 = fract(rnd * 13.0 + 0.37), rnd3 = fract(rnd * 29.0 + 0.11);
  float n1 = texture2D(detailMap, w / 3000.0).r, n2 = texture2D(detailMap, w / 700.0).r, n3 = texture2D(detailMap, w / 250.0).r;
  float dec = texture2D(decidMap, vUv).r;
  vec3 c;
  if (cls < 0.5) {
    // 森：上から見た木のてっぺんの色。木 1 本ぶんくらいの大きさのむらを付ける
    c = mix(cCon, cDec, clamp(dec * (0.5 + n2), 0.0, 1.0)) * (0.66 + 0.6 * n3);
  } else if (cls < 1.5) {
    c = cGrass * (0.84 + 0.32 * n2);
  } else if (cls < 2.5) {
    if (kind < 0.5) c = mix(cPaddy, cPaddy2, step(rnd, uMix));
    else if (kind < 1.5) c = mix(cSoil, mix(cSoil, cCrop, 0.78), step(rnd2, uCover));
    else if (kind < 2.5) c = cGrass * 1.06;
    else c = mix(cGrass, cSoil, 0.3);
    c *= (0.88 + 0.24 * rnd3) * (0.95 + 0.1 * n3);
  } else if (cls < 3.5) {
    c = cBare * (0.84 + 0.32 * n2);
  } else if (cls < 4.5) {
    // 家のまわり：砂利・土の庭に、ところどころ植え込み
    c = mix(cYard * (0.9 + 0.2 * n3), cGrass * 0.9, smoothstep(0.5, 0.62, n3 * 0.6 + n2 * 0.4));
  } else if (cls < 5.5) {
    c = cRoad;
  } else if (cls < 6.5) {
    c = cWater;
  } else if (cls < 7.5) {
    c = cMown * (0.92 + 0.16 * n2);
  } else {
    c = cDirt * (0.9 + 0.2 * n3);
  }
  c *= 0.93 + 0.14 * n1;
  gl_FragColor = vec4(c, 1.0);
}`;

// --- 地面のシェーダー（描いた色の絵を貼り、足元だけ、うね・ざらつきを足す） ---
const GROUND_PARS = `
uniform sampler2D detailMap; uniform sampler2D landMap; uniform sampler2D parcelMap; uniform sampler2D photoMap;
uniform vec2 uRow; uniform vec4 uPhoto;
varying vec3 vWPos; varying float vMix; varying vec3 vFar;`;
const GROUND_FRAG = `
  float dist = length(vWPos - cameraPosition);
  float dn = texture2D(detailMap, vWPos.xz * 0.83).r * 0.5 + texture2D(detailMap, vWPos.xz * 0.19).r * 0.5;
  float dn2 = texture2D(detailMap, vWPos.xz * 3.7).r;
#ifdef USE_MAP
  vec3 tc = texture2D(map, vMapUv).rgb;
  float nearK = 1.0 - smoothstep(90.0, 260.0, dist);
  float rough = 0.7;
  if (uPhoto.z > 0.0) {
    // 見た目「航空写真」：作りものの色のかわりに、写真をそのまま貼る
    tc = texture2D(photoMap, (vWPos.xz - uPhoto.xy) / uPhoto.zw).rgb;
  } else if (nearK > 0.0) {
    vec3 L = floor(texture2D(landMap, vMapUv).rgb * 255.0 + 0.5);
    if (abs(L.r - 2.0) < 0.5) {
      // 田畑：区画ごとの向きに、うね（稲の列・畑の畝）を出す
      float id = L.g * 256.0 + L.b;
      vec3 P = texture2D(parcelMap, (vec2(mod(id, 256.0), floor(id / 256.0)) + 0.5) / 256.0).rgb;
      float a = P.r * 3.14159265, kind = floor(P.g * 255.0 + 0.5);
      float sp = kind < 0.5 ? 0.6 : 1.2, amp = kind < 0.5 ? uRow.x : kind < 1.5 ? uRow.y : 0.0;
      float r = dot(vWPos.xz, vec2(-sin(a), cos(a))) / sp;
      float s = cos(6.2831853 * r) * (1.0 - smoothstep(0.2, 0.5, fwidth(r)));
      tc *= 1.0 + s * amp * nearK;
    } else if (abs(L.r - 5.0) < 0.5) rough = 0.25;
  }
#else
  vec3 tc = vFar;
  float rough = 0.5;
#endif
  // 足元で見たときの細かいざらつき
  tc *= 1.0 + rough * ((dn - 0.5) * 0.9 * (1.0 - smoothstep(15.0, 180.0, dist)) + (dn2 - 0.5) * 0.7 * (1.0 - smoothstep(4.0, 40.0, dist)));
#ifdef PATCH
  diffuseColor.a *= vMix;
#else
  #ifdef USE_MAP
  tc = mix(tc, vFar, vMix);
  #endif
#endif
  diffuseColor.rgb *= pow(max(tc, 0.0), vec3(2.2));`;

function groundMaterial(shared, { map = null, patch = false } = {}) {
  const own = { photoMap: { value: null }, uPhoto: { value: new THREE.Vector4(0, 0, 0, 0) } }; // 写真（この材質が貼る 1 枚）と、その範囲 [x0, z0, 幅, 奥行]。幅 0 = 貼らない
  const mat = new THREE.MeshLambertMaterial({ map, transparent: patch, polygonOffset: patch, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, own);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMix;\nattribute vec3 aFar;\nvarying vec3 vWPos; varying float vMix; varying vec3 vFar;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvMix = aMix;\nvFar = aFar;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${patch ? '#define PATCH' : ''}\n${GROUND_PARS}`)
      .replace('#include <map_fragment>', GROUND_FRAG);
  };
  mat.customProgramCacheKey = () => `ground3-${patch ? 'patch' : map ? 'near' : 'far'}`;
  mat.userData.photo = own;
  return mat;
}

function makeDetailTexture() {
  const N = 256, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d'), img = g.createImageData(N, N), r = rng(3);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const n = 0.45 * vnoise(i / 8, j / 8) + 0.3 * vnoise(i / 3 + 40, j / 3) + 0.25 * r();
    const k = (j * N + i) * 4, v = Math.floor(n * 255);
    img.data[k] = img.data[k + 1] = img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 落葉樹の多さの絵（20 m ごと）。森の色づけに使う
function makeDecidTexture() {
  const w = Math.round(NEAR.w / 20), h = Math.round(NEAR.d / 20), data = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = decidAt(NEAR.x0 + (i + 0.5) * NEAR.w / w, NEAR.z0 + (j + 0.5) * NEAR.d / h) * 255;
  const t = new THREE.DataTexture(data, w, h, THREE.RedFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// --- Blender で作った形（木・建物）---
// public/models/trees.glb・buildings.glb（scripts/blender/trees.py・buildings.py が作る）。どれも大きさ 1 で、置くときに引きのばす
// 頂点の色の 4 つ目が 1 の所は「明るさ」（1 つごとの色 = 季節の葉の色・壁の色に掛ける。ファイルには半分の値で入っている）、0 の所は決まった色（幹・窓・土台）
async function loadShapes(url) {
  const out = {};
  (await new GLTFLoader().loadAsync(url)).scene.traverse((o) => { if (o.isMesh) out[o.name] = o.geometry; });
  return out;
}
// 細かさのちがう形の入れ替え：大きさは変えず、画面の点をまばらに抜いて溶けこませる（縮んだり生えたりしない）
// fadeIn / fadeOut = 頂点シェーダーの式（0〜1。instanceMatrix から遠さを出す）。fadeIn が 0→1 で現れ、fadeOut が 0→1 で消える。
// 入れ替える 2 つの形に同じ式を fadeIn と fadeOut で渡すと、抜く点がちょうど裏返しになり、重なりも穴もできない
function lodFade(sh, { uniforms = {}, pars = '', fadeIn = '1.0', fadeOut = '0.0', vertex = '' } = {}) {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
varying float vLodIn; varying float vLodOut;
${pars}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vLodIn = ${fadeIn}; vLodOut = ${fadeOut};
      transformed *= step(0.001, vLodIn) * step(vLodOut, 0.999); // すっかり消えているものは描かない
      ${vertex}`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying float vLodIn; varying float vLodOut;`)
    .replace('void main() {', `void main() {
      float lodDither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 0.998 + 0.001;
      if (vLodIn <= lodDither || vLodOut > lodDither) discard;`);
}
// lod = lodFade に渡すもの（遠さで出し入れする）
function paintMaterial(key, { side = THREE.FrontSide, ...lod } = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side });
  mat.onBeforeCompile = (sh) => {
    lodFade(sh, lod);
    sh.vertexShader = sh.vertexShader
      .replace('#include <color_vertex>', `#include <color_vertex>
        #ifdef USE_INSTANCING_COLOR
          vColor = vec4(mix(color.rgb, color.rgb * 2.0 * instanceColor.rgb, color.a), 1.0);
        #else
          vColor = vec4(mix(color.rgb, color.rgb * 2.0, color.a), 1.0);
        #endif`);
  };
  mat.customProgramCacheKey = () => 'paint-' + key;
  return mat;
}

// 切妻屋根（高さ 1・幅 1・奥行 1。棟は奥行の向き）
function roofGeometry() {
  const a = [-0.5, 0, -0.5], b = [0.5, 0, -0.5], c = [0.5, 0, 0.5], d = [-0.5, 0, 0.5], e = [0, 1, -0.5], f = [0, 1, 0.5];
  const tri = [a, e, b, c, f, d, a, d, f, a, f, e, b, e, f, b, f, c];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
  g.computeVertexNormals();
  return g;
}
// かまぼこ形（ビニールハウス。高さ 1・幅 1・奥行 1）
function tunnelGeometry() {
  const g = new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1, false, 0, Math.PI);
  g.rotateZ(Math.PI / 2).rotateY(Math.PI / 2); // 軸を奥行の向きに、ふくらみを上に
  g.scale(1, 2, 1);
  return g;
}

// 絵を読みこむ（番号をそのまま使うので、色の変換・ぼかしをしない）
async function loadData(url) {
  const t = await new THREE.TextureLoader().loadAsync(url);
  t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.premultiplyAlpha = false;
  t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}
function pixels(img, w, h) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, w, h).data;
}

// 景色を作る（地面の種類の絵を読みこむので、できるまで待つ）
export async function buildScenery(parent, renderer, season) {
  const scene = new THREE.Group();
  const base = import.meta.env.BASE_URL + 'terrain/';
  const models = import.meta.env.BASE_URL + 'models/';
  const [landTex, parcelTex, TG, BG] = await Promise.all([loadData(base + 'land.png'), loadData(base + 'parcels.png'), loadShapes(models + 'trees.glb'), loadShapes(models + 'buildings.glb')]);

  // --- 地面の種類を場所から引けるようにする（草・木・家が使う） ---
  const LC = new Uint8Array(LW * LH), LI = new Uint16Array(LW * LH);
  {
    const d = pixels(landTex.image, LW, LH);
    for (let k = 0; k < LW * LH; k++) { LC[k] = d[k * 4]; LI[k] = d[k * 4 + 1] * 256 + d[k * 4 + 2]; }
  }
  const PT = pixels(parcelTex.image, 256, 256);
  const lk = (x, z) => Math.min(LH - 1, Math.max(0, Math.floor((z - NEAR.z0) / RES))) * LW + Math.min(LW - 1, Math.max(0, Math.floor((x - NEAR.x0) / RES)));
  const inNear = (x, z) => x > NEAR.x0 && x < NEAR.x0 + NEAR.w && z > NEAR.z0 && z < NEAR.z0 + NEAR.d;
  // 地面の種類（LAND の番号）
  const landAt = (x, z) => (inNear(x, z) ? LC[lk(x, z)] : forestAt(x, z) > 0.5 ? LAND.FOREST : LAND.GRASS);
  // 建物までの距離（m。2 m のます目ごと、BLD_GAP m まで）。木と足元の草を、建物（屋根の軒を入れた形）に重ねないために使う
  // 描く建物と同じものだけ（離陸台・着陸場の中の建物は描かないので入れない）。形は地図の向きのある四角
  const BLD_GAP = 10, BLD_EAVE = 0.7, bldDist = new Map(), bldNear = new Map(), bldRects = [];
  const bKey = (i, j) => i * 65536 + j;
  for (const [bx, bz, bw, bd, deg] of MAPVEC.builds) {
    if (ALL.some((st) => Math.hypot(bx - st.launch.x, bz - st.launch.z) < 70 || inRect(bx, bz, st.field, 6))) continue;
    const a = -deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), hw = bw / 2 + BLD_EAVE, hd = bd / 2 + BLD_EAVE, R = Math.hypot(hw, hd) + BLD_GAP, b = bldRects.length;
    bldRects.push({ bx, bz, ca, sa, hw, hd });
    for (let j = Math.floor((bz - R) / 2); j <= Math.floor((bz + R) / 2); j++) for (let i = Math.floor((bx - R) / 2); i <= Math.floor((bx + R) / 2); i++) {
      const rx = (i + 0.5) * 2 - bx, rz = (j + 0.5) * 2 - bz, u = Math.abs(rx * ca - rz * sa) - hw, v = Math.abs(rx * sa + rz * ca) - hd;
      const dd = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - 1.42; // ます目の中のいちばん近い所まで（半径 1.42 m ぶん引く）
      if (dd >= BLD_GAP) continue;
      const k = bKey(i, j), o = bldDist.get(k);
      if (o === undefined || dd < o) { bldDist.set(k, dd); bldNear.set(k, b); }
    }
  }
  // 地点から、いちばん近い建物（軒まで）の中か（足元の草用。ます目より細かく見る）
  const insideBuilding = (x, z) => {
    const k = bKey(Math.floor(x / 2), Math.floor(z / 2));
    if (!(bldDist.get(k) < 0)) return false;
    const { bx, bz, ca, sa, hw, hd } = bldRects[bldNear.get(k)], rx = x - bx, rz = z - bz;
    return Math.abs(rx * ca - rz * sa) < hw && Math.abs(rx * sa + rz * ca) < hd;
  };
  const nearBuilding = (x, z) => bldDist.get(bKey(Math.floor(x / 2), Math.floor(z / 2))) ?? BLD_GAP;
  // 足元に生えるもの：out = { kind: 'none' | 'mown' | 'rough' | 'rice' | 'crop', col: [r, g, b], ang: うねの向き, sp: うねの間隔, h: 丈 }
  function coverAt(x, z, out = { kind: 'none', col: [0, 0, 0], ang: 0, sp: 0, h: 0 }) {
    const P = PAL[season], k = lk(x, z), c = inNear(x, z) ? LC[k] : LAND.FOREST;
    out.kind = 'none'; out.sp = 0;
    if (insideBuilding(x, z)) return out; // 建物の中・軒の下には生やさない
    if (c === LAND.MOWN) { out.kind = 'mown'; mix3(P.mown, P.mown, 0, out.col); out.h = 0.16; }
    else if (c === LAND.GRASS) { out.kind = 'rough'; mix3(P.grass, P.grass, 0, out.col); out.h = 0.55; }
    else if (c === LAND.FIELD) {
      const id = LI[k], kind = PT[id * 4 + 1], rnd = PT[id * 4 + 2] / 255, rnd2 = (rnd * 13 + 0.37) % 1;
      out.ang = PT[id * 4] / 255 * Math.PI;
      if (kind === 0) { // 田：春は水に植えたばかりの苗、夏は青い稲、秋は実った稲か刈りあと、冬は刈りあと
        const second = rnd <= P.mix;
        out.kind = 'rice'; out.sp = 0.6;
        mix3(second ? P.paddy2 : P.paddy, P.crop, season === 'spring' ? 1 : 0, out.col);
        out.h = season === 'spring' ? (second ? 0 : 0.14) : season === 'summer' ? 0.5 : season === 'autumn' ? (second ? 0.1 : 0.7) : 0.08;
        if (out.h === 0) out.kind = 'none';
      } else if (kind === 1) {
        if (rnd2 <= P.cover) { out.kind = 'crop'; out.sp = 1.2; mix3(P.crop, P.crop, 0, out.col); out.h = 0.32; }
      } else { out.kind = 'rough'; mix3(P.grass, P.grass, 0, out.col); out.h = kind === 3 ? 0.25 : 0.5; }
    }
    return out;
  }

  // --- 地面の色の絵を描く（季節ごと） ---
  const detail = makeDetailTexture(), decid = makeDecidTexture();
  const rt = new THREE.WebGLRenderTarget(LW, LH, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  rt.texture.colorSpace = THREE.NoColorSpace; // 色は地面のシェーダーの中で直す
  rt.texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const V3 = (a) => new THREE.Vector3(...a);
  const bakeMat = new THREE.ShaderMaterial({
    vertexShader: BAKE_VERT, fragmentShader: BAKE_FRAG, depthTest: false, depthWrite: false,
    uniforms: {
      landMap: { value: landTex }, parcelMap: { value: parcelTex }, detailMap: { value: detail }, decidMap: { value: decid },
      uNear: { value: new THREE.Vector4(NEAR.x0, NEAR.z0, NEAR.w, NEAR.d) },
      cCon: { value: V3([0, 0, 0]) }, cDec: { value: V3([0, 0, 0]) }, cGrass: { value: V3([0, 0, 0]) }, cMown: { value: V3([0, 0, 0]) },
      cPaddy: { value: V3([0, 0, 0]) }, cPaddy2: { value: V3([0, 0, 0]) }, cSoil: { value: V3([0, 0, 0]) }, cCrop: { value: V3([0, 0, 0]) },
      cBare: { value: V3(FIX.bare) }, cYard: { value: V3(FIX.yard) }, cRoad: { value: V3(FIX.road) }, cWater: { value: V3(FIX.water) }, cDirt: { value: V3(FIX.dirt) },
      uMix: { value: 0 }, uCover: { value: 0 },
    },
  });
  const bakeScene = new THREE.Scene(), bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bakeMat);
  bakeQuad.frustumCulled = false;
  bakeScene.add(bakeQuad);
  function bake() {
    const P = PAL[season], u = bakeMat.uniforms;
    u.cCon.value.fromArray(P.con); u.cDec.value.fromArray(P.dec); u.cGrass.value.fromArray(P.grass); u.cMown.value.fromArray(P.mown);
    u.cPaddy.value.fromArray(P.paddy); u.cPaddy2.value.fromArray(P.paddy2); u.cSoil.value.fromArray(P.soil); u.cCrop.value.fromArray(P.crop);
    u.uMix.value = P.mix; u.uCover.value = P.cover;
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(bakeScene, bakeCam);
    renderer.setRenderTarget(prev);
  }

  // 遠くの色：森の割合で、森の色と平野の色（田・草・土をまぜたもの）をまぜる
  const tmp = [0, 0, 0], tmp2 = [0, 0, 0];
  function farColor(x, z, h, out) {
    if (h < 0.6) { out[0] = LAKE[0]; out[1] = LAKE[1]; out[2] = LAKE[2]; return out; }
    const P = PAL[season], f = forestAt(x, z), n = 1 + 0.1 * fbm(x / 700, z / 700, 2);
    mix3(P.con, P.dec, decidAt(x, z) * 0.6, tmp);
    for (let k = 0; k < 3; k++) tmp2[k] = 0.45 * P.paddy[k] + 0.2 * P.grass[k] + 0.15 * P.soil[k] + 0.2 * FIX.yard[k];
    for (let k = 0; k < 3; k++) out[k] = (tmp2[k] + (tmp[k] * 0.95 - tmp2[k]) * f) * n;
    return out;
  }

  const shared = { detailMap: { value: detail }, landMap: { value: landTex }, parcelMap: { value: parcelTex }, uRow: { value: new THREE.Vector2() } };

  // --- 近く：10 m ごとの網 ---
  const col = [0, 0, 0], nearMat = groundMaterial(shared, { map: rt.texture }), nearTiles = [];
  const H10 = new Float32Array(NEAR.nx * NEAR.nz); // 網の頂点の高さ（道などを網にぴったり乗せるのに使う）
  // 細かい網の下になる所。少し下げて、細かい網が必ず上に見えるようにする
  const under = (x, z) => PATCHES.some((q) => Math.min(x - q.x0, q.x0 + q.size - x, z - q.z0, q.z0 + q.size - z) > 52);
  const setUv = (uv, i, x, z) => uv.setXY(i, (x - NEAR.x0) / NEAR.w, (z - NEAR.z0) / NEAR.d);
  // 4×3 に分けて作る（見えていない所を描かずにすむ）
  const TX = 4, TZ = 3, sx = (NEAR.nx - 1) / TX, sz = (NEAR.nz - 1) / TZ, tw = NEAR.w / TX, td = NEAR.d / TZ;
  for (let tz = 0; tz < TZ; tz++) for (let tx = 0; tx < TX; tx++) {
    const g = new THREE.PlaneGeometry(tw, td, sx, sz);
    g.rotateX(-Math.PI / 2);
    g.translate(NEAR.x0 + (tx + 0.5) * tw, 0, NEAR.z0 + (tz + 0.5) * td);
    const p = g.attributes.position, nrm = g.attributes.normal, uv = g.attributes.uv;
    const aMix = new Float32Array(p.count), aFar = new Float32Array(p.count * 3);
    const edgeVerts = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = heightAt(x, z), e = 5;
      setUv(uv, i, x, z);
      H10[Math.round((z - NEAR.z0) / NEAR.step) * NEAR.nx + Math.round((x - NEAR.x0) / NEAR.step)] = h;
      p.setY(i, under(x, z) ? h - 3 : h);
      const nx = heightAt(x - e, z) - heightAt(x + e, z), nz = heightAt(x, z - e) - heightAt(x, z + e), l = Math.hypot(nx, 2 * e, nz);
      nrm.setXYZ(i, nx / l, 2 * e / l, nz / l);
      const inside = Math.min(x - NEAR.x0, NEAR.x0 + NEAR.w - x, z - NEAR.z0, NEAR.z0 + NEAR.d - z);
      aMix[i] = 1 - smoothstep(0, 350, inside);
      if (aMix[i] > 0) edgeVerts.push(i);
    }
    g.setAttribute('aMix', new THREE.BufferAttribute(aMix, 1));
    g.setAttribute('aFar', new THREE.BufferAttribute(aFar, 3));
    g.computeBoundingSphere();
    const near = new THREE.Mesh(g, nearMat);
    near.receiveShadow = true;
    scene.add(near);
    nearTiles.push({ g, p, aFar, edgeVerts });
  }

  // --- 離陸場・着陸場：3 m ごとの網（田んぼの段・道の盛り上がりが出る） ---
  const PN = 200;
  for (const q of PATCHES) {
    const pg = new THREE.PlaneGeometry(q.size, q.size, PN, PN);
    pg.rotateX(-Math.PI / 2);
    pg.translate(q.x0 + q.size / 2, 0, q.z0 + q.size / 2);
    const pp = pg.attributes.position, pn = pg.attributes.normal, puv = pg.attributes.uv, mixA = new Float32Array(pp.count);
    q.H = new Float32Array((PN + 1) * (PN + 1)); q.step = q.size / PN;
    for (let i = 0; i < pp.count; i++) {
      const x = pp.getX(i), z = pp.getZ(i), e = 1.5, h = heightAt(x, z);
      setUv(puv, i, x, z);
      pp.setY(i, h);
      q.H[Math.round((z - q.z0) / q.step) * (PN + 1) + Math.round((x - q.x0) / q.step)] = h;
      const nx = heightAt(x - e, z) - heightAt(x + e, z), nz = heightAt(x, z - e) - heightAt(x, z + e), l = Math.hypot(nx, 2 * e, nz);
      pn.setXYZ(i, nx / l, 2 * e / l, nz / l);
      mixA[i] = smoothstep(0, 40, Math.min(x - q.x0, q.x0 + q.size - x, z - q.z0, q.z0 + q.size - z));
    }
    pg.setAttribute('aMix', new THREE.BufferAttribute(mixA, 1));
    pg.setAttribute('aFar', new THREE.BufferAttribute(new Float32Array(pp.count * 3), 3));
    pg.computeBoundingSphere();
    q.mat = groundMaterial(shared, { map: rt.texture, patch: true });
    const m = new THREE.Mesh(pg, q.mat);
    m.receiveShadow = true;
    m.renderOrder = 1;
    scene.add(m);
  }
  // 描いている網の面の高さ（三角形の中は平ら。heightAt はなめらかな曲面なので、少しずれる）。道・川・ターゲットはこれに乗せる
  function tri(H, nx, fx, fz) {
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz, o = iz * nx + ix;
    const a = H[o], d = H[o + 1], b = H[o + nx], c = H[o + nx + 1];
    return u + v <= 1 ? a + u * (d - a) + v * (b - a) : c + (1 - u) * (b - c) + (1 - v) * (d - c);
  }
  function meshH(x, z) {
    for (const q of PATCHES) {
      const inside = Math.min(x - q.x0, q.x0 + q.size - x, z - q.z0, q.z0 + q.size - z);
      if (inside > 20) return tri(q.H, PN + 1, Math.min(PN - 1e-3, (x - q.x0) / q.step), Math.min(PN - 1e-3, (z - q.z0) / q.step));
    }
    const fx = (x - NEAR.x0) / NEAR.step, fz = (z - NEAR.z0) / NEAR.step;
    if (fx < 0 || fz < 0 || fx >= NEAR.nx - 1 || fz >= NEAR.nz - 1) return heightAt(x, z);
    return tri(H10, NEAR.nx, fx, fz);
  }

  // --- 遠く：粗い網（近くの範囲の内側は下げて隠す） ---
  const fg = new THREE.PlaneGeometry(FAR.size, FAR.size, FAR.seg, FAR.seg);
  fg.rotateX(-Math.PI / 2);
  fg.translate(NEAR.cx, 0, NEAR.cz);
  const fp = fg.attributes.position, fFar = new Float32Array(fp.count * 3);
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i), z = fp.getZ(i), h = heightAt(x, z);
    const inside = Math.abs(x - NEAR.cx) < NEAR.w / 2 - 20 && Math.abs(z - NEAR.cz) < NEAR.d / 2 - 20;
    fp.setY(i, inside ? h - 60 : h);
  }
  fg.setAttribute('aFar', new THREE.BufferAttribute(fFar, 3));
  fg.setAttribute('aMix', new THREE.BufferAttribute(new Float32Array(fp.count), 1));
  fg.computeVertexNormals();
  scene.add(new THREE.Mesh(fg, groundMaterial(shared)));

  // --- 道・川：網に沿わせた帯。950 m ほどの区画ごとにまとめる ---
  const BX = 8, BZ = 6, blockOf = (x, z) => Math.min(BZ - 1, Math.max(0, Math.floor((z - NEAR.z0) / NEAR.d * BZ))) * BX + Math.min(BX - 1, Math.max(0, Math.floor((x - NEAR.x0) / NEAR.w * BX)));
  const strips = () => Array.from({ length: BX * BZ }, () => ({ pos: [], col: [], idx: [] }));
  const modelOnly = []; // 作りものの見た目のときだけ描くもの（道・川の帯。写真には道も川も写っている）
  // a = [（先頭に from 個の別の値）, x, z, x, z, …]、w = 幅、lift = 網からの高さ、c = 色
  function ribbon(set, a, from, w, lift, c, step = 7) {
    const P = [];
    for (let i = from; i + 3 < a.length; i += 2) {
      const ax = a[i], az = a[i + 1], bx = a[i + 2], bz = a[i + 3], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
      for (let k = 0; k < n; k++) P.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
    }
    P.push([a[a.length - 2], a[a.length - 1]]);
    if (P.length < 2 || !P.some(([x, z]) => inNear(x, z))) return;
    const B = set[blockOf(P[P.length >> 1][0], P[P.length >> 1][1])], base0 = B.pos.length / 3;
    for (let i = 0; i < P.length; i++) {
      const [x, z] = P[i], [px, pz] = P[Math.max(0, i - 1)], [qx, qz] = P[Math.min(P.length - 1, i + 1)];
      const l = Math.hypot(qx - px, qz - pz) || 1, nx = -(qz - pz) / l * w / 2, nz = (qx - px) / l * w / 2;
      B.pos.push(x + nx, meshH(x + nx, z + nz) + lift, z + nz, x - nx, meshH(x - nx, z - nz) + lift, z - nz);
      B.col.push(...c, ...c);
      if (i) { const o = base0 + i * 2; B.idx.push(o - 2, o - 1, o, o, o - 1, o + 1); }
    }
  }
  function addStrips(set, mat, order) {
    for (const B of set) {
      if (!B.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
      g.setIndex(B.idx);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true; m.renderOrder = order;
      scene.add(m);
      modelOnly.push(m);
    }
  }
  const lin = (c, k = 1) => new THREE.Color().setRGB(c[0] * k, c[1] * k, c[2] * k, THREE.SRGBColorSpace).toArray();
  {
    const roads = strips(), lines = strips(), water = strips();
    MAPVEC.rivers.forEach((r) => ribbon(water, r, 0, 2.2, 0.05, lin(FIX.water, 0.95)));
    MAPVEC.roads.forEach((r, n) => {
      const w = r[0], kind = r[1], u = hash(n, 71);
      if (kind === 2) return; // トンネル
      // 細い農道の一部は砂利道、徒歩道は土
      const c = kind === 1 ? lin(FIX.dirt) : w < 3 && u < 0.4 ? lin([0.56, 0.53, 0.47], 0.9 + 0.2 * u) : lin(FIX.road, 0.92 + 0.16 * u);
      ribbon(roads, r, 2, w, 0.09, c);
      if (w >= 7) ribbon(lines, r, 2, 0.16, 0.12, lin([0.86, 0.86, 0.84]));
    });
    const off = (f) => ({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
    addStrips(water, new THREE.MeshLambertMaterial(off(-2)), 2);
    addStrips(roads, new THREE.MeshLambertMaterial(off(-3)), 3);
    addStrips(lines, new THREE.MeshLambertMaterial(off(-4)), 4);
    // 山頂の、道の西側の舗装した広場
    const pts = SUMMIT_PAD, pos = [], idx = [];
    let cx = 0, cz = 0;
    for (const [x, z] of pts) { cx += x / pts.length; cz += z / pts.length; }
    pos.push(cx, meshH(cx, cz) + 0.09, cz);
    pts.forEach(([x, z], i) => { pos.push(x, meshH(x, z) + 0.09, z); idx.push(0, 1 + (i + 1) % pts.length, 1 + i); });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const pad = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(...FIX.road, THREE.SRGBColorSpace), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    pad.receiveShadow = true; pad.renderOrder = 3;
    scene.add(pad);
    modelOnly.push(pad);
  }

  // --- 木 ---
  // 木の形は Blender で作ったもの（TG）。葉は裏からも見える（枝の段の下・葉のかたまりのすき間）ので両面を描く
  // 木は、全体に決まった格子（6.5 m ごと）の上に生える。どの細かさで描いても同じ場所・同じ大きさなので、
  // 近づいて細かい木に入れ替わっても、それまで見えていた所が急に隠れない：
  //   ・全体の木（遠くからも見える）：格子の木のうち 6 本に 1 本。面の少ない形
  //   ・中ほどの木（機体から MID_R m まで）：残りの木。面の少ない形。遠いほどまばらに描き、MID_R で 0（だんだん森が濃くなる）
  //   ・そばの木（機体から 330 m まで）：全部。細かい形。この範囲では上の 2 つを消す
  //   ・足元の木（HERO_R m まで。地面から 150 m より低いときだけ）：いちばん細かい形。この範囲では「そばの木」を消す
  // 段の入れ替えは、大きさを変えずに溶けこませる（lodFade）
  const HERO_R = 50, uHero = { value: new THREE.Vector3(0, 0, 1e6) };
  const MID_R = 900, MID_FADE = 250, FAR_SHARE = 0.16, SMALL_R = 300; // SMALL_R = 庭木・果樹を細かい形で描く遠さ
  const uFocus = { value: new THREE.Vector3(0, 0, 1e6) }, uMid = { value: new THREE.Vector3(0, 0, 1e6) };
  const dist = (u) => `distance(instanceMatrix[3].xz, ${u}.xz)`;
  const tHero = `smoothstep(${(HERO_R - 8).toFixed(1)}, ${HERO_R.toFixed(1)}, ${dist('uHero')})`; // 0 = 足元の木、1 = そばの木
  const tNear = `smoothstep(215.0, 255.0, ${dist('uFocus')})`;                                       // 0 = そばの木、1 = 遠く用・中ほどの木
  const tMid = `smoothstep(${(MID_R - MID_FADE).toFixed(1)}, ${MID_R.toFixed(1)}, ${dist('uMid')})`;  // 0 = 中ほどの木が全部ある、1 = 遠く用だけ
  const tSmall = `smoothstep(${(SMALL_R - 40).toFixed(1)}, ${SMALL_R.toFixed(1)}, ${dist('uMid')})`;
  const U = { uniforms: { uHero, uFocus, uMid }, pars: 'uniform vec3 uHero; uniform vec3 uFocus; uniform vec3 uMid;' };
  const treeMatHero = paintMaterial('tree-hero', { side: THREE.DoubleSide, ...U, fadeOut: tHero });
  const treeMatNear = paintMaterial('tree-near', { side: THREE.DoubleSide, ...U, fadeIn: tHero, fadeOut: tNear });
  const treeMatMid = paintMaterial('tree-mid', { ...U, fadeIn: tNear, fadeOut: tMid });
  const treeMatFar = paintMaterial('tree-far', { ...U, fadeIn: tNear, vertex: `transformed.xz *= 1.0 + 0.3 * ${tMid};` }); // 中ほどの木が無い所では、少し太らせて森のすき間を埋める
  const smallMatNear = paintMaterial('small-near', { side: THREE.DoubleSide, ...U, fadeOut: tSmall });
  const smallMatFar = paintMaterial('small-far', { ...U, fadeIn: tSmall });
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), V = new THREE.Vector3(), C = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0);
  // 木 1 本の種類・大きさ・色（場所から決まる。u1〜u4 は 0〜1 の乱数）
  function treeAt(x, z, u1, u2, u3, u4) {
    const dec = decidAt(x, z);
    const deciduous = u1 < dec * 0.85, broad = deciduous || u1 > 0.82; // 落葉樹 / 常緑の広葉樹 / 針葉樹
    const ht = broad ? 8.5 + u2 * 5.5 : 11.5 + u2 * 7, rad = broad ? ht * (0.32 + u3 * 0.12) : ht * (0.15 + u3 * 0.05);
    return { broad, deciduous, ht, rad, tone: 0.92 + u4 * 0.3, hue: u3 };
  }
  // 木の色：季節の色に、1 本ごとの明るさと色味のばらつき。地面の森の色より少し明るい（木のてっぺんは日が当たっている）
  function treeColor(t, out) {
    const P = PAL[season], b = t.deciduous ? P.dec : t.broad ? P.evg : P.con, k = t.tone * 1.12, w = (t.hue - 0.5) * 0.16;
    return out.setRGB(Math.min(1, b[0] * k * (1 + w)), Math.min(1, b[1] * k), Math.min(1, b[2] * k * (1 - w)), THREE.SRGBColorSpace);
  }
  const place = (mesh, n, x, z, t, yaw) => {
    V.set(x, heightAt(x, z) - 0.4, z); S.set(t.rad, t.ht, t.rad);
    mesh.setMatrixAt(n, M.compose(V, Q.setFromAxisAngle(UP, yaw), S));
  };

  // 木の枝葉が建物（軒まで）にかぶらないか。枝葉の広がりの 9 割まで離れていればよい（すこし触れるくらいは許す）
  const treeClear = (t) => nearBuilding(t.x, t.z) > t.rad * 0.9;
  // 格子の 1 点の木（森でなければ null。建物にかぶる木も null）。rank = 0〜1 の番号（小さいものだけが「全体の木」になる）
  const CELL = 6.5;
  function latticeTree(gi, gj) {
    const x = (gi + hash(gi, gj)) * CELL, z = (gj + hash(gj + 91, gi)) * CELL;
    if (!inNear(x, z) || hash(gi + 17, gj + 5) > forestMask(x, z)) return null;
    const t = { x, z, yaw: hash(gj, gi + 3) * 6.28, rank: hash(gi + 3, gj + 29), ...treeAt(x, z, hash(gi, gj + 33), hash(gi + 41, gj), hash(gi + 7, gj + 77), hash(gi + 59, gj + 13)) };
    return treeClear(t) ? t : null;
  }
  // 全体の木（遠くからも見える。面の少ない形）
  const farTrees = [];
  for (let gj = Math.floor(NEAR.z0 / CELL); gj <= (NEAR.z0 + NEAR.d) / CELL; gj++) for (let gi = Math.floor(NEAR.x0 / CELL); gi <= (NEAR.x0 + NEAR.w) / CELL; gi++) {
    if (hash(gi + 3, gj + 29) >= FAR_SHARE) continue;
    const t = latticeTree(gi, gj);
    if (t) farTrees.push(t);
  }
  // 950 m ほどの区画ごとに分ける（見えていない区画を描かずにすむ）
  const farMesh = [];
  {
    const byBlock = Array.from({ length: BX * BZ * 2 }, () => []);
    for (const t of farTrees) byBlock[blockOf(t.x, t.z) * 2 + (t.broad ? 1 : 0)].push(t);
    byBlock.forEach((list, k) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(k % 2 ? TG.broadFar : TG.coniferFar, treeMatFar, list.length);
      list.forEach((t, n) => place(mesh, n, t.x, t.z, t, t.yaw));
      mesh.userData.list = list;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      farMesh.push(mesh);
    });
  }
  // 庭木と果樹園の木（低い木。森の木とちがって、そばでも消さない）
  const smallTrees = [];
  {
    // 果樹園：区画の中に、うねの向きに 7 m おきに並べる
    const seen = new Set();
    for (let j = 2; j < LH; j += 3) for (let i = 2; i < LW; i += 3) {
      const k = j * LW + i;
      if (LC[k] !== LAND.FIELD || PT[LI[k] * 4 + 1] !== 3) continue;
      const x = NEAR.x0 + (i + 0.5) * RES, z = NEAR.z0 + (j + 0.5) * RES, a = PT[LI[k] * 4] / 255 * Math.PI, ca = Math.cos(a), sa = Math.sin(a);
      const gu = Math.round((x * ca + z * sa) / 7), gv = Math.round((-x * sa + z * ca) / 7), key = `${LI[k]},${gu},${gv}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const tx = (gu * ca - gv * sa) * 7, tz2 = (gu * sa + gv * ca) * 7;
      if (!inNear(tx, tz2) || LC[lk(tx, tz2)] !== LAND.FIELD || LI[lk(tx, tz2)] !== LI[k] || nearBuilding(tx, tz2) < 2.6) continue;
      smallTrees.push({ x: tx, z: tz2, yaw: hash(gu, gv) * 6.28, ht: 3.2 + hash(gv, gu) * 1.4, rad: 2.2 + hash(gu + 9, gv) * 0.8, deciduous: true, broad: true, tone: 0.95 + 0.2 * hash(gu, gv + 5), hue: hash(gv + 2, gu) });
    }
    // 庭木：家のそばに 0〜3 本
    MAPVEC.builds.forEach(([bx, bz, bw, bd, , code], n) => {
      if (code !== 3101 || bw * bd > 260) return;
      const count = Math.floor(hash(n, 3) * 3.6);
      for (let t = 0; t < count; t++) {
        const a = hash(n, 11 + t) * 6.28, r = Math.max(bw, bd) / 2 + 3 + hash(n, 21 + t) * 6, x = bx + Math.cos(a) * r, z = bz + Math.sin(a) * r;
        if (!inNear(x, z) || LC[lk(x, z)] !== LAND.YARD) continue;
        const dec = hash(n, 31 + t) < 0.45, tree = { x, z, yaw: a, ht: 3.5 + hash(n, 41 + t) * 5, rad: 1.6 + hash(n, 51 + t) * 2.2, deciduous: dec, broad: true, tone: 0.9 + 0.25 * hash(n, 61 + t), hue: hash(n, 71 + t) };
        if (treeClear(tree)) smallTrees.push(tree); // となりの家・自分の家の軒にかぶる庭木はやめる
      }
    });
  }
  const smallMesh = [], smallNear = [];
  {
    const byBlock = Array.from({ length: BX * BZ }, () => []);
    for (const t of smallTrees) byBlock[blockOf(t.x, t.z)].push(t);
    for (const list of byBlock) {
      if (!list.length) continue;
      const box = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
      for (const t of list) { box.x0 = Math.min(box.x0, t.x); box.x1 = Math.max(box.x1, t.x); box.z0 = Math.min(box.z0, t.z); box.z1 = Math.max(box.z1, t.z); }
      for (const near of [false, true]) {
        const mesh = new THREE.InstancedMesh(near ? TG.small : TG.smallFar, near ? smallMatNear : smallMatFar, list.length);
        list.forEach((t, n) => place(mesh, n, t.x, t.z, t, t.yaw));
        mesh.userData.list = list;
        mesh.castShadow = !near; // 影は遠く用の形から（そばでも落ちる。形を消しても影は残る）
        mesh.computeBoundingSphere();
        scene.add(mesh);
        smallMesh.push(mesh);
        if (near) { mesh.visible = false; smallNear.push({ mesh, ...box }); }
      }
    }
  }
  function colorTrees() {
    for (const mesh of [...farMesh, ...smallMesh]) {
      mesh.userData.list.forEach((t, n) => mesh.setColorAt(n, treeColor(t, C)));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  // そばの木（機体のまわり 330 m。100 m ごとの区画）と、中ほどの木（MID_R m まで。300 m ごとの区画）。区画ごとに作ったり消したりする
  const CH = 100, MCH = 300, chunks = new Map(), mids = new Map();
  // size m の区画 (cx, cz) に入る格子の木。pick(t) が true のものだけ
  function makeChunk(cx, cz, size, mid) {
    const lists = [[], []];
    for (let gj = Math.floor(cz * size / CELL) - 1; gj <= (cz + 1) * size / CELL; gj++) for (let gi = Math.floor(cx * size / CELL) - 1; gi <= (cx + 1) * size / CELL; gi++) {
      if (mid && hash(gi + 3, gj + 29) < FAR_SHARE) continue;
      const t = latticeTree(gi, gj);
      if (t && Math.floor(t.x / size) === cx && Math.floor(t.z / size) === cz) lists[t.broad ? 1 : 0].push(t);
    }
    const meshes = lists.map((list, k) => {
      if (!list.length) return null;
      const mesh = new THREE.InstancedMesh(mid ? (k ? TG.broadFar : TG.coniferFar) : (k ? TG.broad : TG.conifer), mid ? treeMatMid : treeMatNear, list.length);
      list.forEach((t, m) => { place(mesh, m, t.x, t.z, t, t.yaw); mesh.setColorAt(m, treeColor(t, C)); });
      mesh.castShadow = !mid;
      mesh.computeBoundingSphere();
      scene.add(mesh);
      return mesh;
    }).filter(Boolean);
    return { meshes };
  }
  function dropChunk(map, key) {
    for (const m of map.get(key).meshes) { scene.remove(m); m.dispose(); }
    map.delete(key);
  }
  // focus のまわりで、まだ無い区画（近い順）。reach = 区画の中心までの距離の上限
  function missing(map, focus, size, reach) {
    const fx = focus.x / size - 0.5, fz = focus.z / size - 0.5, n = Math.ceil(reach / size) + 1, want = [];
    for (let j = Math.floor(fz) - n; j <= Math.floor(fz) + n + 1; j++) for (let i = Math.floor(fx) - n; i <= Math.floor(fx) + n + 1; i++) {
      const d = Math.hypot(i - fx, j - fz) * size;
      if (d < reach && !map.has(`${i},${j}`)) want.push([d, i, j]);
    }
    return want.sort((a, b) => a[0] - b[0]);
  }
  function prune(map, focus, size, reach) {
    const fx = focus.x / size - 0.5, fz = focus.z / size - 0.5;
    for (const key of map.keys()) {
      const [i, j] = key.split(',').map(Number);
      if (Math.hypot(i - fx, j - fz) * size > reach) dropChunk(map, key);
    }
  }
  // 足元の木：2 つの入れもの（スギ・広葉樹）に、見ている所のまわりの木を入れ直す（8 m 動くごと）
  const HERO_CAP = 320, heroAt = new THREE.Vector3(0, 0, 1e6);
  const heroMesh = [TG.coniferHero, TG.broadHero].map((g) => {
    const m = new THREE.InstancedMesh(g, treeMatHero, HERO_CAP);
    m.setColorAt(0, C.setRGB(1, 1, 1));
    m.count = 0; m.frustumCulled = false; m.castShadow = true;
    scene.add(m);
    return m;
  });
  function updateHero(focus) {
    if (focus.y - heightAt(focus.x, focus.z) > 150) { // 高い所からは見分けがつかないので出さない
      if (heroAt.z < 1e5) { heroMesh.forEach((m) => { m.count = 0; }); heroAt.set(0, 0, 1e6); uHero.value.set(0, 0, 1e6); }
      return;
    }
    if (Math.hypot(focus.x - heroAt.x, focus.z - heroAt.z) > 8) {
      heroAt.copy(focus);
      const n = [0, 0], R = HERO_R + 10;
      for (let gj = Math.floor((focus.z - R) / CELL) - 1; gj <= (focus.z + R) / CELL; gj++) for (let gi = Math.floor((focus.x - R) / CELL) - 1; gi <= (focus.x + R) / CELL; gi++) {
        const t = latticeTree(gi, gj), k = t?.broad ? 1 : 0;
        if (!t || Math.hypot(t.x - focus.x, t.z - focus.z) > R || n[k] >= HERO_CAP) continue;
        place(heroMesh[k], n[k], t.x, t.z, t, t.yaw);
        heroMesh[k].setColorAt(n[k]++, treeColor(t, C));
      }
      heroMesh.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; });
    }
    uHero.value.copy(focus);
  }
  const NEAR_REACH = 330, MID_REACH = MID_R + MCH * 0.71;
  // focus のまわりの区画をそろえる。1 回に作るのは、そば 2 つ・中ほど 1 つまで（止まって見えないように）。all = true なら全部いちどに
  function update(focus, all = false) {
    const want = missing(chunks, focus, CH, NEAR_REACH), wantM = missing(mids, focus, MCH, MID_REACH);
    for (const [, i, j] of all ? want : want.slice(0, 2)) chunks.set(`${i},${j}`, makeChunk(i, j, CH, false));
    for (const [, i, j] of all ? wantM : wantM.slice(0, 1)) mids.set(`${i},${j}`, makeChunk(i, j, MCH, true));
    // そばの区画がそろうまでは、遠く用の木を残しておく
    if (all || want.length <= 2) uFocus.value.copy(focus); else if (want.length > 12) uFocus.value.set(0, 0, 1e6);
    uMid.value.copy(focus);
    updateHero(focus);
    for (const b of smallNear) b.mesh.visible = Math.hypot(Math.max(b.x0 - focus.x, 0, focus.x - b.x1), Math.max(b.z0 - focus.z, 0, focus.z - b.z1)) < SMALL_R + 10;
    updateBuildings(focus);
    prune(chunks, focus, CH, 430);
    prune(mids, focus, MCH, MID_REACH + 400);
  }

  // --- 建物：地図の建物の形（位置・大きさ・向き）から。屋根・壁の色は作りもの ---
  // 見ている所から BLD_R m までは Blender で作った形（窓・戸・軒・土台のある家。BG）、その先は箱と三角屋根。同じ場所・同じ大きさで入れ替える
  const BLD_R = 800, uBld = { value: new THREE.Vector3(0, 0, 1e6) }, bldBlocks = [];
  const bldLod = { uniforms: { uBld }, pars: 'uniform vec3 uBld;' }, tBld = `smoothstep(${(BLD_R - 80).toFixed(1)}, ${BLD_R.toFixed(1)}, distance(instanceMatrix[3].xz, uBld.xz))`; // 0 = そば用、1 = 遠く用
  function updateBuildings(focus) {
    uBld.value.copy(focus);
    for (const b of bldBlocks) b.group.visible = Math.hypot(Math.max(b.x0 - focus.x, 0, focus.x - b.x1), Math.max(b.z0 - focus.z, 0, focus.z - b.z1)) < BLD_R + 20;
  }
  {
    const ROOFS = [[0.27, 0.28, 0.31], [0.27, 0.28, 0.31], [0.33, 0.34, 0.36], [0.2, 0.22, 0.27], [0.4, 0.3, 0.24], [0.5, 0.27, 0.22], [0.25, 0.36, 0.5], [0.3, 0.4, 0.33], [0.55, 0.56, 0.57]];
    const WALLS = [[0.9, 0.88, 0.82], [0.84, 0.8, 0.72], [0.93, 0.93, 0.9], [0.7, 0.62, 0.5], [0.78, 0.78, 0.76], [0.6, 0.5, 0.4]];
    const houses = [], sheds = [], tunnels = [];
    MAPVEC.builds.forEach(([x, z, w0, d0, deg, code], n) => {
      if (ALL.some((st) => Math.hypot(x - st.launch.x, z - st.launch.z) < 70 || inRect(x, z, st.field, 6))) return; // 離陸台は別に作る
      let w = w0, d = d0, a = -deg * Math.PI / 180; // w の向き（x–z 平面で deg 度）→ Y 軸まわりの回転
      if (w > d) { w = d0; d = w0; a += Math.PI / 2; } // 奥行（棟の向き）を長いほうに
      const item = { x, z, w, d, a, n };
      if (code === 3111) (d > 14 && w < 12 ? tunnels : sheds).push(item); else houses.push(item);
    });
    const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    // 遠く用の材質：見ている所のそばでは消す（影は落としたまま）。入れ替えは大きさを変えずに溶けこませる
    const farMat = (opt = {}) => {
      const mat = new THREE.MeshLambertMaterial(opt);
      mat.onBeforeCompile = (sh) => lodFade(sh, { ...bldLod, fadeIn: tBld });
      mat.customProgramCacheKey = () => 'bld-far';
      return mat;
    };
    const wall = new THREE.InstancedMesh(box, farMat(), houses.length + sheds.length);
    const roof = new THREE.InstancedMesh(roofGeometry(), farMat({ side: THREE.DoubleSide }), houses.length);
    const flat = new THREE.InstancedMesh(box, farMat(), Math.max(1, sheds.length));
    const tun = new THREE.InstancedMesh(tunnelGeometry(), farMat({ color: new THREE.Color().setRGB(0.9, 0.92, 0.9, THREE.SRGBColorSpace), side: THREE.DoubleSide }), Math.max(1, tunnels.length));
    // そば用：区画ごと・形ごとに並べる。add(形の名前, 場所, 高さ, 向き, 大きさ, 色)
    const bldMat = paintMaterial('bld', { side: THREE.DoubleSide, ...bldLod, fadeOut: tBld });
    const lots = Array.from({ length: BX * BZ }, () => ({}));
    const add = (kind, x, y, z, a, sx, sy, sz, c) => {
      const list = (lots[blockOf(x, z)][kind] ||= []);
      list.push({ m: new THREE.Matrix4().compose(V.set(x, y, z), Q.setFromAxisAngle(UP, a), S.set(sx, sy, sz)), c: c.clone(), x, z });
    };
    flat.count = sheds.length; tun.count = tunnels.length;
    wall.castShadow = roof.castShadow = tun.castShadow = true;
    const rgb = (c, k = 1) => C.setRGB(c[0] * k, c[1] * k, c[2] * k, THREE.SRGBColorSpace);
    houses.forEach(({ x, z, w, d, a, n }, i) => {
      const big = w * d > 300, u = hash(n, 5), two = !big && w * d > 85 && u > 0.35, hh = big ? 4 + u * 2 : two ? 5.4 + u : 2.9 + u * 0.8, h = heightAt(x, z) - 0.4;
      const rh = big ? w * 0.12 : w * 0.28 + 0.4;
      Q.setFromAxisAngle(UP, a);
      wall.setMatrixAt(i, M.compose(V.set(x, h, z), Q, S.set(w, hh + 0.4, d)));
      wall.setColorAt(i, rgb(big ? WALLS[4] : WALLS[Math.floor(hash(n, 7) * WALLS.length)], 0.85 + 0.15 * hash(n, 9)));
      roof.setMatrixAt(i, M.compose(V.set(x, h + hh + 0.4, z), Q, S.set(w + 1, rh, d + 0.8)));
      // そば用：大きな窓のある側（形の +x）を南に向ける。寄棟は 3 軒に 1 軒
      const an = Math.sin(a) > 0.01 ? a + Math.PI : a, hip = !big && hash(n, 17) < 0.32;
      add(big ? 'wallBig' : two ? 'wall2' : 'wall1', x, h, z, an, w, hh + 0.4, d, C);
      if (!hip) add('gable', x, h + hh + 0.4, z, an, w, rh * 0.97, d, C);
      roof.setColorAt(i, rgb(big ? ROOFS[8] : ROOFS[Math.floor(hash(n, 13) * (ROOFS.length - 1))], 0.85 + 0.25 * hash(n, 15)));
      add(hip ? 'roofHip' : 'roofGable', x, h + hh + 0.4, z, an, w * 1.12 + 0.3, rh, d * 1.06 + 0.3, C);
    });
    sheds.forEach(({ x, z, w, d, a, n }, i) => {
      const h = heightAt(x, z) - 0.3, hh = 2.5 + hash(n, 5) * 0.8;
      Q.setFromAxisAngle(UP, a);
      // 壁のない建物（車庫・物置・畜舎）：柱のかわりに少し小さい暗い箱と、薄い屋根
      wall.setMatrixAt(houses.length + i, M.compose(V.set(x, h, z), Q, S.set(w * 0.9, hh, d * 0.9)));
      wall.setColorAt(houses.length + i, rgb([0.42, 0.4, 0.37], 0.8 + 0.3 * hash(n, 9)));
      flat.setMatrixAt(i, M.compose(V.set(x, h + hh, z), Q, S.set(w + 0.5, 0.25, d + 0.5)));
      flat.setColorAt(i, rgb(ROOFS[hash(n, 13) < 0.5 ? 8 : 6], 0.85 + 0.2 * hash(n, 15)));
      add('shed', x, h, z, Math.sin(a) > 0.01 ? a + Math.PI : a, w + 0.3, hh + 0.25, d + 0.3, C); // 開いている側（形の +x）を南に
    });
    tunnels.forEach(({ x, z, w, d, a }, i) => {
      Q.setFromAxisAngle(UP, a);
      tun.setMatrixAt(i, M.compose(V.set(x, heightAt(x, z) - 0.1, z), Q, S.set(w, Math.min(3.2, w * 0.3), d)));
      add('tunnel', x, heightAt(x, z) - 0.1, z, a, w, Math.min(3.2, w * 0.3), d, rgb([0.9, 0.92, 0.9], 0.9 + 0.1 * hash(i, 3)));
    });
    lots.forEach((lot) => {
      const group = new THREE.Group(), b = { group, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
      for (const [kind, list] of Object.entries(lot)) {
        const mesh = new THREE.InstancedMesh(BG[kind], bldMat, list.length);
        list.forEach((it, k) => {
          mesh.setMatrixAt(k, it.m); mesh.setColorAt(k, it.c);
          b.x0 = Math.min(b.x0, it.x); b.x1 = Math.max(b.x1, it.x); b.z0 = Math.min(b.z0, it.z); b.z1 = Math.max(b.z1, it.z);
        });
        mesh.computeBoundingSphere();
        group.add(mesh);
      }
      if (!group.children.length) return;
      group.visible = false;
      scene.add(group);
      bldBlocks.push(b);
    });
    for (const m of [wall, roof, flat, tun]) { m.computeBoundingSphere(); scene.add(m); }
  }

  // --- ターゲット ---
  {
    const mat = new THREE.MeshLambertMaterial({ color: '#e8742f', polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    for (const st of ALL) {
      for (const [a, b] of [[9, 11], [3, 4.5]]) {
        const g = new THREE.RingGeometry(a, b, 48, 2);
        g.rotateX(-Math.PI / 2);
        g.translate(st.target.x, 0, st.target.z);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) p.setY(i, meshH(p.getX(i), p.getZ(i)) + 0.12);
        g.computeVertexNormals();
        const ring = new THREE.Mesh(g, mat);
        ring.receiveShadow = true;
        ring.renderOrder = 5;
        scene.add(ring);
      }
    }
  }

  // 季節を変える：地面の色の絵を描き直し、遠くの色・木の色を変える
  function setSeason(name) {
    season = PAL[name] ? name : 'winter';
    const P = PAL[season];
    shared.uRow.value.set(P.rowP, P.rowU);
    bake();
    for (let i = 0; i < fp.count; i++) { farColor(fp.getX(i), fp.getZ(i), heightAt(fp.getX(i), fp.getZ(i)), col); fFar.set(col, i * 3); }
    fg.attributes.aFar.needsUpdate = true;
    for (const { g, p, aFar, edgeVerts } of nearTiles) {
      for (const i of edgeVerts) { farColor(p.getX(i), p.getZ(i), heightAt(p.getX(i), p.getZ(i)), col); aFar.set(col, i * 3); }
      g.attributes.aFar.needsUpdate = true;
    }
    colorTrees();
    for (const key of [...chunks.keys()]) dropChunk(chunks, key); // そばの木・中ほどの木は作り直す
    for (const key of [...mids.keys()]) dropChunk(mids, key);
    heroAt.set(0, 0, 1e6); // 足元の木も入れ直す
  }
  // 見た目を切り替える：'model' = 作りもの、'photo' = 国土地理院の航空写真を地面に貼る（木・建物は立体のまま）
  // 写真は初めて切り替えたときに読みこむ（4 枚で 5 MB ほど）。写真は季節で変わらない
  let look = 'model', photos = null;
  async function setLook(name) {
    look = name === 'photo' ? 'photo' : 'model';
    if (look === 'photo' && !photos) {
      const load = async (n) => {
        const t = await new THREE.TextureLoader().loadAsync(`${base}photo-${n}.jpg`);
        t.colorSpace = THREE.NoColorSpace; t.flipY = false; // 色は地面のシェーダーの中で直す。絵の上 = 北
        t.anisotropy = renderer.capabilities.getMaxAnisotropy();
        return t;
      };
      photos = await Promise.all(['near', ...PATCHES.map((q) => q.photo)].map(load));
    }
    const on = look === 'photo';
    const set = (mat, tex, x0, z0, w, d) => { mat.userData.photo.photoMap.value = on ? tex : null; mat.userData.photo.uPhoto.value.set(x0, z0, on ? w : 0, d); };
    set(nearMat, photos?.[0], NEAR.x0, NEAR.z0, NEAR.w, NEAR.d);
    PATCHES.forEach((q, i) => set(q.mat, photos?.[i + 1], q.x0, q.z0, q.size, q.size));
    for (const m of modelOnly) m.visible = !on;
    return look;
  }

  setSeason(season);
  parent.add(scene);

  return {
    group: scene, update, setSeason, setLook, landAt, coverAt, meshH, get season() { return season; }, get look() { return look; },
    counts: () => ({ far: farTrees.length, small: smallTrees.length, chunks: chunks.size, mids: mids.size, builds: MAPVEC.builds.length }),
  };
}
