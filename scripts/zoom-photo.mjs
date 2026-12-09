// 確かめ用：JPEG の一部を拡大して切り出す。node scripts/zoom-photo.mjs 入力.jpg 出力.jpg 左 上 幅 高さ 倍率
import fs from 'node:fs';
import jpeg from 'jpeg-js';
const [src, out, x0, y0, w, h, k] = process.argv.slice(2).map((v, i) => (i > 1 ? +v : v));
const im = jpeg.decode(fs.readFileSync(src), { useTArray: true, maxMemoryUsageInMB: 1024 });
const W = Math.round(w * k), H = Math.round(h * k), dst = Buffer.alloc(W * H * 4, 255);
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const fx = x0 + i / k, fy = y0 + j / k, ix = Math.min(im.width - 2, Math.floor(fx)), iy = Math.min(im.height - 2, Math.floor(fy)), u = fx - ix, v = fy - iy;
  for (let c = 0; c < 3; c++) {
    const p = (x, y) => im.data[(y * im.width + x) * 4 + c];
    dst[(j * W + i) * 4 + c] = (p(ix, iy) * (1 - u) + p(ix + 1, iy) * u) * (1 - v) + (p(ix, iy + 1) * (1 - u) + p(ix + 1, iy + 1) * u) * v;
  }
}
fs.writeFileSync(out, jpeg.encode({ data: dst, width: W, height: H }, 88).data);
