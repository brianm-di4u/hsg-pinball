# Spa City Pinball: 3D toy models, built procedurally and exported as one GLB each.
#   python art-src/blender/toys.py art-src/models [name ...] [--no-preview] [--review <dir>]
#       starts Blender on this file: the one BLENDER_BIN names, else `blender` on the PATH (the models were last exported with 5.2)
#   blender -b --factory-startup --python art-src/blender/toys.py -- art-src/models [name ...]      the same, by hand
# Conventions (the game code depends on them):
#   - real scale in metres, Blender Z up (the glTF exporter converts to +Y up), front of every toy faces -Y
#   - one GLB per model: <out>/<name>.glb, transforms applied; origin as noted per model
#   - materials are solid Principled BSDF colours (sRGB hex from research/town-content.md), no image textures
#   - every GLB is quantized after Blender wrote it (KHR_mesh_quantization): normals and vertex colours; points and UVs stay floats, to the hair
#   - names the code drives: glass_lit, glass_dark, neon_turquoise, neon_coral, sign_panel, bumper_body,
#     bumper_cap (top face UV disc 0..1), flipper_body (planar UV 0..1 from above), flipper_rubber, spinner_plate (UV 0..1 both faces),
#     beacon; Bathhouse Row is bh_body (matte), bh_gloss and its glass_lit, coloured in the vertices
# After building, every GLB is re-read (JSON + binary) and checked: the nodes the game moves, the UVs it paints on, triangles, bytes, no images,
# transforms applied. Any miss is a FAILED line and exit code 1 (so is an error while building), and nothing is rendered.
# Then the GLBs are re-imported into a clean scene and rendered as a contact sheet: <out>/preview.png.
import math, os, sys, json, struct, random, traceback
try:
    import bpy, bmesh
    from mathutils import Vector, Matrix
except ImportError:   # plain Python: hand this file to Blender and end as it ends
    import shutil, subprocess
    exe = os.environ.get('BLENDER_BIN') or shutil.which('blender')
    if not exe: sys.exit('toys.py needs Blender: set BLENDER_BIN to its program file, or put blender on the PATH')
    sys.exit(subprocess.call([exe, '-b', '--factory-startup', '--python-exit-code', '1', '--python', os.path.abspath(__file__), '--'] + sys.argv[1:]))

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
REVIEW = None
if '--review' in ARGS:
    i = ARGS.index('--review'); REVIEW = os.path.abspath(ARGS[i + 1]); del ARGS[i:i + 2]
NO_PREVIEW = '--no-preview' in ARGS
ARGS = [a for a in ARGS if not a.startswith('--')]
OUT = os.path.abspath(ARGS[0] if ARGS else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'models'))
ONLY = set(ARGS[1:])
os.makedirs(OUT, exist_ok=True)
PI = math.pi

def srgb(h):
    h = h.lstrip('#'); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

# ---------- materials (one datablock per name, so names stay exact across models) ----------
_mats = {}
def mat(name, color, metal=0.0, rough=0.5, coat=0.0, emit=0.0, alpha=1.0):
    if name in _mats: return _mats[name]
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*srgb(color), 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if coat: b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = 0.08
    if emit: b.inputs['Emission Color'].default_value = (*srgb(color), 1); b.inputs['Emission Strength'].default_value = emit
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
    m.diffuse_color = (*srgb(color), alpha)
    _mats[name] = m
    return m

M = {  # name: (hex, metallic, roughness, coat, emission, alpha)
    # brick / stucco / stone: rough 0.7-0.85; tile: semi-gloss 0.35; copper: metal 1, rough 0.4 (+ verdigris patina)
    'stucco': ('#F3EFE6', 0, 0.82), 'cream_brick': ('#E6D7B5', 0, 0.8), 'stone_trim': ('#D9CFBA', 0, 0.72),
    'yellow_brick': ('#E3CF94', 0, 0.8), 'lozenge_brick': ('#6E4B2F', 0, 0.78), 'buff_brick': ('#D8C29A', 0, 0.8),
    'tan_trim': ('#B89A6A', 0, 0.72), 'red_tile': ('#A9432C', 0, 0.35, 0.15), 'red_tile_shadow': ('#7E2F1F', 0, 0.4),
    'green_tile': ('#4E7D5B', 0, 0.35, 0.3), 'terra_cotta': ('#C46A3E', 0, 0.7), 'iron': ('#1F2A24', 0.6, 0.45),
    'copper': ('#B87333', 1, 0.4), 'copper_patina': ('#5E9E88', 0.25, 0.6), 'bronze': ('#6B4E2E', 1, 0.4),
    'brass': ('#C9A23F', 1, 0.3), 'gold': ('#D4AF37', 1, 0.28), 'sash': ('#F7F4EC', 0, 0.5),
    'skylight_cobalt': ('#2B4C9B', 0, 0.12, 0.5), 'skylight_amber': ('#D9A23A', 0, 0.12, 0.5),
    'dome_buff': ('#D8C29A', 0, 0.35, 0.3), 'dome_tan': ('#B89A6A', 0, 0.35, 0.3), 'dome_cream': ('#EFE4C8', 0, 0.35, 0.3),
    'dome_ochre': ('#C8963E', 0, 0.35, 0.3), 'turquoise_tile': ('#3FA8A0', 0, 0.35, 0.4),
    'roof_flat': ('#8F897F', 0, 0.9), 'glass_dark': ('#1C2A36', 0, 0.1), 'glass_lit': ('#F2C46D', 0, 0.25),
    'arlington_brick': ('#E8D49C', 0, 0.8), 'shadow': ('#3A3A38', 0, 0.9),
    'tower_steel': ('#BFC4C9', 0.7, 0.35), 'deck_white': ('#EEF0EE', 0, 0.5), 'deck_floor': ('#6E7378', 0, 0.8),
    'concrete': ('#A9A49A', 0, 0.85), 'roof_dark': ('#4A4F55', 0, 0.6),
    'vapors_stone': ('#D9CBB0', 0, 0.8), 'vapors_stone_dark': ('#B5A385', 0, 0.82), 'hedge': ('#3F5E34', 0, 0.9), 'terrazzo': ('#D8D0C2', 0, 0.4), 'canopy_white': ('#F4F2EC', 0, 0.45), 'sign_body': ('#24434F', 0.2, 0.45),
    'sign_panel': ('#FFFFFF', 0, 0.4), 'starburst_gold': ('#D9B44A', 1, 0.3),   # W3-S3-16: the marquee's panel white under its picture (was #F2EEE4)
    'neon_turquoise': ('#40E0D0', 0, 0.3, 0, 1.0), 'neon_coral': ('#FF6F61', 0, 0.3, 0, 1.0),
    # W3-S3-16: the toys' finish as the game draws it (view3d.js set these at runtime before): the bumper's spring-water teal body (the
    # cold colour of its thermal(), which colours it in play), its white cap under the cap's picture, its base's sheen
    'bumper_base': ('#141414', 0, 0.45), 'chrome': ('#E6E8EA', 1, 0.12),
    'bumper_body': ('#1F7F78', 0, 0.15, 0, 0, 0.72), 'bumper_cap': ('#FFFFFF', 0, 0.6, 0.4),
    'flipper_body': ('#FFFFFF', 0, 0.36, 0.5), 'flipper_rubber': ('#C8202A', 0, 0.65),   # W3-S3-16: the bat white under its picture (was #F5F3EE, 0.3)
    'spinner_plate': ('#F0ECE2', 0, 0.75), 'beacon': ('#D9A640', 0, 0.35),   # W3-S3-16: the spinner's plate a matte card under its picture (was #E9E6DF, metal 0.3, 0.35)
}
# W3-S3-16: a toy's own finish of a material it shares with other toys (one datablock a name, so it is set as each toy is exported):
# {toy: {material: roughness}}. The bumpers' chrome skirt and the spinner's bracket are brushed, so they do not mirror the bright playfield.
OWN_FINISH = {'bumper': {'chrome': 0.45}, 'spinner': {'chrome': 0.5}}
def own_finish(name):
    for mn in {k for d in OWN_FINISH.values() for k in d}:
        if mn in _mats:
            b = next(n for n in _mats[mn].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            b.inputs['Roughness'].default_value = OWN_FINISH.get(name, {}).get(mn, M[mn][2])

def mt(name):
    p = list(M[name]) + [None, 0, 0.5, 0, 0, 1.0][len(M[name]):]
    return mat(name, p[0], p[1], p[2], p[3], p[4], p[5])

# ---------- geometry helpers ----------
def link(ob):
    bpy.context.scene.collection.objects.link(ob); return ob

def bevel(ob, w=0.00025, seg=2, angle=40):
    md = ob.modifiers.new('bv', 'BEVEL'); md.width = w; md.segments = seg
    md.limit_method = 'ANGLE'; md.angle_limit = math.radians(angle)
    return ob

def loft(rings, mats, name='part', caps=(True, True), closed=False, face_mat=None, cap_mat=0, uv=None, recalc=True):
    """Skin consecutive point loops (each a closed loop, CCW seen from the profile's 'up').
    Coincident points merge, so a ring of identical points is a pole and collapsed faces drop out."""
    bm = bmesh.new(); vmap = {}
    def V(p):
        k = (round(p[0], 8), round(p[1], 8), round(p[2], 8))
        v = vmap.get(k)
        if v is None: v = vmap[k] = bm.verts.new(k)
        return v
    R = [[V(p) for p in ring] for ring in rings]
    def F(vs, mi):
        out = []
        for v in vs:
            if not out or out[-1] is not v: out.append(v)
        while len(out) > 1 and out[0] is out[-1]: out.pop()
        if len(out) < 3 or len(set(out)) != len(out): return
        try: bm.faces.new(out).material_index = mi
        except ValueError: pass
    js = list(range(len(R) - 1)) + ([len(R) - 1] if closed else [])
    for j in js:
        a, b = R[j], R[(j + 1) % len(R)]
        n = len(a)
        for i in range(n):
            i2 = (i + 1) % n
            F((a[i], a[i2], b[i2], b[i]), face_mat(j, i) if face_mat else 0)
    if caps[0]: F(R[0][::-1], cap_mat)
    if caps[1]: F(R[-1], cap_mat)
    if recalc: bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if uv:
        lay = bm.loops.layers.uv.new('UVMap')
        for f in bm.faces:
            for l in f.loops: l[lay].uv = uv(l.vert.co)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in (mats if isinstance(mats, (list, tuple)) else [mats]): me.materials.append(m)
    return link(bpy.data.objects.new(name, me))

def blk(x0, x1, y0, y1, z0, z1, m, bv=0.0, seg=2, name='blk'):
    r = lambda z: [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
    ob = loft([r(z0), r(z1)], m, name, recalc=False)
    if bv: bevel(ob, bv, seg)
    return ob

def lathe(profile, mats, segs=32, cx=0.0, cy=0.0, z0=0.0, a0=0.0, caps=True, closed=False, face_mat=None, uv=None, name='lathe'):
    rings = [[(cx + r * math.cos(a0 + 2 * PI * i / segs), cy + r * math.sin(a0 + 2 * PI * i / segs), z0 + z) for i in range(segs)] for r, z in profile]
    return loft(rings, mats, name, (caps, caps), closed, face_mat, 0, uv)

def prism_xz(pts, y0, y1, m, name='prism'):
    """Polygon in the XZ plane (the facade plane) extruded along Y from y0 to y1."""
    return loft([[(x, y0, z) for x, z in pts], [(x, y1, z) for x, z in pts]], m, name)

def prism_yz(pts, x0, x1, m, name='prism'):
    return loft([[(x0, y, z) for y, z in pts], [(x1, y, z) for y, z in pts]], m, name)

def tube(path, r, m, closed=False, sides=6, normal=None, name='tube', caps=True):
    """Round tube along a polyline. `normal` is the path's plane normal (keeps the rings from twisting). caps: its ends are closed (not worth it inside another part)."""
    P = [Vector(p) for p in path]; n = len(P); rings = []
    for i in range(n):
        if closed: t = P[(i + 1) % n] - P[i - 1]
        else: t = P[min(i + 1, n - 1)] - P[max(i - 1, 0)]
        t.normalize()
        ref = Vector(normal) if normal else t.orthogonal()
        u = t.cross(ref)
        if u.length < 1e-9: u = t.orthogonal()
        u.normalize(); v = t.cross(u)
        rings.append([tuple(P[i] + r * (math.cos(2 * PI * k / sides) * u + math.sin(2 * PI * k / sides) * v)) for k in range(sides)])
    return loft(rings, m, name, (caps and not closed,) * 2, closed)

def strut(p0, p1, r, m, sides=6, name='strut', caps=True):
    return tube([p0, p1], r, m, sides=sides, name=name, caps=caps)

def hip(x0, x1, y0, y1, z, h, m, ridge=0.0, inset=None, courses=1, lip=0.00012, caps=None, fascia=None, name='roof'):
    """Hipped tile roof over a rectangle, built as overlapping courses (each course's lip reads as a tile row).
    ridge: fraction of the long side kept as a ridge (0 = pyramid); inset=(ix, iy) gives a flat-topped cap instead.
    m may be a list (one material per course, cycled). caps: material for rolled hip/ridge caps; fascia: eave board."""
    W, D = x1 - x0, y1 - y0
    if inset: ax, ay = inset
    elif W >= D: ax, ay = (W / 2) * (1 - ridge), D / 2
    else: ax, ay = W / 2, (D / 2) * (1 - ridge)
    def rect(t, e=0.0):
        zz = z + t * h
        return [(x0 + t * ax - e, y0 + t * ay - e, zz), (x1 - t * ax + e, y0 + t * ay - e, zz),
                (x1 - t * ax + e, y1 - t * ay + e, zz), (x0 + t * ax - e, y1 - t * ay + e, zz)]
    ms = m if isinstance(m, (list, tuple)) else [m]
    for k in range(courses):
        ta, tb_ = k / courses, (k + 1) / courses
        loft([rect(ta, lip if k else 0.0), rect(tb_)], ms[k % len(ms)], name, (True, k == courses - 1), recalc=False)
    if fascia: blk(x0, x1, y0, y1, z - 0.0003, z + 0.00005, fascia, 0.00005, 1, 'fascia')
    if caps:
        b0, b1 = rect(0), rect(1); r = 0.00011; seen = set()
        for k in range(4):
            strut(b0[k], b1[k], r, caps, 5, 'hipcap')
            p, q = b1[k], b1[(k + 1) % 4]
            key = frozenset((tuple(round(c, 7) for c in p), tuple(round(c, 7) for c in q)))
            if (Vector(p) - Vector(q)).length > 1e-6 and key not in seen:
                seen.add(key); strut(p, q, r, caps, 5, 'ridgecap')

def panes(xs, z0, z1, w, yf, m, t=0.0004):
    """Window panes standing 0.6*t proud of a wall whose front face is at y = yf."""
    for x in xs: blk(x - w / 2, x + w / 2, yf - 0.6 * t, yf + 0.4 * t, z0, z1, m, name='pane')

def arch(xc, z0, w, h, y0, y1, m, n=6, name='arch'):
    zc = z0 + h - w / 2
    pts = [(xc - w / 2, z0), (xc + w / 2, z0)] + [(xc + w / 2 * math.cos(PI * i / n), zc + w / 2 * math.sin(PI * i / n)) for i in range(n + 1)]
    return prism_xz(pts, y0, y1, m, name)

def sphere(c, r, m, segs=12, rings=6):
    prof = [(r * math.sin(PI * j / rings), -r * math.cos(PI * j / rings)) for j in range(rings + 1)]
    return lathe(prof, m, segs, c[0], c[1], c[2], name='ball')

# ---------- detail helpers: mouldings, recessed openings, trim ----------
SB = 0.00006   # small bevel on trim pieces (catches a highlight on every edge)
def tb(x0, x1, y0, y1, z0, z1, m, bv=SB, name='trim'):
    return blk(x0, x1, y0, y1, z0, z1, m, bv, 1, name) if bv else blk(x0, x1, y0, y1, z0, z1, m, 0, name=name)

# moulding profiles: (outward offset from the wall, height above the base line)
def arch_pts(x, z0, w, h, n=8):
    zc = z0 + h - w / 2
    return [(x - w / 2, z0), (x + w / 2, z0)] + [(x + w / 2 * math.cos(PI * i / n), zc + w / 2 * math.sin(PI * i / n)) for i in range(n + 1)]

def opening(x, z0, w, h, yf, glass, reveal, depth=0.00045, arch=False, sill=None, sill_bv=SB, mull=None, hood=None, key=None, through=False):
    """A window/door recessed `depth` into a wall whose front face is y = yf. Returns the cutter (pass it to carve()):
    its sides become the reveals (material `reveal`), its back cap the glass. Adds sill / glazing bars / hood / keystone."""
    pts = arch_pts(x, z0, w, h) if arch else [(x - w / 2, z0), (x + w / 2, z0), (x + w / 2, z0 + h), (x - w / 2, z0 + h)]
    y1 = yf + (0.02 if through else depth)
    cut = loft([[(px, yf - 0.001, pz) for px, pz in pts], [(px, y1, pz) for px, pz in pts]], [reveal, glass], 'cut', cap_mat=1)
    yb = yf + depth
    if sill: tb(x - w / 2 - 0.0002, x + w / 2 + 0.0002, yf - 0.00028, yf + 0.0002, z0 - 0.0002, z0, sill, sill_bv)
    if mull and not through:
        t = 0.0001; zs = z0 + (h - w / 2 if arch else h * 0.62)
        tb(x - t / 2, x + t / 2, yb - 0.00012, yb + 0.00002, z0, (zs if arch else z0 + h), mull, 0, 'mull')
        tb(x - w / 2, x + w / 2, yb - 0.00012, yb + 0.00002, zs - t / 2, zs + t / 2, mull, 0, 'mull')
    if hood:
        zt = z0 + h
        tb(x - w / 2 - 0.00022, x + w / 2 + 0.00022, yf - 0.00026, yf + 0.0001, zt, zt + 0.00024, hood)
    if key and arch:
        zt = z0 + h
        prism_xz([(x - 0.00018, zt - 0.00036), (x + 0.00018, zt - 0.00036), (x + 0.00028, zt + 0.0001), (x - 0.00028, zt + 0.0001)],
                 yf - 0.00018, yf + 0.0001, key, 'key')
    return cut

def carve(body, cuts):
    """Boolean-subtract the opening cutters from a wall body (exact solver; cutter materials transfer to the cut faces)."""
    cuts = [c for c in cuts if c]
    if not cuts: return body
    vl = bpy.context.view_layer
    def only(objs, act):
        for o in bpy.context.scene.objects: o.select_set(False)
        for o in objs: o.select_set(True)
        vl.objects.active = act
    only([body], body); bpy.ops.object.convert(target='MESH')
    only(cuts, cuts[0])
    if len(cuts) > 1: bpy.ops.object.join()
    cut = vl.objects.active
    md = body.modifiers.new('cut', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.solver = 'EXACT'; md.object = cut
    md.material_mode = 'TRANSFER'
    only([body], body); bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.data.objects.remove(cut, do_unlink=True)
    return body

def clear():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    for me in list(bpy.data.meshes): bpy.data.meshes.remove(me)

def finalize(name, objs=None, origin=None):
    """Apply modifiers, join into one mesh object called `name`, apply transforms, smooth with sharp edges."""
    sc = bpy.context.scene; vl = bpy.context.view_layer
    objs = objs or [o for o in sc.objects if o.type == 'MESH']
    for o in sc.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    vl.objects.active = objs[0]
    bpy.ops.object.convert(target='MESH')
    if len(objs) > 1: bpy.ops.object.join()
    ob = vl.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = name; ob.data.name = name
    ob.data.shade_smooth()
    ob.data.set_sharp_from_angle(angle=math.radians(35))
    if origin: ob.location = origin
    ob.select_set(False)
    return ob

# ---------- 1. Bathhouse Row: a low-poly kit (origin bottom-centre of the front face, body toward +Y) ----------
# Each house is one list K of flat polygons, (points counter-clockwise seen from outside, material name): a stack of rectangles for the walls,
# cornice, parapet and roof deck, panes that stand a hair proud of the wall, and its own roof. At the size of a house on the screen (about 20 by
# 14 pixels) a bevel, a recess or a glazing bar is under a pixel: there are none (W3-S4-01). bake() then turns the materials into vertex colour.
PROUD = 0.0001   # each layer on a wall (frame, then pane) stands this far out: far enough that the depth buffer keeps them apart

def stack(K, rects, mats, cap=None):
    """Rectangles (x0, x1, y0, y1, z) joined side by side from the first up; one material a band, or one for all. Open below; cap: the top face."""
    ms = mats if isinstance(mats, list) else [mats] * (len(rects) - 1)
    C = [[(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)] for x0, x1, y0, y1, z in rects]
    for j, m in enumerate(ms):
        for i in range(4): K.append(((C[j][i], C[j][(i + 1) % 4], C[j + 1][(i + 1) % 4], C[j + 1][i]), m))
    if cap: K.append((tuple(C[-1]), cap))

def box(K, x0, x1, y0, y1, z0, z1, m, top=None): stack(K, [(x0, x1, y0, y1, z0), (x0, x1, y0, y1, z1)], m, top or m)
def poly(K, pts, y, m): K.append((tuple((x, y, z) for x, z in pts), m))   # a flat shape facing -Y, its (x, z) points counter-clockwise from the front
def rect(x0, x1, z0, z1): return [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
def band(K, x0, x1, z0, z1, y, m): poly(K, rect(x0, x1, z0, z1), y, m)
def slab(K, pts, y0, y1, m, top=None):
    """A shape standing in the facade's plane: its front and its rim (nobody sees its back)."""
    poly(K, pts, y0, m)
    for (xa, za), (xb, zb) in zip(pts, pts[1:] + pts[:1]):
        if abs(xa - xb) > 1e-9 and xb > xa and zb <= pts[0][1] + 1e-9 and za <= pts[0][1] + 1e-9: continue   # its foot
        K.append((((xb, y0, zb), (xa, y0, za), (xa, y1, za), (xb, y1, zb)), top or m))
def pane(K, x, z0, w, h, y, m, frame=None, arch=False, f=0.0003):
    """A window or door on a wall at y: the pane, and a frame a little wider behind it."""
    if arch and EAVE is not None:   # W3-S3-01: drawn where the walls are lifted to, so its head stays a half circle; only its sides grow
        z1, z0 = lift(z0 + h), lift(z0); h = z1 - z0
    shape = lambda d: arch_pts(x, z0 - (0 if z0 < 0.001 else d * 0.6), w + 2 * d, h + d * (1 if z0 < 0.001 else 1.6), 4) if arch else rect(x - w / 2 - d, x + w / 2 + d, z0 - d * 0.6, z0 + h + d)
    put = (lambda pts, yy, mm: K.append((tuple((px, yy, pz) for px, pz in pts), mm, 'lifted'))) if arch and EAVE is not None else (lambda pts, yy, mm: poly(K, pts, yy, mm))
    if frame: put(shape(f), y - PROUD, frame)
    put(shape(0), y - 2 * PROUD, m)
def disc(K, x, z, r, y, m, n=6):   # a medallion stays round: its middle is lifted (W3-S3-01), its shape is not
    K.append((tuple((x + r * math.cos(2 * PI * i / n + PI / n), y, lift(z) + r * math.sin(2 * PI * i / n + PI / n)) for i in range(n)), m, 'lifted'))
def pier(K, x0, x1, y0, y1, z0, z1, m):
    """Something that stands out of a wall: its front, sides and top."""
    band(K, x0, x1, z0, z1, y0, m)
    K.append((((x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1)), m)); K.append((((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)), m))
    K.append((((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)), m))
def hiprects(x0, x1, y0, y1, z, h, ridge=0.0, at=(0, 1)):
    """The rectangles of a hipped roof at these parts of its height (1: the ridge)."""
    W, D = x1 - x0, y1 - y0
    ax, ay = ((W / 2) * (1 - ridge), D / 2) if W >= D else (W / 2, (D / 2) * (1 - ridge))
    return [(x0 + t * ax, x1 - t * ax, y0 + t * ay, y1 - t * ay, z + t * h) for t in at]
def skylight(K, x, y, z, w, d):
    stack(K, [(x - w / 2, x + w / 2, y - d / 2, y + d / 2, z), (x - w / 2, x + w / 2, y - d / 2, y + d / 2, z + 0.0004)] +
          hiprects(x - w / 2 + 0.0001, x + w / 2 - 0.0001, y - d / 2 + 0.0001, y + d / 2 - 0.0001, z + 0.0004, 0.0006, 0.5), ['sash', 'sash', 'glass_dark'])
def vents(K, pts, z):
    for x, y in pts: box(K, x - 0.0004, x + 0.0004, y - 0.0004, y + 0.0004, z, z + 0.001, 'tower_steel')
def hatch(K, x0, x1, y0, y1, z0, z1, m, cap=None):
    """A box on the roof (hatch, penthouse, chimney), with its cap slab."""
    o = 0.00015
    stack(K, [(x0, x1, y0, y1, z0), (x0, x1, y0, y1, z1)] + ([(x0 - o, x1 + o, y0 - o, y1 + o, z1), (x0 - o, x1 + o, y0 - o, y1 + o, z1 + 0.0002)] if cap else []), [m, cap, cap] if cap else m, cap or m)
def around(x0, x1, y0, y1): return lambda d, z: (x0 - d, x1 + d, y0 - d, y1 + d, z)   # this footprint, d wider all round, at a height
GROUND = 0.0032   # the walls have a row of corners here: the ground's shade on them ends at it
# W3-S3-01: the Row is drawn tall here, not stretched by the game. The game used to stretch every house 1.72 times upward (scale 900, 1550, 900) so
# its front read from the player's camera, which also made eggs of its arches and its dome, and sank it 2.2 mm to hide the stretched stoop. Now
# from GROUND to its eaves (ROW_EAVES) a house's walls are ROW_LIFT times as tall as drawn below, its round-headed doors and windows keep round
# heads, and what stands over the eaves (roofs, domes, the towers' tops) keeps its own shape, raised by what the walls gained. Under GROUND
# (the stoop, the plinth) nothing moves. The game places a house unstretched, its foot on the Row's curb.
ROW_LIFT = 1.25
ROW_EAVES = {'bh_superior': 0.01145, 'bh_hale': 0.0112, 'bh_maurice': 0.01425, 'bh_fordyce': 0.0145, 'bh_quapaw': 0.01015, 'bh_ozark': 0.0120,
             'bh_buckstaff': 0.01285, 'bh_lamar': 0.01142}
EAVE = None   # the eaves of the house being drawn (build() sets it), or None: nothing is lifted
def lift(z):
    if EAVE is None or z <= GROUND: return z
    return GROUND + (min(z, EAVE) - GROUND) * ROW_LIFT + max(0.0, z - EAVE)
def glaze(seed, p_dark=0.2):
    """Upper-floor glass: mostly glass_lit (glows at night), a few dark rooms."""
    rnd = random.Random(seed)
    return lambda: 'glass_dark' if rnd.random() < p_dark else 'glass_lit'
def house(K, name='kit'):
    """The polygons as one object (no point is shared, so every face is flat) and its materials by name."""
    bm = bmesh.new(); names = sorted({e[1] for e in K})
    for e in K:
        pts, m = e[0], e[1]
        if len(e) < 3: pts = [(p[0], p[1], lift(p[2])) for p in pts]   # W3-S3-01: the walls drawn tall (a piece made 'lifted' is already)
        out = []
        for p in pts:   # corners that fall together (the ridge of a roof)
            if not any((Vector(p) - Vector(r)).length < 1e-8 for r in out): out.append(p)
        if len(out) > 2: bm.faces.new([bm.verts.new(p) for p in out]).material_index = names.index(m)
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in names: me.materials.append(mt(m))
    return link(bpy.data.objects.new(name, me))

def bh_superior():
    """1916: smallest on the Row. Cream brick, flat parapet with green tile coping, green tile medallion frieze."""
    K = []; up = glaze(11); cb, st, tr, gt = 'cream_brick', 'stucco', 'stone_trim', 'green_tile'
    X, Y0, Y1 = 0.0102, 0.0012, 0.0124; R = around(-X, X, Y0, Y1); zc = 0.01145
    stack(K, [(-0.0108, 0.0108, 0.0, 0.0130, 0.0), (-0.0108, 0.0108, 0.0, 0.0130, 0.0005), R(0, 0.0005), R(0, GROUND), R(0, 0.0095), R(0.00012, 0.0095), R(0.00012, 0.0106),
              R(0.0007, 0.0110), R(0.0007, zc), R(0, zc), R(0, 0.0131), R(0.00014, 0.0131), R(0.00014, 0.01345), R(-0.00094, 0.01345), R(-0.00094, zc)],
          [tr, tr, cb, cb, st, st, st, st, st, cb, gt, gt, gt, cb], 'roof_flat')
    P = around(-0.0040, 0.0040, Y0, Y0 + 0.0008)
    stack(K, [P(0, 0.01345), P(0, 0.0137), P(0.00014, 0.0137), P(0.00014, 0.0140)], [cb, gt, gt], gt)      # raised centre panel
    for x in (-0.0080, -0.0047, 0.0047, 0.0080): pane(K, x, 0.0022, 0.0021, 0.0029, Y0, 'glass_dark', st)
    for x in (-0.0080, -0.0040, 0.0, 0.0040, 0.0080): pane(K, x, 0.0071, 0.0021, 0.0021, Y0, up(), st)
    pane(K, 0, 0.0006, 0.0026, 0.0048, Y0, 'glass_lit', st, arch=True, f=0.0005)
    pier(K, -0.0027, 0.0027, Y0 - 0.0004, Y0, 0.0056, 0.0061, st)                                          # door entablature
    for k in range(7): disc(K, -0.0084 + k * 0.0028, 0.01005, 0.0004, Y0 - 0.00025, gt)
    disc(K, 0, 0.0122, 0.0005, Y0 - 0.0002, gt)
    hatch(K, 0.0030, 0.0062, 0.0074, 0.0102, zc, 0.0125, st, 'roof_flat')
    skylight(K, -0.0040, 0.0060, zc, 0.0050, 0.0030)
    vents(K, [(-0.0075, 0.0040), (0.0078, 0.0050)], zc)
    hatch(K, -0.0080, -0.0068, 0.0100, 0.0112, zc, 0.0132, cb, tr)                                         # flue
    house(K)

def bh_hale():
    """1892: oldest. Stucco block, red tile hip roof, Mission arcade porch with a bell gable."""
    K = []; up = glaze(12); st, tr, rt, rs = 'stucco', 'stone_trim', 'red_tile', 'red_tile_shadow'
    X, Y0, Y1 = 0.0096, 0.0040, 0.0142; R = around(-X, X, Y0, Y1)
    stack(K, [(-0.0104, 0.0104, 0.0, 0.0150, 0.0), (-0.0104, 0.0104, 0.0, 0.0150, 0.0006), R(0, 0.0006), R(0, GROUND), R(0, 0.0112)], [tr, tr, st, st])
    for k in range(6): pane(K, -0.0080 + k * 0.0032, 0.0077, 0.0018, 0.0024, Y0, up(), tr)
    for x in (-0.0070, -0.0035, 0.0035, 0.0070): pane(K, x, 0.0019, 0.0019, 0.0031, Y0, 'glass_dark')
    pane(K, 0, 0.0006, 0.0022, 0.0042, Y0, 'glass_lit')
    stack(K, [R(0, 0.0112), (-0.0104, 0.0104, 0.0032, 0.0150, 0.0112)], rs)                                # under the eaves
    stack(K, hiprects(-0.0104, 0.0104, 0.0032, 0.0150, 0.0114, 0.0040, 0.35, (0, 0.5, 1)), rt)
    stack(K, [(-0.0104, 0.0104, 0.0032, 0.0150, 0.0112), (-0.0104, 0.0104, 0.0032, 0.0150, 0.0114)], rs)
    hatch(K, 0.0052, 0.0066, 0.0118, 0.0132, 0.0125, 0.0158, st, tr)                                       # chimney (back slope)
    P0, P1 = 0.0004, 0.0012                                                                               # the porch: five arches, a tile roof above
    stack(K, [(-0.0094, 0.0094, P0, Y0, z) for z in (0.0006, GROUND, 0.0062)], st)
    for k in range(5): pane(K, -0.0074 + k * 0.0037, 0.0006, 0.0026, 0.0042, P0, 'glass_dark', tr, arch=True)
    stack(K, [(-0.0098, 0.0098, P0 - 0.0002, Y0, 0.0062), (-0.0098, 0.0098, P0 - 0.0002, Y0, 0.0068), (-0.0098, 0.0098, Y0, Y0, 0.0080)], [st, rt])
    g = [(-0.0030, 0.0064), (0.0030, 0.0064), (0.0030, 0.0080), (0.0022, 0.0082), (0.0014, 0.0088), (0.0, 0.0093), (-0.0014, 0.0088), (-0.0022, 0.0082), (-0.0030, 0.0080)]
    slab(K, g, 0.0002, 0.0012, st, tr)                                                                     # bell gable
    pane(K, 0, 0.0071, 0.0012, 0.0017, 0.0002, 'glass_dark')
    poly(K, [(-0.00034, 0.0074), (0.00034, 0.0074), (0.0002, 0.0081), (-0.0002, 0.0081)], 0.0002 - 3 * PROUD, 'bronze')      # the bell
    for s in (-1, 1): box(K, s * 0.0018 - 0.0002, s * 0.0018 + 0.0002, Y0 - 0.0007, Y0 - 0.0003, 0.0033, 0.0039, 'glass_lit')   # lanterns by the door
    house(K)

def bh_maurice():
    """1912: white block, glazed sun porch of five terra-cotta arches, green tile mansard cap with dormers."""
    K = []; up = glaze(13); st, tr, tc, gt = 'stucco', 'stone_trim', 'terra_cotta', 'green_tile'
    X, Y0, Y1 = 0.0100, 0.0016, 0.0140; R = around(-X, X, Y0, Y1); zc = 0.01425; zt = zc + 0.0032
    M0 = (-0.0106, 0.0106, 0.0010, 0.0146); M1 = (-0.0061, 0.0061, 0.0055, 0.0101); mix = lambda t: tuple(a + (b - a) * t for a, b in zip(M0, M1))
    stack(K, [(-0.0108, 0.0108, 0.0, 0.0148, 0.0), (-0.0108, 0.0108, 0.0, 0.0148, 0.0005), R(0, 0.0005), R(0, GROUND), R(0, 0.0134), R(0.0006, 0.0138), R(0.0006, zc),
              (*mix(0), zc), (*mix(0.5), zc + 0.0016), (*mix(1), zt)], [tr, tr, st, st, st, st, st, gt, gt], 'roof_flat')
    for z in (0.0075, 0.0104):
        for k in range(6): pane(K, -0.0085 + k * 0.0034, z, 0.0020, 0.0020, Y0, up(), tc, f=0.0002)
    band(K, -X, X, 0.0098, 0.0101, Y0 - PROUD, tc)
    hatch(K, -0.0020, 0.0020, 0.0066, 0.0090, zt, 0.0178, st, 'roof_flat')                                 # stair penthouse
    for x in (-0.0060, 0.0, 0.0060):                                                                       # dormers on the front slope
        yd, z0 = 0.0026, zc + 0.0009
        pier(K, x - 0.0009, x + 0.0009, yd, 0.0050, z0, z0 + 0.0014, st)
        a, b, c = (x - 0.0011, z0 + 0.0014), (x + 0.0011, z0 + 0.0014), (x, z0 + 0.0022)
        poly(K, [a, b, c], yd - 0.0002, gt)
        for p, q in ((b, c), (c, a)): K.append((((p[0], yd - 0.0002, p[1]), (p[0], 0.0050, p[1]), (q[0], 0.0050, q[1]), (q[0], yd - 0.0002, q[1])), gt))
        pane(K, x, z0 + 0.0003, 0.0011, 0.0008, yd, 'glass_lit')
    PY = 0.0004                                                                                            # sun porch: five glazed arches in terra-cotta, a balustraded roof
    stack(K, [(-0.0098, 0.0098, PY, Y0, z) for z in (0.0005, GROUND, 0.0062)] + [(-0.0100, 0.0100, PY - 0.0002, Y0, 0.0062), (-0.0100, 0.0100, PY - 0.0002, Y0, 0.0066)], [st, st, tc, tc], tc)
    for k in range(5): pane(K, -0.0080 + k * 0.0040, 0.0011, 0.0028, 0.0046, PY, 'glass_lit', tc, arch=True, f=0.0004)
    box(K, -0.0098, 0.0098, PY, PY + 0.0005, 0.0066, 0.0074, st)                                           # balustrade
    house(K)

def bh_fordyce():
    """1915: largest. Yellow brick, lozenge band, two red tile end pavilions, flat centre with a stained-glass hipped
    skylight, copper-and-glass marquee over the entrance."""
    K = []; up = glaze(14); yb, lz, tr, rt, cu, cp = 'yellow_brick', 'lozenge_brick', 'stone_trim', 'red_tile', 'copper', 'copper_patina'
    stack(K, [(-0.0108, 0.0108, 0.0, 0.0154, 0.0), (-0.0108, 0.0108, 0.0, 0.0154, 0.0005)], tr, tr)
    CX, CY0, CY1 = 0.0066, 0.0018, 0.0148
    stack(K, [(-CX, CX, CY0, CY1, z) for z in (0.0005, GROUND, 0.0150)], yb)
    pier(K, -CX, CX, CY0 - 0.0005, CY0, 0.0150, 0.0156, tr)                                                # cornice, between the pavilions
    stack(K, [(-CX, CX, CY0, CY1, 0.0150), (-CX, CX, CY0, CY1, 0.0158)], yb, 'roof_flat')
    box(K, -CX, CX, CY0, CY0 + 0.0008, 0.0158, 0.0164, yb); box(K, -CX - 0.00014, CX + 0.00014, CY0 - 0.00014, CY0 + 0.00094, 0.0164, 0.0167, tr)   # front parapet
    pane(K, 0, 0.0005, 0.0026, 0.0042, CY0, 'glass_lit', tr)
    for x in (-0.0043, 0.0043): pane(K, x, 0.0013, 0.0020, 0.0031, CY0, 'glass_dark', tr, arch=True)
    for z in (0.0068, 0.0116):
        for x in (-0.0045, -0.0015, 0.0015, 0.0045): pane(K, x, z, 0.0018, 0.0023, CY0, up(), tr, f=0.0002)
    for k in range(7):
        x = -0.0054 + k * 0.0018; poly(K, [(x, 0.0099), (x + 0.0007, 0.0104), (x, 0.0109), (x - 0.0007, 0.0104)], CY0 - 2 * PROUD, lz)
    stack(K, [(-0.0044, 0.0044, 0.0042, 0.0124, 0.0158), (-0.0044, 0.0044, 0.0042, 0.0124, 0.0166)] + hiprects(-0.0042, 0.0042, 0.0044, 0.0122, 0.0166, 0.0020, 0.3, (0, 0.25, 0.5, 0.75, 1)),
          [cu, cp, 'skylight_cobalt', 'skylight_amber', 'skylight_cobalt', 'skylight_amber'])              # stained glass in a copper curb, with a patina line
    MX = 0.0058                                                                                            # marquee: a copper edge, a glass top
    stack(K, [(-MX, MX, 0.0, CY0, 0.0050), (-MX, MX, 0.0, CY0, 0.0057)], cu)
    K.append((((-MX, 0.0, 0.0057), (MX, 0.0, 0.0057), (MX, CY0, 0.0061), (-MX, CY0, 0.0061)), 'glass_lit'))
    for k in range(7):
        x = -0.0054 + k * 0.0018; poly(K, [(x - 0.0005, 0.0057), (x + 0.0005, 0.0057), (x, 0.0063)], 0.0001, cu)   # cresting
    for s in (-1, 1):
        x0, x1 = sorted((s * 0.0064, s * 0.0104)); cx = s * 0.0084; PY = 0.0008; R = around(x0, x1, PY, 0.0150)
        stack(K, [R(0, 0.0005), R(0, GROUND), R(0, 0.0145), R(0.0004, 0.0149)], [yb, yb, tr])
        pane(K, cx, 0.0013, 0.0020, 0.0031, PY, 'glass_dark', tr, arch=True)
        for z in (0.0068, 0.0116): pane(K, cx, z, 0.0018, 0.0023, PY, up(), tr, f=0.0002)
        xe = x1 - 0.0009 if s > 0 else x0; band(K, xe, xe + 0.0009, 0.0010, 0.0145, PY - PROUD / 2, tr)    # the quoins, as one strip
        for k in (-1, 1): poly(K, [(cx + k * 0.0009, 0.0099), (cx + k * 0.0009 + 0.0007, 0.0104), (cx + k * 0.0009, 0.0109), (cx + k * 0.0009 - 0.0007, 0.0104)], PY - 2 * PROUD, lz)
        h0, h1 = sorted((s * 0.0060, s * 0.0108))
        stack(K, [(h0, h1, 0.0002, 0.0154, 0.0148)] + hiprects(h0, h1, 0.0002, 0.0154, 0.0151, 0.0043, 0.4, (0, 0.5, 1)), ['red_tile_shadow', rt, rt])
        for yy in (0.0078 - 0.00304, 0.0078 + 0.00304): stack(K, [(cx - 0.00016, cx + 0.00016, yy - 0.00016, yy + 0.00016, 0.0193), (cx, cx, yy, yy, 0.0200)], cu)   # copper finials
    house(K)

def bh_quapaw():
    """1922: widest facade, seven-arch arcade, scalloped parapet with gold finials, chevron-tiled dome with copper lantern."""
    K = []; bb, tt, tr, oc, tq = 'buff_brick', 'tan_trim', 'stone_trim', 'dome_ochre', 'turquoise_tile'
    X, Y0, Y1 = 0.0104, 0.0010, 0.0146; R = around(-X, X, Y0, Y1); zc = 0.01015
    stack(K, [(-0.0110, 0.0110, 0.0, 0.0150, 0.0), (-0.0110, 0.0110, 0.0, 0.0150, 0.0005), R(0, 0.0005), R(0, GROUND), R(0, 0.0083), R(0.00012, 0.0083), R(0.00012, 0.0089), R(0, 0.0093),
              R(0.0007, 0.0097), R(0.0007, zc), R(0.0002, zc), R(0.0002, 0.0108), R(-0.0004, 0.0108), R(-0.0004, zc)], [tr, tr, bb, bb, oc, oc, bb, tr, tr, tr, bb, bb, bb], 'roof_flat')
    for k in range(7): pane(K, -0.0090 + k * 0.0030, 0.0013, 0.0021, 0.0058, Y0, 'glass_lit', tt, arch=True)
    for k in range(6): disc(K, -0.0075 + k * 0.0030, 0.0078, 0.0003, Y0 - 2 * PROUD, tq, 4)                # tile insets over the piers
    for k in range(9):                                                                                     # the scalloped parapet
        x = -0.0096 + k * 0.0024
        slab(K, [(x - 0.0012 * math.cos(PI * i / 4), 0.0108 + 0.0013 * math.sin(PI * i / 4)) for i in (0, 4, 3, 2, 1)], Y0 - 0.0002, Y0 + 0.0005, bb, tt)
    for x in (-0.0084, -0.0036, 0.0036, 0.0084):                                                           # sculpin finials (abstract)
        slab(K, [(x - 0.0005, 0.0108), (x + 0.0005, 0.0108), (x + 0.0003, 0.0118), (x, 0.0124), (x - 0.0003, 0.0118)], Y0 - 0.0004, Y0 + 0.0006, 'gold')
    house(K)
    cy, zd = 0.0078, lift(zc); dz = zd - zc   # the dome and its lantern stand on the lifted roof (W3-S3-01)
    lathe([(0.0060, 0.0), (0.0060, 0.0022)], [mt(oc), mt(tq)], 20, 0, cy, zd, caps=False, face_mat=lambda j, i: i % 2, name='drum')
    lathe([(0.0060, 0.0021), (0.0066, 0.0026), (0.0060, 0.0029)], mt(tr), 12, 0, cy, zd, caps=False, name='drum_cornice')
    rings, zb = 5, zd + 0.0029
    def ring(j):   # every other corner of a ring stands a little up the dome, so a band of one colour zigzags round it: the chevrons
        at = lambda i: PI / 2 * min(rings, j + (0.55 if i % 2 and 0 < j < rings else 0)) / rings
        return [(max(0.0012, 0.0062 * math.cos(at(i))) * math.cos(2 * PI * i / 20), cy + max(0.0012, 0.0062 * math.cos(at(i))) * math.sin(2 * PI * i / 20), zb + 0.0064 * math.sin(at(i))) for i in range(20)]
    loft([ring(j) for j in range(rings + 1)], [mt('dome_cream'), mt('dome_tan'), mt('dome_buff'), mt(tq)], 'dome', (False, False), face_mat=lambda j, i: 3 if j == 0 and i % 5 == 0 else (0, 1, 0, 1, 2)[j])   # and turquoise panels at its foot
    zl = zb + 0.0060
    lathe([(0.0018, 0.0), (0.0020, 0.0006), (0.0011, 0.0006)], mt('bronze'), 6, 0, cy, zl, caps=False, name='lantern_base')
    lathe([(0.0011, 0.0006), (0.0011, 0.0040)], mt('glass_lit'), 6, 0, cy, zl, caps=False, name='lantern')
    for k in range(6):
        a = 2 * PI * k / 6; strut((0.0016 * math.cos(a), cy + 0.0016 * math.sin(a), zl + 0.0006), (0.0016 * math.cos(a), cy + 0.0016 * math.sin(a), zl + 0.0038), 0.00028, mt('copper'), 3, caps=False)
    lathe([(0.0022, 0.0038), (0.0022, 0.0042), (0.0012, 0.0054), (0.0004, 0.0068), (0.00018, 0.0090)], [mt('copper'), mt('copper_patina')], 6, 0, cy, zl, caps=False, face_mat=lambda j, i: 1 if j in (1, 2) else 0, name='lantern_cap')
    lathe([(0.00018, 0.0290), (0.00045, 0.02955), (0.0, 0.0300)], mt('copper'), 6, 0, cy, dz, caps=False, name='ball')
    strut((0, cy, zl + 0.0085), (0, cy, 0.0292 + dz), 0.0002, mt('copper'), 4, caps=False)

def bh_ozark():
    """1922: low white block with an arched portal between two three-step towers with red tile caps."""
    K = []; up = glaze(16); st, tr, rt = 'stucco', 'stone_trim', 'red_tile'
    stack(K, [(-0.0110, 0.0110, 0.0, 0.0150, 0.0), (-0.0110, 0.0110, 0.0, 0.0150, 0.0005)], tr, tr)
    Y0, zc = 0.0014, 0.0120; R = around(-0.0050, 0.0050, Y0, 0.0144)
    stack(K, [R(0, 0.0005), R(0, GROUND), R(0, 0.0114), R(0.0004, 0.0117), R(0.0004, zc), R(0, zc), R(0, 0.0127), R(0.00014, 0.0127), R(0.00014, 0.0130), R(-0.00084, 0.0130), R(-0.00084, zc)],
          [st, st, st, st, st, st, tr, tr, tr, st], 'roof_flat')
    P = around(-0.0018, 0.0018, Y0, Y0 + 0.0007)
    stack(K, [P(0, 0.0130), P(0, 0.0136), P(0.00014, 0.0136), P(0.00014, 0.0139)], [st, tr, tr], tr)       # stepped centre gablet
    pane(K, 0, 0.0005, 0.0030, 0.0058, Y0, 'glass_lit', tr, arch=True, f=0.0005)
    for x in (-0.0030, 0.0, 0.0030): pane(K, x, 0.0083, 0.0016, 0.0021, Y0, up(), tr)
    for s in (-1, 1): pier(K, s * 0.0024 - 0.0003, s * 0.0024 + 0.0003, Y0 - 0.0005, Y0, 0.0005, 0.0066, tr)   # portal columns, entablature, pediment
    pier(K, -0.0029, 0.0029, Y0 - 0.0007, Y0, 0.0066, 0.0072, tr)
    poly(K, [(-0.0014, 0.0072), (0.0014, 0.0072), (0.0, 0.0078)], Y0 - 0.0005, tr)
    skylight(K, 0.0, 0.0090, zc, 0.0040, 0.0034)
    vents(K, [(-0.0030, 0.0040), (0.0030, 0.0125)], zc)
    for s in (-1, 1):
        cx = s * 0.0078; A = around(cx - 0.0031, cx + 0.0031, 0.0004, 0.0146); B = around(cx - 0.0026, cx + 0.0026, 0.0010, 0.0082); C = around(cx - 0.0020, cx + 0.0020, 0.0016, 0.0076)
        stack(K, [A(0, 0.0005), A(0, GROUND), A(0, 0.0140), A(0.0004, 0.0143), A(0.0004, 0.0146)], st, 'roof_flat')
        stack(K, [B(0, 0.0146), B(0, 0.0174), B(0.0004, 0.0177), B(0.0004, 0.0180)], st, st)
        stack(K, [C(0, 0.0180), C(0, 0.0206), (cx - 0.0025, cx + 0.0025, 0.0011, 0.0081, 0.0207)], [st, st])
        stack(K, [(cx - 0.0025, cx + 0.0025, 0.0011, 0.0081, 0.0207)] + hiprects(cx - 0.0025, cx + 0.0025, 0.0011, 0.0081, 0.02102, 0.0046, 0.25, (0, 0.5, 1)), ['red_tile_shadow', rt, rt])
        stack(K, [(cx - 0.00016, cx + 0.00016, 0.0046 - 0.00016, 0.0046 + 0.00016, 0.0255), (cx, cx, 0.0046, 0.0046, 0.0261)], 'copper')
        xe = cx + 0.0031 - 0.0009 if s > 0 else cx - 0.0031; band(K, xe, xe + 0.0009, 0.0010, 0.0140, 0.0004 - PROUD / 2, tr)   # the quoins, as one strip
        pane(K, cx, 0.0016, 0.0022, 0.0030, 0.0004, 'glass_dark', tr, arch=True)
        pane(K, cx, 0.0062, 0.0012, 0.0074, 0.0004, up(), tr, f=0.0002)
        pane(K, cx, 0.0154, 0.0012, 0.0018, 0.0010, up(), tr, f=0.0002)
        for d in (-0.0006, 0.0006): pane(K, cx + d, 0.0186, 0.0008, 0.0016, 0.0016, 'glass_lit')
    house(K)

def bh_buckstaff():
    """1912: seven bays between pilasters, brass paterae frieze, raised attic parapet with a central medallion. Its roof read least from above:
    the deck is dark between pale parapets, and the attic carries its brass on top as well as on its face."""
    K = []; up = glaze(17); cb, st, tr, br = 'cream_brick', 'stucco', 'stone_trim', 'brass'
    X, Y0, Y1 = 0.0101, 0.0010, 0.0133; R = around(-X, X, Y0, Y1); zc = 0.01285
    stack(K, [(-0.0108, 0.0108, 0.0, 0.0140, 0.0), (-0.0108, 0.0108, 0.0, 0.0140, 0.0005), R(0, 0.0005), R(0, GROUND), R(0, 0.0107), R(0.0001, 0.0107), R(0.0001, 0.0120),
              R(0.0007, 0.0124), R(0.0007, zc), R(0.0003, zc), R(0.0003, 0.0138), R(0.00044, 0.0138), R(0.00044, 0.0141), R(-0.00054, 0.0141), R(-0.00054, zc)],
          [tr, tr, cb, cb, st, st, st, st, st, cb, st, st, st, cb], 'roof_dark')
    for x in [-0.0084 + b * 0.0028 for b in range(7)]:
        pane(K, x, 0.0072, 0.0016, 0.0024, Y0, up(), st, f=0.0002)
        if abs(x) > 0.001: pane(K, x, 0.0020, 0.0018, 0.0032, Y0, 'glass_dark', st, f=0.0002)
        disc(K, x, 0.01135, 0.00046, Y0 - 0.0003, br)
    pane(K, 0, 0.0005, 0.0020, 0.0046, Y0, 'glass_lit', st, arch=True)
    for k in range(8): pier(K, -0.0098 + k * 0.0028 - 0.00034, -0.0098 + k * 0.0028 + 0.00034, Y0 - 0.0004, Y0, 0.0005, 0.0104, st)   # pilasters
    band(K, -0.0015, 0.0015, 0.0056, 0.0062, Y0 - 0.0003, br)                                              # brass plaque over the door
    P, Q = around(-0.0104, 0.0104, Y0, Y0 + 0.0008), around(-0.0045, 0.0045, Y0, Y0 + 0.0008)
    stack(K, [P(0, zc), P(0, 0.0150), P(0.00016, 0.0150), P(0.00016, 0.0154)], [cb, st, st], st)           # attic, its raised middle, and the brass
    for x in (-0.0070, 0.0070): band(K, x - 0.0022, x + 0.0022, 0.0134, 0.0144, Y0 - PROUD, br)
    stack(K, [Q(0, 0.0154), Q(0, 0.0175), Q(0.00016, 0.0175), Q(0.00016, 0.0180)], [cb, br, br], br)
    disc(K, 0, 0.0164, 0.0009, Y0 - 0.0002, br, 8)
    for x in (-0.0028, 0.0028): disc(K, x, 0.0164, 0.00045, Y0 - 0.0002, br)
    hatch(K, -0.0035, 0.0035, 0.0075, 0.0120, zc, 0.0158, st, 'roof_flat')                                 # penthouse, and the skylight on it
    box(K, -0.0026, 0.0026, 0.0080, 0.0115, 0.0160, 0.0163, 'glass_dark')
    skylight(K, -0.0072, 0.0090, zc, 0.0034, 0.0040); skylight(K, 0.0072, 0.0090, zc, 0.0034, 0.0040)
    vents(K, [(-0.0080, 0.0040), (0.0082, 0.0120)], zc)
    house(K)

def bh_lamar():
    """1923: the simplest. Five tall bays between plain pilasters, flat parapet with red tile coping, tile pent over the door."""
    K = []; up = glaze(18); st, tr, rt = 'stucco', 'stone_trim', 'red_tile'
    X, Y0, Y1 = 0.0099, 0.0011, 0.0123; R = around(-X, X, Y0, Y1); zc = 0.01142
    stack(K, [(-0.0106, 0.0106, 0.0, 0.0130, 0.0), (-0.0106, 0.0106, 0.0, 0.0130, 0.0005), R(0, 0.0005), R(0, GROUND), R(0, 0.0108), R(0.0004, 0.0111), R(0.0004, zc), R(0.0001, zc), R(0.0001, 0.0130),
              R(0.0003, 0.0130), R(-0.0003, 0.0137), R(-0.0009, 0.0130), R(-0.0007, 0.0130), R(-0.0007, zc)], [tr, tr, st, st, st, st, st, st, rt, rt, rt, rt, st], 'roof_flat')
    for b in range(5):
        x = -0.00768 + b * 0.00384
        pane(K, x, 0.0068, 0.0022, 0.0033, Y0, up(), tr)
        if b != 2: pane(K, x, 0.0020, 0.0022, 0.0033, Y0, 'glass_dark', tr)
    pane(K, 0, 0.0005, 0.0024, 0.0046, Y0, 'glass_lit', tr)
    for k in range(6): pier(K, -0.0096 + k * 0.00384 - 0.0004, -0.0096 + k * 0.00384 + 0.0004, Y0 - 0.0003, Y0, 0.0005, 0.0108, st)
    K.append((((-0.0021, 0.0002, 0.0058), (0.0021, 0.0002, 0.0058), (0.0021, Y0, 0.0066), (-0.0021, Y0, 0.0066)), rt))   # tile pent over the door
    band(K, -0.0021, 0.0021, 0.0055, 0.0058, 0.0002, 'red_tile_shadow')
    hatch(K, 0.0040, 0.0066, 0.0070, 0.0094, zc, 0.0128, st, 'roof_flat')
    skylight(K, -0.0040, 0.0068, zc, 0.0060, 0.0030)
    vents(K, [(-0.0078, 0.0040), (0.0078, 0.0108), (0.0010, 0.0110)], zc)
    house(K)

# What the Row's materials become: two in all, the colours in the vertices. Glossy: tile, metal, glass; everything else is matte. The lit glass stays
# a material of its own, because the game lights each house's windows (glass_lit).
ROW_GLOSS = {'red_tile', 'red_tile_shadow', 'green_tile', 'dome_buff', 'dome_tan', 'dome_cream', 'dome_ochre', 'turquoise_tile', 'copper', 'copper_patina', 'bronze', 'brass', 'gold',
             'skylight_cobalt', 'skylight_amber', 'glass_dark'}
AO_DIRS = [(math.cos(i * 2.399963) * math.sqrt(1 - z * z), math.sin(i * 2.399963) * math.sqrt(1 - z * z), z) for i, z in ((i, 1 - (i + 0.5) / 24) for i in range(24))]   # 24 ways up and out, spread evenly
# W3-S3-09: the weather, in the vertex colour too (no UVs, no textures: CD-WF3-01). What looks up over the ground's shade (a roof, a dome, the top
# of a cornice, a coping, a sill) has held the soot and the rain, so it is darker than the wall under it, and unevenly: by a smooth noise over the
# model's own space, `cell` metres across. Its share is how far the face looks up past `face` (none on a wall, all on a flat top), and it darkens by
# `least` to all of `up` of that, as the noise says. It scales the colour (the patina darkens, it does not repaint), and glass, neon and the sign
# keep theirs (NO_AO). CREVICE: the shade of what stands close by, as bake() gives the Row (24 ways round a point that meet the model within `reach`).
WEATHER = {'cell': 0.003, 'up': 0.2, 'face': 0.35, 'least': 0.4}
CREVICE = {'reach': 0.003, 'dark': 0.5}
def weather(co, nz):
    from mathutils import noise
    if co.z < GROUND or nz <= WEATHER['face']: return 1.0
    u = min(1.0, (nz - WEATHER['face']) / (1 - WEATHER['face'])); u = u * u * (3 - 2 * u)
    g = max(0.0, min(1.0, 0.5 + 0.5 * noise.noise(Vector(co) / WEATHER['cell'])))
    return 1 - WEATHER['up'] * u * (WEATHER['least'] + (1 - WEATHER['least']) * g)

def bake(ob, reach=0.003, dark=0.5):
    """Colour times shade into the vertices (COLOR_0), and the materials down to bh_body, bh_gloss and glass_lit. The shade is the ground's, as add_ao
    gives it, times what stands close by: the share of 24 directions round the face that meet the house within `reach`, times the weather (W3-S3-09)."""
    from mathutils.bvhtree import BVHTree
    me = ob.data; old = [m.name for m in me.materials]
    tree = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices for p in me.polygons])
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = ca
    body, gloss, lit = mat('bh_body', '#ffffff', 0, 0.8), mat('bh_gloss', '#ffffff', 0, 0.3), mt('glass_lit')
    slot = []
    for p in me.polygons:
        name = old[p.material_index]; base = srgb(M[name][0]); n = p.normal; c = Vector(p.center)
        t1 = n.orthogonal().normalized(); t2 = n.cross(t1)
        for li in p.loop_indices:
            if name in NO_AO: k = 1.0
            else:
                v = me.vertices[me.loops[li].vertex_index].co; at = v.lerp(c, 0.12) + n * 0.00004
                hit = sum(1 for x, y, z in AO_DIRS if tree.ray_cast(at, t1 * x + t2 * y + n * z, reach)[0] is not None)
                t = min(1.0, v.z / GROUND); k = (0.5 + 0.5 * t * t * (3 - 2 * t)) * (1 - dark * hit / len(AO_DIRS)) * weather(v, n.z)
            ca.data[li].color = (1, 1, 1, 1) if name == 'glass_lit' else (base[0] * k, base[1] * k, base[2] * k, 1.0)
        slot.append(2 if name == 'glass_lit' else 1 if name in ROW_GLOSS else 0)
    me.materials.clear()
    for m in (body, gloss, lit): me.materials.append(m)
    me.polygons.foreach_set('material_index', slot); me.update()

# ---------- 2. Hot Springs Mountain Tower (origin base centre) ----------
# The Mountain Tower at its full height (level 3), in real millimetres: the base with its legs, three sections of mast that slide down inside one
# another and the legs, the observation deck (its origin at its foot) and the beacon on its antenna. The game raises a section a level; nothing is stretched.
TOWER_XY, TOWER_Z, TOWER_DECK = 1.35, 1.5, 1.35   # the drawing below to the table's size; the deck and what stands on it a third wider again
TOWER_WIDE = {'deck_white', 'glass_lit', 'deck_floor', 'roof_dark'}
def native(ob, foot=0.0):
    me = ob.data
    wide = {v for p in me.polygons if me.materials[p.material_index].name in TOWER_WIDE for v in p.vertices}
    for v in me.vertices:
        k = TOWER_XY * (TOWER_DECK if v.index in wide else 1)
        v.co = (v.co.x * k, v.co.y * k, (v.co.z - foot) * TOWER_Z)
    me.update(); ob.location = (0, 0, foot * TOWER_Z)
    return ob

def tower():
    parts = {}
    def part(name):   # everything made since the last call is this node
        seen = {o for l in parts.values() for o in l}
        parts[name] = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o not in seen]
    st, cc, wh = mt('tower_steel'), mt('concrete'), mt('deck_white')
    C = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    Z0, Z1 = 0.018, 0.050
    hw = lambda z: 0.0034 + (0.0024 - 0.0034) * (z - Z0) / (Z1 - Z0)
    for sx, sy in C:
        blk(sx * 0.0115 - 0.0015, sx * 0.0115 + 0.0015, sy * 0.0115 - 0.0015, sy * 0.0115 + 0.0015, 0.0, 0.0012, cc, 0.0002)
    leg = lambda sx, sy, z: Vector((sx, sy, 0)) * (0.0115 + (hw(Z0) - 0.0115) * (z - 0.0012) / (Z0 - 0.0012)) + Vector((0, 0, z))
    for sx, sy in C: strut(leg(sx, sy, 0.0012), leg(sx, sy, Z0), 0.0006, st, 6)
    for k in range(4):  # leg bracing: a ring and an X on each side
        a, b = C[k], C[(k + 1) % 4]
        strut(leg(*a, 0.0085), leg(*b, 0.0085), 0.00025, st, 4)
        strut(leg(*a, 0.0012), leg(*b, 0.0085), 0.00022, st, 4)
        strut(leg(*b, 0.0012), leg(*a, 0.0085), 0.00022, st, 4)
        strut(leg(*a, 0.0085), leg(*b, Z0), 0.00022, st, 4)
        strut(leg(*b, 0.0085), leg(*a, Z0), 0.00022, st, 4)
    col = lambda sx, sy, z: (sx * hw(z), sy * hw(z), z)
    n = 9
    zs = [Z0 + (Z1 - Z0) * i / n for i in range(n + 1)]
    def ring(z):
        for k in range(4): strut(col(*C[k], z), col(*C[(k + 1) % 4], z), 0.00018, st, 4)
    blk(-0.0012, 0.0012, -0.0012, 0.0012, 0.0, Z0, cc)   # elevator core, a piece to a section, each a little slimmer so that they nest
    ring(Z0)
    part('tower_base')
    for s in range(3):
        a0, a1, w = zs[3 * s], zs[3 * s + 3], 0.0011 - 0.0001 * s
        blk(-w, w, -w, w, a0, a1, cc)
        for sx, sy in C: strut(col(sx, sy, a0), col(sx, sy, a1), 0.00042, st, 6)
        for i in range(3 * s, 3 * s + 3):
            ring(zs[i + 1])
            for k in range(4):
                a, b = C[k], C[(k + 1) % 4]
                if (i + k) % 2: strut(col(*a, zs[i]), col(*b, zs[i + 1]), 0.00018, st, 4)
                else: strut(col(*b, zs[i]), col(*a, zs[i + 1]), 0.00018, st, 4)
        part('tower_mast%d' % (s + 1))
    a8 = PI / 8
    lathe([(0.0030, 0.0470), (0.0078, 0.0503), (0.0080, 0.0505), (0.0080, 0.0520)], wh, 8, a0=a8, name='deck')
    lathe([(0.0074, 0.0520), (0.0074, 0.0575)], mt('glass_lit'), 8, a0=a8, caps=False, name='glass')
    for k in range(8):
        a = a8 + 2 * PI * k / 8
        strut((0.0075 * math.cos(a), 0.0075 * math.sin(a), 0.0520), (0.0075 * math.cos(a), 0.0075 * math.sin(a), 0.0575), 0.00028, wh, 4)
    lathe([(0.0084, 0.0575), (0.0084, 0.0588)], wh, 8, a0=a8, name='roofslab')
    lathe([(0.0081, 0.0588), (0.0081, 0.0590)], mt('deck_floor'), 8, a0=a8, name='floor')
    rail = [(0.0081 * math.cos(a8 + 2 * PI * k / 8), 0.0081 * math.sin(a8 + 2 * PI * k / 8)) for k in range(8)]
    for x, y in rail: strut((x, y, 0.0588), (x, y, 0.0620), 0.0002, wh, 4)
    for zr in (0.0604, 0.0620): tube([(x, y, zr) for x, y in rail], 0.00022, wh, closed=True, sides=4, normal=(0, 0, 1))
    blk(-0.0020, 0.0020, -0.0016, 0.0024, 0.0588, 0.0640, wh, 0.00015)
    blk(-0.0023, 0.0023, -0.0019, 0.0027, 0.0640, 0.0646, mt('roof_dark'), 0.0001)
    panes([0.0], 0.0592, 0.0632, 0.0016, -0.0016, mt('glass_lit'), 0.0003)   # stair door, front
    strut((0, 0.0004, 0.0646), (0, 0.0004, 0.0700), 0.00028, st, 6)
    strut((-0.0011, 0.0004, 0.0682), (0.0011, 0.0004, 0.0682), 0.00014, st, 4)
    part('tower_deck')
    out = [native(finalize(k, v), 0.0470 if k == 'tower_deck' else 0.0) for k, v in parts.items()]
    sphere((0, 0.0004 * TOWER_XY, 0.1000), 0.0028, mt('beacon'), 14, 10)              # in real size already: round, below the antenna's tip
    part('tower_beacon')
    return out + [finalize('tower_beacon', parts['tower_beacon'])]

# ---------- 3. Arlington Hotel (origin bottom-centre-front) ----------
def arlington():
    """1924: twin towers with arcaded belvederes and red tile pyramid caps, central block, wings, arched portal with an
    iron-and-glass canopy. Cornices at every roof line, windows with sills, quoined towers."""
    K = []; br, tr, rt, rs = 'arlington_brick', 'stone_trim', 'red_tile', 'red_tile_shadow'
    lit = glaze(5, 0.18)
    def window(x, z, w, h, y, m): pane(K, x, z, w, h, y, m); band(K, x - w / 2 - 0.0002, x + w / 2 + 0.0002, z - 0.00025, z, y - 2 * PROUD, tr)
    def walls(x0, x1, y0, y1, z0, belt, zc, top, cap=None):   # a plinth, the wall with the ground's shade at its foot, a belt course and a cornice
        R = around(x0, x1, y0, y1)
        stack(K, [R(0.00025, z0), R(0.00025, z0 + 0.0008), R(0, z0 + 0.0008), R(0, GROUND), R(0, zc), R(0.0004, zc + 0.0003), R(0.0004, top)], [tr, tr, br, br, tr, tr], cap)
        if belt: band(K, x0, x1, belt, belt + 0.0003, y0 - PROUD, tr)
    def cornerstones(x, y, z0, z1, s, n=10):
        for k in range(n):
            L = 0.0011 if k % 2 == 0 else 0.0007; xa, xb = sorted((x, x - s * L)); h = (z1 - z0) / n
            band(K, xa, xb, z0 + k * h + 0.00005, z0 + (k + 1) * h - 0.00005, y - PROUD, tr)
    def tiles(x0, x1, y0, y1, z, h, ridge): hip(x0, x1, y0, y1, z, h, mt(rt), ridge=ridge, courses=5, fascia=mt(rs))
    stack(K, [(-0.0280, 0.0280, 0.0002, 0.0180, 0.0), (-0.0280, 0.0280, 0.0002, 0.0180, 0.0012)], tr, tr)
    for s in (-1, 1):                                                              # wings
        x0, x1 = sorted((s * 0.0155, s * 0.0275))
        walls(x0, x1, 0.0025, 0.0175, 0.0012, 0.0060, 0.0182, 0.0188)
        for c in range(4):
            for r in range(4): window(s * (0.0175 + c * 0.0027), 0.0030 + r * 0.0038, 0.0015, 0.0020, 0.0025, lit() if r else 'glass_dark')
        h0, h1 = sorted((s * 0.0151, s * 0.0279))
        tiles(h0, h1, 0.0021, 0.0179, 0.01882, 0.0040, 0.4)
    walls(-0.0155, 0.0155, 0.0008, 0.0170, 0.0012, 0.0094, 0.0208, 0.0214)         # central block
    pane(K, 0, 0.0012, 0.0044, 0.0064, 0.0008, 'glass_lit', tr, arch=True, f=0.0004)
    for x in (-0.0030, 0.0, 0.0030):
        for r in range(3): window(x, 0.0102 + r * 0.0036, 0.0016, 0.0020, 0.0008, lit())
    for s in (-1, 1):
        for r in range(5): window(s * 0.0143, 0.0030 + r * 0.0037, 0.0012, 0.0020, 0.0008, lit())
    tiles(-0.0159, 0.0159, 0.0006, 0.0172, 0.02142, 0.0040, 0.45)
    box(K, -0.0034, 0.0034, 0.0000, 0.0003, 0.0052, 0.0057, 'iron')                # entrance canopy (iron frame, glass top), tie rods, step
    for s in (-1, 1): box(K, s * 0.0034 - (0.0003 if s > 0 else 0), s * 0.0034 + (0.0003 if s < 0 else 0), 0.0003, 0.0008, 0.0052, 0.0057, 'iron')
    K.append((((-0.0032, 0.0002, 0.0057), (0.0032, 0.0002, 0.0057), (0.0032, 0.0008, 0.0059), (-0.0032, 0.0008, 0.0059)), 'glass_lit'))
    box(K, -0.0040, 0.0040, 0.0000, 0.0008, 0.0012, 0.0016, tr)
    for s in (-1, 1):                                                              # twin towers
        cx = s * 0.0095; TX0, TX1, TY0, TY1 = cx - 0.0037, cx + 0.0037, 0.0004, 0.0078
        walls(TX0, TX1, TY0, TY1, 0.0012, 0.0058, 0.0262, 0.0268, tr)
        for dx in (-0.0013, 0.0013):
            for r in range(6): window(cx + dx, 0.0032 + r * 0.0037, 0.0014, 0.0020, TY0, lit() if r else 'glass_dark')
        cornerstones(TX0, TY0, 0.0022, 0.0258, -1); cornerstones(TX1, TY0, 0.0022, 0.0258, 1)
        B = around(cx - 0.0033, cx + 0.0033, 0.0008, 0.0074)
        stack(K, [B(0, 0.0268), B(0, 0.0287), B(0.0004, 0.0290), B(0.0004, 0.0293)], [br, tr, tr])
        for dx in (-0.0013, 0.0013): pane(K, cx + dx, 0.02705, 0.0014, 0.0016, 0.0008, 'glass_dark', tr, arch=True, f=0.0002)
        tiles(cx - 0.0038, cx + 0.0038, 0.0003, 0.0079, 0.02932, 0.0045, 0.0)
    house(K)
    for s in (-1, 1): strut((s * 0.0030, 0.0008, 0.0084), (s * 0.0032, 0.0002, 0.0057), 0.00006, mt('iron'), 4, caps=False)

# ---------- 4. The Vapors (origin bottom-centre-front) ----------
# W3-P-N02 (OQ-WF7-W2-02): the game stands it TOYS.vapors.back = 15 mm behind its scoop's middle at 1.25 times (hardware.js), in the V the
# vaporsLane guides close behind the hole. Under the guides' rolled tops (13.75 mm on the table, VAP_TOP here) everything stands inside
# VAP_SIDE, 1 mm clear of each guide's flange (2.75 mm either side of its line): a stone wedge, its lobby, a slim canopy and the forecourt.
# Only the roof and the marquee over them reach out over the guides. tools/check-layout.mjs holds the placed model to this.
VAP_TOP = 0.0110
def VAP_SIDE(y): return 0.0107 - 0.875 * y   # the half width the V leaves at y (model metres from the front)
def vapors():
    """1960 supper club entrance: a stacked-stone wedge (its rear and sides in courses over a hedge line), glazed lobby under a thin canopy
    that carries a wide horizontal marquee (sign_panel quad, UV 0..1 left-to-right / bottom-to-top seen from -Y) ringed
    in coral and turquoise neon, an atomic starburst on top; a terrazzo forecourt."""
    stn, wht, sb = mt('vapors_stone'), mt('canopy_white'), mt('sign_body')
    nt, nc, gd = mt('neon_turquoise'), mt('neon_coral'), mt('starburst_gold')
    S = VAP_SIDE
    trap = lambda ya, yb, z, e=0.0: [(-S(ya) + e, ya, z), (S(ya) - e, ya, z), (S(yb) - e, yb, z), (-S(yb) + e, yb, z)]
    loft([trap(0.0, 0.0115, 0.0), trap(0.0, 0.0115, 0.0004)], mt('terrazzo'), 'forecourt')   # terrazzo forecourt, inside the V
    Y0, YB = 0.0034, 0.0112
    # the wedge: bands of colour all round, no footprint of their own. Front: stone. Rear and sides: a hedge line, then stone courses in two tones
    zs = [0.0004, 0.0022] + [0.0022 + 0.0011 * k for k in range(1, 9)]
    body = loft([trap(Y0, YB, z) for z in zs], [stn, mt('hedge'), mt('vapors_stone_dark')], 'wedge', caps=(False, False),
                face_mat=lambda j, i: 0 if i == 0 else 1 if j == 0 else (0 if j % 2 else 2))
    carve(body, [opening(0, 0.0004, 0.0080, 0.0066, Y0, mt('glass_lit'), wht, 0.0008)])                 # lobby glass wall
    for k in range(5): tb(-0.0036 + k * 0.0018 - 0.00006, -0.0036 + k * 0.0018 + 0.00006, Y0 + 0.00066, Y0 + 0.0008, 0.0004, 0.0070, wht, 0)
    tb(-0.0040, 0.0040, Y0 + 0.00066, Y0 + 0.0008, 0.0050, 0.0052, wht, 0)       # transom bar
    for s in (-1, 1): tb(s * 0.0009 - 0.0003, s * 0.0009 + 0.0003, Y0 + 0.0006, Y0 + 0.0007, 0.0024, 0.0027, mt('brass'), 0)   # door pulls
    RZ0, RZ1 = VAP_TOP, VAP_TOP + 0.0006
    tb(-0.0198, 0.0198, Y0 - 0.0006, 0.0138, RZ0, RZ1, wht, 0.0001)    # roof slab, over the guides' tops
    tube([(-0.0194, Y0 - 0.00078, RZ0 + 0.0003), (0.0194, Y0 - 0.00078, RZ0 + 0.0003)], 0.00016, nc, sides=6, normal=(0, 1, 0), name='neon')
    # slim canopy inside the V, chamfered front corners, neon edge along its front and downlights
    CY0, e, c = 0.0006, 0.0005, 0.0010
    out = [(-S(Y0) + e, Y0), (-S(CY0 + c) + e, CY0 + c), (-S(CY0 + c) + e + c, CY0), (S(CY0 + c) - e - c, CY0), (S(CY0 + c) - e, CY0 + c), (S(Y0) - e, Y0)]
    loft([[(x, y, 0.0072) for x, y in out], [(x, y, 0.0078) for x, y in out]], wht, 'canopy')
    tube([(x, y - 0.00012, 0.0075) for x, y in out[1:5]], 0.00024, nt, sides=6, normal=(0, 0, 1), name='neon')
    for k in range(4): lathe([(0.00032, 0.0), (0.00032, 0.00012)], mt('glass_lit'), 8, -0.0045 + k * 0.0030, 0.0022, 0.0071, name='downlight')
    # marquee: dark box over the roof, recessed sign face, coral neon round the face, turquoise neon round the box.
    # W2-S2-01 (CD-WF3-07): it leans back MARQUEE_CANT about the back of its foot (y = MY1, z = MZ0), sign and starburst with it, so its face
    # looks up toward the player's camera (which sees the table from about 72 deg) and reads from above; it was upright, an edge-on sliver.
    MX, MY0, MY1, MZ0, MZ1 = 0.0188, 0.0010, 0.0032, RZ1, RZ1 + 0.0132
    PX, PZ0, PZ1 = 0.0172, MZ0 + 0.0015, MZ0 + 0.0117
    under = lambda y: MZ0 + (MY1 - y) * math.tan(MARQUEE_CANT)                     # the leaning marquee's underside over the canopy
    for x in (-0.0065, 0.0065):                                                    # tapered pylons: canopy to marquee, inside the V
        loft([[(x - 0.0007, 0.0012, 0.0078), (x + 0.0007, 0.0012, 0.0078), (x + 0.0007, 0.0030, 0.0078), (x - 0.0007, 0.0030, 0.0078)],
              [(x - 0.0004, 0.0014, under(0.0014) + 0.0002), (x + 0.0004, 0.0014, under(0.0014) + 0.0002), (x + 0.0004, 0.0028, under(0.0028) + 0.0002), (x - 0.0004, 0.0028, under(0.0028) + 0.0002)]], wht, 'pylon')
    for k in range(9): sphere((-0.0120 + k * 0.0030, 0.0021, under(0.0021) - 0.0002), 0.00024, mt('glass_lit'), 8, 4)   # bulbs under the marquee
    upright = set(bpy.context.scene.objects)                                       # what is made from here to the starburst leans
    box = blk(-MX, MX, MY0, MY1, MZ0, MZ1, sb, 0.00025)
    carve(box, [opening(0, PZ0 - 0.0002, 2 * PX + 0.0004, PZ1 - PZ0 + 0.0004, MY0, sb, sb, 0.0003)])
    bm = bmesh.new(); lay = bm.loops.layers.uv.new('UVMap'); yp = MY0 + 0.00027
    f = bm.faces.new([bm.verts.new(c) for c in ((-PX, yp, PZ0), (PX, yp, PZ0), (PX, yp, PZ1), (-PX, yp, PZ1))])
    for l in f.loops: l[lay].uv = ((l.vert.co.x + PX) / (2 * PX), (l.vert.co.z - PZ0) / (PZ1 - PZ0))
    bm.normal_update()
    me = bpy.data.meshes.new('sign_panel'); bm.to_mesh(me); bm.free(); me.materials.append(mt('sign_panel'))
    link(bpy.data.objects.new('sign_panel', me))
    def rrect(x0, x1, z0, z1, r, y, n=4):
        pts = []
        for cxr, czr, a0 in ((x1 - r, z0 + r, -PI / 2), (x1 - r, z1 - r, 0), (x0 + r, z1 - r, PI / 2), (x0 + r, z0 + r, PI)):
            for i in range(n + 1):
                a = a0 + (PI / 2) * i / n; pts.append((cxr + r * math.cos(a), y, czr + r * math.sin(a)))
        return pts
    tube(rrect(-PX - 0.0006, PX + 0.0006, PZ0 - 0.0006, PZ1 + 0.0006, 0.0008, MY0 - 0.0002), 0.00022, nc, closed=True, sides=6, normal=(0, 1, 0), name='neon')
    tube(rrect(-MX + 0.0003, MX - 0.0003, MZ0 + 0.0003, MZ1 - 0.0003, 0.0011, MY0 - 0.0002), 0.00022, nt, closed=True, sides=6, normal=(0, 1, 0), name='neon')
    tb(-MX - 0.0004, MX + 0.0004, MY0 - 0.0004, MY1 + 0.0002, MZ1, MZ1 + 0.0004, wht, 0.0001)   # eyebrow cap
    # atomic starburst on a mast
    cx, cy, cz = 0.0, 0.0021, MZ1 + 0.0032
    strut((cx, cy, MZ1 + 0.0004), (cx, cy, cz), 0.00018, gd, 6)
    star = []
    for k in range(32):
        a = PI / 2 + 2 * PI * k / 32
        r = 0.0004 if k % 2 else (0.0026 if k % 8 == 0 else 0.0019 if k % 4 == 0 else 0.0013)
        star.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    prism_xz(star, cy - 0.00015, cy + 0.00015, gd, 'star')
    star2 = []
    for k in range(16):
        a = PI / 2 + 2 * PI * k / 16 + PI / 8
        r = 0.00035 if k % 2 else 0.0014
        star2.append((cy + r * math.cos(a), cz + r * math.sin(a)))
    prism_yz(star2, cx - 0.00012, cx + 0.00012, gd, 'star2')
    tube([(cx + 0.0010 * math.cos(2 * PI * k / 16), cy - 0.0003, cz + 0.0011 * math.sin(2 * PI * k / 16)) for k in range(16)],
         0.00016, nc, closed=True, sides=6, normal=(0, 1, 0), name='neon')
    sphere((cx, cy - 0.0002, cz), 0.0004, nt, 10, 5)
    for k in range(4):
        a = PI / 2 + 2 * PI * k / 4
        sphere((cx + 0.0026 * math.cos(a), cy, cz + 0.0026 * math.sin(a)), 0.00016, gd, 8, 4)
    lean = Matrix.Translation((0, MY1, MZ0)) @ Matrix.Rotation(-MARQUEE_CANT, 4, 'X') @ Matrix.Translation((0, -MY1, -MZ0))
    for o in bpy.context.scene.objects:
        if o not in upright: o.matrix_world = lean @ o.matrix_world
    zb = 0.0080   # back braces: from the leaning back, a third of the way down from its top, straight down to the roof slab
    yb, zt = MY1 + zb * math.sin(MARQUEE_CANT), MZ0 + zb * math.cos(MARQUEE_CANT)
    for s in (-1, 1): strut((s * 0.0120, yb, zt), (s * 0.0120, yb, MZ0), 0.00016, wht, 6)
MARQUEE_CANT = math.radians(40)   # W2-S2-01: how far the Vapors marquee leans back from upright (CD-WF3-07: 35 to 45 deg)

# ---------- 5. pop bumper (origin base centre; two nodes: what is bolted down, and the skirt the game pulls down on a hit) ----------
def bumper():
    S = 40
    base = lathe([(0.0, 0.0), (0.0255, 0.0), (0.0260, 0.0005), (0.0260, 0.0035), (0.0255, 0.0040), (0.0, 0.0040)], mt('bumper_base'), S, name='base')
    skirt = lathe([(0.0185, 0.0040), (0.0230, 0.0040), (0.0230, 0.0050), (0.0193, 0.0088), (0.0185, 0.0088)], mt('chrome'), S, caps=False, closed=True, name='skirt')
    body = lathe([(0.0180, 0.0040), (0.0180, 0.0254), (0.0176, 0.0260)], mt('bumper_body'), S, name='body')
    RT = 0.0238  # radius of the flat top face: it maps to the 0..1 UV disc; the rounded rim clamps to the disc edge
    def uv(co):
        r = math.hypot(co.x, co.y); k = 1.0 / max(r, RT)
        return (0.5 + 0.5 * co.x * k, 0.5 + 0.5 * co.y * k)
    cap = lathe([(0.0200, 0.0260), (0.0245, 0.0261), (0.0250, 0.0266), (0.0250, 0.0308), (0.0246, 0.0316), (RT, 0.0320)], mt('bumper_cap'), S, uv=uv, name='cap')
    return [finalize('bumper_static', [base, body, cap]), finalize('bumper_skirt', [skirt])]

# ---------- 6. flipper (origin pivot centre, base on z=0, bat along +X) ----------
FLIP_L, FLIP_R, FLIP_TIP = 0.087, 0.013, 0.0065   # the bat the ball meets: FLIP.len, r0 and r1 in src/js/sim/table-spa-city.js (the rubber's edge is its outline)
def flip_outline(off, R=FLIP_R, r=FLIP_TIP, L=FLIP_L, nb=28, nt=12):
    beta = PI / 2 - math.asin((R - r) / L)
    pts = [(L + (r + off) * math.cos(a), (r + off) * math.sin(a)) for a in [-beta + 2 * beta * i / nt for i in range(nt + 1)]]
    pts += [((R + off) * math.cos(a), (R + off) * math.sin(a)) for a in [beta + (2 * PI - 2 * beta) * i / nb for i in range(nb + 1)]]
    return pts

FLIP_PROUD = 0.0017   # W3-S1-01: how far the rubber stands out of the body's flanges (it was 0.5 mm, a line the play camera lost); its edge stays the bat's
def flipper():
    p, g = FLIP_PROUD, FLIP_PROUD + 0.0008   # the flanges, and the groove the rubber sits in
    prof = [(-p - 0.0006, 0.0), (-p, 0.0006), (-p, 0.0024), (-g, 0.0028), (-g, 0.0072), (-p, 0.0076), (-p, 0.0094), (-p - 0.0006, 0.0100)]
    d0 = max(d for d, _ in prof)                                                   # the body at its widest fills the UV square, seen from above
    uv = lambda co: ((co.x + FLIP_R + d0) / (FLIP_L + FLIP_R + FLIP_TIP + 2 * d0), (co.y + FLIP_R + d0) / (2 * (FLIP_R + d0)))
    loft([[(x, y, z) for x, y in flip_outline(d)] for d, z in prof], mt('flipper_body'), 'body', uv=uv)
    rub = [(-g - 0.0001, 0.0029), (-p + 0.0001, 0.0029), (-0.0004, 0.0035), (0.0, 0.0050), (-0.0004, 0.0065), (-p + 0.0001, 0.0071), (-g - 0.0001, 0.0071)]
    loft([[(x, y, z) for x, y in flip_outline(d)] for d, z in rub], mt('flipper_rubber'), 'rubber', caps=(False, False), closed=True)
    lathe([(0.0043, 0.0098), (0.0043, 0.0104), (0.0037, 0.0110)], mt('chrome'), 32, name='pivot_cap')

# ---------- 7. spinner (two nodes) ----------
# W3-S1-02: no crossbar over the lane (it stood at 20 mm, 7 mm into a ball), the posts stand on the lane's edges, out of a ball's way, and the
# pivot is over a ball's top, so a 27 mm ball and the plate's whole turn clear the bracket (SPIN_LANE, verify() and tools/pack-models.mjs check it)
SPIN_PX, SPIN_PZ = 0.0228, 0.028   # the posts' middle either side, the pivot's height: hardware.js TOYS.spinner.axle
SPIN_LANE, SPIN_BALL = 0.022, 0.0135   # half the lane (Central Avenue, x 14..58 about the spinner's 36) and a ball's radius (physics.js BALL_R)
def spinner():
    ch = mt('chrome'); PX = SPIN_PX; PZ = SPIN_PZ
    for s in (-1, 1):
        strut((s * PX, 0, 0.0004), (s * PX, 0, PZ + 0.0010), 0.0006, ch, 8)
        blk(s * PX - 0.0006, s * PX + 0.0006, -0.0018, 0.0018, 0.0, 0.0004, ch, name='tab')
        tube([(s * (PX - 0.0007), 0.0005 * math.cos(2 * PI * k / 8), PZ + 0.0005 * math.sin(2 * PI * k / 8)) for k in range(8)],
             0.00015, ch, closed=True, sides=4, normal=(1, 0, 0), name='eye')
    bracket = finalize('spinner_bracket')
    # plate in local coordinates around its pivot, then placed at the pivot height
    X, T, H = 0.020, 0.00075, 0.014
    bm = bmesh.new(); lay = bm.loops.layers.uv.new('UVMap')
    v = {(i, j, k): bm.verts.new((X * (2 * i - 1), T * (2 * j - 1), -H * (1 - k))) for i in (0, 1) for j in (0, 1) for k in (0, 1)}
    U = lambda co, back: ((1 - (co.x + X) / (2 * X)) if back else (co.x + X) / (2 * X), (co.z + H) / H)
    faces = [([(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)], 'front'), ([(1, 1, 0), (0, 1, 0), (0, 1, 1), (1, 1, 1)], 'back'),
             ([(0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)], 'edge'), ([(0, 1, 0), (1, 1, 0), (1, 0, 0), (0, 0, 0)], 'edge'),
             ([(0, 1, 0), (0, 0, 0), (0, 0, 1), (0, 1, 1)], 'edge'), ([(1, 0, 0), (1, 1, 0), (1, 1, 1), (1, 0, 1)], 'edge')]
    for keys, kind in faces:
        f = bm.faces.new([v[k] for k in keys])
        for l in f.loops:
            l[lay].uv = U(l.vert.co, kind == 'back') if kind != 'edge' else U(l.vert.co, False)
    me = bpy.data.meshes.new('spinner_plate'); bm.to_mesh(me); bm.free(); me.materials.append(mt('spinner_plate'))
    plate = link(bpy.data.objects.new('plate', me))
    axle = strut((-(PX - 0.0005), 0, 0), (PX - 0.0005, 0, 0), 0.00045, ch, 6)
    plate = finalize('spinner_plate', [plate, axle], origin=(0, 0, PZ))
    return [bracket, plate]

# (name, builder, most triangles, most KB of GLB): over either, the export fails
MODELS = [('bh_superior', bh_superior, 800, 24), ('bh_hale', bh_hale, 800, 20), ('bh_maurice', bh_maurice, 800, 22),
          ('bh_fordyce', bh_fordyce, 800, 26), ('bh_quapaw', bh_quapaw, 800, 40), ('bh_ozark', bh_ozark, 800, 32),
          ('bh_buckstaff', bh_buckstaff, 800, 30), ('bh_lamar', bh_lamar, 800, 22), ('tower', tower, 4000, 110),
          ('arlington', arlington, 1300, 60), ('vapors', vapors, 6000, 160), ('bumper', bumper, 2000, 48),
          ('flipper', flipper, 2000, 52), ('spinner', spinner, 1000, 14)]
AO_MODELS = {'bh_superior', 'bh_hale', 'bh_maurice', 'bh_fordyce', 'bh_quapaw', 'bh_ozark', 'bh_buckstaff', 'bh_lamar', 'arlington', 'vapors', 'tower', 'bumper'}
# W3-S2-03: a toy the game stands in a seat of its own (src/js/gfx/hardware.js) takes the ground's shade from the seat's top, where its foot comes out of
# it, not from its own foot under the stone: the tower's legs from the first step of its rock (TOWER_ROCK, 2.6 mm), a bumper from its tufa collar
# (BUMPER_COLLAR, 2.2 mm), so its base's rim and the foot of its body take it; the skirt, which a hit pulls down, takes none
AO_GROUND = {'tower': 0.0026, 'bumper': 0.0022}
# W3-S3-09: the buildings add_ao shades that also take the crevices' shade and the weather (the Row takes both in bake()). The tower's base and the
# bumpers keep the ground's shade only (W3-S2-03): what they colour has no roof or cornice, and their roofs and caps (the deck, the cap) are parts
# the game moves or paints, which carry no vertex colour.
WEATHERED = {'arlington', 'vapors'}
# ...but not these parts of them: the Arlington's tile fascia under its roofs (already the shadow's colour) and its canopy's iron. Shading them too would
# give their points a colour of their own in the GLB, over the Arlington's 60 KB (W3-S3-09: 61.8 KB with them, 59.2 without).
UNWORN = {'red_tile_shadow', 'iron'}
ROW = {m[0] for m in MODELS if m[0].startswith('bh_')}   # these get bake() in place of add_ao()
UV_PARTS = {'bumper': 'bumper_cap', 'spinner': 'spinner_plate', 'vapors': 'sign_panel', 'flipper': 'flipper_body'}   # the game's code puts a picture on these: they must carry UVs that fill 0..1
NO_AO = {'glass_lit', 'glass_dark', 'neon_turquoise', 'neon_coral', 'sign_panel', 'skylight_cobalt', 'skylight_amber'}

# W3-S3-02 part 5 (OQ-WF7-W2-02): colour bands with no material and no draw part of their own. A face built in one of these is given the material
# it names and carries the colour in its vertex colour instead (the base's colour times this tint, in linear light, so the band shows its own colour).
TINTS = {'hedge': 'vapors_stone', 'vapors_stone_dark': 'vapors_stone', 'terrazzo': 'canopy_white'}
def tint(name):
    a, b = srgb(M[name][0]), srgb(M[TINTS[name]][0])
    return tuple(min(1.0, x / y) for x, y in zip(a, b))

def add_ao(ob, h=0.0032, floor=0.5, ground=0.0, weathered=False):
    """Vertex-colour ground occlusion (COLOR_0): darken toward the base, from `ground` over its foot; glass, neon and the sign stay white.
    A face in a TINTS material moves to its base material, its colour band in the vertex colour. `weathered` (W3-S3-09): times the crevices'
    shade and the weather, both taken at the point and its own normal, so a point that faces share keeps one colour (no point is split)."""
    me = ob.data
    ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    me.color_attributes.active_color = ca
    zmin = min(v.co.z for v in me.vertices)
    skip = {i for i, m in enumerate(me.materials) if m and m.name in NO_AO}
    names = [m.name if m else None for m in me.materials]
    band = {i: (names.index(TINTS[n]), tint(n)) for i, n in enumerate(names) if n in TINTS and TINTS[n] in names}
    own = {}
    if weathered:
        from mathutils.bvhtree import BVHTree
        tree = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices for p in me.polygons])
    def worn(vi):   # the crevices' shade times the weather at a point
        if vi not in own:
            v = me.vertices[vi]; n = v.normal; t1 = n.orthogonal().normalized(); t2 = n.cross(t1); at = v.co + n * 0.00004
            hit = sum(1 for x, y, z in AO_DIRS if tree.ray_cast(at, t1 * x + t2 * y + n * z, CREVICE['reach'])[0] is not None)
            own[vi] = (1 - CREVICE['dark'] * hit / len(AO_DIRS)) * weather(v.co - Vector((0, 0, zmin)), n.z)
        return own[vi]
    for p in me.polygons:
        k = (1.0, 1.0, 1.0)
        if p.material_index in band: p.material_index, k = band[p.material_index]
        for li in p.loop_indices:
            if p.material_index in skip: c = 1.0
            else:
                vi = me.loops[li].vertex_index
                t = max(0.0, min(1.0, (me.vertices[vi].co.z - zmin - ground) / h)); c = floor + (1 - floor) * t * t * (3 - 2 * t)
                if weathered and names[p.material_index] not in UNWORN: c *= worn(vi)
            ca.data[li].color = (c * k[0], c * k[1], c * k[2], 1.0)

def export(name, objs):
    for o in bpy.context.scene.objects: o.select_set(o in objs)
    kw = dict(filepath=os.path.join(OUT, name + '.glb'), export_format='GLB', use_selection=True,
              export_apply=True, export_yup=True, export_materials='EXPORT', export_cameras=False,
              export_lights=False, export_animations=False)
    if name in AO_MODELS: kw['export_vertex_color'] = 'ACTIVE'
    else: kw['export_vertex_color'] = 'NONE'
    bpy.ops.export_scene.gltf(**kw)
    quantize(kw['filepath'], name in SMOOTH)

SMOOTH = {'bumper', 'flipper', 'spinner'}   # big, smooth and shiny: 16-bit normals; 8 bits are enough for the buildings
def quantize(path, fine):
    """KHR_mesh_quantization: normals to 8 (fine: 16) bits, vertex colours to 8, and an all-white colour (the glass, the neon) left out. Points stay
    floats, so a model is where it was to the bit, and no node needs a scale to bring them back."""
    js, binc = read_glb(path)
    acc, bvs = js['accessors'], js['bufferViews']
    prims = [p for m in js['meshes'] for p in m['primitives']]
    normals = {p['attributes']['NORMAL'] for p in prims if 'NORMAL' in p['attributes']}; colors = {p['attributes']['COLOR_0'] for p in prims if 'COLOR_0' in p['attributes']}
    size = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}; many = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
    out, data, white = {}, {}, set()
    for i, a in enumerate(acc):
        n, bv = many[a['type']], bvs[a['bufferView']]; w = n * size[a['componentType']]; st = bv.get('byteStride', w); at = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        raw = b''.join(binc[at + k * st:at + k * st + w] for k in range(a['count']))
        if i in normals:
            v = struct.unpack('<%df' % (3 * a['count']), raw); one, f, pad = (32767, 'hhhxx', 8) if fine else (127, 'bbbx', 4)
            raw = b''.join(struct.pack('<' + f, *(max(-one, min(one, round(c * one))) for c in v[3 * k:3 * k + 3])) for k in range(a['count']))
            a.update(componentType=5122 if fine else 5120, normalized=True); a.pop('min', None); a.pop('max', None); bv['byteStride'] = pad
        elif i in colors:
            assert a['componentType'] == 5123 and n == 4
            v = struct.unpack('<%dH' % (4 * a['count']), raw); raw = bytes(round(c / 257) for c in v)
            a.update(componentType=5121, normalized=True); a.pop('min', None); a.pop('max', None); bv.pop('byteStride', None)
            if raw == b'\xff' * len(raw): white.add(i)
        data[i] = raw
    for p in prims:
        if p['attributes'].get('COLOR_0') in white: del p['attributes']['COLOR_0']
    keep = [i for i in range(len(acc)) if i not in white]; new = {i: k for k, i in enumerate(keep)}
    blob, views = b'', []
    for i in keep:
        blob += b'\0' * (-len(blob) % 4); bv = bvs[acc[i]['bufferView']]
        v = {'buffer': 0, 'byteLength': len(data[i]), 'byteOffset': len(blob)}
        if acc[i]['componentType'] in (5120, 5122): v['byteStride'] = bv['byteStride']
        if 'target' in bv: v['target'] = bv['target']
        acc[i]['bufferView'] = len(views); acc[i].pop('byteOffset', None); views.append(v); blob += data[i]
    blob += b'\0' * (-len(blob) % 4)
    for p in prims:
        p['attributes'] = {k: new[i] for k, i in p['attributes'].items()}
        if 'indices' in p: p['indices'] = new[p['indices']]
    js['accessors'] = [acc[i] for i in keep]; js['bufferViews'] = views; js['buffers'] = [{'byteLength': len(blob)}]
    for k in ('extensionsUsed', 'extensionsRequired'): js[k] = sorted(set(js.get(k, [])) | {'KHR_mesh_quantization'})
    head = json.dumps(js, separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(head) + 8 + len(blob)) + struct.pack('<II', len(head), 0x4E4F534A) + head + struct.pack('<II', len(blob), 0x004E4942) + blob)

def read_glb(path):
    data = open(path, 'rb').read(); js = None; binc = b''; off = 12
    while off < len(data):
        clen, ctype = struct.unpack_from('<II', data, off); off += 8
        if ctype == 0x4E4F534A: js = json.loads(data[off:off + clen].decode('utf-8'))
        elif ctype == 0x004E4942: binc = data[off:off + clen]
        off += clen
    return js, binc

def build():
    global EAVE
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name, fn, _, _ in MODELS:
        if ONLY and name not in ONLY: continue
        clear()
        EAVE = ROW_EAVES.get(name)
        res = fn()
        EAVE = None
        objs = res if res else [finalize(name)]
        if name in ROW: bake(objs[0])
        elif name in AO_MODELS: add_ao(objs[0], ground=AO_GROUND.get(name, 0.0), weathered=name in WEATHERED)
        tris = 0
        for o in objs: o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
        print('built %-14s %5d tris' % (name, tris))
        own_finish(name)
        export(name, objs)

# ---------- verification: read every GLB back ----------
def glb_info(path):
    js, binc = read_glb(path)
    acc, bvs = js['accessors'], js['bufferViews']
    def vec(ai):
        a = acc[ai]; bv = bvs[a['bufferView']]; n = {'VEC2': 2, 'VEC3': 3}[a['type']]
        st = bv.get('byteStride', 4 * n); base = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        return [struct.unpack_from('<%df' % n, binc, base + i * st) for i in range(a['count'])]
    mats = [m.get('name') for m in js.get('materials', [])]
    info = {'nodes': [], 'materials': mats, 'images': len(js.get('images', [])), 'tris': 0, 'uv': {}, 'fail': [], 'color0': False, 'kb': round(os.path.getsize(path) / 1024, 1)}
    if 'KHR_mesh_quantization' not in js.get('extensionsRequired', []) or any(acc[p['attributes']['NORMAL']]['componentType'] == 5126 for m in js['meshes'] for p in m['primitives']): info['fail'].append('it is not quantized')
    lo, hi = [1e9] * 3, [-1e9] * 3
    for n in js['nodes']:
        t = n.get('translation', [0, 0, 0])
        info['nodes'].append('%s%s' % (n.get('name'), ' @(%.4f,%.4f,%.4f)' % (t[0], -t[2], t[1]) if any(t) else ''))
        if 'rotation' in n or 'scale' in n: info['fail'].append('node %s has rotation/scale' % n.get('name'))
        if 'mesh' not in n: continue
        for p in js['meshes'][n['mesh']]['primitives']:
            pa = acc[p['attributes']['POSITION']]
            info['tris'] += (acc[p['indices']]['count'] if 'indices' in p else pa['count']) // 3
            for k in range(3): lo[k] = min(lo[k], pa['min'][k] + t[k]); hi[k] = max(hi[k], pa['max'][k] + t[k])
            mn = mats[p['material']] if 'material' in p else None
            if 'COLOR_0' in p['attributes']: info['color0'] = True
            if 'TEXCOORD_0' in p['attributes'] and mn in UV_PARTS.values():
                uv = vec(p['attributes']['TEXCOORD_0'])
                info['uv'][mn] = [round(min(u for u, _ in uv), 3), round(max(u for u, _ in uv), 3), round(min(w for _, w in uv), 3), round(max(w for _, w in uv), 3)]
    # glTF is +Y up: Blender X = x, Y = -z, Z = y
    info['bbox_min'] = [round(lo[0], 4), round(-hi[2], 4), round(lo[1], 4)]
    info['bbox_max'] = [round(hi[0], 4), round(-lo[2], 4), round(hi[1], 4)]
    info['size'] = [round(info['bbox_max'][k] - info['bbox_min'][k], 4) for k in range(3)]
    return info

def spinner_clear(path):
    """W3-S1-02: a ball running anywhere across the lane (a 27 mm sphere, its middle up to SPIN_LANE - SPIN_BALL either side) meets no part but the
    plate, and the plate's whole turn about its pivot meets nothing of the bracket and stays over the floor."""
    js, binc = read_glb(path); acc, bvs = js['accessors'], js['bufferViews']; mats = [m.get('name') for m in js.get('materials', [])]
    def pts(p, t):   # every triangle's points and 8 steps across it (a strut has points only at its ends), node offset added, z up
        a = acc[p['attributes']['POSITION']]; bv = bvs[a['bufferView']]; st = bv.get('byteStride', 12); at = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        v = [Vector(struct.unpack_from('<3f', binc, at + i * st)) + Vector(t) for i in range(a['count'])]
        ia = acc[p['indices']]; ib = bvs[ia['bufferView']]; f = {5121: 'B', 5123: 'H', 5125: 'I'}[ia['componentType']]
        ids = struct.unpack_from('<%d%s' % (ia['count'], f), binc, ib.get('byteOffset', 0) + ia.get('byteOffset', 0))
        out = []
        for k in range(0, len(ids), 3):
            A, B, C = (v[i] for i in ids[k:k + 3])
            out += [A + (B - A) * (i / 8) + (C - A) * (j / 8) for i in range(9) for j in range(9 - i)]
        return [(q.x, -q.z, q.y) for q in out]
    parts = [(n.get('name'), mats[p['material']], pts(p, n.get('translation', [0, 0, 0]))) for n in js['nodes'] if 'mesh' in n for p in js['meshes'][n['mesh']]['primitives']]
    pivot = next(n.get('translation', [0, 0, 0])[1] for n in js['nodes'] if n.get('name') == 'spinner_plate')
    c, fail = SPIN_LANE - SPIN_BALL, []
    deep = max((SPIN_BALL - math.hypot(max(0.0, abs(x) - c), z - SPIN_BALL), n, m) for n, m, P in parts if m != 'spinner_plate' for x, _, z in P)
    if deep[0] > 0: fail.append('%s (%s) reaches %.2f mm into a ball\'s way' % (deep[1], deep[2], deep[0] * 1000))
    plate = [q for _, m, P in parts if m == 'spinner_plate' for q in P]
    R, X = max(math.hypot(y, z - pivot) for _, y, z in plate), max(abs(x) for x, _, _ in plate)
    hit = max([R - math.hypot(y, z - pivot) for n, _, P in parts if n == 'spinner_bracket' for x, y, z in P if abs(x) <= X] or [-1])
    if hit > 0: fail.append('the plate\'s turn (%.1f mm about its pivot) meets the bracket by %.2f mm' % (R * 1000, hit * 1000))
    if pivot - R < 0: fail.append('the plate\'s turn goes %.2f mm under the floor' % ((R - pivot) * 1000))
    return fail

def verify():
    rep = {}
    names = {'bumper': ['bumper_static', 'bumper_skirt'], 'spinner': ['spinner_bracket', 'spinner_plate'],
             'tower': ['tower_base', 'tower_mast1', 'tower_mast2', 'tower_mast3', 'tower_deck', 'tower_beacon']}   # the nodes the game moves
    for name, _, tris, kb in MODELS:
        p = os.path.join(OUT, name + '.glb')
        if not os.path.exists(p):
            if not ONLY or name in ONLY: rep[name] = {'fail': ['not exported']}
            continue
        i = glb_info(p); i['budget'] = [tris, kb]; rep[name] = i
        if i['tris'] > tris: i['fail'].append('%d triangles, over its %d' % (i['tris'], tris))
        if i['kb'] > kb: i['fail'].append('%.1f KB, over its %d' % (i['kb'], kb))
        if i['images']: i['fail'].append('%d images: materials are plain colours' % i['images'])
        gone = [n for n in names.get(name, []) if n not in [q.split(' ')[0] for q in i['nodes']]]
        if gone: i['fail'].append('no node ' + ', '.join(gone))
        part = UV_PARTS.get(name)
        if part and part not in i['uv']: i['fail'].append('%s has no UVs' % part)
        elif part and any(abs(a - b) > 0.02 for a, b in zip(i['uv'][part], (0, 1, 0, 1))): i['fail'].append('%s: its UVs do not fill 0..1: %s' % (part, i['uv'][part]))
        if name == 'spinner': i['fail'] += spinner_clear(p)
        print('VERIFY', name, json.dumps(i))
    return rep

# ---------- contact sheet ----------
LAYOUT = [('tower', -0.085, 0.080), ('arlington', -0.012, 0.080), ('vapors', 0.068, 0.080),
          ('bh_superior', -0.0945, 0.025), ('bh_hale', -0.0675, 0.025), ('bh_maurice', -0.0405, 0.025), ('bh_fordyce', -0.0135, 0.025),
          ('bh_quapaw', 0.0135, 0.025), ('bh_ozark', 0.0405, 0.025), ('bh_buckstaff', 0.0675, 0.025), ('bh_lamar', 0.0945, 0.025),
          ('bumper', -0.080, -0.042), ('flipper', -0.032, -0.042), ('spinner', 0.082, -0.042)]

def stage():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    for name, x, y in LAYOUT:
        p = os.path.join(OUT, name + '.glb')
        if not os.path.exists(p): continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=p)
        for o in [o for o in bpy.data.objects if o not in before and o.parent is None]:
            o.location.x += x; o.location.y += y
    me = bpy.data.meshes.new('ground'); bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1.0); bm.to_mesh(me); bm.free()
    g = bpy.data.materials.new('ground'); g.diffuse_color = (0.3, 0.3, 0.3, 1)
    b = next(n for n in g.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (0.32, 0.32, 0.32, 1); b.inputs['Roughness'].default_value = 0.85
    me.materials.append(g); link(bpy.data.objects.new('ground', me))
    sd = bpy.data.lights.new('sun', 'SUN'); sd.energy = 3.0; sd.angle = math.radians(6); sd.color = (1.0, 0.96, 0.9)
    sun = link(bpy.data.objects.new('sun', sd))
    sun.rotation_euler = Vector((-0.45, -0.55, 0.9)).normalized().to_track_quat('Z', 'Y').to_euler()
    w = bpy.data.worlds.new('w'); sc.world = w
    if w.node_tree is None:
        w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.62, 0.66, 0.72, 1); bg.inputs['Strength'].default_value = 0.6
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; sc.cycles.use_denoising = True
    try:
        pr = bpy.context.preferences.addons['cycles'].preferences
        for dev in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI'):
            try:
                pr.compute_device_type = dev; pr.get_devices()
                if any(d.type == dev for d in pr.devices):
                    for d in pr.devices: d.use = d.type == dev
                    sc.cycles.device = 'GPU'; break
            except Exception: continue
    except Exception as e: print('cpu render', e)
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    cd = bpy.data.cameras.new('cam'); cd.clip_start = 0.002; cd.clip_end = 5
    sc.camera = link(bpy.data.objects.new('cam', cd))

def shoot(path, target, w, h, persp=None, ortho=None):
    sc = bpy.context.scene; cam = sc.camera; t = Vector(target)
    if persp:  # (distance, elevation deg, azimuth deg, lens)
        d, el, az, lens = persp; cam.data.type = 'PERSP'; cam.data.lens = lens
        el, az = math.radians(el), math.radians(az)
        cam.location = t + d * Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    else:      # (ortho scale, tilt from straight down toward the player, deg)
        sc_, tilt = ortho; cam.data.type = 'ORTHO'; cam.data.ortho_scale = sc_
        cam.location = t + 1.0 * Vector((0, -math.sin(math.radians(tilt)), math.cos(math.radians(tilt))))
    cam.rotation_euler = (t - cam.location).to_track_quat('-Z', 'Y').to_euler()
    sc.render.resolution_x, sc.render.resolution_y = w, h
    sc.render.filepath = path; bpy.ops.render.render(write_still=True)
    print('rendered', path)

if __name__ == '__main__':
    try:
        build()
        bad = ['%s: %s' % (name, f) for name, i in verify().items() for f in i['fail']] + ['no model is called ' + n for n in sorted(ONLY - {m[0] for m in MODELS})]
    except Exception: traceback.print_exc(); sys.exit(1)   # Blender itself ends with 0 after a script's error
    if bad: print('\n'.join('FAILED ' + b for b in bad)); sys.exit(1)
    if not NO_PREVIEW:
        stage()
        shoot(os.path.join(OUT, 'preview.png'), (0.0, 0.014, 0.006), 2000, 1250, persp=(0.70, 52, -12, 80))
        if REVIEW:
            os.makedirs(REVIEW, exist_ok=True)
            shoot(os.path.join(REVIEW, 'row_game.png'), (0.0, 0.032, 0.008), 2400, 520, ortho=(0.225, 18))
            shoot(os.path.join(REVIEW, 'row_34.png'), (0.0, 0.03, 0.008), 2400, 900, persp=(0.20, 35, -20, 50))
            shoot(os.path.join(REVIEW, 'back_34.png'), (0.0, 0.085, 0.02), 2000, 1000, persp=(0.22, 30, -25, 50))
            shoot(os.path.join(REVIEW, 'front_34.png'), (0.0, -0.035, 0.008), 2000, 900, persp=(0.20, 40, -15, 50))
