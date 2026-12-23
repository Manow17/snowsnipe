"""Shared modelling kit for Snowsnipe.

Everything is modelled in the game's own space: metres, Y up, front facing -Z. A model is a Geo
(plain arrays plus colours), and only turns into a Blender object at the very end.
"""
import math
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from glb import OUT, pack, write_png

HERE = Path(__file__).resolve().parent
TAU = math.tau
TO_BLENDER = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)     # (x, y, z) -> (x, -z, y)


def lin(color):
    """'#rrggbb' to linear RGB, the space glTF and three.js want."""
    if not isinstance(color, str):
        return np.asarray(color, float)
    c = np.array([int(color[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mix(a, b, t):
    return lin(a) * (1 - t) + lin(b) * t


def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def rotation(rx=0, ry=0, rz=0):
    """Same order as three.js Euler XYZ."""
    cx, sx, cy, sy, cz, sz = (f(a) for a in (rx, ry, rz) for f in (math.cos, math.sin))
    x = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return x @ y @ z


def noise(p, size, seed=0):
    """Smooth value noise in -1..1 for an array of points."""
    q = np.asarray(p, float) / size + 57.3 + seed * 13.7
    i = np.floor(q).astype(np.int64)
    t = q - i
    t = t * t * (3 - 2 * t)
    total = 0
    for k in range(8):
        o = np.array([k & 1, k >> 1 & 1, k >> 2 & 1])
        n = (i + o) @ np.array([374761393, 668265263, 2147483647]) + seed * 974711
        n = (n ^ (n >> 13)) * 1274126177 & 0x7fffffff
        total = total + ((n ^ (n >> 16)) & 0xffff) / 65535 * np.prod(np.where(o, t, 1 - t), axis=-1)
    return total * 2 - 1


class Geo:
    """Vertices, polygons, a colour per face, a shade per vertex, and optional UVs, normals, weights."""

    def __init__(self, v, f, color='#ffffff', angle=40):
        self.v = np.asarray(v, float).reshape(-1, 3)
        self.f = [tuple(int(i) for i in p) for p in f]
        self.c = np.tile(lin(color), (len(self.f), 1))
        self.angle = np.full(len(self.f), float(angle))       # edges sharper than this stay hard
        self.shade = np.ones((len(self.v), 3))
        self.uv = np.zeros((len(self.v), 2))
        self.uv1 = np.zeros((len(self.v), 2))
        self.n = np.full((len(self.v), 3), np.nan)            # only foliage sets its own normals
        self.w = {}

    def copy(self):
        g = Geo.__new__(Geo)
        for k, x in self.__dict__.items():
            setattr(g, k, {n: a.copy() for n, a in x.items()} if k == 'w' else x.copy())
        return g

    # ---- placing
    def apply(self, m):
        m = np.asarray(m, float)
        self.v = self.v @ m.T
        self.n = self.n @ np.linalg.inv(m)
        if np.linalg.det(m) < 0:
            self.f = [p[::-1] for p in self.f]
        return self

    def rot(self, rx=0, ry=0, rz=0):
        return self.apply(rotation(rx, ry, rz))

    def scale(self, x, y=None, z=None):
        return self.apply(np.diag([x, x if y is None else y, x if z is None else z]))

    def move(self, x=0, y=0, z=0):
        self.v = self.v + (np.array([x, y, z]) if np.isscalar(x) else np.asarray(x))
        return self

    def aim(self, a, b, up=(0, 1, 0)):
        """Turns a model built along +Y so it runs from a to b."""
        y = unit(np.subtract(b, a))
        x = np.cross(y, up)
        x = unit(x if np.linalg.norm(x) > 1e-3 else np.cross(y, (0, 0, 1)))
        return self.apply(np.stack([x, y, np.cross(x, y)], 1)).move(np.asarray(a, float))

    def warp(self, fn):
        self.v = np.asarray(fn(self.v.copy()), float)
        return self

    def bump(self, amount, size, seed=0):
        """Pushes the surface in and out a little, so nothing is machine perfect."""
        return self.warp(lambda v: v + self.normals() * (noise(v, size, seed) * amount)[:, None])

    def jitter(self, amount, seed=0):
        return self.warp(lambda v: v + np.random.default_rng(seed).uniform(-amount, amount, v.shape))

    # ---- looks
    def paint(self, color):
        """A colour, or fn(face centres, face normals) -> colours."""
        self.c = np.array(color(self.centres(), self.face_normals())) if callable(color) else np.tile(lin(color), (len(self.f), 1))
        return self

    def tone(self, fn):
        """Multiplies the shade by fn(vertices): a number or a colour for each."""
        s = np.asarray(fn(self.v) if callable(fn) else fn, float)
        self.shade = self.shade * (s[:, None] if s.ndim == 1 else s)
        return self

    def vary(self, amount, seed=0):
        """A slightly different value for every loose piece."""
        rng = np.random.default_rng(seed)
        for ids in self.shells():
            self.shade[ids] *= 1 + rng.uniform(-amount, amount)
        return self

    def weigh(self, w):
        w = w(self.v) if callable(w) else {k: np.full(len(self.v), float(x)) for k, x in w.items()}
        self.w = {k: np.broadcast_to(x, len(self.v)).astype(float).copy() for k, x in w.items()}
        return self

    def tint(self, color, amount, base):
        """Pulls the paint from base towards color; amount is a number or fn(vertices)."""
        k = np.asarray(amount(self.v) if callable(amount) else np.full(len(self.v), amount), float)[:, None]
        return self.tone(1 - k + k * lin(color) / np.maximum(lin(base), 0.004))

    def hard(self, angle):
        self.angle[:] = angle
        return self

    def mask(self, x, y=0):
        self.uv[:] = (x, y)
        return self

    # ---- measuring
    def centres(self):
        return np.array([self.v[list(p)].mean(0) for p in self.f])

    def face_vectors(self):
        """Newell normals; their length is twice the area."""
        out = np.empty((len(self.f), 3))
        for i, p in enumerate(self.f):
            q = self.v[list(p)] - self.v[p[0]]
            out[i] = np.cross(q[1:-1], q[2:]).sum(0)
        return out

    def face_normals(self):
        return unit(self.face_vectors())

    def normals(self):
        n, fv = np.zeros_like(self.v), self.face_vectors()
        for p, x in zip(self.f, fv):
            n[list(p)] += x
        return unit(n)

    def shells(self):
        """Vertex ids of every connected piece."""
        parent = np.arange(len(self.v))

        def root(i):
            while parent[i] != i:
                parent[i] = parent[parent[i]]
                i = parent[i]
            return i
        for p in self.f:
            a = root(p[0])
            for i in p[1:]:
                parent[root(i)] = a
        ids = np.array([root(i) for i in range(len(self.v))])
        return [np.flatnonzero(ids == r) for r in np.unique(ids)]

    def outward(self):
        """Turns every closed piece the right way out."""
        owner = np.empty(len(self.v), int)
        shells = self.shells()
        for k, ids in enumerate(shells):
            owner[ids] = k
        volume, edges = np.zeros(len(shells)), [{} for _ in shells]
        for p in self.f:
            k, q = owner[p[0]], self.v[list(p)]
            volume[k] += np.einsum('ij,ij->', np.cross(q[1:-1], q[2:]), np.broadcast_to(q[0], (len(p) - 2, 3)))
            for a, b in zip(p, p[1:] + p[:1]):
                edges[k][min(a, b), max(a, b)] = edges[k].get((min(a, b), max(a, b)), 0) + 1
        flip = [volume[k] < 0 and all(n == 2 for n in e.values()) for k, e in enumerate(edges)]
        self.f = [p[::-1] if flip[owner[p[0]]] else p for p in self.f]
        return self

    @property
    def tris(self):
        return sum(len(p) - 2 for p in self.f)


def join(*parts):
    parts = [p for g in parts for p in (g if isinstance(g, (list, tuple)) else [g])]
    out, at = parts[0].copy(), 0
    out.f = []
    for g in parts:
        out.f += [tuple(i + at for i in p) for p in g.f]
        at += len(g.v)
    for k in ('v', 'c', 'angle', 'shade', 'uv', 'uv1', 'n'):
        setattr(out, k, np.concatenate([getattr(g, k) for g in parts]))
    names = {n for g in parts for n in g.w}
    out.w = {n: np.concatenate([g.w.get(n, np.zeros(len(g.v))) for g in parts]) for n in sorted(names)}
    return out


# ------------------------------------------------------------------ shapes

def loft(rings, color='#ffffff', cap=True, closed=False, angle=40):
    """Skins equal-length rings of points. cap closes both ends with a fan."""
    rings = np.asarray(rings, float)
    k, n = rings.shape[:2]
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) % k * n + (j + 1) % n, (i + 1) % k * n + j)
         for i in range(k if closed else k - 1) for j in range(n)]
    v = rings.reshape(-1, 3)
    if cap and not closed:
        v = np.concatenate([v, rings[0].mean(0)[None], rings[-1].mean(0)[None]])
        a, b = k * n, k * n + 1
        f += [(a, (j + 1) % n, j) for j in range(n)] + [(b, (k - 1) * n + j, (k - 1) * n + (j + 1) % n) for j in range(n)]
    return Geo(v, f, color, angle).outward()


def ring(at, rx, rz, sides=16, box=0.0, u=(1, 0, 0), v=(0, 0, 1), shape=None, turn=0.5):
    """One cross-section. box 0 is an ellipse, 1 a rectangle. shape(angle) scales the radius."""
    a = (np.arange(sides) + turn) / sides * TAU
    x, z = np.cos(a), np.sin(a)
    if box:
        k = 1 + box * (1 / np.maximum(abs(x), abs(z)) - 1)
        x, z = x * k, z * k
    if shape:
        k = shape(a)
        x, z = x * k, z * k
    return np.asarray(at, float) + np.outer(x * rx, u) + np.outer(z * rz, v)


def tube(path, r, sides=8, color='#ffffff', angle=50, up=(0, 1, 0), box=0.0, closed=False, turn=0.5):
    """A pipe along a path. r is a radius, (rx, ry) or one of those per point."""
    path = np.asarray(path, float)
    r = [(x, x) if np.isscalar(x) else x for x in (r if isinstance(r, list) else [r] * len(path))]
    tangent = unit(np.roll(path, -1, 0) - np.roll(path, 1, 0)) if closed else unit(np.gradient(path, axis=0))
    side = np.cross(tangent[0], up)
    side = unit(side if np.linalg.norm(side) > 1e-3 else np.cross(tangent[0], (1, 0, 0)))
    rings = []
    for p, t, (rx, ry) in zip(path, tangent, r):
        side = unit(side - t * (side @ t))
        rings.append(ring(p, rx, ry, sides, box, side, np.cross(side, t), turn=turn))
    return loft(rings, color, cap=not closed, closed=closed, angle=angle)


def curve(points, n=12, closed=False):
    """Catmull-Rom through the points."""
    p = np.asarray(points, float)
    m = len(p)
    out = []
    for t in np.linspace(0, m if closed else m - 1, n, endpoint=not closed):
        i = min(int(t), m - 1 if closed else m - 2)
        u = t - i
        a, b, c, d = (p[(i + k) % m] if closed else p[min(max(i + k, 0), m - 1)] for k in (-1, 0, 1, 2))
        out.append(0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3))
    return np.array(out)


def lathe(profile, sides=16, color='#ffffff', angle=40, closed=False):
    """Spins (radius, height) pairs around Y. closed joins the last ring to the first: a hollow shell."""
    return loft([ring((0, y, 0), r, r, sides) for r, y in profile], color, cap=not closed, closed=closed, angle=angle)


def box(size, at=(0, 0, 0), rot=(0, 0, 0), color='#ffffff', bevel=0.12, seg=1, taper=1.0, div=None, angle=None):
    """Bevelled box. bevel is a share of the thinnest side. div adds (x, y, z) cuts so it can be bent.
    The rims are shaded round and the broad sides flat, which also lets every corner share one vertex."""
    angle = angle or (65 if bevel else 40)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    if bevel:
        width = min(size) * bevel
        for e in bm.verts:
            e.co = Vector(np.multiply(e.co, size))
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=width, segments=seg, profile=0.5, affect='EDGES')
    else:
        for e in bm.verts:
            e.co = Vector(np.multiply(e.co, size))
    for axis, cuts in enumerate(div or ()):
        for k in range(1, cuts):
            co, no = [0, 0, 0], [0, 0, 0]
            co[axis], no[axis] = size[axis] * (k / cuts - 0.5), 1
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no)
    g = from_bmesh(bm, color, angle)
    if taper != 1:
        k = 1 + (taper - 1) * (g.v[:, 1:2] / size[1] + 0.5)
        g.v[:, [0, 2]] *= k
    return g.outward().rot(*rot).move(at)


def ball(r=1, sub=2, at=(0, 0, 0), scale=(1, 1, 1), color='#ffffff', angle=60):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    return from_bmesh(bm, color, angle).outward().scale(*np.multiply(r, scale)).move(at)


def plate(outline, depth, color='#ffffff', bevel=0.0, angle=40):
    """Extrudes a 2D outline (x, y) along Z, centred. bevel rounds both rims."""
    o = np.asarray(outline, float)
    e = unit(np.roll(o, -1, 0) - o)
    area = np.sum(o[:, 0] * np.roll(o[:, 1], -1) - np.roll(o[:, 0], -1) * o[:, 1])
    n = np.stack([e[:, 1], -e[:, 0]], 1) * np.sign(area)
    m = n + np.roll(n, 1, 0)
    m = m / np.maximum((m * n).sum(1, keepdims=True), 0.35)
    inner = o - m * bevel
    h = depth / 2
    levels = [(inner, -h), (o, -h + bevel), (o, h - bevel), (inner, h)] if bevel else [(o, -h), (o, h)]
    k, rows = len(o), len(levels)
    v = np.concatenate([np.c_[p, np.full(k, z)] for p, z in levels])
    f = [(i * k + j, i * k + (j + 1) % k, (i + 1) * k + (j + 1) % k, (i + 1) * k + j) for i in range(rows - 1) for j in range(k)]
    f += [tuple(range(k))[::-1], tuple(range((rows - 1) * k, rows * k))]
    return Geo(v, f, color, angle).outward()


def timber(a, b, r, rng, bark='#6b5142', wood='#c39a68', sides=9, rows=4, rough=0.07, taper=0.94):
    """A round log from a to b with ridged bark and pale sawn ends."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    length = np.linalg.norm(b - a)
    lumps = 1 + rng.uniform(-rough, rough, sides)
    rings = [ring((0, 0, 0), r * 0.62, r * 0.62, sides), ring((0, 0, 0), r * 0.9, r * 0.9, sides)]
    for t in np.linspace(0, 1, rows):
        p = ring((rng.uniform(-1, 1) * r * 0.05, t * length, rng.uniform(-1, 1) * r * 0.05), r, r, sides)
        c = p.mean(0)
        k = (lumps * (1 + rng.uniform(-rough, rough, sides) * 0.5) * (1 + (taper - 1) * t))[:, None]
        rings.append(c + (p - c) * k)
    rings += [ring((0, length, 0), r * 0.88 * taper, r * 0.88 * taper, sides), ring((0, length, 0), r * 0.6 * taper, r * 0.6 * taper, sides)]
    g = loft(rings, bark, angle=48)
    n = len(rings) - 1
    tint = np.tile(rng.uniform(0.76, 1.18, sides), n)
    g.c[:n * sides] *= tint[:, None] * lin(['#ffffff', '#fff2e2', '#e8eef2'][rng.integers(3)]) * rng.uniform(0.72, 1.2)
    ends = [0, 1, n - 2, n - 1]
    for k, i in enumerate(ends):
        g.c[i * sides:(i + 1) * sides] = lin(wood) * (0.86 if i in (0, n - 1) else 1.05)
    g.c[n * sides:] = lin(wood) * 0.78
    return g.aim(a, b)


def board(a, b, width, thick, rng, color='#8a6a49', face=(0, 0, -1), split=0.35):
    """A sawn plank from a to b with slightly uneven ends; its broad side looks along face."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    length, w = np.linalg.norm(b - a), width / 2
    cut = lambda y, s: [(w * s * k, y + rng.uniform(-1, 1) * split * width * 0.4) for k in (-1, -0.2, 0.35, 1)]
    mid = [(w * (1 + rng.uniform(-0.04, 0.04)), length * t) for t in (0.33, 0.66)]
    outline = cut(0, 1) + mid + cut(length, -1) + [(-x, y) for x, y in mid[::-1]]
    g = plate(outline, thick, color, bevel=min(thick, width) * 0.12, angle=50)
    y = unit(b - a)
    z = np.asarray(face, float)
    z = unit(z - y * (z @ y))
    g.c *= rng.uniform(0.78, 1.16)
    return g.apply(np.stack([np.cross(y, z), y, z], 1)).move(a)


# ------------------------------------------------------------------ Blender operations

def from_bmesh(bm, color='#ffffff', angle=40):
    bm.verts.index_update()
    g = Geo([v.co[:] for v in bm.verts], [[v.index for v in f.verts] for f in bm.faces], color, angle)
    bm.free()
    return g


def to_bmesh(g):
    bm = bmesh.new()
    vs = [bm.verts.new(p) for p in g.v]
    for p in g.f:
        bm.faces.new([vs[i] for i in p])
    return bm


def modified(g, *mods, keep=False):
    """Runs Blender modifiers, given as (type, settings), and returns the result. keep carries face colours."""
    me = bpy.data.meshes.new('tmp')
    me.from_pydata(g.v.tolist(), [], g.f)
    if keep:
        me.attributes.new('paint', 'FLOAT_VECTOR', 'FACE').data.foreach_set('vector', g.c.ravel())
    ob = bpy.data.objects.new('tmp', me)
    bpy.context.scene.collection.objects.link(ob)
    for kind, settings in mods:
        m = ob.modifiers.new(kind, kind)
        for k, x in settings.items():
            setattr(m, k, x)
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    out = ev.to_mesh()
    r = Geo([v.co[:] for v in out.vertices], [p.vertices[:] for p in out.polygons], angle=g.angle[0])
    if keep:
        c = np.empty(len(out.polygons) * 3)
        out.attributes['paint'].data.foreach_get('vector', c)
        r.c = c.reshape(-1, 3)
    else:
        r.paint(g.c[0])
    ev.to_mesh_clear()
    bpy.data.objects.remove(ob)
    bpy.data.meshes.remove(me)
    return r


def fuse(parts, voxel, soften=4, tris=None):
    """Melts overlapping closed shapes into one skin, like clay."""
    g = modified(join(parts), ('REMESH', {'mode': 'VOXEL', 'voxel_size': voxel}), ('SMOOTH', {'factor': 0.5, 'iterations': soften}))
    return thin(g, tris) if tris else g


def thin(g, tris):
    """Fewer triangles, same shape."""
    return modified(g, ('DECIMATE', {'ratio': min(1, tris / g.tris)}))


def subdivide(g, levels=1):
    return modified(g, ('SUBSURF', {'levels': levels, 'render_levels': levels}), keep=True)


def cut(g, *cutters):
    """Boolean difference. The new faces take the cutter's colour."""
    for c in cutters:
        me = bpy.data.meshes.new('cutter')
        me.from_pydata(c.v.tolist(), [], c.f)
        me.attributes.new('paint', 'FLOAT_VECTOR', 'FACE').data.foreach_set('vector', c.c.ravel())
        ob = bpy.data.objects.new('cutter', me)
        bpy.context.scene.collection.objects.link(ob)
        g = modified(g, ('BOOLEAN', {'operation': 'DIFFERENCE', 'solver': 'EXACT', 'object': ob}), keep=True)
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
    return g


class Surface:
    """A finished shape that others can be laid onto."""

    def __init__(self, *parts):
        g = join(*parts)
        self.tree = BVHTree.FromPolygons(g.v.tolist(), g.f)

    def hit(self, origin, direction, normal=False):
        """First point along a ray (and the way the surface looks there), or None."""
        p, n = self.tree.ray_cast(Vector(origin), Vector(unit(direction)))[:2]
        return None if p is None else (np.array(p), np.array(n)) if normal else np.array(p)

    def drape(self, g, side=(0, 0, 1), far=0.6):
        """Lays a flat piece, modelled with its underside at 0 along side, onto the surface below it."""
        s = np.asarray(side, float)
        for i, p in enumerate(g.v):
            flat = p - s * (p @ s)
            q = self.hit(flat + s * far, -s)
            if q is not None:
                g.v[i] = q + s * (p @ s)
        return g


# ------------------------------------------------------------------ hand-painted shading

def shade(g, reach=0.3, dark=0.55, edge=0.12, rays=28, ground=None, blur=0):
    """Bakes soft light into the vertices: creases go dark, worn edges go pale. blur evens out skin."""
    n = g.normals()
    verts, faces = g.v, g.f
    if ground is not None:
        s = np.abs(verts[:, [0, 2]]).max() * 3
        verts = np.concatenate([verts, [[-s, ground, -s], [-s, ground, s], [s, ground, s], [s, ground, -s]]])
        k = len(g.v)
        faces = faces + [(k, k + 1, k + 2, k + 3)]
    tree = BVHTree.FromPolygons(verts.tolist(), faces)
    i = np.arange(rays) + 0.5
    phi, up = i * 2.39996, np.sqrt(1 - i / rays * 0.95)
    flat = np.sqrt(1 - up * up)
    local = np.stack([flat * np.cos(phi), flat * np.sin(phi), up], 1)
    side = unit(np.cross(n, np.where(abs(n[:, 1:2]) < 0.9, [[0, 1, 0]], [[1, 0, 0]])))
    dirs = np.einsum('rk,vkc->vrc', local, np.stack([side, np.cross(n, side), n], 1))
    eps = reach * 0.012
    light = np.ones(len(g.v))
    for k, p in enumerate(g.v + n * eps):
        o, lost = Vector(p), 0.0
        for d in dirs[k]:
            hit = tree.ray_cast(o, Vector(d), reach)[3]
            if hit is not None:
                lost += 1 - (hit / reach) ** 1.5
        light[k] = 1 - lost / rays
    if blur:
        a, b = np.array([e for p in g.f for e in zip(p, p[1:] + p[:1])]).T
        for _ in range(blur):
            total = np.bincount(a, light[b], len(light)) + np.bincount(b, light[a], len(light))
            light = (light + total / np.maximum(np.bincount(a, minlength=len(light)) + np.bincount(b, minlength=len(light)), 1)) / 2
    g.shade *= (1 - dark * (1 - light) ** 0.9)[:, None]
    if edge:
        total, count = np.zeros_like(g.v), np.zeros(len(g.v))
        for p in g.f:
            for a, b in zip(p, p[1:] + p[:1]):
                d = unit(g.v[b] - g.v[a])
                total[a] += d
                total[b] -= d
                count[a] += 1
                count[b] += 1
        bend = -(total / np.maximum(count, 1)[:, None] * n).sum(1)
        g.shade *= (1 + edge * np.clip(bend * 2.2, -1, 1) * light)[:, None]
    return g


def corner_normals(g):
    """Area-weighted smooth normals that break at each face's own angle. Foliage keeps its own."""
    corner_v = np.concatenate(g.f).astype(int)
    size = np.array([len(p) for p in g.f])
    corner_f = np.repeat(np.arange(len(g.f)), size)
    vec = g.face_vectors()
    fn = unit(vec)
    order = np.argsort(corner_v, kind='stable')
    counts = np.bincount(corner_v, minlength=len(g.v))
    start = np.concatenate([[0], np.cumsum(counts)[:-1]])
    k = counts[corner_v]
    a = np.repeat(np.arange(len(corner_v)), k)
    b = order[np.repeat(start[corner_v], k) + (np.arange(k.sum()) - np.repeat(np.cumsum(k) - k, k))]
    fa, fb = corner_f[a], corner_f[b]
    near = (fn[fa] * fn[fb]).sum(1) >= np.cos(np.radians(np.minimum(g.angle[fa], g.angle[fb]))) - 1e-6
    out = np.zeros((len(corner_v), 3))
    np.add.at(out, a[near], vec[fb[near]])
    out = unit(out)
    own = g.n[corner_v]
    return np.where(np.isnan(own), out, unit(np.nan_to_num(own)))


# ------------------------------------------------------------------ files

def start():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'
    bpy.context.preferences.filepaths.save_version = 0              # no .blend1 copies


def add(name, g, uv=False, uv1=False, armature=None):
    """Makes the Blender object. Colour goes to COLOR_0, uv to TEXCOORD_0, uv1 to TEXCOORD_1."""
    print(f'NOTE {name} {g.tris}')
    corners = np.concatenate(g.f).astype(int)
    faces = np.repeat(np.arange(len(g.f)), [len(p) for p in g.f])
    me = bpy.data.meshes.new(name)
    me.from_pydata((g.v @ TO_BLENDER.T).tolist(), [], g.f)
    color = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    rgb = np.clip(g.c[faces] * g.shade[corners], 0, 1)
    color.data.foreach_set('color', np.c_[rgb, np.ones(len(rgb))].ravel())
    for on, key, data in ((uv or uv1, 'UVMap', g.uv), (uv1, 'UV1', g.uv1)):
        if on:
            # The glTF exporter writes 1 - v. UV1 holds plain numbers, so undo that here.
            d = data if key == 'UVMap' else np.c_[data[:, 0], 1 - data[:, 1]]
            me.uv_layers.new(name=key).data.foreach_set('uv', d[corners].ravel())
    me.normals_split_custom_set((corner_normals(g) @ TO_BLENDER.T).tolist())
    me.materials.append(bpy.data.materials.get('paint') or paint_material())
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if armature:
        ob.parent = armature
        ob.modifiers.new('rig', 'ARMATURE').object = armature
        w = np.stack(list(g.w.values()), 1)
        w[w < np.sort(w, 1)[:, -min(4, w.shape[1])][:, None]] = 0          # the four strongest bones
        w[w < 0.01] = 0
        w /= w.sum(1, keepdims=True)
        for k, bone in enumerate(g.w):
            group = ob.vertex_groups.new(name=bone)
            for i in np.flatnonzero(w[:, k]):
                group.add([int(i)], float(w[i, k]), 'REPLACE')
    return ob


def skeleton(joints):
    """An armature from {name: (parent, position)}. All bones stand straight up, so they rest without rotation."""
    data = bpy.data.armatures.new('rig')
    ob = bpy.data.objects.new('rig', data)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (parent, at) in joints.items():
        b = data.edit_bones.new(name)
        b.head = Vector(TO_BLENDER @ at)
        b.tail = b.head + Vector((0, 0, 0.03))
        b.roll = 0
        b.align_roll(Vector((0, -1, 0)))
        if parent:
            b.parent = data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def paint_material():
    m = bpy.data.materials.new('paint')
    tree = m.node_tree
    shader = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Roughness'].default_value = 0.85
    node = tree.nodes.new('ShaderNodeVertexColor')
    node.layer_name = 'Color'
    tree.links.new(node.outputs['Color'], shader.inputs['Base Color'])
    return m


def save(name):
    """Writes public/models/<name>.glb, then a tidy <name>.blend with the models laid out in rows."""
    OUT.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / f'{name}.glb'), export_format='GLB', export_yup=True, export_animations=False, export_morph=False,
        export_materials='EXPORT', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_texcoords=True, export_normals=True)
    pack(name)
    x = y = row = 0
    for ob in [o for o in bpy.data.objects if o.type == 'MESH' and not o.parent]:
        w, d = ob.dimensions.x * 1.25 + 0.05, ob.dimensions.y * 1.25 + 0.05
        if x and x > 14 * max(1, w):
            x, y, row = 0, y + row, 0
        ob.location = (x, y, 0)
        x, row = x + w, max(row, d)
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / f'{name}.blend'), compress=True)
    print(f'BUILT {name}: {(OUT / f"{name}.glb").stat().st_size / 1e6:.2f} MB')
