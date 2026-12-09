# 機体を運ぶ車（ワンボックスのバン。長さ 4.7 m・幅 1.7 m・屋根まで 1.95 m）。屋根に機体を載せるキャリアつき
# Blender では前 = +Y（書き出すと、ゲームの座標で前 = -Z・上 = +Y・タイヤの下が y = 0）。塗装の色はゲームの側で塗り替える（材質 van_paint）
import math, os
import bmesh
from lib import *
import lib

X_, Y_, Z_ = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)
W = 0.85


def sec(w=W, zb=0.36, belt=1.08, zt=1.95):
    """車体の輪切り（右半分。床のまん中 → 屋根のまん中）"""
    return [(0, zb), (w - 0.06, zb), (w, zb + 0.10), (w, belt), (w - 0.07, zt - 0.10), (w - 0.16, zt), (0, zt + 0.02)]


SIDE_GLASS = [(-2.14, -0.76), (-0.67, 0.50), (0.59, 1.44)]


def van(P):
    paint = mat('van_paint', '#f1f1ee', 0.45, 0.1)
    glass = mat('van_glass', '#141a20', 0.12, 0.4)
    dark = mat('van_dark', '#1c2026', 0.7)
    tire = mat('van_tire', '#141517', 0.9)
    wheel = mat('van_wheel', '#b9bcc0', 0.4, 0.6)
    lamp = mat('van_lamp', '#f3f1e6', 0.2)
    red = mat('van_red', '#b23a30', 0.35)
    amber = mat('van_amber', '#d98b2b', 0.35)
    rack = mat('van_rack', '#8d9197', 0.4, 0.7)
    plate = mat('van_plate', '#eeeeea', 0.6)

    b = Build('Body', 'van')
    secs = [(-2.35, sec(0.80, 0.45, 1.08, 1.90)), (-2.28, sec())]
    for lo, hi in SIDE_GLASS:
        secs += [(lo, sec()), (hi, sec())]
    secs += [
        (1.47, sec()),
        (2.12, [(0, 0.36), (0.79, 0.36), (0.85, 0.46), (0.85, 1.04), (0.83, 1.10), (0.72, 1.14), (0, 1.16)]),
        (2.30, [(0, 0.40), (0.76, 0.40), (0.82, 0.50), (0.82, 0.94), (0.80, 1.02), (0.70, 1.07), (0, 1.09)]),
        (2.35, [(0, 0.48), (0.70, 0.48), (0.76, 0.56), (0.76, 0.90), (0.74, 0.96), (0.64, 1.0), (0, 1.0)]),
    ]

    def mat_of(i, e):
        if i < 0:
            return paint
        ym = (secs[i][0] + secs[i + 1][0]) / 2
        if e == 3 and any(lo < ym < hi for lo, hi in SIDE_GLASS):
            return glass
        if e == 5 and 1.47 < ym < 2.12:
            return glass   # 前の窓
        if e == 0:
            return dark
        return paint

    rings = []
    for y, pts in secs:
        full = [V(x, y, z) for x, z in pts] + [V(-x, y, z) for x, z in reversed(pts[1:-1])]
        vs = [b.bm.verts.new(p) for p in full]
        b.weigh(vs)
        rings.append(vs)
    n = len(rings[0])
    for i in range(len(rings) - 1):
        for j in range(n):
            f = b.bm.faces.new((rings[i][j], rings[i][(j + 1) % n], rings[i + 1][(j + 1) % n], rings[i + 1][j]))
            f.material_index = b.m(mat_of(i, j if j < 6 else n - 1 - j))
            f.smooth = True
    for vs in (rings[0], rings[-1]):
        f = b.bm.faces.new(vs)
        f.material_index = b.m(paint)
        f.smooth = True
    body = b.finish(bevel=0.035, bevel_segs=3)

    h = Build('Parts', 'van')
    # 前：バンパー・グリル・ライト・ナンバー
    h.box(V(0, 2.36, 0.47), (1.6, 0.12, 0.2), dark)
    h.box(V(0, 2.352, 0.78), (0.9, 0.03, 0.16), dark)
    for sx in (-1, 1):
        h.box(V(sx * 0.6, 2.35, 0.8), (0.3, 0.035, 0.15), lamp)
        h.box(V(sx * 0.73, 2.33, 0.64), (0.1, 0.05, 0.06), amber)
    h.box(V(0, 2.425, 0.5), (0.33, 0.012, 0.165), plate)
    # 後ろ：窓・ライト・バンパー・ナンバー・取っ手
    h.box(V(0, -2.352, 1.5), (1.36, 0.02, 0.56), glass)
    for sx in (-1, 1):
        h.box(V(sx * 0.73, -2.35, 0.98), (0.12, 0.03, 0.42), red)
        h.box(V(sx * 0.73, -2.352, 0.74), (0.12, 0.03, 0.07), lamp)
    h.box(V(0, -2.37, 0.47), (1.62, 0.1, 0.18), dark)
    h.box(V(0, -2.357, 0.86), (0.33, 0.012, 0.165), plate)
    h.box(V(0, -2.357, 1.1), (0.24, 0.02, 0.04), dark)
    # 横：ミラー・取っ手・ドアの下の黒い帯
    for sx in (-1, 1):
        h.box(V(sx * 0.93, 1.5, 1.2), (0.12, 0.05, 0.2), dark)
        h.box(V(sx * 0.88, 1.5, 1.14), (0.08, 0.03, 0.03), dark)
        for y in (0.68, -0.58):
            h.box(V(sx * 0.853, y, 0.98), (0.014, 0.13, 0.035), dark)
        h.box(V(sx * 0.842, 0, 0.44), (0.02, 3.0, 0.1), dark)
    # 屋根のキャリア（機体の袋を載せる）
    for y in (1.2, -1.5):
        h.box(V(0, y, 2.06), (1.56, 0.06, 0.045), rack)
        for sx in (-1, 1):
            h.box(V(sx * 0.68, y, 2.0), (0.06, 0.09, 0.09), dark)
    parts = h.finish(bevel=0.008, bevel_segs=2)

    t = Build('Wheels', 'van')
    for sx in (-1, 1):
        for y in (1.45, -1.4):
            c = V(sx * 0.74, y, 0.33)
            t.torus(c, Y_, Z_, 0.235, (0.095, 0.11), tire, n=28, segs=10, p=3.0)
            t.cyl(c - X_ * 0.08, c + X_ * 0.085 * (1 if sx > 0 else 0.94), 0.2, wheel, segs=24)
            t.cyl(c + X_ * sx * 0.08, c + X_ * sx * 0.1, 0.075, dark, segs=16)
            # タイヤの上の黒いふち（車体のくぼみの代わり）
            t.torus(V(sx * 0.845, y, 0.33), Y_, Z_, 0.4, (0.035, 0.016), dark, n=20, segs=6, p=3.0, arc=(0.0, math.pi))
    wheels = t.finish(sharp=math.radians(50))

    ob = join([body, parts, wheels], 'Van')
    size = export(os.path.join(P['out'], 'van.glb'), [ob])
    lib.log(f'van.glb {size / 1024:.0f} KB, {tri_count([ob])} 三角形')
    preview(os.path.join(P['work'], 'van.png'), [ob], view=(1.3, 1.5, 0.55), res=1000, dist=0.62)
    preview(os.path.join(P['work'], 'van_back.png'), [ob], view=(-1.2, -1.6, 0.5), res=1000, dist=0.62)


BUILDERS = {'van': van}
