// 確かめ用：近くの写真（.cache/gsi-photo/near.rgba）から一部を切り出す
// 使い方：node scripts/crop-photo.mjs 出力.jpg x0 z0 幅m 奥行m 出力の横の点数
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [out, x0, z0, w, d, px] = process.argv.slice(2).map((v, i) => (i ? +v : v));
const W = 3952, H = 3120, src = fs.readFileSync(path.join(ROOT, '.cache', 'gsi-photo', 'near.rgba'));
const py = Math.round(px * d / w), dst = Buffer.alloc(px * py * 4, 255);
for (let j = 0; j < py; j++) for (let i = 0; i < px; i++) {
  // 縮めるときは、もとの点を平均する
  const a0 = (x0 + i * w / px + 4200) / 7600 * W, a1 = (x0 + (i + 1) * w / px + 4200) / 7600 * W;
  const b0 = (z0 + j * d / py + 2400) / 6000 * H, b1 = (z0 + (j + 1) * d / py + 2400) / 6000 * H;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = Math.floor(b0); y < Math.max(Math.floor(b0) + 1, Math.floor(b1)); y++) for (let x = Math.floor(a0); x < Math.max(Math.floor(a0) + 1, Math.floor(a1)); x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const o = (y * W + x) * 4; r += src[o]; g += src[o + 1]; b += src[o + 2]; n++;
  }
  const o = (j * px + i) * 4;
  if (n) { dst[o] = r / n; dst[o + 1] = g / n; dst[o + 2] = b / n; }
}
fs.writeFileSync(out, jpeg.encode({ data: dst, width: px, height: py }, 85).data);
