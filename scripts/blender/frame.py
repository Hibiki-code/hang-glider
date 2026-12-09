# 機体（Wills Wing Falcon 3 170）の骨組み：キール・前縁・クロスバー・キングポスト・コントロールフレーム・車輪・ワイヤー・金具
# つなぎ目の位置は src/falcon3.js の framePoints() から受け取る（P['frame']）。セイルはゲームの側（src/glider.js）で作る
# 機体の座標（前 = -Z・上 = +Y）は、Blender では (x, -z, y)。書き出すと元の機体の座標に戻る
import math, os
from lib import *
import lib

X_, Y_, Z_ = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)


def G(p):
    return V(p[0], -p[2], p[1])


def frame(P):
    F = P['frame']
    alu = mat('alu', '#b7bbc0', 0.3, 0.9)
    steel = mat('steel', '#9a9ea4', 0.28, 0.9)
    wire_m = mat('wire', '#3a3e44', 0.4, 0.8)
    fit = mat('fitting', '#17191c', 0.5)
    tire = mat('tire', '#141517', 0.85)
    hub = mat('hub', '#d6d7d8', 0.45)
    pocket = mat('sail_le', '#2B6FD3', 0.6)
    web = mat('webbing', '#1a1d20', 0.9)
    N, R, XC, K, A = (G(F[k]) for k in ('N', 'R', 'XC', 'K', 'A'))
    T, J, B = ([G(p) for p in F[k]] for k in ('T', 'J', 'B'))
    aft = (R - N).normalized()

    t = Build('Tubes', 'frame')   # 丸い物
    h = Build('Hard', 'frame')    # 角のある金具（角を丸める）

    # キール。前後の端に栓
    t.cyl(N, R, 0.021, alu, segs=20)
    t.sphere(R + aft * 0.004, (0.0215, 0.012, 0.0215), fit, segs=16, rings=8)
    # ノーズ：上下の板と、前の丸いカバー
    for dz in (0.024, -0.024):
        h.box(N + aft * 0.085 + Z_ * dz, (0.105, 0.2, 0.005), steel)
    for dx in (-0.03, 0.03):
        for dy in (0.03, 0.14):
            t.cyl(N + aft * dy + V(dx, 0, -0.031), N + aft * dy + V(dx, 0, 0.031), 0.0055, steel, segs=8)
    t.sphere(N - aft * 0.015, (0.085, 0.1, 0.042), fit, segs=20, rings=12)

    for i, sx in enumerate((-1, 1)):
        le = (T[i] - N).normalized()
        # 前縁のパイプと、それを包むセイルの袋（前縁ポケット）
        t.cyl(N + le * 0.05, T[i], 0.026, alu, segs=16)
        t.sphere(T[i] + le * 0.004, (0.027, 0.027, 0.027), fit, segs=12, rings=8)
        c = (-Y_ - le * (-Y_).dot(le)).normalized()   # 前縁に直角で、後ろ向き
        up = le.cross(c) * (1 if le.cross(c).z > 0 else -1)
        rings = []
        for k in range(0, 33):
            s = 0.03 + (0.985 - 0.03) * k / 32
            cen = N + (T[i] - N) * (s / 0.985) + c * 0.014 + up * 0.007
            taper = 1 - 0.25 * max(0, (s - 0.9) / 0.085)
            rings.append(t.ring(cen, c, up, 0.05 * taper, 0.035 * taper, 12, 2.2))
        t.skin(rings, pocket)
        # クロスバー（キールの下のまん中から、前縁へ）と、つなぎ目の金具
        jb = J[i] + V(0, 0, -0.04)
        t.cyl(XC, jb, 0.024, alu, segs=16)
        xb = (jb - XC).normalized()
        h.box(jb - xb * 0.03, (0.07, 0.07, 0.012), steel, rot=xb.to_track_quat('X', 'Z').to_matrix().to_4x4())
        t.cyl(jb - xb * 0.03 + Z_ * -0.02, J[i] - xb * 0.03 + Z_ * 0.035, 0.006, steel, segs=8)
        # コントロールフレーム：アップライトと、下の角の金具
        t.cyl(A, B[i], 0.0145, alu, segs=16)
        h.box(B[i] + V(0, 0, 0.004), (0.05, 0.046, 0.056), fit)
        t.cyl(B[i] + V(0, -0.03, 0), B[i] + V(0, 0.03, 0), 0.005, steel, segs=8)
        # ベースバーの車輪（ボディーランディングのとき転がる）
        wc = V(sx * F['wheelX'], B[i].y, B[i].z)
        t.torus(wc, Y_, Z_, 0.07, (0.03, 0.026), tire, n=28, segs=10)
        t.cyl(wc - X_ * 0.019, wc + X_ * 0.019, 0.052, hub, segs=24)
        t.cyl(wc - X_ * 0.026, wc + X_ * 0.026, 0.022, fit, segs=12)

    # クロスバーのまん中のつなぎ（キールの下）
    h.box(XC + V(0, 0, 0.0), (0.2, 0.11, 0.014), steel)
    t.cyl(XC + V(0, 0, -0.02), XC + V(0, 0, 0.05), 0.007, steel, segs=8)
    # ベースバー
    t.cyl(B[0], B[1], 0.0145, alu, segs=16)
    # コントロールフレームの頂点の金具
    h.box(A + V(0, 0, 0.004), (0.075, 0.06, 0.05), steel)
    t.cyl(A + V(-0.045, 0, -0.006), A + V(0.045, 0, -0.006), 0.006, steel, segs=8)
    # キングポスト
    kb = V(K.x, K.y, 0.02)
    t.cyl(kb, K, 0.014, alu, segs=14)
    t.sphere(K + V(0, 0, 0.004), (0.017, 0.017, 0.014), fit, segs=12, rings=8)
    h.box(kb + V(0, 0, 0.012), (0.045, 0.06, 0.028), steel)
    # 吊り下げ点のベルト（キールを巻く輪）
    t.torus(V(0, 0, 0), X_, Z_, 0.0245, (0.0035, 0.016), web, n=20, segs=6, p=3.0)

    # ワイヤー：下側（ベースバーの両端 → ノーズ・キール後端・クロスバー）、上側（キングポスト → 同じ所）。端にかしめの金具
    Nw, Rw = N + aft * 0.06, R - aft * 0.12

    def wire(a, b):
        d = (b - a).normalized()
        t.cyl(a, b, 0.0017, wire_m, segs=6, caps=False)
        for p, sg in ((a, 1), (b, -1)):
            t.cyl(p + d * sg * 0.03, p + d * sg * 0.075, 0.0042, steel, segs=8)
            t.cyl(p, p + d * sg * 0.032, 0.0028, steel, segs=6)

    for i in (0, 1):
        for q in (Nw + V(0, 0, -0.03), Rw + V(0, 0, -0.022), J[i] + V(0, 0, -0.04)):
            wire(B[i], q)
        wire(K, J[i] + V(0, 0, 0.03))
    wire(K, Nw + V(0, 0, 0.03))
    wire(K, Rw + V(0, 0, 0.022))

    ob = join([t.finish(sharp=math.radians(50)), h.finish(bevel=0.004, bevel_segs=2)], 'Frame')
    size = export(os.path.join(P['out'], 'frame.glb'), [ob])
    lib.log(f'frame.glb {size / 1024:.0f} KB, {tri_count([ob])} 三角形')
    preview(os.path.join(P['work'], 'frame.png'), [ob], view=(0.8, 1.6, 0.9), res=1100, dist=0.5)
    preview(os.path.join(P['work'], 'frame_low.png'), [ob], view=(0.5, 1.5, -0.25), res=1100, dist=0.5)


BUILDERS = {'frame': frame}
