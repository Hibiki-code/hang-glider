# セイル（布）：1 枚張りの面、バテンの袋（上の面の細い盛り上がり）、後縁の折り返し、キールの上の白い帯
# 形そのもの（反り・ねじり・バテンの間のふくらみ・後縁のえぐれ）は src/falcon3.js の sailPoint() が決め、
# scripts/build-models.mjs が点の並びにして渡す（P['sail']）。ここでは面を張り、細部を足す
# 体を横へ寄せるとセイルのねじれが片寄る（ビローシフト）ので、右いっぱい・左いっぱいの姿を「シェイプキー」として持たせる
import math, os
import bpy
from lib import *
import lib


def G(p):
    return V(p[0], -p[2], p[1])


def sail(P):
    S = P['sail']
    sL, tL = S['sList'], S['tList']
    ns, nt = len(sL), len(tL)
    mats = [mat('sail_main', '#2B6FD3', 0.55), mat('sail_accent', '#F2F0EA', 0.55), mat('sail_hem', '#2259ad', 0.6), mat('sail_trim', '#d9dce0', 0.5), mat('sail_batten', '#1c3f7a', 0.6)]
    MAIN, ACC, HEM, TRIM, BAT = 0, 1, 2, 3, 4
    for m in mats:
        m.use_backface_culling = False   # 布は両面が見える
    shapes = ('base', 'R', 'L')
    verts = {k: [] for k in shapes}
    faces, fmat, uvs = [], [], []

    for side in S['sides']:
        sd = side['side']
        # 面
        base = len(verts['base'])
        for k in shapes:
            for i in range(ns):
                for j in range(nt):
                    verts[k].append(G(side['grid'][k][i][j]))
        for i in range(ns):
            for j in range(nt):
                uvs.append((sL[i] * S['HS'], tL[j] * 2.0))
        for i in range(ns - 1):
            for j in range(nt - 1):
                a, b = base + i * nt + j, base + (i + 1) * nt + j
                q = (a, b, b + 1, a + 1) if sd > 0 else (a, a + 1, b + 1, b)
                faces.append(q)
                fmat.append(HEM if j == nt - 2 else ACC if i < S['accentCols'] else MAIN)
        # バテンの袋：上に細い盛り上がり、下に細い帯（布ごしに見えるバテンの影）
        for bat in side['battens']:
            b0 = len(verts['base'])
            for k in shapes:
                pts = [[G(p) for p in row] for row in bat[k]]
                for j in range(nt):
                    l, c, r = pts[j]
                    tan = pts[min(nt - 1, j + 1)][1] - pts[max(0, j - 1)][1]
                    n = (r - l).cross(tan).normalized()
                    if n.z < 0:
                        n = -n
                    verts[k] += [l + n * 0.0012, c + n * 0.0065, r + n * 0.0012, l - n * 0.0025, r - n * 0.0025]
            for j in range(nt):
                uvs += [(0, tL[j])] * 5
            for j in range(nt - 1):
                a, b = b0 + j * 5, b0 + (j + 1) * 5
                for q, m in (((a, a + 1, b + 1, b), TRIM), ((a + 1, a + 2, b + 2, b + 1), TRIM), ((a + 3, b + 3, b + 4, a + 4), BAT)):
                    faces.append(q if sd > 0 else q[::-1])
                    fmat.append(m)

    me = bpy.data.meshes.new('Sail')
    me.from_pydata([tuple(v) for v in verts['base']], [], faces)
    for m in mats:
        me.materials.append(m)
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        poly.material_index = fmat[poly.index]
        poly.use_smooth = True
        for li in poly.loop_indices:
            uvl.data[li].uv = uvs[me.loops[li].vertex_index]
    me.update()
    ob = bpy.data.objects.new('Sail', me)
    bpy.context.scene.collection.objects.link(ob)
    ob.shape_key_add(name='Basis')
    for k in ('R', 'L'):
        key = ob.shape_key_add(name=k)
        for i, v in enumerate(verts[k]):
            key.data[i].co = v
    size = export(os.path.join(P['out'], 'sail.glb'), [ob], morph=True)
    lib.log(f'sail.glb {size / 1024:.0f} KB, {tri_count([ob])} 三角形')
    preview(os.path.join(P['work'], 'sail.png'), [ob], view=(0.5, 1.2, 1.0), res=1100, dist=0.42)
    preview(os.path.join(P['work'], 'sail_low.png'), [ob], view=(0.9, 1.4, -0.5), res=1100, dist=0.42)


BUILDERS = {'sail': sail}
