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

// 風が来る向き：離陸場で谷を向いて立ったとき、正面から時計回りの角度
export const WIND_DIRS = [
  [0, '正面から（向かい風）'], [45, '右ななめ前から'], [90, '右から（横風）'], [135, '右ななめ後ろから'],
  [180, '後ろから（追い風）'], [225, '左ななめ後ろから'], [270, '左から（横風）'], [315, '左ななめ前から'],
];

const KEY = 'hg-settings-v1';
// site：どちらの斜面から出て、どちらの着陸場へ降りるか（east = 東ランディング、west = 西 LD）
// look：景色の見た目（model = 作りもの、photo = 国土地理院の航空写真を地面に貼る）
export const settings = { site: 'east', harness: 'floater', season: 'winter', windDir: 0, windSpeed: 2.5, look: 'model' };

export function loadSettings() {
  try {
    const s = JSON.parse(globalThis.localStorage?.getItem(KEY) || '{}');
    if (s.site === 'east' || s.site === 'west') settings.site = s.site;
    if (HARNESS[s.harness]) settings.harness = s.harness;
    if (SEASONS[s.season]) settings.season = s.season;
    if (WIND_DIRS.some(([d]) => d === s.windDir)) settings.windDir = s.windDir;
    if (s.windSpeed >= 0 && s.windSpeed <= 12) settings.windSpeed = s.windSpeed;
    if (s.look === 'model' || s.look === 'photo') settings.look = s.look;
  } catch { /* 読めなければ初めの値のまま */ }
  return settings;
}

export function saveSettings() {
  try { globalThis.localStorage?.setItem(KEY, JSON.stringify(settings)); } catch { /* 保存できなくても飛べる */ }
}
