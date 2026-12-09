import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { heightAt, normalAt, canopyAt, setSite, SITES, TARGET, NEAR, fbm } from './terrain.js';
import { buildScenery } from './scenery.js';
import { Grass } from './grass.js';
import { Flight, GP, setHarness, setSeason } from './physics.js';
import { settings, loadSettings, saveSettings, HARNESS, SEASONS, WIND_DIRS, windRelative } from './settings.js';
import { buildProps } from './props.js';
import { Wind, windAngle } from './wind.js';
import { Windsock } from './windsock.js';
import { createGlider, EYE } from './glider.js';
import { WindAudio } from './audio.js';
import { People } from './people.js';
import { Pins, PIN_COLORS } from './pins.js';
import { F3 } from './falcon3.js';
import { loadModels, makeEnv } from './models.js';

const $ = (id) => document.getElementById(id);

// --- 描画の準備 ---
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.55;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#b4c4d0', 0.000075);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.05, 40000);

loadSettings();
setSite(settings.site);
// 午後の太陽（南西の空）。高さは季節で変わる：冬は低く、夏は高い
const SUN_BEARING = 215 * Math.PI / 180;
const sunVec = (v, el) => { const e = el * Math.PI / 180; return v.set(Math.sin(SUN_BEARING) * Math.cos(e), Math.sin(e), -Math.cos(SUN_BEARING) * Math.cos(e)); };
const sunDir = sunVec(new THREE.Vector3(), SEASONS[settings.season].sunEl);
const sky = new Sky();
sky.scale.setScalar(30000);
const su = sky.material.uniforms;
su.turbidity.value = 5.5;
su.rayleigh.value = 1.4;
su.mieCoefficient.value = 0.006;
su.mieDirectionalG.value = 0.86;
su.sunPosition.value.copy(sunDir);
scene.add(sky);

scene.add(new THREE.HemisphereLight('#c9dbec', '#46553a', 1.5));
const sun = new THREE.DirectionalLight('#fff0da', 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 2000 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.4;
scene.add(sun, sun.target);

// --- 世界 ---
const wind = new Wind();
const flight = new Flight(heightAt, normalAt, canopyAt);
const MODELS = await loadModels(makeEnv(renderer)); // Blender で作ったモデル（体・骨組み・人・車）。金属とガラスには空が映る
const glider = createGlider(MODELS, undefined, sunDir, settings.harness);
scene.add(glider);
const audio = new WindAudio();
let socks = [];
let terrain = null, grass = null, people = null, pins = null;
// いま何をしているか：fly = 機体と一緒（構え・助走・飛行・着地）、walk = 機体を置いて歩いている、map = 地図にピンを刺している
let mode = 'fly';
let curSite = settings.site;
let camInit = false;

// 設定を世界に反映する（ハーネス・季節・風）
function applySettings() {
  setHarness(settings.harness);
  glider.userData.setHarness(settings.harness);
  setSeason(settings.season);
  if (terrain && terrain.season !== settings.season) { terrain.setSeason(settings.season); grass.setSeason(settings.season); }
  sunVec(sunDir, SEASONS[settings.season].sunEl);
  su.sunPosition.value.copy(sunDir);
  if (SITES[settings.site] && settings.site !== curSite) { curSite = settings.site; setSite(curSite); flight.reset(); camInit = false; people?.setSite(curSite); pins?.setLanding(TARGET.x, TARGET.z); }
  if (terrain && terrain.look !== settings.look) terrain.setLook(settings.look); // 写真は読みこんでから切り替わる
  wind.baseSpeed = settings.windSpeed;
  wind.baseAngle = windAngle(settings.windFrom - SITES[curSite].launch.bearing); // windFrom = 風が来る方位（北から時計回り）。windAngle は離陸場の正面からの角度で受け取る
  wind.update(0);
}
applySettings();

let ready = false;
// 景色を作る（地面の地図を読みこむので少しかかる）。季節・見た目を変えたときは作り直さず、色だけ変える
function buildWorld() {
  ready = false;
  $('loading').hidden = false;
  $('start').hidden = true;
  setTimeout(async () => {
    terrain = await buildScenery(scene, renderer, settings.season);
    grass = new Grass(scene, terrain, settings.season);
    {
      buildProps(scene, terrain);
      // 吹き流し：東・西それぞれ、離陸場の横、離陸場の下の斜面、着陸場
      const at = [];
      for (const st of Object.values(SITES)) {
        const L = st.launch, F = st.field;
        at.push([L.x + L.dir.x * 2 - L.dir.z * 14, L.z + L.dir.z * 2 + L.dir.x * 14], [L.x + L.dir.x * 38 + L.dir.z * 13, L.z + L.dir.z * 38 - L.dir.x * 13], [F.x - F.hw - 6, F.z + F.hl - 25]);
      }
      socks = at.map(([x, z]) => new Windsock(scene, x, heightAt(x, z) - 0.2, z));
      people = new People(scene, terrain.meshH);
      people.setSite(curSite);
      pins = new Pins(scene, terrain.meshH);
      pins.setLanding(TARGET.x, TARGET.z);
      renderPins();
      if (settings.look !== 'model') await terrain.setLook(settings.look);
      reset();
    }
    ready = true;
    $('loading').hidden = true;
    $('start').hidden = false;
  }, 30);
}
buildWorld();

// --- 飛ぶ前の設定（タイトル画面） ---
function seg(id, key, items) {
  const box = $(id);
  box.innerHTML = items.map(([v, label]) => `<button type="button" data-v="${v}">${label}</button>`).join('');
  const mark = () => box.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(settings[key])));
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || settings[key] === b.dataset.v) { b?.blur(); return; }
    settings[key] = b.dataset.v;
    b.blur();
    mark(); saveSettings(); applySettings(); notes();
    if (key === 'site') windOptions(); // 離陸場が変わると、向かい風になる方位も変わる
  });
  mark();
}
function notes() {
  const se = SEASONS[settings.season];
  $('opt-season-note').textContent = `気温 ${se.temp}℃・空気の密度 ${se.rho.toFixed(2)} kg/m³${se.rho >= 1.2 ? '（濃くて浮きやすい）' : se.rho < 1.15 ? '（薄くて浮きにくい）' : ''}`;
  const w = settings.windSpeed;
  $('opt-wspd-val').textContent = `${w.toFixed(1)} m/s${w >= 9 ? '　構えたまま吹き飛ばされるおそれ' : w >= 6.5 ? '　構えているだけで翼があおられる' : ''}`;
  $('opt-site-note').textContent = settings.site === 'west' ? '尾根から西の斜面へ出て、西 LD へ（約 2.8 km）' : '尾根から東の斜面へ出て、東ランディングへ（約 2.8 km）';
  $('opt-harness-note').textContent = settings.harness === 'floater' ? '講習生用。脚が外に出る（抵抗が少し大きい）' : '脚まで袋に入る（抵抗が小さい）';
  $('opt-look-note').textContent = settings.look === 'photo' ? '国土地理院の航空写真を地面に貼る（木と建物は立体。季節では変わらない）' : '写真と地図から作った景色（田畑・道・川が季節で変わる）';
}
seg('opt-site', 'site', Object.entries(SITES).map(([k, v]) => [k, v.name]));
seg('opt-harness', 'harness', [['floater', 'フローター'], ['pod', 'ハング']]);
seg('opt-season', 'season', Object.entries(SEASONS).map(([k, v]) => [k, v.name]));
seg('opt-look', 'look', [['model', '作りもの'], ['photo', '航空写真']]);
// 風向：16 方位。選んだ離陸場から見てどちらからの風かも、かっこに書く（離陸場を変えたら書き直す）
function windOptions() {
  $('opt-wdir').innerHTML = WIND_DIRS.map(([d, name]) => `<option value="${d}">${name}（${windRelative(d, SITES[settings.site].launch.bearing)}）</option>`).join('');
  $('opt-wdir').value = String(settings.windFrom);
}
windOptions();
$('opt-wdir').addEventListener('change', (e) => { settings.windFrom = Number(e.target.value); e.target.blur(); saveSettings(); applySettings(); });
$('opt-wspd').value = String(settings.windSpeed);
$('opt-wspd').addEventListener('input', (e) => { settings.windSpeed = Number(e.target.value); saveSettings(); applySettings(); notes(); });
$('opt-wspd').addEventListener('change', (e) => e.target.blur());
notes();

// --- 入力 ---
const keys = new Set();
let camMode = 'chase';
let timeScale = 1;
let mouseCtl = false;
const mouse = { x: 0, y: 0 };
// 見回す：ドラッグで視線を動かす（マウス操作中は右ドラッグ）。V で正面に戻す
// 主観では頭の向き。後ろ・横からの視点では、機体のまわりをぐるりと回る（ホイールで近づく・離れる）
const look = { yaw: 0, pitch: 0, drag: false, x: 0, y: 0, zoom: 1 };
addEventListener('mousemove', (e) => {
  const r = 0.3 * Math.min(innerWidth, innerHeight);
  mouse.x = Math.max(-1, Math.min(1, (e.clientX - innerWidth / 2) / r));
  mouse.y = Math.max(-1, Math.min(1, (e.clientY - innerHeight / 2) / r));
  if (look.drag) {
    if (mode === 'walk') { // 歩いているときは、ぐるりと見回せる
      walker.yaw -= (e.clientX - look.x) * 0.004;
      walker.pitch = Math.max(-1.4, Math.min(1.4, walker.pitch - (e.clientY - look.y) * 0.004));
    } else {
      look.yaw -= (e.clientX - look.x) * 0.004;
      look.pitch -= (e.clientY - look.y) * 0.004;
      if (camMode === 'pilot') { look.yaw = Math.max(-2.7, Math.min(2.7, look.yaw)); look.pitch = Math.max(-1.25, Math.min(1.5, look.pitch)); }
      else look.pitch = Math.max(-1.3, Math.min(1.35, look.pitch)); // 真上・真下の手前まで
    }
    look.x = e.clientX; look.y = e.clientY;
  }
});
addEventListener('mousedown', (e) => {
  if (!$('title').hidden || mode === 'map' || e.target.closest('#result .card')) return;
  if (e.button === 2 || (e.button === 0 && (!mouseCtl || mode === 'walk'))) { look.drag = true; look.x = e.clientX; look.y = e.clientY; }
});
addEventListener('mouseup', () => { look.drag = false; });
addEventListener('wheel', (e) => {
  if (!$('title').hidden || mode !== 'fly' || camMode === 'pilot' || e.target.closest('#result .card')) return;
  look.zoom = Math.max(0.3, Math.min(8, look.zoom * Math.exp(e.deltaY * 0.0012)));
}, { passive: true });
addEventListener('contextmenu', (e) => { if ($('title').hidden) e.preventDefault(); });

// タイトル → 離陸場に立つ（ここから風にあおられる）→ Space で走り出す
function standOnLaunch() {
  if (!ready || $('title').hidden) return;
  audio.start();
  $('title').hidden = true;
  reset();
}
$('start').addEventListener('click', standOnLaunch);
addEventListener('keydown', (e) => {
  if (e.target.classList?.contains('pin-name')) { if (e.code === 'Escape' || e.code === 'Enter') e.target.blur(); return; } // ピンの名前を打っている間
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (!ready) return;
  if (mode === 'map') { if (e.code === 'Escape') closeMap(); return; }
  if (!$('title').hidden) {
    if (e.code === 'Space' || e.code === 'Enter') standOnLaunch();
    return;
  }
  if (e.code === 'Space' && flight.state === 'ready' && mode === 'fly') flight.startRun();
  if (e.code === 'KeyE') { if (mode === 'walk') backToGlider(); else enterWalk(); }
  // 歩いているとき、前へ（W・↑）をすばやく 2 回押すと走る（前へ進むのをやめるまで）
  if (mode === 'walk' && (e.code === 'KeyW' || e.code === 'ArrowUp') && !e.repeat) {
    const now = performance.now();
    if (now - walker.lastFwd < 300) walker.sprint = true;
    walker.lastFwd = now;
  }
  if (e.code === 'Escape') { $('title').hidden = false; $('hud').hidden = true; reset(); }
  if (e.code === 'KeyV') { look.yaw = 0; look.pitch = 0; look.zoom = 1; showMsg('視点を元に戻しました', 1.2); }
  if (e.code === 'KeyR') reset();
  if (e.code === 'KeyT') { timeScale = timeScale === 1 ? 2 : timeScale === 2 ? 4 : 1; showMsg(`時間 ×${timeScale}`, 1.5); }
  if (e.code === 'KeyC') { camMode = camMode === 'chase' ? 'pilot' : camMode === 'pilot' ? 'side' : 'chase'; look.yaw = 0; look.pitch = 0; showMsg({ chase: '後ろからの視点', pilot: 'パイロットの視点', side: '横からの視点' }[camMode], 1.5); }
  if (e.code === 'KeyF') { mouseCtl = !mouseCtl; showMsg(mouseCtl ? 'マウス操作：マウスの位置 ＝ 体の位置（上 = 前へ引き込む）' : 'マウス操作を切りました', 3); }
  if (e.code === 'KeyM') showMsg(audio.toggleMute() ? '音を消しました' : '音を出しました', 1.5);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); look.drag = false; });

function readInput() {
  let roll = 0, pitch = 0;
  if (mode !== 'fly') return { roll, pitch };
  if (keys.has('ArrowLeft') || keys.has('KeyA')) roll -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) roll += 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) pitch += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) pitch -= 1;
  if (mouseCtl) { roll += mouse.x; pitch += mouse.y; }
  const gp = navigator.getGamepads?.()[0];
  if (gp) {
    const dz = (v) => (Math.abs(v) < 0.12 ? 0 : v);
    roll += dz(gp.axes[0]); pitch += dz(gp.axes[1]);
  }
  return { roll: Math.max(-1, Math.min(1, roll)), pitch: Math.max(-1, Math.min(1, pitch)) };
}

let msgTimer = 0;
function showMsg(t, sec = 3) { $('msg').textContent = t; msgTimer = sec; }

const HELP = {
  fly: '← → 体を左右へ（旋回）　↓ 押し出し（減速・フレア）　↑ 引き込み（加速）　F マウス操作　C 視点　ドラッグ 見回す・回りこむ　ホイール 近づく　V 正面　T 早送り　M 音　E 歩く　R やり直し　Esc 設定',
  walk: 'W A S D 歩く　W 2 回・Shift 走る　Space 跳ぶ　ドラッグ・← → 見回す　E 機体に戻る　M 音　R やり直し　Esc 設定',
};
const READY_MSG = 'Space で走り出す　（← → で翼を水平に保つ）　E で機体を置いて歩く';
function setMode(m) {
  mode = m;
  glider.userData.pilot.visible = glider.userData.rigging.visible = m !== 'walk';
  $('hud').classList.toggle('walk', m === 'walk');
  $('help').textContent = HELP[m === 'walk' ? 'walk' : 'fly'];
  camInit = false; headInit = false;
}

function reset() {
  flight.reset();
  if (mode === 'walk') setMode('fly');
  camInit = false;
  $('result').hidden = true;
  resultTimer = 0;
  look.yaw = 0; look.pitch = 0;
  terrain?.update(flight.pos, true); // 離陸場のまわりの木を、見える前にそろえておく
  if (!$('title').hidden || mode === 'map') return;
  $('hud').hidden = false;
  showMsg(READY_MSG, 99);
}

// --- 歩いて見て回る（離陸場で機体を置いて／着陸したあとで） ---
// x, z = 立っている所、y = 足もとの高さ、yaw・pitch = 見ている向き、from = 歩きはじめたときの機体の状態
const walker = { x: 0, y: 0, z: 0, vy: 0, yaw: 0, pitch: 0, bob: 0, from: 'ready', pos: new THREE.Vector3(), sprint: false, lastFwd: -1e9, run: 0 };
const park = { pos: new THREE.Vector3(), q: new THREE.Quaternion() };
const BAR = new THREE.Vector3(0, -F3.frameH, F3.frameApex - F3.frameRake), TAIL = new THREE.Vector3(0, 0, F3.keelLen - F3.hang);
// 機体を台の上に置く：ベースバー（車輪）とキールの後ろの端を地面につけ、機首を上げた形
function parkGlider() {
  const L = SITES[curSite].launch, bx = L.x + L.dir.x, bz = L.z + L.dir.z;
  const span = TAIL.clone().sub(BAR), len = span.length();
  const hb = heightAt(bx, bz) + 0.14, ht = heightAt(bx - L.dir.x * span.z, bz - L.dir.z * span.z) + 0.04;
  const a = Math.atan2(span.y, span.z) - Math.asin(Math.max(-0.9, Math.min(0.9, (ht - hb) / len)));
  park.q.setFromAxisAngle(Y_AXIS, Math.atan2(-L.dir.x, -L.dir.z)).multiply(_qb.setFromAxisAngle(X_AXIS, a));
  park.pos.set(bx, hb, bz).sub(_v.copy(BAR).applyQuaternion(park.q));
}
function enterWalk() {
  if (mode !== 'fly' || !['ready', 'landed', 'crashed'].includes(flight.state)) return;
  const h = flight.heading, l = Math.hypot(h.x, h.z) || 1, fx = h.x / l, fz = h.z / l;
  walker.from = flight.state;
  if (flight.state === 'ready') { parkGlider(); walker.x = flight.pos.x - fx * 2.7 - fz * 0.8; walker.z = flight.pos.z - fz * 2.7 + fx * 0.8; } // 台の後ろへ下りる
  else { walker.x = flight.pos.x - fx * 1.5 - fz * 2.4; walker.z = flight.pos.z - fz * 1.5 + fx * 2.4; } // 機体の右うしろに立つ
  walker.y = heightAt(walker.x, walker.z); walker.vy = 0; walker.sprint = false; walker.run = 0;
  walker.yaw = Math.atan2(-fx, -fz); walker.pitch = -0.06;
  setMode('walk');
  $('result').hidden = true;
  resultTimer = 0;
  look.drag = false;
  showMsg(walker.from === 'ready' ? '機体を置きました。歩いて見て回れます（機体のそばで E を押すと戻る）' : '歩いて見て回れます（R でもう一度）', 5);
}
function backToGlider() {
  if (walker.from !== 'ready') { showMsg('R でもう一度、離陸場から', 2.5); return; }
  if (Math.hypot(walker.x - flight.pos.x, walker.z - flight.pos.z) > 7) { showMsg('機体のそばで E を押すと、機体に戻ります', 2.5); return; }
  setMode('fly');
  look.yaw = 0; look.pitch = 0;
  showMsg(READY_MSG, 99);
}
$('r-walk').addEventListener('click', (e) => { e.currentTarget.blur(); enterWalk(); });
function updateWalk(dt) {
  const k = (c) => (keys.has(c) ? 1 : 0);
  walker.yaw += (k('ArrowLeft') - k('ArrowRight')) * 1.9 * dt;
  let f = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), r = k('KeyD') - k('KeyA');
  const l = Math.hypot(f, r), g0 = heightAt(walker.x, walker.z);
  if (f <= 0) walker.sprint = false; // 前へ進むのをやめたら、走るのも終わり
  const running = (keys.has('ShiftLeft') || keys.has('ShiftRight') || walker.sprint) && l > 0;
  walker.run += ((running ? 1 : 0) - walker.run) * Math.min(1, dt * 8); // 走ると視野を少し広げる（0〜1）
  if (l > 0) {
    const sy = Math.sin(walker.yaw), cy = Math.cos(walker.yaw), ux = (-sy * f + cy * r) / l, uz = (-cy * f - sy * r) / l;
    // 上りは遅く、下りは少し速く
    const grade = (heightAt(walker.x + ux * 0.6, walker.z + uz * 0.6) - g0) / 0.6;
    const sp = (running ? 6.5 : 2.4) * Math.max(0.35, Math.min(1.15, 1 - grade * 0.9));
    const dx = ux * sp * dt, dz = uz * sp * dt;
    // 段差：0.55 m より高い段（台の横・石）には上がれない。ななめに当たったら、進める向きにだけ進む
    const can = (x, z) => heightAt(x, z) - walker.y < 0.55;
    if (can(walker.x + dx, walker.z + dz)) { walker.x += dx; walker.z += dz; }
    else if (can(walker.x + dx, walker.z)) walker.x += dx;
    else if (can(walker.x, walker.z + dz)) walker.z += dz;
    if (walker.y <= g0 + 0.05) walker.bob += sp * dt; // 跳んでいる間は足を止める
  }
  const g = heightAt(walker.x, walker.z);
  // Space で跳ぶ（地面にいるときだけ。押したままなら、着くたびにまた跳ぶ）。高さ 1 m ほど、跳んでいる間は 1.5 m の段にも上がれる
  if (keys.has('Space') && walker.vy === 0 && walker.y <= g + 0.05) walker.vy = 4.4;
  if (walker.y > g + 0.03 || walker.vy > 0) { walker.vy -= 9.8 * dt; walker.y = Math.max(g, walker.y + walker.vy * dt); if (walker.y === g && walker.vy < 0) walker.vy = -1e-9; } // 跳ぶ・段から下りる
  else { walker.vy = 0; walker.y += (g - walker.y) * Math.min(1, dt * 14); }
  walker.pos.set(walker.x, walker.y + 1.62, walker.z);
}
function updateWalkCamera() {
  const fov = 72 + 8 * walker.run;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.position.copy(walker.pos);
  camera.position.y += Math.sin(walker.bob * 3.1) * 0.03;
  camera.quaternion.setFromAxisAngle(Y_AXIS, walker.yaw).multiply(_qb.setFromAxisAngle(X_AXIS, walker.pitch));
}

// --- 地図：真上から見た景色に、ピンを刺す ---
const mapCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, 6000);
mapCam.up.set(0, 0, -1); // 画面の上 = 北
const mapView = { x: NEAR.cx, z: NEAR.cz, h: NEAR.d * 1.04 }; // まん中の場所と、画面の縦に入る広さ (m)
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
function placeMapCam() {
  const a = innerWidth / innerHeight;
  mapView.h = clampN(mapView.h, 250, NEAR.d * 1.1);
  mapView.x = clampN(mapView.x, NEAR.x0, NEAR.x0 + NEAR.w); mapView.z = clampN(mapView.z, NEAR.z0, NEAR.z0 + NEAR.d);
  Object.assign(mapCam, { left: -mapView.h * a / 2, right: mapView.h * a / 2, top: mapView.h / 2, bottom: -mapView.h / 2 });
  mapCam.position.set(mapView.x, 3500, mapView.z);
  mapCam.lookAt(mapView.x, 0, mapView.z);
  mapCam.updateProjectionMatrix();
}
const mapToWorld = (sx, sy) => [mapView.x + (sx / innerWidth - 0.5) * mapView.h * innerWidth / innerHeight, mapView.z + (sy / innerHeight - 0.5) * mapView.h];
const worldToMap = (x, z) => [((x - mapView.x) / (mapView.h * innerWidth / innerHeight) + 0.5) * innerWidth, ((z - mapView.z) / mapView.h + 0.5) * innerHeight];
// 地図に出す場所の名前（離陸場・着陸場）
const mapLabels = [['離陸場', () => SITES.east.launch], ...Object.values(SITES).map((st) => [st.name, () => st.target])].map(([name, at]) => {
  const el = document.createElement('div');
  el.textContent = name;
  $('map-labels').append(el);
  return { el, at };
});
function openMap() {
  if (!ready || $('title').hidden) return;
  mode = 'map';
  renderer.toneMappingExposure = 0.85; // 真上から見ると暗いので、地図の間だけ明るくする
  $('title').hidden = true;
  $('map').hidden = false;
  placeMapCam();
  renderPins();
}
function closeMap() {
  mode = 'fly';
  renderer.toneMappingExposure = 0.55;
  $('map').hidden = true;
  $('title').hidden = false;
  renderPins();
}
$('open-map').addEventListener('click', (e) => { e.currentTarget.blur(); openMap(); });
$('map-close').addEventListener('click', closeMap);
// ピンの一覧（名前・色・消す）
function renderPins(focusId = null) {
  if (!pins) return;
  const n = pins.list.length;
  $('pin-count').textContent = n ? `ピン ${n} 本` : '';
  $('pin-empty').hidden = n > 0;
  const ul = $('pin-list');
  ul.textContent = '';
  for (const pin of pins.list) {
    const li = document.createElement('li');
    li.innerHTML = `<div class="pin-row"><span class="pin-dot"></span><input class="pin-name" type="text" maxlength="16" aria-label="ピンの名前" placeholder="名前" /><button type="button" class="pin-go" title="地図のまん中にする">見る</button><button type="button" class="pin-del" title="このピンを消す">消す</button></div><div class="pin-colors"></div>`;
    const dot = li.querySelector('.pin-dot'), name = li.querySelector('.pin-name'), colors = li.querySelector('.pin-colors');
    dot.style.background = pin.color;
    name.value = pin.name;
    name.addEventListener('input', () => pins.change(pin, { name: name.value.trim().slice(0, 16) }));
    for (const c of PIN_COLORS) {
      const b = document.createElement('button');
      b.type = 'button'; b.style.background = c; b.title = '色を変える';
      b.classList.toggle('on', c === pin.color);
      b.addEventListener('click', () => { pins.change(pin, { color: c }); renderPins(); });
      colors.append(b);
    }
    li.querySelector('.pin-go').addEventListener('click', () => { mapView.x = pin.x; mapView.z = pin.z; mapView.h = Math.min(mapView.h, 1500); placeMapCam(); });
    li.querySelector('.pin-del').addEventListener('click', () => { pins.remove(pin); renderPins(); });
    ul.append(li);
    if (pin.id === focusId) setTimeout(() => name.focus(), 0);
  }
}
{
  const el = $('map'), onMap = (e) => !e.target.closest('#map-bar, #map-side');
  let down = null;
  el.addEventListener('pointerdown', (e) => { if (e.button === 0 && onMap(e)) { down = { x: e.clientX, y: e.clientY, moved: false }; el.setPointerCapture(e.pointerId); } });
  el.addEventListener('pointermove', (e) => {
    if (!down) return;
    if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) return;
    if (!down.moved) { down.moved = true; el.classList.add('drag'); }
    mapView.x -= (e.clientX - down.x) * mapView.h / innerHeight; mapView.z -= (e.clientY - down.y) * mapView.h / innerHeight;
    down.x = e.clientX; down.y = e.clientY;
    placeMapCam();
  });
  el.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = down.moved;
    down = null; el.classList.remove('drag');
    if (moved || !pins) return;
    const [x, z] = mapToWorld(e.clientX, e.clientY);
    if (x < NEAR.x0 || x > NEAR.x0 + NEAR.w || z < NEAR.z0 || z > NEAR.z0 + NEAR.d) return;
    renderPins(pins.add(x, z).id);
  });
  el.addEventListener('pointercancel', () => { down = null; el.classList.remove('drag'); });
  el.addEventListener('wheel', (e) => {
    if (!onMap(e)) return;
    e.preventDefault();
    const [x0, z0] = mapToWorld(e.clientX, e.clientY);
    mapView.h = clampN(mapView.h * Math.exp(e.deltaY * 0.0012), 250, NEAR.d * 1.1);
    const [x1, z1] = mapToWorld(e.clientX, e.clientY); // マウスの下の場所が動かないように
    mapView.x += x0 - x1; mapView.z += z0 - z1;
    placeMapCam();
  }, { passive: false });
}

// --- 機体の向き ---
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const X_AXIS = new THREE.Vector3(1, 0, 0), Y_AXIS = new THREE.Vector3(0, 1, 0), Z_AXIS = new THREE.Vector3(0, 0, 1);
function updateGliderPose(dt) {
  glider.position.copy(flight.pos);
  glider.quaternion.copy(flight.q);
  glider.userData.pose(flight, dt);
}

// --- カメラ ---
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camOff = new THREE.Vector3(), _v = new THREE.Vector3(), _want = new THREE.Vector3(), _aim = new THREE.Vector3();
const headQ = new THREE.Quaternion();
let headInit = false;
function updateCamera(dt) {
  const head = glider.userData.head;
  const fov = camMode === 'pilot' ? 96 : 62;
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  if (camMode === 'pilot') {
    // 目はパイロットの頭の位置。頭の向きは機体の向き・傾きについていくが、機首の上げ下げには半分だけつられる
    head.visible = false;
    camera.position.copy(EYE).applyMatrix4(glider.userData.pilot.matrixWorld);
    const yaw = Math.atan2(-flight.heading.x, -flight.heading.z);
    const pitch = Math.max(-0.6, Math.min(0.3, (flight.pitch - GP.thetaT) * 0.5)) - (GP.harness === 'floater' ? 0.38 : 0.30);
    _qa.setFromAxisAngle(Y_AXIS, yaw).multiply(_qb.setFromAxisAngle(X_AXIS, pitch)).multiply(_qb.setFromAxisAngle(Z_AXIS, -flight.bank * 0.9));
    if (!headInit) { headQ.copy(_qa); headInit = true; }
    headQ.slerp(_qa, 1 - Math.exp(-dt * 10));
    // 見回す：上を見れば機体、下を見れば自分の体と地面
    camera.quaternion.copy(headQ).multiply(_qb.setFromAxisAngle(Y_AXIS, look.yaw)).multiply(_qb.setFromAxisAngle(X_AXIS, look.pitch));
    camInit = false;
    return;
  }
  head.visible = true;
  headInit = false;
  // 機体のまわりを回る視点。az = 真後ろからの角度、el = 見下ろす角度、dist = 機体からの距離。ドラッグで az・el、ホイールで dist
  const side = camMode === 'side';
  const o = window.__game?.orbit || {
    az: (side ? 0.9 : 0) + look.yaw,
    el: Math.max(-1.25, Math.min(1.45, (side ? 0.12 : 0.17) - look.pitch)),
    dist: (side ? 7.5 : 15.2) * look.zoom,
  };
  const yaw = Math.atan2(flight.heading.x, flight.heading.z) + Math.PI + o.az;
  const dir = _v.set(Math.sin(yaw) * Math.cos(o.el), Math.sin(o.el), Math.cos(yaw) * Math.cos(o.el)); // 機体 → カメラ
  if (side || window.__game?.orbit) {
    // 機体を近くから眺める（体の動きを見る用）。__game.orbit = {az, el, dist} で向きを決め打ちできる
    camera.position.copy(dir).multiplyScalar(o.dist).add(flight.pos);
    camera.position.y -= 0.7;
    const gh = heightAt(camera.position.x, camera.position.z) + 0.3;
    if (camera.position.y < gh) camera.position.y = gh;
    camera.up.set(0, 1, 0);
    camera.lookAt(flight.pos.x, flight.pos.y - 0.7, flight.pos.z);
    camInit = false;
    return;
  }
  // 後ろから：機体の少し先を見る。向きの変化には遅れてついていく（ドラッグ中はすぐ動く）。
  // 遅らせるのは「機体からのずれ」だけ。位置そのものを遅らせると、速さのぶん後ろへ流されて、回りこんでも横や前から見られない
  _want.copy(dir).multiplyScalar(o.dist);
  if (!camInit) { camOff.copy(_want); camInit = true; }
  camOff.lerp(_want, 1 - Math.exp(-dt * (look.drag ? 14 : 2.5)));
  camPos.copy(flight.pos).add(camOff);
  camLook.copy(flight.pos).addScaledVector(camOff, -0.43);
  camLook.y -= 0.02 * o.dist;
  const gh = heightAt(camPos.x, camPos.z) + 1.5;
  if (camPos.y < gh) camPos.y = gh;
  camera.position.copy(camPos);
  camera.up.set(0, 1, 0);
  camera.lookAt(camLook);
}

// --- 計器 ---
const el = { alt: $('v-alt'), spd: $('v-spd'), vr: $('v-var'), warn: $('warn'), bar: $('bar-dot'), bank: $('bank-dot'), bnk: $('v-bnk') };
let hudT = 0;
function updateHud(dt) {
  if ((hudT += dt) < 0.08) return;
  hudT = 0;
  el.alt.textContent = Math.max(0, flight.agl).toFixed(0);
  el.spd.textContent = (flight.airspeed * 3.6).toFixed(0);
  el.vr.textContent = (flight.vario >= 0 ? '+' : '') + flight.vario.toFixed(1);
  el.vr.classList.toggle('up', flight.vario > 0.1);
  el.warn.hidden = !flight.stall;
  // 体の位置：前後（押し出し = 下）と左右
  const u = flight.upright;
  const fa = flight.fa >= 0 ? flight.fa / (GP.aftMax + (GP.aftMaxUp - GP.aftMax) * u) : flight.fa / (GP.fwdMax + (GP.fwdMaxUp - GP.fwdMax) * u);
  el.bar.style.top = `${19 + Math.max(-1, Math.min(1, fa)) * 19}px`;
  el.bank.style.left = `calc(50% - 6px + ${Math.max(-1, Math.min(1, flight.lat / GP.latMax)) * 45}%)`;
  el.bnk.textContent = Math.abs(flight.bank * 57.3).toFixed(0);
}

const RESULT_TITLES = {
  foot: '足から着陸', body: 'ボディーランディング', tree: '墜落（ツリーラン）', stachin: '墜落（スタ沈）', crash: '墜落',
  tipped: '離陸前に転倒（風にあおられた）', blown: '離陸前に吹き飛ばされた',
};
function showResult() {
  const r = flight.result;
  const landed = r.kind === 'foot' || r.kind === 'body';
  let title = RESULT_TITLES[r.kind] || '墜落';
  if (landed && !r.inField) title += '（場外）';
  $('r-title').textContent = title;
  $('r-kicker').style.color = landed && r.inField ? 'var(--sky)' : 'var(--red)';
  const how = { tip: '翼端が地面に', nose: 'ノーズから', tree: '木に引っかかった' }[r.strike];
  const rows = [];
  if (how && r.kind !== 'tipped' && r.kind !== 'blown') rows.push(['当たり方', how]);
  if (r.kind !== 'tipped' && r.kind !== 'blown') {
    rows.push(
      ['ターゲットからの距離', `${r.dTarget.toFixed(1)} m`],
      ['着陸場の中', r.inField ? 'はい' : 'いいえ'],
      ['接地の速さ（下向き）', `${r.into.toFixed(1)} m/s`],
      ['接地の速さ（前向き）', `${(r.vt * 3.6).toFixed(0)} km/h`],
      ['飛行時間', `${Math.floor(r.time / 60)}分${Math.floor(r.time % 60)}秒`],
      ['離陸場からの距離', `${(r.dist / 1000).toFixed(2)} km`],
    );
  }
  const dir = `${WIND_DIRS.find(([d]) => d === settings.windFrom)?.[1] || ''}の風（${windRelative(settings.windFrom, SITES[settings.site].launch.bearing)}）`;
  rows.push(['着陸場', SITES[settings.site].name], ['風', `${dir} ${settings.windSpeed.toFixed(1)} m/s`], ['季節・ハーネス', `${SEASONS[settings.season].name}・${HARNESS[settings.harness].name}`]);
  $('r-list').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('result').hidden = false;
}

// --- ループ ---
const clock = new THREE.Clock();
const FIXED = 1 / 120;
let acc = 0, prevState = 'ready', resultTimer = 0;
const _w = new THREE.Vector3();

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  if (!ready) { renderer.render(scene, camera); return; }

  const sdt = dt * timeScale;
  flight.assist = !$('title').hidden || mode !== 'fly'; // タイトル・地図・歩いている間は、補助の人が機体を持っていてくれる
  wind.update(sdt);
  const input = readInput();
  acc += sdt;
  for (let n = 0; acc >= FIXED && n < 40; n++) { flight.step(FIXED, input, wind); acc -= FIXED; }

  if (flight.state !== prevState) {
    if (flight.state === 'run') showMsg('走れ！', 1.5);
    if (flight.state === 'flying') showMsg('離陸！　着陸場は赤いピンの所', 3);
    if (flight.state === 'landed' || flight.state === 'crashed') {
      audio.thud(flight.justTouched);
      resultTimer = 1.6;
      showMsg('', 0);
    }
    if (flight.state === 'ready' && mode === 'walk') setMode('fly');
    prevState = flight.state;
  }
  if (resultTimer > 0 && (resultTimer -= dt) <= 0 && mode === 'fly') showResult();
  if (msgTimer > 0 && (msgTimer -= dt) <= 0) $('msg').textContent = '';

  // focus = いま見ている中心（機体か、歩いている自分）。木・影・人の向きはここに合わせる
  const walking = mode === 'walk', focus = walking ? walker.pos : flight.pos;
  if (walking) updateWalk(dt);
  for (const s of socks) s.update(dt, wind.at(s.root.position, 6, _w));
  terrain.update(focus);
  if (walking && walker.from === 'ready') { glider.position.copy(park.pos); glider.quaternion.copy(park.q); } // 置いた機体
  else updateGliderPose(dt);
  glider.updateMatrixWorld();
  if (walking) updateWalkCamera(); else updateCamera(dt);
  grass.update(camera, wind.cur, wind.t);
  const view = mode === 'map' ? mapCam : camera;
  people.update(dt, focus, view, wind.t);
  pins.update(view, innerHeight, focus);
  if (mode === 'map') for (const { el, at } of mapLabels) { const p = at(), [sx, sy] = worldToMap(p.x, p.z); el.style.left = `${sx}px`; el.style.top = `${sy}px`; }

  sun.position.copy(focus).addScaledVector(sunDir, 800);
  sun.target.position.copy(focus);
  sky.position.copy(camera.position);

  const gust = fbm(wind.t * 0.9, 3.3, 3);
  const moving = !walking && (flight.state === 'flying' || flight.state === 'run');
  audio.update(moving ? flight.airspeed : wind.speed * 0.6, gust);
  updateHud(dt);
  renderer.render(scene, view);
}
frame();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  if (mode === 'map') placeMapCam();
});

// 確かめ用（コンソールから）
window.__game = { get terrain() { return terrain; }, get grass() { return grass; }, renderer, flight, wind, keys, camera, scene, glider, showResult, settings, look, applySettings, GP, orbit: null, get socks() { return socks; }, get mode() { return mode; }, walker, mapView, get people() { return people; }, get pins() { return pins; }, enterWalk, backToGlider, stepWalk: (dt = 1 / 60) => { updateWalk(dt); updateWalkCamera(); }, openMap, closeMap, renderPins, set cam(m) { camMode = m; }, set scale(v) { timeScale = v; } };
