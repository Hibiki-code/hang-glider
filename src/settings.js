// 飛ぶ前に選ぶ設定：着陸場・ハーネス・季節・風・景色の見た目。ブラウザに覚えておく
export const HARNESS = {
  // 講習生用。脚が外に出ているぶん、空気の抵抗が大きい
  floater: { name: 'フローターハーネス', cdaPilot: 0.33, cdaPilotUp: 0.44, proneTilt: 0.2 },
  // 脚まで袋に入るハーネス
  pod: { name: 'ハングハーネス', cdaPilot: 0.24, cdaPilotUp: 0.42, proneTilt: 0 },
};

// 季節：気温で空気の密度が変わる（離陸場〜谷の高さでの値）。濃いほど遅い速さで浮く。sunEl = 午後の太陽の高さ（度）
export const SEASONS = {
  spring: { name: '春', temp: 15, rho: 1.19, sunEl: 42 },
  summer: { name: '夏', temp: 30, rho: 1.13, sunEl: 60 },
  autumn: { name: '秋', temp: 18, rho: 1.18, sunEl: 36 },
  winter: { name: '冬', temp: 5, rho: 1.23, sunEl: 21 },
};

// 風が来る向き：16 方位（北から時計回りの角度）
export const WIND_DIRS = ['北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東', '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'].map((n, i) => [i * 22.5, n]);
// 方位 from の風が、向き bearing の離陸場から見てどちらから来るか（向かい風・横風など）
export function windRelative(from, bearing) {
  const d = ((from - bearing) % 360 + 540) % 360 - 180; // -180〜180。+ なら右から
  const a = Math.abs(d), side = d > 0 ? '右' : '左';
  if (a <= 22.5) return '向かい風';
  if (a < 67.5) return `${side}ななめ前から`;
  if (a <= 112.5) return `${side}からの横風`;
  if (a < 157.5) return `${side}ななめ後ろから`;
  return '追い風';
}
const BEARING = { east: 113, west: 268 }; // 離陸の向き（terrain.js の SITES と同じ。前の設定を読みかえるときだけ使う）

const KEY = 'hg-settings-v1';
// site：どちらの斜面から出て、どちらの着陸場へ降りるか（east = 東ランディング、west = 西 LD）
// look：景色の見た目（model = 作りもの、photo = 国土地理院の航空写真を地面に貼る）
// windFrom：風が来る方位（北から時計回りの角度。22.5 度ごと）。初めは東の離陸場の向かい風に近い東南東
export const settings = { site: 'east', harness: 'floater', season: 'winter', windFrom: 112.5, windSpeed: 2.5, look: 'model' };

export function loadSettings() {
  try {
    const s = JSON.parse(globalThis.localStorage?.getItem(KEY) || '{}');
    if (s.site === 'east' || s.site === 'west') settings.site = s.site;
    if (HARNESS[s.harness]) settings.harness = s.harness;
    if (SEASONS[s.season]) settings.season = s.season;
    if (WIND_DIRS.some(([d]) => d === s.windFrom)) settings.windFrom = s.windFrom;
    else if (typeof s.windDir === 'number') settings.windFrom = (Math.round((BEARING[settings.site] + s.windDir) / 22.5) * 22.5) % 360; // 前の設定（離陸場の正面からの角度）を、いちばん近い方位に読みかえる
    if (s.windSpeed >= 0 && s.windSpeed <= 12) settings.windSpeed = s.windSpeed;
    if (s.look === 'model' || s.look === 'photo') settings.look = s.look;
  } catch { /* 読めなければ初めの値のまま */ }
  return settings;
}

export function saveSettings() {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(settings)); } catch { /* 保存できなくても飛べる */ }
}
