// 地図に刺したピン：場所・名前・色をブラウザに覚えておき、景色の中に地図のマーク（ピン）として出す
// ピンは山や木に隠れず、いつも同じ大きさで見える（飛びながら目印にできるように）
// 札には、いま居る所（機体か、歩いている自分）からの距離も出す。高さの差は入れない、地図の上の距離（m）
import * as THREE from 'three';

const KEY = 'hg-pins-v1';
// 選べる色（docs/BRAND.md の吹き流しの赤・冬空の青と、それに合う色）
export const PIN_COLORS = ['#D9483B', '#E8742F', '#E0B23A', '#4E9F62', '#2B6FD3', '#8A5BC7', '#F4F1EA'];
const CW = 512, CH = 268;
const PX = 108; // 画面の上でのピン（札こみ）の高さ（px）

export function loadPins() {
  try {
    const a = JSON.parse(globalThis.localStorage?.getItem(KEY) || '[]');
    return Array.isArray(a) ? a.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.z)).map((p) => ({ id: String(p.id), x: p.x, z: p.z, name: String(p.name || '').slice(0, 16), color: PIN_COLORS.includes(p.color) ? p.color : PIN_COLORS[0] })) : [];
  } catch { return []; }
}

// ピン 1 本の絵：上に名前の札、その下に距離の札、下に地図のマーク（輪のついたしずく形。先が刺した場所）
// dist = 距離の文字（'1,240 m' など。無ければ出さない）
function draw(cv, pin, dist) {
  const c = cv.getContext('2d');
  c.clearRect(0, 0, CW, CH);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  if (pin.name) {
    c.font = '600 44px "Noto Sans JP", system-ui, "Yu Gothic UI", sans-serif';
    const w = Math.min(CW - 8, Math.ceil(c.measureText(pin.name).width) + 40);
    c.fillStyle = 'rgba(30,43,36,0.85)';
    c.beginPath(); c.roundRect((CW - w) / 2, 4, w, 66, 16); c.fill();
    c.fillStyle = '#F4F1EA';
    c.fillText(pin.name, CW / 2, 39, CW - 40);
  }
  if (dist) {
    c.font = '600 38px "Noto Sans JP", system-ui, "Yu Gothic UI", sans-serif';
    const w = Math.ceil(c.measureText(dist).width) + 32;
    c.fillStyle = 'rgba(14,21,18,0.72)';
    c.beginPath(); c.roundRect((CW - w) / 2, 76, w, 52, 14); c.fill();
    c.fillStyle = '#F4F1EA';
    c.fillText(dist, CW / 2, 103);
  }
  const cx = CW / 2, cy = 184, r = 40, tip = CH - 3;
  c.beginPath();
  c.arc(cx, cy, r, Math.PI * 0.8, Math.PI * 0.2); // 左下から上をまわって右下へ
  c.lineTo(cx, tip);
  c.closePath();
  c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 8; c.shadowOffsetY = 2;
  c.fillStyle = pin.color; c.fill();
  c.shadowColor = 'transparent';
  c.lineWidth = 6; c.strokeStyle = pin.color === '#F4F1EA' ? '#1E2B24' : '#F4F1EA'; c.stroke();
  c.beginPath(); c.arc(cx, cy, 15, 0, Math.PI * 2);
  c.fillStyle = pin.color === '#F4F1EA' ? '#1E2B24' : '#F4F1EA'; c.fill();
}

export class Pins {
  // H(x, z) = 地面の高さ
  constructor(scene, H) {
    this.scene = scene; this.H = H;
    this.list = loadPins();
    this.sprites = new Map();
    this._v = new THREE.Vector3(); this._d = new THREE.Vector3();
    for (const p of this.list) this.show(p);
    // 着陸場のピン：最初から立っている（ブラウザに覚えない・一覧に出ない・消せない）。選んだ着陸場に移る
    this.landing = { id: 'landing', x: 0, z: 0, name: '着陸場', color: PIN_COLORS[0] };
  }

  setLanding(x, z, name = '着陸場') {
    Object.assign(this.landing, { x, z, name });
    this.show(this.landing);
  }

  save() {
    try { globalThis.localStorage?.setItem(KEY, JSON.stringify(this.list)); } catch { /* 保存できなくても使える */ }
  }

  show(pin) {
    let sp = this.sprites.get(pin.id);
    if (!sp) {
      const cv = document.createElement('canvas');
      cv.width = CW; cv.height = CH;
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
      sp.center.set(0.5, 0);
      sp.renderOrder = 999;
      this.scene.add(sp);
      this.sprites.set(pin.id, sp);
    }
    sp.userData.pin = pin;
    draw(sp.material.map.image, pin, sp.userData.dist);
    sp.material.map.needsUpdate = true;
    sp.position.set(pin.x, this.H(pin.x, pin.z), pin.z);
  }

  add(x, z) {
    const used = new Set([this.landing.color, ...this.list.map((p) => p.color)]); // 着陸場のピンの赤は、ほかの色が全部使われるまで取っておく
    const pin = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), x: Math.round(x), z: Math.round(z), name: '', color: PIN_COLORS.find((c) => !used.has(c)) || PIN_COLORS[this.list.length % PIN_COLORS.length] };
    this.list.push(pin);
    this.show(pin); this.save();
    return pin;
  }

  change(pin, patch) {
    Object.assign(pin, patch);
    this.show(pin); this.save();
  }

  remove(pin) {
    const sp = this.sprites.get(pin.id);
    if (sp) { this.scene.remove(sp); sp.material.map.dispose(); sp.material.dispose(); this.sprites.delete(pin.id); }
    this.list = this.list.filter((p) => p !== pin);
    this.save();
  }

  // 画面の上でいつも同じ大きさに見えるよう、カメラからの距離に合わせて大きさを変える
  // from = いま居る所（機体か、歩いている自分）。そこからの地図の上の距離（m）を札に出す
  update(camera, viewH, from) {
    camera.getWorldDirection(this._d);
    const now = performance.now(), redraw = from && now - (this._t || 0) > 200; // 距離の書き直しは 1 秒に 5 回まで
    if (redraw) this._t = now;
    for (const sp of this.sprites.values()) {
      if (redraw) {
        const pin = sp.userData.pin, dist = `${Math.round(Math.hypot(pin.x - from.x, pin.z - from.z)).toLocaleString('ja-JP')} m`;
        if (dist !== sp.userData.dist) { sp.userData.dist = dist; draw(sp.material.map.image, pin, dist); sp.material.map.needsUpdate = true; }
      }
      let h;
      if (camera.isPerspectiveCamera) {
        const d = this._v.copy(sp.position).sub(camera.position).dot(this._d);
        sp.visible = d > 1;
        h = 2 * d * Math.tan(camera.fov * Math.PI / 360) * PX / viewH;
      } else {
        sp.visible = true;
        h = (camera.top - camera.bottom) / camera.zoom * PX / viewH;
      }
      sp.scale.set(h * CW / CH, h, 1);
    }
  }
}
