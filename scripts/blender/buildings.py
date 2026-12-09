# 建物：家の壁（平屋・2 階建て・大きな建物）、妻壁（屋根の下の三角）、屋根（切妻・寄棟）、車庫・物置、ビニールハウス
# どれも幅 1（x）・奥行 1（y。棟の向き）・高さ 1（z）で作る。ゲームの側が、地図の建物の大きさに引きのばして並べ、壁・屋根の色を掛ける
# 頂点の色：壁・屋根は明るさ（1 つごとの色に掛かる）、窓・戸・土台は決まった色（lib.Paint）
import math, os
import bpy
from lib import *
import lib

CONC = (0.30, 0.29, 0.27)      # 土台のコンクリート
GLASS = (0.035, 0.05, 0.065)   # 窓ガラス（暗い青）。上のほうは空が映って明るい
GLASS_HI = (0.13, 0.19, 0.25)
SASH = (0.42, 0.43, 0.44)      # アルミの窓わく
DOOR = (0.12, 0.075, 0.045)    # 玄関の戸（茶）
DARK = (0.055, 0.057, 0.065)   # ひさし・暗い屋根材
WHITE = (0.70, 0.70, 0.68)     # 手すり・シャッター
STEEL = (0.10, 0.10, 0.105)


def panel(p, side, a0, a1, z0, z1, off, color, fix=True, grad=None, half=0.5):
    """壁の面の上の四角。a = 壁に沿った位置（-0.5〜0.5）、off = 壁から外へ出す量"""
    h = half + off
    pts = {'+x': [(h, a0, z0), (h, a1, z0), (h, a1, z1), (h, a0, z1)], '-x': [(-h, a1, z0), (-h, a0, z0), (-h, a0, z1), (-h, a1, z1)],
           '+y': [(a1, h, z0), (a0, h, z0), (a0, h, z1), (a1, h, z1)], '-y': [(a0, -h, z0), (a1, -h, z0), (a1, -h, z1), (a0, -h, z1)]}[side]
    p.quad(pts, color, fix, grad=grad)


def window(p, side, a0, a1, z0, z1, bars=1):
    m = min(a1 - a0, z1 - z0) * 0.09
    panel(p, side, a0, a1, z0, z1, 0.004, SASH)
    panel(p, side, a0 + m, a1 - m, z0 + m * 1.6, z1 - m * 1.6, 0.007, GLASS, grad=(GLASS, GLASS_HI))
    for k in range(bars):
        c = a0 + (a1 - a0) * (k + 1) / (bars + 1)
        panel(p, side, c - m * 0.35, c + m * 0.35, z0, z1, 0.009, SASH)


def awning(p, a0, a1, z, out, t=0.03):
    """玄関（-y の面）のひさし：厚みのある板"""
    y0, y1, drop = -0.5, -0.5 - out, out * 0.35
    p.quad([(a0, y0, z), (a1, y0, z), (a1, y1, z - drop), (a0, y1, z - drop)], DARK, True)
    p.quad([(a0, y1, z - drop), (a1, y1, z - drop), (a1, y1, z - drop - t), (a0, y1, z - drop - t)], tuple(c * 1.6 for c in DARK), True)
    p.quad([(a0, y0, z - t), (a1, y0, z - t), (a1, y1, z - drop - t), (a0, y1, z - drop - t)], tuple(c * 0.6 for c in DARK), True)
    for a in (a0, a1):
        p.quad([(a, y0, z), (a, y1, z - drop), (a, y1, z - drop - t), (a, y0, z - t)], DARK, True)


def body(p, base, eave=0.84):
    """四方の壁：土台の帯と、その上の壁（軒の下は少し暗い）"""
    for side in ('+x', '-x', '+y', '-y'):
        panel(p, side, -0.5, 0.5, 0.0, base, 0.0, CONC)
        panel(p, side, -0.5, 0.5, base, eave, 0.0, 1.0, fix=False)
        panel(p, side, -0.5, 0.5, eave, 1.0, 0.0, 1.0, fix=False, grad=(1.0, 0.74))


def wall1():
    """平屋（高さは 3.3〜4.1 m に引きのばされる。下の 1 割は地面の中）"""
    p = Paint('wall1')
    body(p, 0.2)
    for a in (-0.38, 0.04):                      # 南側：掃き出し窓
        window(p, '+x', a, a + 0.34, 0.22, 0.76)
    for a in (-0.34, 0.12):
        window(p, '-x', a, a + 0.2, 0.5, 0.76, bars=1)
    panel(p, '-y', -0.16, 0.1, 0.2, 0.8, 0.004, SASH)            # 玄関
    panel(p, '-y', -0.13, 0.07, 0.2, 0.77, 0.008, DOOR)
    window(p, '-y', 0.2, 0.38, 0.46, 0.76, bars=0)
    window(p, '+y', -0.2, 0.2, 0.42, 0.76)
    # 玄関のひさし
    awning(p, -0.2, 0.14, 0.86, 0.1)
    return p.finish(recalc=False)


def wall2():
    """2 階建て（高さは 5.8〜6.8 m）"""
    p = Paint('wall2')
    body(p, 0.12, eave=0.9)
    for a in (-0.4, 0.04):
        window(p, '+x', a, a + 0.34, 0.135, 0.44)     # 1 階：掃き出し窓
        window(p, '+x', a + 0.03, a + 0.31, 0.56, 0.86)  # 2 階
    # 1 階の上のひさし
    p.quad([(0.5, -0.5, 0.5), (0.5, 0.5, 0.5), (0.585, 0.5, 0.465), (0.585, -0.5, 0.465)], DARK, True)
    p.quad([(0.585, -0.5, 0.465), (0.585, 0.5, 0.465), (0.585, 0.5, 0.447), (0.585, -0.5, 0.447)], tuple(c * 1.6 for c in DARK), True)
    p.quad([(0.5, -0.5, 0.482), (0.5, 0.5, 0.482), (0.585, 0.5, 0.447), (0.585, -0.5, 0.447)], tuple(c * 0.6 for c in DARK), True)
    # ベランダ
    p.box((0.5, -0.42, 0.52), (0.575, 0.06, 0.675), WHITE, True, faces=('+x', '+y', '-y', '-z'))
    for a in (-0.38, -0.08, 0.2):
        window(p, '-x', a, a + 0.16, 0.26, 0.42, bars=0)
        window(p, '-x', a, a + 0.16, 0.66, 0.84, bars=0)
    panel(p, '-y', -0.2, 0.06, 0.12, 0.46, 0.004, SASH)          # 玄関
    panel(p, '-y', -0.17, 0.03, 0.12, 0.44, 0.008, DOOR)
    awning(p, -0.26, 0.12, 0.5, 0.12, t=0.018)
    window(p, '-y', 0.16, 0.36, 0.25, 0.43, bars=0)
    window(p, '-y', -0.14, 0.2, 0.62, 0.85)
    window(p, '+y', -0.24, 0.1, 0.2, 0.43)
    window(p, '+y', -0.2, 0.2, 0.62, 0.85)
    return p.finish(recalc=False)


def wall_big():
    """大きな建物（倉庫・畜舎・工場・体育館）：高い所に横長の窓、妻側に大きなシャッター"""
    p = Paint('wallBig')
    body(p, 0.1, eave=0.9)
    for side in ('+x', '-x'):
        for k in range(6):
            a = -0.44 + k * 0.15
            panel(p, side, a, a + 0.13, 0.62, 0.82, 0.002, SASH)
            panel(p, side, a + 0.008, a + 0.122, 0.64, 0.80, 0.004, GLASS, grad=(GLASS, GLASS_HI))
    panel(p, '-y', -0.24, 0.16, 0.1, 0.74, 0.002, STEEL)
    panel(p, '-y', -0.22, 0.14, 0.1, 0.72, 0.004, WHITE, grad=(tuple(c * 0.8 for c in WHITE), WHITE))
    panel(p, '-y', 0.26, 0.34, 0.1, 0.5, 0.004, DOOR)
    panel(p, '+y', -0.1, 0.1, 0.1, 0.6, 0.004, WHITE)
    return p.finish(recalc=False)


def gable():
    """妻壁：切妻屋根の下の三角の壁（壁の色）と、小さな換気口"""
    p = Paint('gable')
    for y in (-0.5, 0.5):
        p.quad([(-0.5, y, 0), (0.5, y, 0), (0, y, 1)], 0.9, False)
        h = 0.5 + 0.004
        p.quad([(-0.05, math.copysign(h, y), 0.4), (0.05, math.copysign(h, y), 0.4), (0.05, math.copysign(h, y), 0.56), (-0.05, math.copysign(h, y), 0.56)], (0.06, 0.055, 0.05), True)
    return p.finish(recalc=False)


E, T = -0.04, 0.10     # 軒先の高さ、屋根の厚み


def roof_gable():
    """切妻屋根：軒とけらばの出、屋根の厚み、棟。葺き材の筋を、明るさのちがう帯で出す"""
    p = Paint('roofGable')
    N = 10
    for k in range(N):
        y0, y1 = -0.5 + k / N, -0.5 + (k + 1) / N
        c = 1.0 if k % 2 else 0.9
        p.quad([(0, y0, 1), (0.5, y0, E), (0.5, y1, E), (0, y1, 1)], c, False, grad=(c, c * 0.94))
        p.quad([(-0.5, y0, E), (0, y0, 1), (0, y1, 1), (-0.5, y1, E)], c * 0.97, False)
    for sx in (-1, 1):
        p.quad([(sx * 0.5, -0.5, E - T), (sx * 0.5, 0.5, E - T), (sx * 0.5, 0.5, E), (sx * 0.5, -0.5, E)], 0.55, False)        # 軒先
        p.quad([(0, -0.5, 1 - T), (sx * 0.5, -0.5, E - T), (sx * 0.5, 0.5, E - T), (0, 0.5, 1 - T)], 0.4, False)             # 軒の裏
        for y in (-0.5, 0.5):
            p.quad([(0, y, 1 - T), (sx * 0.5, y, E - T), (sx * 0.5, y, E), (0, y, 1)], 0.68, False)                           # けらば
    p.box((-0.035, -0.5, 0.96), (0.035, 0.5, 1.055), 0.72, False, faces=('+x', '-x', '+y', '-y', '+z'))                      # 棟
    return p.finish(recalc=False)


def roof_hip():
    """寄棟屋根：4 方向に流れる屋根"""
    p = Paint('roofHip')
    K = 0.22                                # 棟の半分の長さ
    top = lambda y: (min(1.0, max(0.0, (abs(y) - K) / (0.5 - K))))   # 0 = 棟の上、1 = 隅
    N = 10
    for k in range(N):
        y0, y1 = -0.5 + k / N, -0.5 + (k + 1) / N
        t0, t1 = top(y0), top(y1)
        c = 1.0 if k % 2 else 0.9
        for sx in (-1, 1):
            p.quad([(sx * 0.5 * t0, y0, 1 - (1 - E) * t0), (sx * 0.5, y0, E), (sx * 0.5, y1, E), (sx * 0.5 * t1, y1, 1 - (1 - E) * t1)], c * (1.0 if sx > 0 else 0.97), False)
    for sy in (-1, 1):
        p.quad([(-0.5, sy * 0.5, E), (0.5, sy * 0.5, E), (0, sy * K, 1)], 0.9, False)
        p.quad([(-0.5, sy * 0.5, E - T), (0.5, sy * 0.5, E - T), (0.5, sy * 0.5, E), (-0.5, sy * 0.5, E)], 0.55, False)
    for sx in (-1, 1):
        p.quad([(sx * 0.5, -0.5, E - T), (sx * 0.5, 0.5, E - T), (sx * 0.5, 0.5, E), (sx * 0.5, -0.5, E)], 0.55, False)
    p.quad([(-0.5, -0.5, E - T), (0.5, -0.5, E - T), (0.5, 0.5, E - T), (-0.5, 0.5, E - T)], 0.4, False)                       # 軒の裏
    p.box((-0.035, -K, 0.96), (0.035, K, 1.05), 0.72, False, faces=('+x', '-x', '+y', '-y', '+z'))
    return p.finish(recalc=False)


def shed():
    """車庫・物置：3 方の壁（波板）と柱、片流れの屋根。前（+x）は開いている"""
    p = Paint('shed')
    W = (0.15, 0.14, 0.13)
    w0 = tuple(c * 0.7 for c in W)
    x0, x1, y0, y1, zt = -0.46, 0.46, -0.47, 0.47, 0.84
    N = 8
    for k in range(N):                            # 後ろの壁：波板の筋
        a0, a1 = y0 + (y1 - y0) * k / N, y0 + (y1 - y0) * (k + 1) / N
        c = W if k % 2 else tuple(v * 0.86 for v in W)
        p.quad([(x0, a1, 0), (x0, a0, 0), (x0, a0, zt), (x0, a1, zt)], c, True)
    for y in (y0, y1):                            # 横の壁（前のほうが高い）
        p.quad([(x0, y, 0), (x1, y, 0), (x1, y, 0.97), (x0, y, zt)], W, True, grad=(W, w0))
    p.quad([(x0, y0, 0.105), (x1, y0, 0.105), (x1, y1, 0.105), (x0, y1, 0.105)], (0.2, 0.2, 0.19), True)   # 土間
    for y in (-0.16, 0.16):                       # 前の柱
        p.box((x1 - 0.03, y - 0.012, 0), (x1, y + 0.012, 0.97), STEEL, True, faces=('+x', '-x', '+y', '-y'))
    for k in range(N):                            # 屋根（片流れ：後ろが低い）
        a0, a1 = -0.5 + k / N, -0.5 + (k + 1) / N
        c = 1.0 if k % 2 else 0.9
        p.quad([(-0.5, a0, 0.86), (0.5, a0, 1.0), (0.5, a1, 1.0), (-0.5, a1, 0.86)], c, False)
    p.quad([(-0.5, -0.5, 0.82), (0.5, -0.5, 0.96), (0.5, 0.5, 0.96), (-0.5, 0.5, 0.82)], 0.38, False)
    p.quad([(0.5, -0.5, 0.96), (0.5, 0.5, 0.96), (0.5, 0.5, 1.0), (0.5, -0.5, 1.0)], 0.6, False)
    p.quad([(-0.5, -0.5, 0.82), (-0.5, 0.5, 0.82), (-0.5, 0.5, 0.86), (-0.5, -0.5, 0.86)], 0.6, False)
    for y in (-0.5, 0.5):
        p.quad([(-0.5, y, 0.82), (0.5, y, 0.96), (0.5, y, 1.0), (-0.5, y, 0.86)], 0.6, False)
    return p.finish(recalc=False)


def tunnel():
    """ビニールハウス：かまぼこ形。骨（アーチ）の所を少し暗くして、ふくらみを出す。妻側に戸"""
    p = Paint('tunnel')
    S, N = 8, 7
    arc = lambda y, k=1.0: [(0.5 * k * math.cos(math.pi * j / S), y, k * math.sin(math.pi * j / S) ** 0.8) for j in range(S + 1)]
    for k in range(N):
        y0, y1 = -0.5 + k / N, -0.5 + (k + 1) / N
        ym = (y0 + y1) / 2
        rows = [p.verts(arc(y0), 0.84), p.verts(arc(ym, 1.012), 1.0), p.verts(arc(y1), 0.84)]
        for a, b in zip(rows, rows[1:]):
            for j in range(S):
                p.face((a[j], a[j + 1], b[j + 1], b[j]))
    for y in (-0.5, 0.5):
        f = p.face(p.verts(arc(y), 0.86))
        if f:
            f.smooth = False
        h = math.copysign(0.5 + 0.004, y)
        p.quad([(-0.11, h, 0.03), (0.11, h, 0.03), (0.11, h, 0.66), (-0.11, h, 0.66)], (0.33, 0.35, 0.36), True)
        p.quad([(-0.095, h * 1.004, 0.03), (0.095, h * 1.004, 0.03), (0.095, h * 1.004, 0.63), (-0.095, h * 1.004, 0.63)], (0.52, 0.56, 0.56), True)
    return p.finish(recalc=False)


def buildings(P):
    obs = {o.name: o for o in [wall1(), wall2(), wall_big(), gable(), roof_gable(), roof_hip(), shed(), tunnel()]}
    size = export_painted(os.path.join(P['out'], 'buildings.glb'), list(obs.values()))
    lib.log(f'buildings.glb {size / 1024:.0f} KB：' + '、'.join(f'{n} {tri_count([o])}' for n, o in obs.items()))
    # 確かめ用の絵：ゲームと同じ決まりで引きのばして並べる
    shown = []

    def house(x, y, w, d, hh, kind, wall, roof, hip=False, big=False):
        shown.append(show(obs[kind], (x, y, -0.4), (w, d, hh + 0.4), wall))
        rh = w * 0.12 if big else w * 0.28 + 0.4
        if not hip:
            shown.append(show(obs['gable'], (x, y, hh), (w, d, rh * 0.97), wall))
        shown.append(show(obs['roofHip' if hip else 'roofGable'], (x, y, hh), (w * 1.12 + 0.3, d * 1.06 + 0.3, rh), roof))
    house(-16, 0, 7.5, 11, 3.3, 'wall1', (0.75, 0.72, 0.62), (0.06, 0.063, 0.075))
    house(-4, 0, 7.5, 9.5, 6.0, 'wall2', (0.62, 0.56, 0.46), (0.2, 0.06, 0.04), hip=True)
    house(8, 0, 8, 10, 6.2, 'wall2', (0.82, 0.82, 0.78), (0.05, 0.1, 0.2))
    house(-8, 30, 18, 28, 5.2, 'wallBig', (0.56, 0.56, 0.54), (0.26, 0.27, 0.28), big=True)
    shown.append(show(obs['shed'], (20, 0, -0.3), (5.5, 7, 3.05), (0.05, 0.1, 0.2)))
    shown.append(show(obs['tunnel'], (30, 4, -0.1), (6, 22, 1.8), (0.78, 0.82, 0.78)))
    for o in obs.values():
        o.hide_render = True
    bpy.context.view_layer.update()
    preview(os.path.join(P['work'], 'buildings.png'), shown, view=(1.0, -1.25, 0.55), res=1600, dist=0.75)
    preview(os.path.join(P['work'], 'buildings_back.png'), shown, view=(-1.0, -0.6, 0.35), res=1600, dist=0.75)


BUILDERS = {'buildings': buildings}
