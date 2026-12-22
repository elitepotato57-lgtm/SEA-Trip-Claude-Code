"""Chess: the pieces, the board and the badge, modelled and rendered here from nothing (Blender's Cycles, as a Python module).

    uv venv -p 3.13 v && . v/bin/activate && uv pip install bpy numpy scipy scikit-image pillow
    python tools/chess-art.py OUT [what ...]      what: pieces flat board badge all        QUICK=1 for a rough look

Writes PNGs into OUT; tools/chess-sheet.py packs them into img/chess/*.webp and prints the numbers js/chess.js needs.
One square is 1 unit; the board's middle is the origin; white's side is -y (nearest the camera)."""
import sys, os, math, json
import bpy, bmesh
import numpy as np
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view

OUT = sys.argv[1]; WHAT = sys.argv[2:] or ["all"]; QUICK = os.environ.get("QUICK")
os.makedirs(OUT, exist_ok=True)
ELEV, PELEV, DIST, BIG = 64.0, 50.0, 21.0, 1.13      # the board is seen from higher up than the pieces (a cheat, so you can tell them apart)
want = lambda k: k in WHAT or "all" in WHAT

# ---------- materials ----------
def nodes(name):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    return m, nt, b
def ramp(nt, stops):
    r = nt.nodes.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
    while len(e) < len(stops): e.new(0.5)
    for el, (p, c) in zip(e, stops): el.position = p; el.color = (*hexl(c), 1)
    return r
def hexl(h):
    h = h.lstrip("#"); f = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return tuple(f(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))
def wood(name, dark, mid, light, scale=(1, 1, 0.12), rough=0.34, coat=0.35, freq=7.0, bump=0.12, seed=0.0, dist=1.4, coords="Object", pores=0.5, porec="#6a5a4c"):
    """long-grained wood: noise pulled out along the grain, fine dark pores, a little bump, a thin coat of varnish"""
    m, nt, b = nodes(name); L = nt.links.new; N = nt.nodes.new
    tc = N("ShaderNodeTexCoord"); mp = N("ShaderNodeMapping"); mp.inputs["Scale"].default_value = scale; mp.inputs["Location"].default_value = (seed, seed * 1.7, seed * 0.3)
    L(tc.outputs[coords], mp.inputs[0])
    n1 = N("ShaderNodeTexNoise"); n1.inputs["Scale"].default_value = freq; n1.inputs["Detail"].default_value = 6; n1.inputs["Roughness"].default_value = 0.6; n1.inputs["Distortion"].default_value = dist
    L(mp.outputs[0], n1.inputs["Vector"])
    r = ramp(nt, [(0.25, dark), (0.5, mid), (0.75, light)]); L(n1.outputs[0], r.inputs[0])
    mp2 = N("ShaderNodeMapping"); mp2.inputs["Scale"].default_value = tuple(s * 9 if s > 0.5 else s * 3 for s in scale); L(tc.outputs[coords], mp2.inputs[0])
    n2 = N("ShaderNodeTexNoise"); n2.inputs["Scale"].default_value = freq; n2.inputs["Detail"].default_value = 3; L(mp2.outputs[0], n2.inputs["Vector"])
    r2 = ramp(nt, [(0.32, porec), (0.5, "#ffffff")]); L(n2.outputs[0], r2.inputs[0])
    mix = N("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"; mix.inputs["Factor"].default_value = pores
    L(r.outputs[0], mix.inputs[6]); L(r2.outputs[0], mix.inputs[7]); L(mix.outputs[2], b.inputs["Base Color"])
    bp = N("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.02; L(n2.outputs[0], bp.inputs["Height"]); L(bp.outputs[0], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = rough; b.inputs["Coat Weight"].default_value = coat; b.inputs["Coat Roughness"].default_value = 0.16
    return m
def metal(name, col, rough=0.24):
    m, nt, b = nodes(name); b.inputs["Base Color"].default_value = (*hexl(col), 1); b.inputs["Metallic"].default_value = 1; b.inputs["Roughness"].default_value = rough
    return m
def plain(name, col, rough=0.8):
    m, nt, b = nodes(name); b.inputs["Base Color"].default_value = (*hexl(col), 1); b.inputs["Roughness"].default_value = rough
    return m
def make_mats():
    M = {}
    M["w"] = wood("ivory wood", "#d8ae6c", "#eccf98", "#f7e3b8", freq=3.2, bump=0.04, seed=3, rough=0.33, pores=0.28, porec="#b98a52")
    M["b"] = wood("ebony", "#160c09", "#2b1711", "#55301f", freq=3.6, bump=0.05, seed=9, rough=0.25, coat=0.55)
    M["brass"] = metal("brass", "#d9a441"); M["brass2"] = metal("old brass", "#b57a2c", 0.32)
    M["felt"] = plain("felt", "#1f4a38"); M["rope"] = plain("rope", "#c9a876", 0.85)
    M["eyew"] = plain("eyew", "#5a3a20", 0.25); M["eyeb"] = metal("eyeb", "#d9a441")
    return M

# ---------- shapes ----------
def link(o): bpy.context.scene.collection.objects.link(o); return o
def mesh_obj(name, v, f, mat, smooth=True, angle=38):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in v], [], [tuple(int(i) for i in q) for q in f]); me.update()
    o = link(bpy.data.objects.new(name, me)); o.data.materials.append(mat)
    if smooth:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(angle))
    return o
class Prof:
    """a turned (lathe) outline, drawn from the foot up: straight lines, beads that bulge and coves that scoop"""
    def __init__(s, r, z=0.0): s.p = [(0, z), (r, z)]
    def to(s, r, z): s.p.append((r, z)); return s
    def bead(s, h, out, r2=None, n=14):
        r, z = s.p[-1]; r2 = r if r2 is None else r2
        for i in range(1, n + 1):
            t = i / n; a = math.pi * t; s.p.append((r + (r2 - r) * t + out * math.sin(a), z + h * (1 - math.cos(a)) / 2))
        return s
    def cove(s, r2, z2, bend=0.6, n=22):          # scooped in: runs mostly inwards first, then up
        r, z = s.p[-1]; cr, cz = r2 + (r - r2) * (1 - bend) * 0.4, z + (z2 - z) * (1 - bend) * 0.5
        for i in range(1, n + 1):
            t = i / n; s.p.append(((1 - t) ** 2 * r + 2 * t * (1 - t) * cr + t * t * r2, (1 - t) ** 2 * z + 2 * t * (1 - t) * cz + t * t * z2))
        return s
    def flare(s, r2, z2, bend=0.7, n=20):         # opens like a trumpet: up first, then out
        r, z = s.p[-1]; cr, cz = r + (r2 - r) * (1 - bend) * 0.5, z + (z2 - z) * bend
        for i in range(1, n + 1):
            t = i / n; s.p.append(((1 - t) ** 2 * r + 2 * t * (1 - t) * cr + t * t * r2, (1 - t) ** 2 * z + 2 * t * (1 - t) * cz + t * t * z2))
        return s
    def dome(s, h, n=18):
        r, z = s.p[-1]
        for i in range(1, n + 1):
            a = math.pi / 2 * i / n; s.p.append((r * math.cos(a), z + h * math.sin(a)))
        return s
    def egg(s, zr, rmax, h, n=30):                # a pointed egg (the bishop's mitre), from radius r up to its tip
        r, z = s.p[-1]
        for i in range(1, n + 1):
            t = i / n; prof = math.sin(math.pi * t ** 0.62) ** 0.75 if 0 < t < 1 else 0
            s.p.append((max(r * (1 - t) ** 1.5, 0) + (rmax - r * (1 - t) ** 1.5 * 0.0) * prof * (1 if t < 1 else 0) * (1 - 0.0) if t < 1 else 0, z + h * t))
        return s
def lathe(name, prof, mat, n=112):
    p = list(prof.p)
    if p[-1][0] > 1e-5: p.append((0, p[-1][1]))
    v, f = [], []
    v.append((0, 0, p[0][1])); ring = []
    for r, z in p[1:-1]:
        ring.append(len(v)); v += [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z) for k in range(n)]
    top = len(v); v.append((0, 0, p[-1][1]))
    for k in range(n): f.append((0, ring[0] + (k + 1) % n, ring[0] + k)); f.append((ring[-1] + k, ring[-1] + (k + 1) % n, top))
    for a, b in zip(ring, ring[1:]):
        for k in range(n): f.append((a + k, a + (k + 1) % n, b + (k + 1) % n, b + k))
    return mesh_obj(name, v, f, mat)
def torus(r, t, z, mat, n=112, m=20):
    v = [((r + t * math.cos(b)) * math.cos(a), (r + t * math.cos(b)) * math.sin(a), z + t * math.sin(b)) for a in np.linspace(0, 2 * np.pi, n, False) for b in np.linspace(0, 2 * np.pi, m, False)]
    f = [(i * m + j, ((i + 1) % n) * m + j, ((i + 1) % n) * m + (j + 1) % m, i * m + (j + 1) % m) for i in range(n) for j in range(m)]
    return mesh_obj("ring", v, f, mat)
def tube(path, rad, mat, closed=False, name="tube", m=10):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = rad; cu.bevel_resolution = 4
    sp = cu.splines.new("POLY"); sp.points.add(len(path) - 1); sp.use_cyclic_u = closed
    for q, p in zip(sp.points, path): q.co = (*p, 1)
    o = link(bpy.data.objects.new(name, cu)); cu.materials.append(mat); return o
def rope_ring(r, t, z, mat, strands=3, twist=26):
    return [tube([((r + t * 0.55 * math.cos(twist * a / strands * 1 + 2 * math.pi * s / strands)) * math.cos(a), (r + t * 0.55 * math.cos(twist * a / strands + 2 * math.pi * s / strands)) * math.sin(a),
                   z + t * 0.55 * math.sin(twist * a / strands + 2 * math.pi * s / strands)) for a in np.linspace(0, 2 * np.pi, 420)], t * 0.55, mat) for s in range(strands)]
def ball(r, loc, mat, sz=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=28, radius=r, location=loc); o = bpy.context.object; o.scale.z = sz
    o.data.materials.append(mat); o.data.shade_smooth(); return o
def box(size, loc, mat, bevel=0.02, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot); o = bpy.context.object; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 4; o.data.shade_smooth()
    o.data.materials.append(mat); return o
def cut(o, tools):
    for t in tools:
        m = o.modifiers.new("cut", "BOOLEAN"); m.operation = "DIFFERENCE"; m.object = t; m.solver = "EXACT"; t.hide_render = True; t.display_type = "WIRE"
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="cut"); bpy.data.objects.remove(t)
    o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(32))
    b = o.modifiers.new("b", "BEVEL"); b.width = 0.008; b.segments = 2; b.limit_method = "ANGLE"; b.angle_limit = math.radians(40)
    return o

def foot(R):
    """every piece stands on the same turned foot"""
    return Prof(R).to(R, 0.045).bead(0.085, 0.022, R * 0.93).to(R * 0.86, 0.14).bead(0.05, 0.016, R * 0.80)
def build(kind, mat, M, eye):
    o = []
    if kind == "p":
        p = foot(0.30).cove(0.115, 0.44, 0.75).to(0.118, 0.47)
        p.bead(0.035, 0.075, 0.118).to(0.10, 0.525)
        for i in range(1, 27):
            a = -0.92 + (math.pi / 2 + 0.92) * i / 26; p.to(0.168 * math.cos(a), 0.655 + 0.168 * math.sin(a))
        o.append(lathe("pawn", p, mat)); o.append(torus(0.255, 0.012, 0.196, M["brass"]))
    elif kind == "r":
        p = foot(0.345).cove(0.20, 0.52, 0.72).to(0.20, 0.56).bead(0.045, 0.045, 0.205).flare(0.285, 0.72, 0.55).to(0.29, 0.93).to(0.215, 0.93).to(0.215, 0.80)
        b = lathe("rook", p, mat)
        cuts = [box((0.10, 0.9, 0.16), (0, 0, 0.93), mat, 0, (0, 0, math.pi / 3 * k + math.radians(12))) for k in range(3)]
        o.append(cut(b, cuts)); o += [torus(0.297, 0.012, 0.196, M["brass"]), torus(0.243, 0.014, 0.585, M["brass"])]
    elif kind == "b":
        p = foot(0.335).cove(0.115, 0.62, 0.78).to(0.115, 0.66).bead(0.04, 0.085, 0.115).to(0.105, 0.72).bead(0.03, 0.045, 0.10)
        z0 = p.p[-1][1]
        prof = [(0.10, 0), (0.135, .05), (0.165, .11), (0.178, .17), (0.174, .23), (0.155, .29), (0.122, .35), (0.082, .40), (0.045, .435), (0.032, .447)]
        xs = np.linspace(0, len(prof) - 1, 44); rr = np.interp(xs, range(len(prof)), [q[0] for q in prof]); zz = np.interp(xs, range(len(prof)), [q[1] for q in prof])
        from scipy.interpolate import CubicSpline
        cs = CubicSpline([q[1] for q in prof], [q[0] for q in prof])
        for z in zz[1:]: p.to(float(cs(z)), z0 + z)
        b = lathe("bishop", p, mat)
        o.append(cut(b, [box((0.6, 0.045, 0.34), (0.115, 0, z0 + 0.32), mat, 0, (0, math.radians(38), 0))]))
        o.append(ball(0.046, (0, 0, z0 + 0.475), M["brass"])); o += [torus(0.287, 0.012, 0.196, M["brass"]), torus(0.150, 0.012, z0 - 0.055, M["brass"])]
    elif kind == "q":
        p = foot(0.365).cove(0.125, 0.80, 0.78).to(0.125, 0.84).bead(0.045, 0.10, 0.125).to(0.115, 0.905).bead(0.03, 0.05, 0.115).flare(0.245, 1.21, 0.62).to(0.225, 1.235).to(0.17, 1.17).to(0.09, 1.215)
        b = lathe("queen", p, mat)
        n = 9; cuts = []
        for k in range(n):
            a = 2 * math.pi * k / n; bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=0.062, location=(0.262 * math.cos(a), 0.262 * math.sin(a), 1.262)); cuts.append(bpy.context.object)
        o.append(cut(b, cuts))
        o += [ball(0.105, (0, 0, 1.225), mat, 0.8), ball(0.052, (0, 0, 1.345), M["brass"]), torus(0.315, 0.012, 0.196, M["brass"]), torus(0.172, 0.014, 0.862, M["brass"])]
        o += [ball(0.017, (0.236 * math.cos(2 * math.pi * (k + .5) / n), 0.236 * math.sin(2 * math.pi * (k + .5) / n), 1.238), M["brass"]) for k in range(n)]
    elif kind == "k":
        p = foot(0.375).cove(0.135, 0.86, 0.78).to(0.135, 0.90).bead(0.045, 0.105, 0.135).to(0.125, 0.965).bead(0.03, 0.05, 0.125).flare(0.225, 1.25, 0.55).to(0.232, 1.275).to(0.215, 1.295).dome(0.085)
        b = lathe("king", p, mat); o.append(b)
        z = 1.375
        o += [ball(0.05, (0, 0, z + 0.005), M["brass"], 0.7)]
        # the cross: four arms that widen outwards
        def arm(ax, az, L, w0, w1, t=0.036):
            v = [(-w0, 0), (w0, 0), (w1, L), (-w1, L)]; pts = []
            for y in (-t, t):
                for (a, l) in v: pts.append((a * az + l * ax, y, z + 0.115 + (l * az - a * ax)))
            c = mesh_obj("arm", pts, [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], M["brass"], False)
            m = c.modifiers.new("b", "BEVEL"); m.width = 0.008; m.segments = 3; c.data.shade_smooth(); return c
        o += [arm(0, 1, 0.10, 0.018, 0.045), arm(0, -1, 0.115, 0.018, 0.045), arm(1, 0, 0.095, 0.018, 0.045), arm(-1, 0, 0.095, 0.018, 0.045), box((0.05, 0.076, 0.05), (0, 0, z + 0.115), M["brass"], 0.006)]
        o += [torus(0.325, 0.012, 0.196, M["brass"]), torus(0.185, 0.014, 0.922, M["brass"]), torus(0.228, 0.013, 1.262, M["brass"])]
    elif kind == "n":
        p = foot(0.35).to(0.27, 0.20).bead(0.05, 0.012, 0.25).to(0.0, 0.252)
        o.append(lathe("nfoot", p, mat)); o.append(torus(0.302, 0.012, 0.196, M["brass"]))
        v, f = horse(); h = mesh_obj("horse", v, f, mat, True, 180); o.append(h)
        for s in (-1, 1): o.append(ball(0.021, (-0.075, s * 0.092, 0.905), M[eye]))
    e = bpy.data.objects.new("P_" + kind, None); link(e)
    for q in o: q.parent = e
    e.scale = (BIG, BIG, BIG)
    return e

_horse = None
def horse():
    """the knight's head: a carved relief. The side view is an outline; how thick it is depends on how far in from the edge and
    which part it is (muzzle thin, cheek and neck full); then the eye, nostril, mouth, jaw line, ears and mane are carved into it"""
    global _horse
    if _horse is not None: return _horse
    from scipy.interpolate import splprep, splev
    from scipy.ndimage import distance_transform_edt, gaussian_filter
    from skimage import measure, draw
    # looking at its left side: it faces -x
    P = [(-.215, .20), (-.205, .30), (-.150, .40), (-.105, .50), (-.095, .585), (-.135, .635), (-.190, .660), (-.245, .655), (-.295, .640), (-.335, .655), (-.352, .705), (-.338, .765),
         (-.290, .830), (-.225, .895), (-.165, .965), (-.120, 1.03), (-.085, 1.085), (-.060, 1.165), (-.025, 1.130), (.010, 1.085), (.075, 1.055), (.150, .985), (.205, .885), (.235, .760), (.245, .620), (.245, .480), (.245, .340), (.235, .20)]
    pts = np.array(P + P[:1]); tck, _ = splprep(pts.T, s=0.00025, per=True); xs, zs = splev(np.linspace(0, 1, 700), tck)
    h = 0.0062; x0, x1, z0, z1 = -.42, .34, .14, 1.24; nx, nz = int((x1 - x0) / h), int((z1 - z0) / h)
    X, Z = np.meshgrid(x0 + h * np.arange(nx), z0 + h * np.arange(nz), indexing="ij")
    mask = draw.polygon2mask((nx, nz), np.c_[(np.array(xs) - x0) / h, (np.array(zs) - z0) / h])
    d = (distance_transform_edt(mask) - distance_transform_edt(~mask)) * h; d = gaussian_filter(d, 1.2)
    g = lambda cx, cz, sx, sz, rot=0: np.exp(-((((X - cx) * math.cos(rot) + (Z - cz) * math.sin(rot)) / sx) ** 2 + ((-(X - cx) * math.sin(rot) + (Z - cz) * math.cos(rot)) / sz) ** 2))
    # half the thickness it may reach
    T = 0.095 + 0.105 * np.clip((0.62 - Z) / 0.42, 0, 1) ** 1.0 + 0.045 * g(.05, .76, .16, .16) - 0.028 * g(-.30, .72, .10, .10) + 0.012 * g(-.31, .69, .05, .05) - 0.03 * np.clip((Z - 1.0) / .15, 0, 1)
    D = 0.085 + 0.05 * np.clip((0.6 - Z) / 0.4, 0, 1)
    t = np.clip(d / D, 0, 1); W = T * np.sqrt(np.clip(1 - (1 - t) ** 2, 0, 1))
    line = lambda a, b, w: np.exp(-(seg(a, b) / w) ** 2)
    def seg(a, b):
        ax, az = a; bx, bz = b; L2 = (bx - ax) ** 2 + (bz - az) ** 2; q = np.clip(((X - ax) * (bx - ax) + (Z - az) * (bz - az)) / L2, 0, 1); return np.hypot(X - ax - q * (bx - ax), Z - az - q * (bz - az))
    # carving: the cheek's edge (an arc), the mouth, the nostril, the hollow above the eye, the crest of the nose
    cheek = np.abs(np.hypot(X - .015, Z - .765) - .135); inarc = (X > -.10) & (Z < .86)
    W -= 0.020 * np.exp(-(cheek / .013) ** 2) * gaussian_filter(inarc.astype(float), 3)
    W += 0.014 * g(.015, .765, .11, .11)
    W -= 0.030 * line((-.345, .690), (-.215, .705), .0085); W -= 0.024 * g(-.312, .757, .017, .012, .6); W += 0.010 * (g(-.312, .757, .034, .027, .6) - g(-.312, .757, .02, .015, .6))
    W -= 0.016 * g(-.075, .905, .050, .036, .5); W += 0.016 * line((-.125, .945), (-.035, .955), .013); W += 0.008 * line((-.125, .885), (-.050, .868), .010)
    W -= 0.012 * line((-.15, .87), (-.27, .77), .017)
    # the mane: locks sweeping back and down the neck from the crest
    crest = np.clip(1 - (np.array(d) / 0.135), 0, 1) * (X > -.035 + .22 * np.clip(.78 - Z, 0, 1)) * (Z < 1.09) * (Z > .27)
    crest = gaussian_filter(crest.astype(float), 2.0)
    on = np.clip(crest * 2.6, 0, 1)
    ph = (Z * 1.0 + 1.25 * d + .25 * X) / 0.082; lock = np.abs(np.sin(np.pi * ph)) ** 0.6
    W += on * (0.030 * np.clip(d / .03, 0, 1) + 0.022 * (lock - .75) * np.clip(d / .02, 0, 1))
    fine = np.sin(2 * np.pi * ph * 3); W += on * 0.0022 * fine * np.clip(d / .02, 0, 1)
    W = np.where(d > 0, np.maximum(W, 0.004), 0); W = gaussian_filter(W, 0.9)
    ny = int(0.60 / h) | 1; Y = (np.arange(ny) - ny // 2) * h
    F = np.minimum(W[:, None, :] - np.abs(Y)[None, :, None], np.clip(d, -.05, 1)[:, None, :] + 0.02)
    # ears: the top splits into two
    XX, YY, ZZ = X[:, None, :], Y[None, :, None], Z[:, None, :]
    for s in (-1, 1):
        q = np.clip((ZZ - 1.02) / .17, 0, 1); cx, cy = -.045 - .012 * q, s * (.045 + .018 * q); r = .040 * (1 - q) ** .8 + .004
        ear = r - np.sqrt(((XX - cx) / 1.25) ** 2 + (YY - cy) ** 2); ear = np.where((ZZ > .98) & (ZZ < 1.19), ear, -.05)
        inner = .016 * (1 - q) - np.sqrt((XX - cx + .034) ** 2 + (YY - cy) ** 2); ear = np.where(ZZ > 1.05, np.minimum(ear, -inner), ear)
        F = np.maximum(F, ear)
    F = np.minimum(F, np.maximum(.030 - np.abs(np.abs(YY) - .055), 1.055 - ZZ + .0 * XX))
    F[:, :, :int((.245 - z0) / h)] = -.05
    F = gaussian_filter(F.astype(np.float32), 0.8)
    v, f, _, _ = measure.marching_cubes(F, 0.0); v = v * h + np.array([x0, Y[0], z0])
    _horse = (v + np.array([0.0, 0, 0]), f[:, ::-1]); return _horse

# ---------- the scene ----------
def scene(w, h, samples, catcher=False, world=0.55):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = samples // (6 if QUICK else 1); sc.cycles.use_denoising = True
    sc.render.resolution_x, sc.render.resolution_y = int(w), int(h); sc.render.resolution_percentage = 50 if QUICK else 100
    sc.render.film_transparent = True; sc.render.image_settings.file_format = "PNG"; sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Khronos PBR Neutral"; sc.view_settings.exposure = 0.12
    sc.cycles.max_bounces = 6
    W = bpy.data.worlds.new("w"); sc.world = W; W.use_nodes = True; nt = W.node_tree; bg = nt.nodes["Background"]
    # a simple sky: warm bright above and behind, green jungle low down, so the varnish has something to shine with
    tc = nt.nodes.new("ShaderNodeTexCoord"); sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(tc.outputs["Generated"], sp.inputs[0])
    r = ramp(nt, [(0.30, "#6d5a3c"), (0.50, "#7f9a63"), (0.62, "#dfe8d8"), (1.0, "#fdf3dc")]); mr = nt.nodes.new("ShaderNodeMapRange"); mr.inputs[1].default_value = -1; mr.inputs[2].default_value = 1
    nt.links.new(sp.outputs[2], mr.inputs[0]); nt.links.new(mr.outputs[0], r.inputs[0]); nt.links.new(r.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = world
    def light(kind, loc, energy, col, size):
        l = bpy.data.lights.new(kind, kind); l.energy = energy; l.color = hexl(col)
        if kind == "AREA": l.size = size
        else: l.angle = size
        o = link(bpy.data.objects.new("L", l)); o.location = loc; o.rotation_euler = (Vector((0, 0, 0.4)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler(); return o
    light("SUN", (-6, 5.5, 10), 3.1, "#ffe7c0", math.radians(7))
    light("AREA", (-7, -9, 9), 520, "#fff3e0", 5)
    light("AREA", (9, 6, 6), 260, "#d8f0e0", 6)
    return sc
def camera(sc, elev, dist, target, focal, shift=(0, 0), ortho=None):
    c = bpy.data.cameras.new("c"); o = link(bpy.data.objects.new("c", c)); sc.camera = o; e = math.radians(elev)
    o.location = Vector(target) + Vector((0, -math.cos(e) * dist, math.sin(e) * dist)); o.rotation_euler = (Vector(target) - o.location).to_track_quat("-Z", "Y").to_euler()
    c.lens = focal; c.sensor_width = 36; c.sensor_fit = "HORIZONTAL"; c.shift_x, c.shift_y = shift
    if ortho: c.type = "ORTHO"; c.ortho_scale = ortho
    bpy.context.view_layer.update(); return o
def render(sc, name): sc.render.filepath = os.path.join(OUT, name + ".png"); bpy.ops.render.render(write_still=True)
def catcher(M):
    bpy.ops.mesh.primitive_plane_add(size=30, location=(0, 0, 0)); o = bpy.context.object; o.is_shadow_catcher = True; return o


# ---------- the board: teak frame, rope laid in a groove, brass corners, pale and dark squares let in ----------
FR = 4.50
def slab(w, d, h, z, mat, r=0.1, bevel=0.05, name="slab", holes=()):
    """a plank with rounded corners, its top at z; holes: (kind, x, y, w, d, depth, material of the bottom)"""
    v = []; n = 10
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        v += [(cx + r * math.cos(math.radians(a0 + 90 * k / n)), cy + r * math.sin(math.radians(a0 + 90 * k / n))) for k in range(n + 1)]
    N = len(v); vs = [(x, y, z) for x, y in v] + [(x, y, z - h) for x, y in v]
    f = [tuple(range(N)), tuple(range(2 * N - 1, N - 1, -1))] + [(i, N + i, N + (i + 1) % N, (i + 1) % N) for i in range(N)]
    o = mesh_obj(name, vs, f, mat, False)
    if bevel:
        b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 5; b.limit_method = "ANGLE"; b.angle_limit = math.radians(50)
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="b")
    o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(35)); return o
def carve(o, tools):
    for t in tools:
        m = o.modifiers.new("cut", "BOOLEAN"); m.operation = "DIFFERENCE"; m.object = t; m.solver = "EXACT"
        bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier="cut"); bpy.data.objects.remove(t)
    b = o.modifiers.new("b", "BEVEL"); b.width = 0.014; b.segments = 3; b.limit_method = "ANGLE"; b.angle_limit = math.radians(50)
    o.data.shade_smooth(); o.data.set_sharp_from_angle(angle=math.radians(35)); return o
def rope(path, t, mat, closed=True, twist=5.0):
    P = np.array(path, float); seg = np.linalg.norm(np.diff(np.r_[P, P[:1]] if closed else P, axis=0), axis=1); L = seg.sum(); n = int(L / 0.022)
    s = np.r_[0, np.cumsum(seg)]; Q = np.r_[P, P[:1]] if closed else P; at = np.linspace(0, L, n, not closed); C = np.c_[[np.interp(at, s, Q[:, k]) for k in range(3)]].T
    T = np.gradient(C, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]; up = np.array([0, 0, 1.0]); S = np.cross(T, up); S /= np.linalg.norm(S, axis=1)[:, None]; U = np.cross(S, T)
    turns = round(L * twist) / L
    for k in range(3):
        a = 2 * np.pi * (turns * at / 3 * 1.0 * (3 if False else 1) + k / 3); a = 2 * np.pi * (round(L * twist / 3) * at / L + k / 3)
        tube((C + t * 0.55 * (np.cos(a)[:, None] * S + np.sin(a)[:, None] * U)).tolist(), t * 0.56, mat, closed, m=8)
def rrect(w, d, r, z, n=8):
    v = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        v += [(cx + r * math.cos(math.radians(a0 + 90 * k / n)), cy + r * math.sin(math.radians(a0 + 90 * k / n)), z) for k in range(n + 1)]
    return v
def wood_mats(M):
    M["teak"] = wood("teak", "#4d2a14", "#7a4824", "#a4683a", scale=(0.16, 1, 1), freq=3.0, bump=0.22, rough=0.42, coat=0.25, seed=4, pores=0.6)
    M["teaky"] = wood("teaky", "#4d2a14", "#7a4824", "#a4683a", scale=(1, 0.16, 1), freq=3.0, bump=0.22, rough=0.42, coat=0.25, seed=7, pores=0.6)
    M["deep"] = wood("deep", "#25130a", "#3a2011", "#50301a", scale=(0.16, 1, 1), freq=3.4, bump=0.15, rough=0.5, coat=0.15, seed=2, pores=0.5)
    M["jute"] = plain("jute", "#c39a5f", 0.9)
    for i in range(6):
        M[f"l{i}"] = wood(f"l{i}", "#c99a5c", "#deb679", "#ecca92", scale=(1, 0.10, 1), freq=2.6, bump=0.10, rough=0.36, coat=0.4, seed=11 + 5.3 * i, pores=0.35, porec="#a0713c")
        M[f"d{i}"] = wood(f"d{i}", DARKSQ[0], DARKSQ[1], DARKSQ[2], scale=(1, 0.10, 1), freq=2.6, bump=0.10, rough=0.34, coat=0.45, seed=41 + 4.1 * i, pores=0.5)
DARKSQ = ("#5f3119", "#814726", "#9d5e36")
def board(M):
    import random
    rnd = random.Random(7); H = 0.42
    # the frame: four planks, mitred by overlap, a groove for the rope, a brass line round the squares
    for (x, y, w, d, m) in ((0, (FR + 4) / 2, 2 * FR, FR - 4, "teak"), (0, -(FR + 4) / 2, 2 * FR, FR - 4, "teak"), (-(FR + 4) / 2, 0, FR - 4, 8.0, "teaky"), ((FR + 4) / 2, 0, FR - 4, 8.0, "teaky")):
        o = slab(w, d, H, 0.0, M[m], 0.05 if m == "teak" else 0.012, 0.035); o.location.x = x; o.location.y = y
    slab(2 * FR - 0.05, 2 * FR - 0.05, 0.2, -0.24, M["deep"], 0.1, 0.02)
    rope(rrect(2 * FR - 0.17, 2 * FR - 0.17, 0.09, 0.012), 0.052, M["jute"], True, 10.5)
    for a in (-1, 1):
        box((8.10, 0.045, 0.05), (0, a * 4.03, -0.012), M["brass"], 0.008); box((0.045, 8.10, 0.05), (a * 4.03, 0, -0.012), M["brass"], 0.008)
        for b in (-1, 1):
            c = slab(0.42, 0.42, 0.05, 0.030, M["brass2"], 0.09, 0.012); c.location.x = a * (FR - 0.23); c.location.y = b * (FR - 0.23)
            ball(0.05, (a * (FR - 0.23), b * (FR - 0.23), 0.03), M["brass"], 0.6)
    for f in range(8):
        for r in range(8):
            m = ("d" if (f + r) % 2 == 0 else "l") + str(rnd.randrange(6))
            o = box((0.985, 0.985, 0.2), (f - 3.5, r - 3.5, -0.1), M[m], 0.018); o.rotation_euler.z = 0 if rnd.random() < .5 else math.pi
def bar(M, w=7.44, d=1.02):
    """a player's plank: a ring for the face, a trough for the name and the pieces taken, a brass-edged window for the clock"""
    o = slab(w, d, 0.24, 0.0, M["teak"], 0.13, 0.045)
    bpy.ops.mesh.primitive_cylinder_add(radius=0.40, depth=0.2, vertices=96, location=(-3.12, 0, 0)); c = bpy.context.object
    a = slab(4.46, 0.80, 0.2, 0.1, M["deep"], 0.10, 0); a.location.x = -0.33
    b = slab(1.62, 0.74, 0.2, 0.1, M["deep"], 0.12, 0); b.location.x = 2.79
    carve(o, [c, a, b])
    q = slab(w - 0.3, d - 0.14, 0.05, -0.095, M["deep"], 0.05, 0)
    torus(0.41, 0.034, 0.012, M["brass"], 128); rr = bpy.context.scene.collection.objects[-1]; rr.location.x = -3.12
    tube([(x + 2.79, y, 0.004) for x, y, z in rrect(1.62, 0.74, 0.12, 0)], 0.021, M["brass"], True)
def dock(M, w=7.44, d=1.16, n=5):
    slab(w, d, 0.24, 0.0, M["deep"], 0.15, 0.045); tw = (w - 0.24) / n
    rope(rrect(w - 0.09, d - 0.09, 0.13, 0.0), 0.036, M["jute"], True, 14.0)
    for i in range(n):
        o = slab(tw - 0.10, d - 0.27, 0.16, 0.12, M["teak"], 0.13, 0.06); o.location.x = -w / 2 + 0.12 + tw * (i + .5)
def sign(M, font):
    """the hanging name board, and the ropes it hangs by"""
    o = slab(2.72, 0.80, 0.16, 0.0, M["teak"], 0.10, 0.045)
    for s in (-1, 1): rope([(s * 1.16, 0.30, 0.05), (s * 1.16, 0.62, 0.05), (s * 1.12, 1.6, -0.1)], 0.042, M["jute"], False, 9.0); ball(0.062, (s * 1.16, 0.27, 0.02), M["brass"], 0.7)
    rope(rrect(2.60, 0.68, 0.08, 0.0), 0.022, M["jute"], True, 18.0)
    cu = bpy.data.curves.new("t", "FONT"); cu.body = "Chess"; cu.font = bpy.data.fonts.load(font); cu.size = 0.60; cu.extrude = 0.035; cu.bevel_depth = 0.008; cu.align_x = "LEFT"; cu.align_y = "CENTER"
    t = link(bpy.data.objects.new("t", cu)); cu.materials.append(M["w"]); t.location = (-0.52, 0.02, 0.03)
    v, f = horse(); h = mesh_obj("h", v, f, M["w"], True, 180); h.rotation_euler = (math.radians(-90), 0, 0); h.scale = (0.56, 0.42, 0.56); h.location = (-0.84, -0.40, 0.02)
def badge(M):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.46, depth=0.2, vertices=128, location=(0, 0, -0.06)); o = bpy.context.object; o.data.materials.append(M["deep"])
    rope([(0.455 * math.cos(a), 0.455 * math.sin(a), 0.03) for a in np.linspace(0, 2 * np.pi, 160, False)], 0.062, M["jute"], True, 11.0); torus(0.365, 0.016, 0.05, M["brass"])
    v, f = horse(); h = mesh_obj("h", v, f, M["w"], True, 180); h.rotation_euler = (math.radians(-90), 0, 0); h.scale = (0.56, 0.5, 0.56); h.location = (0.035, -0.385, 0.05)

KINDS = "pnbrqk"
if __name__ == "__main__":
    info = {}; only = [w for w in WHAT if len(w) == 1 and w in KINDS] or KINDS
    if want("pieces"):
        # each on the middle of the board: a frame 1.8 squares wide, 2.4 tall; the middle of its square is at (.5, .75)
        for col in "wb":
            for k in only:
                sc = scene(360, 480, 220); M = make_mats(); e = build(k, M[col], M, "eye" + col); e.rotation_euler.z = math.radians({"n": 24, "b": -35}.get(k, 0))
                camera(sc, PELEV, DIST, (0, 0, 0), 36 * DIST / 1.8, (0, 0.25 * 480 / 360)); render(sc, f"{col}{k}")
                if col == "w":                                   # its shadow alone, on nothing, lying as the board lies
                    # (a wider frame, 2.4 by 1.8 squares, the middle of its square at (.36, .62), as the sun throws it to the right)
                    bpy.data.objects.remove(sc.camera); catcher(M); sc.render.resolution_x, sc.render.resolution_y = 480, 360
                    camera(sc, ELEV, DIST, (0, 0, 0), 36 * DIST / 2.4, (0.14, 0.12 * 360 / 480))
                    for q in e.children: q.visible_camera = False
                    sc.cycles.samples = 160; render(sc, f"s{k}")
    if want("flat"):
        # the same pieces nearly side on, for the flat board and the ones that are taken
        for col in "wb":
            for k in only:
                sc = scene(300, 300, 200, world=0.7); M = make_mats(); e = build(k, M[col], M, "eye" + col); e.rotation_euler.z = math.radians({"n": 14, "b": -35}.get(k, 0))
                camera(sc, 12, DIST, (0, 0, 0.84), 36 * DIST / 2.06); render(sc, f"f{col}{k}")
    if want("board"):
        W, Hh, D = 1512, 1400, 25.0                               # the picture is 2x the phone's 756 across
        sc = scene(W, Hh, 200); M = make_mats(); wood_mats(M); board(M)
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.44)); bpy.context.object.is_shadow_catcher = True
        cam = camera(sc, ELEV, D, (0, 0, 0), 36 * D / 9.6)
        see = lambda x, y, z: world_to_camera_view(sc, cam, Vector((x, y, z)))
        for _ in range(4):                                        # the near edge fills the width, its front face ends just above the bottom
            cam.data.lens *= 0.490 / (see(FR, -FR, 0).x - 0.5); bpy.context.view_layer.update()
        cam.data.shift_y += (see(0, -FR, -0.42).y - 0.022) * Hh / W; bpy.context.view_layer.update()
        json.dump({"top": (1 - see(0, FR, 0).y) * Hh / 2, "bottom": (1 - see(0, -FR, -0.42).y) * Hh / 2}, open(os.path.join(OUT, "edge.json"), "w"))
        q = []
        for (x, y) in ((-4, 4), (4, 4), (4, -4), (-4, -4)):
            v = world_to_camera_view(sc, cam, Vector((x, y, 0))); q.append([round(v.x * 756, 2), round((1 - v.y) * Hh / 2, 2)])
        json.dump({"corners": q, "size": [756, Hh / 2]}, open(os.path.join(OUT, "board.json"), "w")); print("CORNERS", q)
        render(sc, "board")
    if want("top"):
        sc = scene(1512, 1512, 160); M = make_mats(); wood_mats(M); board(M)
        camera(sc, 89.99, 30, (0, 0, 0), 50, ortho=2 * FR + 0.06); render(sc, "top")
    for (k, fn, w, h, o) in (("bar", bar, 1488, 216, 7.56), ("dock", dock, 1488, 244, 7.56), ("badge", badge, 220, 220, 1.12)):
        if want(k):
            sc = scene(w, h, 200); M = make_mats(); wood_mats(M); fn(M); camera(sc, 86, 30, (0, 0, 0), 50, ortho=o); render(sc, k)
    if want("sign"):
        sc = scene(580, 400, 200); M = make_mats(); wood_mats(M); sign(M, os.environ["CINZEL"]); camera(sc, 88, 30, (0, 0.42, 0), 50, ortho=2.9); render(sc, "sign")
