# 人の形：パイロット（フローターハーネス／ハングハーネス）と、立っている人（離陸場のスタッフ・着陸場のスタッフ）
# 立った姿で作る：足の裏が z = 0、-Y を向く、左手が +X。寸法は src/glider.js の腕・脚の長さと合わせてある
#   パイロットの座標（重心が原点・うつぶせで頭が -Z・背中が +Y）とは、(x, y, z)人 = (-x, y, Z0 - z)パイロット
# パイロットは「皮（Body）＋骨（Rig）」で書き出し、ゲームの側で骨を 1 本ずつ動かす。頭（Head）と袋（Boot）は別の部品
import math, os
import bmesh
from lib import *
import lib

Z0 = 1.15
UA, FA, HAND, TH, SH, FOOT = 0.32, 0.30, 0.075, 0.45, 0.45, 0.22
X_, Y_, Z_ = V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)
PIVOT = V(0, 0.012, 1.62)  # 首のつけ根（頭はここで回す）


def joints():
    """左側の関節の位置（楽に立って、腕を下げた姿）"""
    S = V(0.21, -0.02, 1.57)
    E = S + V(math.sin(0.14), 0, -math.cos(0.14)) * UA
    d = V(0.0998, -0.2955, -0.9553).normalized()   # 前腕の向き（ひじを少し曲げている）
    W = E + d * FA
    G = W + d * HAND                                # にぎった筒の中心
    s = (V(0, -1, 0) - d * V(0, -1, 0).dot(d)).normalized()  # にぎった筒の向き（小指 → 親指）
    H = V(0.10, -0.02, 0.98)
    K = H + V(0, -math.sin(0.06), -math.cos(0.06)) * TH
    A = K + V(0, math.sin(0.04), -math.cos(0.04)) * SH
    f = V(0, -0.97, -0.243).normalized()
    return dict(S=S, E=E, W=W, G=G, d=d, s=s, H=H, K=K, A=A, T=A + f * FOOT, f=f)


TORSO = [  # (高さ, 前後の中心, 横の半径, 前後の半径, 四角さ)
    (0.93, -0.005, 0.178, 0.122, 2.4), (1.02, -0.005, 0.172, 0.118, 2.4), (1.12, -0.008, 0.158, 0.110, 2.3),
    (1.24, -0.012, 0.170, 0.118, 2.3), (1.36, -0.016, 0.186, 0.128, 2.4), (1.46, -0.012, 0.196, 0.122, 2.5),
    (1.53, -0.006, 0.202, 0.108, 2.5), (1.585, 0.000, 0.172, 0.09, 2.3), (1.625, 0.004, 0.09, 0.072, 2.0),
    (1.66, 0.008, 0.062, 0.062, 2.0),
]


def torso_at(z):
    """高さ z での胴の (前後の中心, 横の半径, 前後の半径, 四角さ)"""
    for a, b in zip(TORSO, TORSO[1:]):
        if a[0] <= z <= b[0]:
            t = (z - a[0]) / (b[0] - a[0])
            return tuple(lerp(a[i], b[i], t) for i in range(1, 5))
    return (TORSO[0] if z < TORSO[0][0] else TORSO[-1])[1:]


def body(b, L, J, hem=0.885, collar=False, gloves=True, loose=0.0):
    # --- 胴（上着）。loose = すそのゆとり（上着は腰のあたりで体から離れる） ---
    rows = [(hem, -0.005, 0.166, 0.114, 2.3)] + TORSO
    ease = lambda z: loose * (1 - min(1, max(0, (z - 1.08) / 0.3)) ** 2)
    rows = [(z, cy - ease(z) * 0.2, rx + ease(z), ry + ease(z) * 0.9, p) for z, cy, rx, ry, p in rows]
    if loose:  # 前のファスナー
        zs = [r for r in rows if r[0] < 1.6]
        b.tube([V(0, cy - ry - 0.0015, z) for z, cy, rx, ry, p in zs], [(0.007, 0.0035)] * len(zs), L['trim'], ref=X_, segs=6, p=3.0)
    b.skin([b.ring(V(0, cy, z), X_, Y_, rx, ry, 24, p) for z, cy, rx, ry, p in rows], L['top'])
    if collar:
        b.torus(V(0, 0.006, 1.642), X_, Y_, (0.066, 0.064), (0.012, 0.02), L['collar'], n=20, segs=8)
    # --- 腰（ズボンの上） ---
    rows = [(1.03, -0.005, 0.166, 0.112, 2.4), (0.95, -0.005, 0.174, 0.12, 2.4), (0.89, -0.004, 0.168, 0.116, 2.3),
            (0.85, -0.002, 0.12, 0.1, 2.2), (0.826, 0, 0.05, 0.06, 2.0)]
    b.skin([b.ring(V(0, cy, z), X_, Y_, rx, ry, 24, p) for z, cy, rx, ry, p in reversed(rows)], L['bottom'])

    v0, f0 = mark(b)
    S, E, W, G, d, s = J['S'], J['E'], J['W'], J['G'], J['d'], J['s']
    H, K, A = J['H'], J['K'], J['A']
    ua, td, sd = (E - S).normalized(), (K - H).normalized(), (A - K).normalized()
    UAw, FAw, HDw, THw, SHw, FTw = ({n + '.L': 1.0} for n in ('upperarm', 'forearm', 'hand', 'thigh', 'shin', 'foot'))
    mix = lambda a, b_, t: {next(iter(a)): 1 - t, next(iter(b_)): t}
    BD = {'body': 1.0}

    # --- 腕（そで）。肩は胴と半々、ひじは上腕と前腕でなめらかに ---
    pts = [S + V(-0.05, 0, -0.012), S + V(-0.004, 0, -0.014), S + ua * 0.07 + X_ * 0.004, lerp(S, E, 0.42), lerp(S, E, 0.78), E - ua * 0.035, E, E + d * 0.04,
           lerp(E, W, 0.35), lerp(E, W, 0.75), W - d * 0.012, W + d * 0.012]
    rad = [0.05, 0.058, 0.061, 0.056, 0.051, 0.049, 0.049, 0.049, 0.048, 0.042, 0.038, 0.037]
    ws = [BD, mix(BD, UAw, 0.5), mix(BD, UAw, 0.85), UAw, UAw, mix(UAw, FAw, 0.2), mix(UAw, FAw, 0.5), mix(UAw, FAw, 0.8), FAw, FAw, FAw, FAw]
    b.tube(pts, rad, L['top'], ref=Y_, segs=14, ws=ws)

    # --- 手：筒をにぎった形。m = 手の甲の反対（手のひら → 筒）の向き ---
    hm = L['glove'] if gloves else L['skin']
    m = d.cross(s)
    cs = [W - d * 0.014, W + d * 0.02 - m * 0.006, G - d * 0.02 - m * 0.02, G + d * 0.014 - m * 0.022, G + d * 0.03 - m * 0.016]
    rr = [(0.028, 0.024), (0.034, 0.021), (0.044, 0.017), (0.045, 0.0165), (0.04, 0.012)]
    b.skin([b.ring(c, s, m, ru, rv, 12, 2.6, HDw) for c, (ru, rv) in zip(cs, rr)], hm)
    fat = 1.12 if gloves else 1.0
    for off, r in ((0.0315, 0.0108), (0.0105, 0.0112), (-0.0105, 0.0108), (-0.0315, 0.0095)):
        r *= fat
        rg = 0.0175 + r
        ps = [G + s * off + (d * math.cos(a) + m * math.sin(a)) * rg for a in map(math.radians, (-55, -20, 20, 60, 100, 140, 180, 212))]
        b.tube(ps, [r * 1.05] + [r] * 6 + [r * 0.85], hm, ref=s, segs=8, ws=[HDw] * 8)
    ps = [G - d * 0.04 - m * 0.012 + s * 0.03, G - d * 0.036 + m * 0.012 + s * 0.046, G - d * 0.012 + m * 0.03 + s * 0.05, G + d * 0.008 + m * 0.034 + s * 0.046]
    b.tube(ps, [0.0135 * fat, 0.0125 * fat, 0.0115 * fat, 0.01 * fat], hm, ref=s, segs=8, ws=[HDw] * 4)
    if gloves:  # 手袋のそで口
        b.torus(W + d * 0.004, s, m, (0.034, 0.03), (0.006, 0.012), hm, n=14, segs=6, w=FAw)

    # --- 脚（ズボン） ---
    pts = [H - td * 0.02, H + td * 0.06, lerp(H, K, 0.4), lerp(H, K, 0.75), K - td * 0.05, K, K + sd * 0.05,
           lerp(K, A, 0.3) + Y_ * 0.006, lerp(K, A, 0.65), lerp(K, A, 0.92), A + sd * 0.012]
    rad = [(0.084, 0.09), (0.092, 0.098), (0.084, 0.088), (0.07, 0.073), (0.064, 0.066), (0.062, 0.064), (0.061, 0.063),
           (0.06, 0.064), (0.054, 0.056), (0.05, 0.052), (0.049, 0.05)]
    ws = [mix(BD, THw, 0.7), THw, THw, THw, mix(THw, SHw, 0.2), mix(THw, SHw, 0.5), mix(THw, SHw, 0.8), SHw, SHw, SHw, SHw]
    b.tube(pts, rad, L['bottom'], ref=X_, segs=14, ws=ws)

    # --- 靴（足首から先）と、くつ底 ---
    rows = [(0.085, 0.022, 0.022, 0.044, 2.5), (0.07, 0.036, 0.036, 0.05, 2.8), (0.03, 0.043, 0.047, 0.059, 3.0),
            (-0.02, 0.046, 0.045, 0.057, 3.0), (-0.08, 0.049, 0.036, 0.048, 3.0), (-0.14, 0.052, 0.03, 0.042, 3.0),
            (-0.19, 0.048, 0.026, 0.038, 2.8), (-0.225, 0.034, 0.02, 0.032, 2.5)]
    b.skin([b.ring(V(A.x, A.y + y, cz), X_, Z_, rx, rz, 12, p, FTw) for y, rx, rz, cz, p in rows], L['shoe'])
    b.skin([b.ring(V(A.x, A.y + y, 0.011), X_, Z_, rx * 1.05, 0.011, 12, 4.0, FTw) for y, rx, rz, cz, p in rows], L['sole'])
    b.tube([A + Z_ * 0.06, A + Z_ * 0.01, A - Z_ * 0.03], [0.04, 0.041, 0.04], L['shoe'], ref=X_, segs=10, ws=[SHw, mix(SHw, FTw, 0.5), FTw])
    mirror(b, v0, f0)


def floater_harness(b, L, J):
    """フローターハーネス（講習生用）：胴を巻く帯、肩のベルト、背中のバッグ（オレンジの線）、もものベルト"""
    off = 0.017
    rings = []
    for z in (0.895, 0.915, 1.0, 1.08, 1.16, 1.24, 1.32, 1.385, 1.405):
        cy, rx, ry, p = torso_at(z)
        k = 0.4 if z in (0.895, 1.405) else 1.0   # ふちは胴に寄せる
        rings.append(b.ring(V(0, cy, z), X_, Y_, rx + off * k, ry + off * k, 24, p))
    b.skin(rings, L['vest'])
    v0, f0 = mark(b)
    # 肩のベルト：胸 → 肩の上 → 背中
    ps = [V(0.095, -0.150, 1.39), V(0.105, -0.128, 1.50), V(0.112, -0.07, 1.585), V(0.114, 0.0, 1.612), V(0.11, 0.07, 1.58), V(0.1, 0.118, 1.50), V(0.092, 0.135, 1.39)]
    b.tube(ps, [(0.024, 0.007)] * 7, L['vest'], ref=X_, segs=8, p=3.0)
    # もものベルト
    H, K = J['H'], J['K']
    td = (K - H).normalized()
    b.torus(H + td * 0.1, X_, td.cross(X_), (0.092, 0.097), (0.006, 0.017), L['vest'], n=18, segs=6, w={'thigh.L': 1.0}, p=3.0)
    # バッグのオレンジの線
    b.tube([V(0.115, 0.268, 1.10), V(0.115, 0.276, 1.26), V(0.115, 0.268, 1.42)], [(0.012, 0.004)] * 3, L['stripe'], ref=X_, segs=6, p=3.0)
    mirror(b, v0, f0)
    # 背中のバッグ（予備のパラシュートが入っている）
    rows = [(0.985, 0.10, 0.03, 0.172), (1.0, 0.135, 0.062, 0.19), (1.08, 0.152, 0.076, 0.198), (1.25, 0.155, 0.08, 0.2),
            (1.42, 0.15, 0.074, 0.196), (1.495, 0.13, 0.058, 0.186), (1.51, 0.09, 0.028, 0.17)]
    b.skin([b.ring(V(0, cy, z), X_, Y_, rx, ry, 16, 3.6) for z, rx, ry, cy in rows], L['vest'])


def pod_harness(b, L):
    """ハングハーネス：胴を包む外側"""
    off = 0.02
    rings = []
    for z in (0.9, 0.93, 1.02, 1.12, 1.24, 1.36, 1.46, 1.5, 1.52):
        cy, rx, ry, p = torso_at(z)
        k = 0.35 if z in (0.9, 1.52) else 1.0
        rings.append(b.ring(V(0, cy + 0.004, z), X_, Y_, rx + off * k, ry + off * k * 1.2, 24, p))
    b.skin(rings, L['harness'])
    v0, f0 = mark(b)
    ps = [V(0.1, -0.15, 1.5), V(0.112, -0.07, 1.59), V(0.114, 0.0, 1.615), V(0.11, 0.08, 1.585), V(0.1, 0.14, 1.5)]
    b.tube(ps, [(0.03, 0.008)] * 5, L['harness'], ref=X_, segs=8, p=3.0)
    mirror(b, v0, f0)
    # 背中の板（吊り下げのベルトが出る所）
    rows = [(1.0, 0.09, 0.02, 0.15), (1.06, 0.12, 0.04, 0.17), (1.25, 0.13, 0.05, 0.178), (1.42, 0.12, 0.04, 0.17), (1.48, 0.085, 0.02, 0.15)]
    b.skin([b.ring(V(0, cy, z), X_, Y_, rx, ry, 14, 3.2) for z, rx, ry, cy in rows], L['harness'])


def boot(L, sub):
    """ハングハーネスの下半分：うつぶせのとき脚を包む袋（しずくの形）"""
    b = Build('Boot')
    z0, y0 = Z0 - 0.06, -0.01
    prof = [(-0.02, 0.15), (0.0, 0.185), (0.12, 0.2), (0.3, 0.205), (0.55, 0.19), (0.8, 0.158), (1.0, 0.118), (1.12, 0.078), (1.18, 0.04)]
    b.skin([b.ring(V(0, y0 + 0.012 * min(1, h / 0.6), z0 - h), X_, Y_, r, r * 0.8, 20, 2.2) for h, r in reversed(prof)], L['harness'])
    # 前を閉じるファスナーの線（腹の側）
    b.tube([V(0, y0 - 0.2 * 0.8 - 0.002, z0 - 0.1), V(0, y0 - 0.205 * 0.8 - 0.002, z0 - 0.3), V(0, y0 - 0.19 * 0.8 + 0.001, z0 - 0.55), V(0, y0 - 0.158 * 0.8 + 0.004, z0 - 0.8), V(0, y0 - 0.118 * 0.8 + 0.007, z0 - 1.0)],
           [(0.008, 0.004)] * 5, L['trim'], ref=X_, segs=6, p=3.0)
    return b.finish(subsurf=sub)


def head(L, kind, sub):
    """頭。kind = helmet（ヘルメットとサングラス）／hair（髪）／cap（帽子）"""
    b = Build('Head', 'head')
    skin = L['skin']
    rows = [(1.632, -0.046, 0.026, 0.028), (1.648, -0.036, 0.046, 0.05), (1.675, -0.024, 0.06, 0.07), (1.705, -0.014, 0.068, 0.084),
            (1.74, -0.006, 0.073, 0.093), (1.775, 0.0, 0.076, 0.097), (1.81, 0.004, 0.076, 0.097), (1.842, 0.008, 0.068, 0.088),
            (1.864, 0.01, 0.05, 0.066), (1.876, 0.011, 0.025, 0.034)]
    b.skin([b.ring(V(0, cy, z), X_, Y_, rx, ry, 24, 2.15) for z, cy, rx, ry in rows], skin)
    b.tube([V(0, 0.014, 1.575), V(0, 0.008, 1.64), V(0, 0.002, 1.70)], [0.054, 0.05, 0.05], skin, ref=X_, segs=12)   # 首
    b.sphere(V(0, -0.101, 1.74), (0.0115, 0.015, 0.021), skin, segs=10, rings=8, rot=Matrix.Rotation(math.radians(-18), 4, 'X'))  # 鼻
    for sx in (1, -1):
        b.sphere(V(sx * 0.078, 0.008, 1.748), (0.009, 0.018, 0.03), skin, segs=10, rings=8)       # 耳
        b.sphere(V(sx * 0.03, -0.0885, 1.778), (0.0082, 0.006, 0.006), L['eye'], segs=10, rings=6)  # 目
        b.sphere(V(sx * 0.031, -0.091, 1.797), (0.016, 0.005, 0.0032), L['brow'], segs=10, rings=6,
                 rot=Matrix.Rotation(sx * 0.3, 4, 'Z') @ Matrix.Rotation(-sx * 0.1, 4, 'Y'))        # まゆ
    b.sphere(V(0, -0.091, 1.686), (0.021, 0.006, 0.0045), L['lip'], segs=10, rings=6)              # 口
    parts = []
    if kind == 'hair':
        b.sphere(V(0, 0.012, 1.80), (0.0815, 0.101, 0.088), L['hair'], segs=20, rings=12)
    elif kind == 'cap':
        b.sphere(V(0, 0.02, 1.775), (0.079, 0.096, 0.07), L['hair'], segs=20, rings=12)
        b.sphere(V(0, 0.008, 1.818), (0.0845, 0.1045, 0.074), L['cap'], segs=20, rings=12)
        b.sphere(V(0, -0.128, 1.806), (0.072, 0.06, 0.006), L['cap'], segs=16, rings=6, rot=Matrix.Rotation(math.radians(-7), 4, 'X'))  # つば
        b.sphere(V(0, 0.008, 1.892), (0.012, 0.012, 0.006), L['cap'], segs=8, rings=4)             # てっぺんのボタン
    else:
        # サングラス：顔の前をぐるりと回る帯
        ps = [V(0.079 * math.cos(a), 0.101 * math.sin(a), 1.777) for a in (math.radians(x) for x in (198, 215, 235, 255, 270, 285, 305, 325, 342))]
        b.tube(ps, [(0.012, 0.004)] + [(0.021, 0.006)] * 7 + [(0.012, 0.004)], L['visor'], ref=Z_, segs=8, p=3.0)
        # あごひも
        b.tube([V(0.088, 0.0, 1.71), V(0.074, -0.03, 1.662), V(0.032, -0.05, 1.63), V(-0.032, -0.05, 1.63), V(-0.074, -0.03, 1.662), V(-0.088, 0.0, 1.71)],
               [(0.009, 0.003)] * 6, L['trim'], ref=Y_, segs=6, p=3.0)
        # ヘルメットの外側：球から、顔の前と首の下を切り取って、厚みをつける
        hb = Build('Helm', 'head')
        vs = hb.sphere(V(0, 0.012, 1.795), (0.099, 0.118, 0.104), L['helmet'], segs=24, rings=16)
        bmesh.ops.delete(hb.bm, geom=[v for v in vs if v.co.z < 1.70 or (v.co.y < -0.035 and v.co.z < 1.795)], context='VERTS')
        parts.append(hb.finish(subsurf=sub, solidify=0.013))
        # ふちのゴムと、後ろの調節のつまみ
        tb = Build('HelmTrim', 'head')
        tb.sphere(V(0, 0.128, 1.74), (0.016, 0.008, 0.016), L['trim'], segs=10, rings=6)
        parts.append(tb.finish(subsurf=1))
    ob = join([b.finish(subsurf=sub)] + parts, 'Head')
    set_origin(ob, PIVOT)
    return ob


def M(L):
    """色の表 → 材質"""
    spec = {'skin': 0.6, 'eye': 0.25, 'lip': 0.6, 'brow': 0.9, 'hair': 0.75, 'top': 0.85, 'bottom': 0.9, 'shoe': 0.7, 'sole': 0.9,
            'glove': 0.75, 'collar': 0.8, 'cap': 0.85, 'helmet': 0.28, 'visor': 0.12, 'trim': 0.6, 'vest': 0.8, 'stripe': 0.7, 'harness': 0.8}
    base = {'eye': '#1a1512', 'lip': '#a8685c', 'sole': '#1b1b1d', 'trim': '#15171a', 'visor': '#0d1014'}
    base.update(L)
    base.setdefault('brow', base.get('hair', '#2a2320'))
    pre = L['_name']
    return {k: mat(f'{pre}_{k}', c, spec.get(k, 0.8), 0.35 if k == 'visor' else 0.0) for k, c in base.items() if not k.startswith('_')}


LOOKS = {
    # フローターハーネスのパイロット：ベージュの長そで、黒いズボン、灰色の靴、赤い手袋、青いヘルメット。ハーネスは黒にオレンジの線
    'pilot_floater': dict(skin='#d2a17f', top='#D8D2C2', bottom='#17191c', shoe='#B4B8BE', glove='#C2362C', helmet='#2D4F8F', vest='#15171a', stripe='#E0622F'),
    # ハングハーネスのパイロット：そで・脚は青みの灰色、ハーネスは深い緑
    'pilot_pod': dict(skin='#d2a17f', top='#34424c', bottom='#34424c', shoe='#15181a', glove='#15181a', helmet='#2D4F8F', harness='#1E2B24'),
    # 離陸場のスタッフ：白髪まじりの短い髪、灰色がかったベージュの上着に白いえり、こげ茶のズボン
    'launch_staff': dict(skin='#d9a987', hair='#8f8f8c', brow='#6f6d69', top='#8b877d', bottom='#3a3835', shoe='#2a2a2c', collar='#e8e6e0'),
    # 着陸場のスタッフ：赤い上着、紺の帽子、黒いズボン（見た目は見当）
    'field_staff': dict(skin='#cf9f7c', hair='#1f1d1c', top='#D9483B', bottom='#22262b', shoe='#b4b8be', cap='#27364f', collar='#D9483B'),
}


def person(P, name, sub=1):
    L = M(dict(LOOKS[name], _name=name))
    J = joints()
    pilot = name.startswith('pilot')
    b = Build('Body')
    body(b, L, J, hem=0.925 if pilot else 0.84, collar=not pilot, gloves=pilot, loose=0 if pilot else 0.03)
    if name == 'pilot_floater':
        floater_harness(b, L, J)
    if name == 'pilot_pod':
        pod_harness(b, L)
    bob = b.finish(subsurf=sub)
    hob = head(L, 'helmet' if pilot else 'cap' if 'cap' in LOOKS[name] else 'hair', sub)
    obs = [bob, hob]
    if name == 'pilot_pod':
        obs.append(boot(L, sub))
    if pilot:
        # 骨：関節から関節へ。印（_end・_ax）は向きを読むためだけの骨で、皮は動かさない
        bones = [('body', (0, 0, 0.98), (0, 0, 1.5))]
        for sx, sfx in ((1, '.L'), (-1, '.R')):
            q = lambda v: (v.x * sx, v.y, v.z)
            bones += [('upperarm' + sfx, q(J['S']), q(J['E'])), ('forearm' + sfx, q(J['E']), q(J['W'])), ('hand' + sfx, q(J['W']), q(J['G'])),
                      ('hand_end' + sfx, q(J['G']), q(J['G'] + J['d'] * 0.03)), ('hand_ax' + sfx, q(J['G'] + J['s'] * 0.1), q(J['G'] + J['s'] * 0.13)),
                      ('thigh' + sfx, q(J['H']), q(J['K'])), ('shin' + sfx, q(J['K']), q(J['A'])), ('foot' + sfx, q(J['A']), q(J['T'])),
                      ('foot_end' + sfx, q(J['T']), q(J['T'] + J['f'] * 0.03))]
        arm = armature('Rig', bones)
        bind(bob, arm)
        obs.insert(0, arm)
    size = export(os.path.join(P['out'], name + '.glb'), obs)
    lib.log(f'{name}.glb {size / 1024:.0f} KB, {tri_count(obs)} 三角形')
    meshes = [o for o in obs if o.type == 'MESH']
    preview(os.path.join(P['work'], name + '_front.png'), meshes, view=(0.55, -1.6, 0.35), res=900, dist=1.05)
    preview(os.path.join(P['work'], name + '_head.png'), [hob], view=(0.7, -1.5, 0.15), res=700, dist=1.1)


BUILDERS = {n: (lambda P, n=n: person(P, n)) for n in LOOKS}
