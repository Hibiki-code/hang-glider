# 木：スギ（針葉樹）と広葉樹、庭木・果樹。1 つの木を、見ている所からの遠さで 3 通りの細かさに描き分ける：
#   Hero = 足元（50 m まで。面は 1〜3 千）／名前だけ = そば（330 m まで。面は 100〜300）／Far = 中ほど・遠く（面は 6〜20）
#   庭木・果樹（small）は、そば（300 m まで）と遠く（smallFar）の 2 通り
# ゲームの側は、高さ 1・半径 1 の形を 1 本ごとに引きのばして並べ、葉の色（季節）を掛ける。なので、決まった大きさ（高さ H・半径 R）で作ってから 1 に縮める
# 頂点の色：葉は明るさ（上と外は明るく、下と奥は暗く）、幹は決まった茶色（lib.Paint）
import math, os, random
import bpy, bmesh
from mathutils import noise
from lib import *
import lib

BARK_SUGI = (0.150, 0.078, 0.045)    # 赤みのある茶（光の強さで書いた色）
BARK_BROAD = (0.105, 0.085, 0.062)   # 灰色がかった茶


def nz(p, f, seed):
    return noise.noise(V(p[0] * f + seed, p[1] * f - seed * 0.7, p[2] * f + seed * 1.3))


def ring(c, r, n, rot=0.0, fn=None):
    """水平な輪。fn(j, 角度) → (半径の倍率, 高さのずれ)"""
    out = []
    for j in range(n):
        a = rot + 2 * math.pi * j / n
        k, dz = fn(j, a) if fn else (1.0, 0.0)
        out.append(V(c[0] + math.cos(a) * r * k, c[1] + math.sin(a) * r * k, c[2] + dz))
    return out


def trunk(p, pts, radii, n, bark, seed=0.0, rough=0.0):
    rings = []
    for i, (c, r) in enumerate(zip(pts, radii)):
        rings.append(ring(c, r, n, rot=i * 0.3, fn=lambda j, a: (1 + rough * nz((math.cos(a), math.sin(a), c[2] * 0.4), 2.0, seed + i), 0)))
    cols = [tuple(x * (0.75 + 0.35 * min(1, i / max(1, len(pts) - 1) * 2)) for x in bark) for i in range(len(pts))]
    p.loft(rings[::-1], cols[::-1], fix=True)


def sugi_light(u):
    return 0.42 + 0.64 * u ** 0.8     # 上ほど日が当たる（u = 高さ 0〜1）


def conifer(name, H, R, tiers, segs, rows, trunk_n, seed, base=0.30, under=True):
    """スギ：まっすぐな幹と、下へたれた枝の段。base = 枝のいちばん下の高さ（幹の見える割合）"""
    rnd = random.Random(seed)
    p = Paint(name)
    tr = 0.30 if trunk_n > 5 else 0.26
    zs = [0, 0.04, 0.15, 0.45, 0.8]
    rs = [tr * 1.45, tr * 1.08, tr * 0.92, tr * 0.6, tr * 0.25]
    if trunk_n <= 5:
        zs, rs = [0, 0.42], [tr, tr * 0.6]
    trunk(p, [V(0, 0, z * H) for z in zs], rs, trunk_n, BARK_SUGI, seed, 0.12 if trunk_n > 5 else 0)
    z0 = base * H
    for i in range(tiers):
        u = i / tiers                                   # 0 = いちばん下の段
        zb = z0 + (H - z0) * u ** 0.92
        zt = z0 + (H - z0) * min(1.0, ((i + 1.75) / tiers)) ** 0.92
        last = i == tiers - 1
        if last:
            zt = H
        prof = (1 - u) ** 0.78 * (0.55 + 0.45 * min(1, u * 5 + 0.35))   # 下のほうは少しすぼむ
        r = R * (0.16 + 0.84 * prof) * (0.9 + 0.2 * rnd.random())
        cx, cy = (rnd.random() - 0.5) * 0.16 * r, (rnd.random() - 0.5) * 0.16 * r
        rot = rnd.random() * 6.28
        h = zt - zb
        rings, cols = [], []
        for k in range(rows + 1):
            f = k / rows                                # 0 = 段の上（内側）、1 = 段のすそ
            rad = r * ((0.03 if last else 0.2) + (0.97 if last else 0.8) * f ** 0.8)
            sd = seed + i * 7.1

            def fn(j, a, f=f, rad=rad, sd=sd):
                jag = (0.13 if j % 2 else -0.11) * f * f            # すそはぎざぎざ
                wob = 0.16 * f * nz((math.cos(a) * 1.3, math.sin(a) * 1.3, f), 1.7, sd)
                droop = -h * (0.16 + 0.18 * (j % 2)) * f ** 2.2       # 枝先はたれる
                return 1 + jag + wob, droop
            rings.append(ring((cx, cy, zb + h * (1 - f)), rad, segs, rot + (0.5 * 6.28 / segs if k % 2 and rows > 2 else 0), fn))
            cols.append(sugi_light(zb / H) * (0.66 + 0.40 * f) + 0.06 * rnd.random())
        p.loft(rings, cols, cap_top=(cols[0] * 0.9 if under else None), cap_bottom=(cols[-1] * 0.42 if under else None))
    return p.finish(scale=(1 / R, 1 / R, 1 / H))


def conifer_far(name):
    """遠くのスギ：すそがぎざぎざの、とんがり帽子 1 つ（面 6 枚）"""
    p = Paint(name)
    tip = p.verts([V(0, 0, 1.0)], sugi_light(1.0))[0]
    rim = p.verts([V(math.cos(a) * k, math.sin(a) * k, 0.1 + dz) for a, k, dz in
                   [(j * math.pi / 3, 1.0 + (0.1 if j % 2 else -0.08), -0.03 if j % 2 else 0.03) for j in range(6)]], sugi_light(0.12) * 0.92)
    for j in range(6):
        p.face((tip, rim[j], rim[(j + 1) % 6]))
    return p.finish()


def leaf_light(u):
    return 0.50 + 0.60 * max(0.0, min(1.0, (u - 0.32) / 0.68)) ** 0.85


def blob(p, c, r, sub, seed, light, rough=0.5, mottle=0.16):
    """でこぼこの葉のかたまり。light(z) → その高さの明るさ。面ごとに平らに塗る（葉の重なりに見える）"""
    res = bmesh.ops.create_icosphere(p.bm, subdivisions=sub, radius=1.0)
    faces = set()
    for v in res['verts']:
        d = v.co.copy()
        k = 1 + rough * (0.6 * nz(d, 1.4, seed) + 0.4 * nz(d, 3.4, seed + 9)) - (0.22 * max(0, -d.z - 0.2))  # 下側は少し平ら
        co = V(c[0] + d.x * r[0] * k, c[1] + d.y * r[1] * k, c[2] + d.z * r[2] * k)
        v.co = co
        b = light(co.z) * (0.78 + 0.22 * max(0.0, min(1.0, d.z * 1.4 + 0.75))) * (0.92 + 0.3 * (k - 1)) * (1 + mottle * nz(d, 5.5, seed + 4))
        v[p.col] = (b * 0.5, b * 0.5, b * 0.5, 1.0)
        faces.update(v.link_faces)
    for f in faces:
        f.smooth = False


def broad(name, H, R, blobs, sub, trunk_n, seed, limbs=0, trunk_top=0.5):
    """広葉樹：幹（と大枝）、でこぼこの葉のかたまり"""
    rnd = random.Random(seed)
    p = Paint(name)
    tr = 0.3
    light = lambda z: leaf_light(z / H)
    lean = V((rnd.random() - 0.5) * 0.5, (rnd.random() - 0.5) * 0.5, 0)
    top = V(lean.x, lean.y, trunk_top * H)
    if trunk_n > 5:
        zs = [0, 0.03, 0.12, 0.3, trunk_top]
        trunk(p, [V(lean.x * (z / trunk_top) ** 1.5, lean.y * (z / trunk_top) ** 1.5, z * H) for z in zs], [tr * 1.5, tr * 1.1, tr * 0.92, tr * 0.8, tr * 0.66], trunk_n, BARK_BROAD, seed, 0.14)
    else:
        trunk(p, [V(0, 0, 0), top], [tr, tr * 0.6], trunk_n, BARK_BROAD)
    for bi, (bx, by, bz, rx, rz) in enumerate(blobs):
        c = (bx * R, by * R, bz * H)
        blob(p, c, (rx * R, rx * R, rz * H), sub, seed + bi * 3.3, light)
        if bi < limbs:   # 大枝：幹の上から、葉のかたまりのまん中へ
            mid = V((top.x + c[0]) / 2, (top.y + c[1]) / 2, top.z + (c[2] - top.z) * 0.62)
            trunk(p, [top - V(0, 0, 0.4), mid, V(*c)], [tr * 0.5, tr * 0.34, tr * 0.16], 5, BARK_BROAD)
    return p.finish(scale=(1 / R, 1 / R, 1 / H))


def broad_far(name):
    """遠くの広葉樹：地面に届く丸いかたまり 1 つ（宙に浮いて見えないように）"""
    p = Paint(name)
    blob(p, (0, 0, 0.5), (0.92, 0.92, 0.52), 1, 7.0, lambda z: 0.5 + 0.55 * max(0.0, min(1.0, (z - 0.2) / 0.8)), rough=0.3, mottle=0.0)
    return p.finish()


NEAR_BLOBS = [(0, 0, 0.70, 0.66, 0.30), (0.46, 0.14, 0.60, 0.50, 0.21), (-0.40, -0.30, 0.61, 0.50, 0.21), (0.02, 0.50, 0.60, 0.44, 0.19)]
HERO_BLOBS = [(0.02, -0.03, 0.76, 0.55, 0.24), (0.52, 0.10, 0.63, 0.46, 0.19), (-0.44, -0.30, 0.64, 0.48, 0.20), (0.04, 0.54, 0.62, 0.44, 0.18),
              (-0.36, 0.40, 0.70, 0.40, 0.17), (0.30, -0.46, 0.68, 0.42, 0.18), (0.62, -0.30, 0.52, 0.34, 0.14), (-0.66, 0.08, 0.52, 0.34, 0.14),
              (0.10, 0.10, 0.60, 0.50, 0.16), (-0.12, -0.60, 0.54, 0.34, 0.14)]
DIMS = {'conifer': (2.6, 15), 'coniferHero': (2.6, 15), 'coniferFar': (2.6, 15), 'broad': (4.2, 11), 'broadHero': (4.2, 11), 'broadFar': (4.2, 11), 'small': (2.4, 4), 'smallFar': (2.4, 4)}


def trees(P):
    obs = [
        conifer('coniferHero', 15, 2.6, tiers=13, segs=10, rows=2, trunk_n=9, seed=5),
        conifer('conifer', 15, 2.6, tiers=6, segs=6, rows=1, trunk_n=5, seed=3, under=False),
        conifer_far('coniferFar'),
        broad('broadHero', 11, 4.2, HERO_BLOBS, sub=3, trunk_n=9, seed=4, limbs=6, trunk_top=0.46),
        broad('broad', 11, 4.2, NEAR_BLOBS, sub=2, trunk_n=5, seed=2),
        broad_far('broadFar'),
        broad('small', 4, 2.4, [(0, 0, 0.66, 0.92, 0.36), (0.3, 0.2, 0.6, 0.6, 0.26)], sub=2, trunk_n=5, seed=8, trunk_top=0.5),
        broad('smallFar', 4, 2.4, [(0.05, 0.03, 0.65, 0.95, 0.37)], sub=1, trunk_n=5, seed=8, trunk_top=0.5),
    ]
    size = export_painted(os.path.join(P['out'], 'trees.glb'), obs)
    lib.log(f'trees.glb {size / 1024:.0f} KB：' + '、'.join(f'{o.name} {tri_count([o])}' for o in obs))
    # 確かめ用の絵（元の大きさに戻して、葉の色を掛けて並べる）
    shown = []
    for i, o in enumerate(obs):
        R, H = DIMS[o.name]
        shown.append(show(o, (i * 9.5 - 33, 0, 0), (R, R, H), (0.05, 0.14, 0.035)))
        o.hide_render = True
    bpy.context.view_layer.update()
    preview(os.path.join(P['work'], 'trees.png'), shown, view=(0.25, -1.6, 0.28), res=1600, dist=0.62)


BUILDERS = {'trees': trees}
