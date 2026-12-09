# 書き出しが通るかの試し（node scripts/build-models.mjs test）
import os, math
from lib import *


def test(P):
    b = Build('Arm')
    skin = mat('skin', '#d9a987')
    pts = [V(0, 0, 0), V(0, 0, 0.3), V(0, 0.02, 0.33), V(0, 0.1, 0.6)]
    ws = [{'a': 1}, {'a': 0.8, 'b': 0.2}, {'a': 0.2, 'b': 0.8}, {'b': 1}]
    b.tube(pts, [0.05, 0.045, 0.045, 0.035], skin, ws=ws)
    ob = b.finish(subsurf=1)
    h = Build('Hard')
    h.box(V(0.3, 0, 0.1), (0.2, 0.2, 0.2), mat('metal', '#8d9197', 0.4, 1.0))
    hob = h.finish(bevel=0.01)
    arm = armature('Rig', [('a', (0, 0, 0), (0, 0, 0.3)), ('b', (0, 0, 0.3), (0, 0.1, 0.6)), ('b_end', (0, 0.1, 0.6), (0, 0.1, 0.65))])
    bind(ob, arm)
    size = export(os.path.join(P['work'], 'test.glb'), [arm, ob, hob])
    lib_log = __import__('lib').log
    lib_log('test.glb', size, 'bytes', tri_count([ob, hob]), 'tris', 'groups', [g.name for g in ob.vertex_groups])
    preview(os.path.join(P['work'], 'test.png'), [ob, hob], res=400)


BUILDERS = {'test': test}
