# Blender でモデルを作るための道具。形はすべてここの関数でコードから作る（手で作った .blend は無い）
# 座標は Blender のまま：Z が上。人は -Y を向いて立つ（左手が +X）。書き出すと glTF の Y 上・+Z 前になる
import bpy, bmesh, math, os
from mathutils import Vector, Matrix


def V(*a):
    return Vector(a)


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, color, rough=0.8, metal=0.0, alpha=1.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*srgb(color), 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    m.use_backface_culling = True  # 片面だけ描く（書き出すと doubleSided = false）
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        for k, v in (('surface_render_method', 'BLENDED'), ('blend_method', 'BLEND')):
            try:
                setattr(m, k, v)
            except Exception:
                pass
    return m


class Build:
    """bmesh で 1 つの物を組み立てる。loft = 輪切りをつないだ筒。重み（骨の名前 → 割合）は輪ごとに決める"""

    def __init__(self, name, default_group='body'):
        self.name = name
        self.bm = bmesh.new()
        self.dl = self.bm.verts.layers.deform.verify()
        self.groups = []
        self.mats = []
        self.default = {default_group: 1.0}

    def g(self, n):
        if n not in self.groups:
            self.groups.append(n)
        return self.groups.index(n)

    def m(self, material):
        if material not in self.mats:
            self.mats.append(material)
        return self.mats.index(material)

    def weigh(self, verts, w=None):
        for vert in verts:
            for bn, wt in (w or self.default).items():
                if wt > 0:
                    vert[self.dl][self.g(bn)] = wt

    # 輪：中心 c、面の中の 2 つの軸 u・v、半径 ru・rv、p = 丸さ（2 = だ円、大きいほど四角い）。f(角度) → (u, v) にかける倍率
    def ring(self, c, u, v, ru, rv, segs=16, p=2.0, w=None, f=None):
        vs = []
        e = 2.0 / p
        for k in range(segs):
            a = 2 * math.pi * k / segs
            ca, sa = math.cos(a), math.sin(a)
            x = math.copysign(abs(ca) ** e, ca) * ru
            y = math.copysign(abs(sa) ** e, sa) * rv
            if f:
                fx, fy = f(a)
                x *= fx
                y *= fy
            vs.append(self.bm.verts.new(c + u * x + v * y))
        self.weigh(vs, w)
        return vs

    def skin(self, rings, material, caps=(True, True)):
        mi = self.m(material)
        faces = []
        for a, b in zip(rings, rings[1:]):
            n = len(a)
            for k in range(n):
                faces.append(self.bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k])))
        for end, on in ((0, caps[0]), (-1, caps[1])):
            if not on:
                continue
            r = rings[end]
            c = self.bm.verts.new(sum((x.co for x in r), Vector()) / len(r))
            # ふたの中心の重みは、輪の最初の点と同じにする
            for gi, wt in r[0][self.dl].items():
                c[self.dl][gi] = wt
            n = len(r)
            for k in range(n):
                tri = (r[(k + 1) % n], r[k], c) if end == 0 else (r[k], r[(k + 1) % n], c)
                faces.append(self.bm.faces.new(tri))
        for f in faces:
            f.material_index = mi
            f.smooth = True
        return faces

    # 道すじ pts に沿った筒。radii = 半径（数か (ru, rv)）。ref = 輪の u 軸をそろえる向き。ws = 輪ごとの重み
    def tube(self, pts, radii, material, ref=Vector((1, 0, 0)), segs=12, p=2.0, ws=None, caps=(True, True), f=None):
        rings = []
        n = len(pts)
        for i, c in enumerate(pts):
            t = (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()
            u = (ref - t * ref.dot(t)).normalized()
            v = t.cross(u)
            r = radii[i]
            ru, rv = r if isinstance(r, (tuple, list)) else (r, r)
            rings.append(self.ring(c, u, v, ru, rv, segs, p, ws[i] if ws else None, f))
        self.skin(rings, material, caps)
        return rings

    def _own(self, geom, material, w):
        verts = [x for x in geom if isinstance(x, bmesh.types.BMVert)]
        mi = self.m(material)
        seen = set()
        for vert in verts:
            for f in vert.link_faces:
                if f not in seen:
                    seen.add(f)
                    f.material_index = mi
                    f.smooth = True
        self.weigh(verts, w)
        return verts

    def sphere(self, c, r, material, w=None, segs=16, rings=10, rot=None):
        s = r if isinstance(r, (tuple, list, Vector)) else (r, r, r)
        mx = Matrix.Translation(c) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((s[0], s[1], s[2], 1))
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=1.0, matrix=mx)
        return self._own(res['verts'], material, w)

    def box(self, c, size, material, w=None, rot=None):
        mx = Matrix.Translation(c) @ (rot or Matrix.Identity(4)) @ Matrix.Diagonal((size[0], size[1], size[2], 1))
        res = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mx)
        return self._own(res['verts'], material, w)

    # 輪っか（ドーナツ）。c = 中心、u・v = 輪の面の 2 軸、R = 輪の半径 (ru, rv)、r = 管の半径（外向き, 軸向き）。arc = (始め, 終わり) の角度で一部だけ
    def torus(self, c, u, v, R, r, material, n=24, segs=8, w=None, p=2.0, arc=None):
        Ru, Rv = R if isinstance(R, (tuple, list)) else (R, R)
        rr, rn = r if isinstance(r, (tuple, list)) else (r, r)
        nrm = u.cross(v).normalized()
        a0, a1 = arc if arc else (0.0, 2 * math.pi)
        cnt = n + 1 if arc else n
        rings = []
        for i in range(cnt):
            a = a0 + (a1 - a0) * i / n
            cc = c + u * (Ru * math.cos(a)) + v * (Rv * math.sin(a))
            rad = (u * (Rv * math.cos(a)) + v * (Ru * math.sin(a))).normalized()  # だ円の外向き
            rings.append(self.ring(cc, nrm, rad, rn, rr, segs, p, w))
        if not arc:
            rings.append(rings[0])
        self.skin(rings, material, caps=(bool(arc), bool(arc)))
        return rings

    def cyl(self, a, b, r, material, w=None, segs=16, r2=None, caps=True):
        return self.tube([a, b], [r, r if r2 is None else r2], material, ref=_perp(b - a), segs=segs, ws=[w, w] if w else None, caps=(caps, caps))

    # subsurf = なめらかにする段数。bevel = 角を丸める幅（かたい物用。0 でなし）
    def finish(self, subsurf=0, bevel=0.0, bevel_segs=2, sharp=None, solidify=0.0):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        if sharp is not None:
            for e in self.bm.edges:
                if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > sharp:
                    e.smooth = False
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        for m in self.mats:
            me.materials.append(m)
        for gname in self.groups:
            ob.vertex_groups.new(name=gname)
        if solidify:
            mod = ob.modifiers.new('Solid', 'SOLIDIFY')
            mod.thickness = solidify
            mod.offset = 1.0
        if bevel > 0:
            mod = ob.modifiers.new('Bevel', 'BEVEL')
            mod.width = bevel
            mod.segments = bevel_segs
            mod.limit_method = 'ANGLE'
            mod.angle_limit = math.radians(35)
            ob.modifiers.new('WN', 'WEIGHTED_NORMAL').keep_sharp = True
        if subsurf:
            mod = ob.modifiers.new('Subsurf', 'SUBSURF')
            mod.levels = subsurf
            mod.render_levels = subsurf
        apply_mods(ob)
        return ob


# v0・f0 より後に作った部分を、左右に写して（x → −x）もう 1 つ作る。骨の名前の .L は .R になる
def mirror(b, v0, f0):
    b.bm.verts.ensure_lookup_table()
    b.bm.faces.ensure_lookup_table()
    faces = b.bm.faces[f0:]
    geom = b.bm.verts[v0:] + faces + list({e for f in faces for e in f.edges})
    res = bmesh.ops.duplicate(b.bm, geom=geom)
    for x in res['geom']:
        if isinstance(x, bmesh.types.BMVert):
            x.co.x = -x.co.x
            items = list(x[b.dl].items())
            x[b.dl].clear()
            for gi, wt in items:
                n = b.groups[gi]
                x[b.dl][b.g(n[:-2] + '.R' if n.endswith('.L') else n)] = wt
    bmesh.ops.reverse_faces(b.bm, faces=[x for x in res['geom'] if isinstance(x, bmesh.types.BMFace)])


def mark(b):
    b.bm.verts.ensure_lookup_table()
    b.bm.faces.ensure_lookup_table()
    return len(b.bm.verts), len(b.bm.faces)


def lerp(a, b, t):
    return a + (b - a) * t


def _perp(d):
    d = d.normalized()
    a = Vector((1, 0, 0)) if abs(d.x) < 0.9 else Vector((0, 1, 0))
    return (a - d * a.dot(d)).normalized()


def apply_mods(ob):
    bpy.context.view_layer.objects.active = ob
    for m in list(ob.modifiers):
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
            bpy.ops.object.modifier_apply(modifier=m.name)


def join(obs, name):
    obs = [o for o in obs if o]
    if len(obs) > 1:
        bpy.context.view_layer.objects.active = obs[0]
        with bpy.context.temp_override(object=obs[0], active_object=obs[0], selected_objects=obs, selected_editable_objects=obs):
            bpy.ops.object.join()
    obs[0].name = name
    obs[0].data.name = name
    return obs[0]


def set_origin(ob, p):
    """物の原点を p に移す（見た目は動かさない）"""
    p = Vector(p)
    ob.data.transform(Matrix.Translation(-p))
    ob.location = ob.location + p


# 骨組み。bones = [(名前, 根もと, 先)]。親子はつけない（すべて骨組みの直下。動かす側で 1 本ずつ向きを決める）
def armature(name, bones):
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
        bpy.ops.object.mode_set(mode='EDIT')
        for n, head, tail in bones:
            eb = arm.edit_bones.new(n)
            eb.head = Vector(head)
            eb.tail = Vector(tail)
        bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def bind(mesh_ob, arm_ob):
    mesh_ob.parent = arm_ob
    mod = mesh_ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = arm_ob


def export(path, obs, morph=False, **extra):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
              export_animations=False, export_skins=True, export_cameras=False, export_lights=False,
              export_extras=False, export_tangents=False, export_morph=morph, export_morph_normal=False, export_def_bones=False)
    kw.update(extra)
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props})
    return os.path.getsize(path)


def tri_count(obs):
    n = 0
    for o in obs:
        if o.type == 'MESH':
            n += sum(len(p.vertices) - 2 for p in o.data.polygons)
    return n


# 確かめ用の絵を 1 枚描く（.cache/blender/ に出す。ゲームには入らない）
def preview(path, obs, view=(1.0, -1.6, 0.6), res=800, dist=1.25):
    sc = bpy.context.scene
    pts = [o.matrix_world @ Vector(c) for o in obs if o.type == 'MESH' for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    c, size = (lo + hi) / 2, (hi - lo).length
    cam = bpy.data.cameras.new('cam')
    cam.lens = 60
    cob = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(cob)
    d = Vector(view).normalized()
    cob.location = c + d * size * dist * 1.55
    cob.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    cam.clip_end = 1000
    sc.camera = cob
    sun = bpy.data.lights.new('sun', 'SUN')
    sun.energy = 3.5
    sob = bpy.data.objects.new('sun', sun)
    sc.collection.objects.link(sob)
    sob.rotation_euler = (math.radians(50), 0, math.radians(35))
    w = bpy.data.worlds.new('w')
    try:
        w.use_nodes = True
    except Exception:
        pass
    bg = next((n for n in w.node_tree.nodes if n.type == 'BACKGROUND'), None)
    if bg:
        bg.inputs[0].default_value = (0.62, 0.7, 0.8, 1)
        bg.inputs[1].default_value = 0.9
    sc.world = w
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 20
    sc.cycles.device = 'CPU'
    try:
        sc.cycles.use_denoising = True
    except Exception:
        pass
    sc.render.resolution_x = res
    sc.render.resolution_y = res
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    for o in (cob, sob):
        bpy.data.objects.remove(o)


# --- 色つきの形（木・建物）：頂点ごとに色を持たせ、材質なしで書き出す ---
# ゲームの側は同じ形をたくさん並べて、1 つごとの色（季節の葉の色・壁の色）を掛ける。
# 頂点の色 = (r, g, b, fix)。fix = 0 なら「明るさ」（1 つごとの色に掛ける。ファイルには半分の値で入れ、読むとき 2 倍する）、
# fix = 1 なら「決まった色」（幹・窓・土台など。1 つごとの色を掛けない）
class Paint:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.verts.layers.float_color.new('Col')

    def _set(self, verts, color, fix):
        c = (color, color, color) if isinstance(color, (int, float)) else color
        for v in verts:
            v[self.col] = (c[0] * (1 if fix else 0.5), c[1] * (1 if fix else 0.5), c[2] * (1 if fix else 0.5), 0.0 if fix else 1.0)

    def verts(self, pts, color=1.0, fix=False):
        vs = [self.bm.verts.new(p) for p in pts]
        self._set(vs, color, fix)
        return vs

    def face(self, vs):
        try:
            f = self.bm.faces.new(vs)
            f.smooth = True
            return f
        except ValueError:
            return None

    # 面 1 枚（頂点を共有しないので、色も影のつき方も面ごと）。grad = (はじめの 2 点の色, 残りの点の色)
    def quad(self, pts, color=1.0, fix=False, grad=None, smooth=False):
        vs = self.verts(pts, color, fix)
        if grad:
            self._set(vs[:2], grad[0], fix)
            self._set(vs[2:], grad[1], fix)
        f = self.face(vs)
        if f:
            f.smooth = smooth
        return f

    # 箱。faces = 作る面（'+x' '-x' '+y' '-y' '+z' '-z'）。色は面ごとに同じ
    def box(self, lo, hi, color=1.0, fix=False, faces=('+x', '-x', '+y', '-y', '+z'), shade=None):
        x0, y0, z0 = lo
        x1, y1, z1 = hi
        F = {'+x': [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)], '-x': [(x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)],
             '+y': [(x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1)], '-y': [(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)],
             '+z': [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], '-z': [(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)]}
        for k in faces:
            c = color
            if shade and not fix:
                c = color * shade.get(k, 1.0)
            self.quad(F[k], c, fix)
        return self

    # 輪をつないだ筒。rings = [[点…]]（どの輪も同じ数）。colors = 輪ごとの色
    def loft(self, rings, colors, fix=False, cap_top=None, cap_bottom=None):
        vs = [self.verts(r, colors[i] if isinstance(colors, list) else colors, fix) for i, r in enumerate(rings)]
        n = len(vs[0])
        for a, b in zip(vs, vs[1:]):
            for j in range(n):
                self.face((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
        if cap_top is not None:
            self.face(self.verts(rings[0], cap_top, fix)[::-1])
        if cap_bottom is not None:
            self.face(self.verts(rings[-1], cap_bottom, fix))
        return vs

    def finish(self, scale=(1, 1, 1), flat=False, recalc=True):
        if recalc:
            bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces[:])
        bmesh.ops.scale(self.bm, vec=Vector(scale), verts=self.bm.verts[:])
        if flat:
            for f in self.bm.faces:
                f.smooth = False
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        ca = me.color_attributes.get('Col')
        me.color_attributes.active_color = ca
        try:
            me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
        except Exception:
            pass
        return ob


def export_painted(path, obs):
    return export(path, obs, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True,
                  export_materials='NONE', export_texcoords=False)


# 確かめ用の絵で、色つきの形に「1 つごとの色」(tint) を掛けて見せる材質
def look_mat(name, tint):
    m = mat(name, '#808080', 0.9)
    m.use_backface_culling = False
    tree = m.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    attr = tree.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'Col'
    mix = tree.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mul = tree.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = (tint[0] * 2, tint[1] * 2, tint[2] * 2)
    tree.links.new(attr.outputs['Color'], mul.inputs[0])
    tree.links.new(attr.outputs['Alpha'], mix.inputs[0])
    tree.links.new(attr.outputs['Color'], mix.inputs[6])
    tree.links.new(mul.outputs[0], mix.inputs[7])
    tree.links.new(mix.outputs[2], bsdf.inputs['Base Color'])
    return m


# 確かめ用：形の写しを、大きさ・場所・色を変えて置く
def show(ob, loc, scale, tint):
    o = ob.copy()
    o.data = ob.data.copy()
    bpy.context.scene.collection.objects.link(o)
    o.location, o.scale = loc, scale
    o.data.materials.clear()
    o.data.materials.append(look_mat(f'look_{ob.name}_{len(bpy.data.materials)}', tint))
    return o
