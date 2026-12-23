"""The battlefield: trenches, sandbags, ruins, a bunker, wrecks and burnt trees. No insignia on anything."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *
from forest import GAPS

BAG, BAG_DARK = '#b8a176', '#8d7850'
PLANK, PLANK_OLD, WOOD_CUT = '#80664b', '#6b5a49', '#b08d62'
BRICK, BRICK_DARK, MORTAR = '#a35f46', '#7c4433', '#8d8175'
STONE = ('#a2957d', '#7b705e')
PLASTER, PLASTER_DARK = '#cfc3aa', '#a89a80'
CONCRETE, CONCRETE_DARK = '#a5a196', '#7f7b70'
STEEL, STEEL_DARK, RUST, RUST_DARK = '#5a5f60', '#34383a', '#8a5233', '#5b3524'
PAINT, PAINT_DARK = '#8b7f58', '#6a6144'
SOOT = lin('#1b1918')


def rng_of(seed):
    return np.random.default_rng(seed)


def soot(g, *spots):
    """Burns the model black around (x, y, z, radius) points."""
    for x, y, z, r in spots:
        d = np.linalg.norm(g.v - [x, y, z], axis=1) + 0.25 * r * noise(g.v, r * 0.5, 3)
        g.tone(lambda v: 1 - 0.86 * smooth(1.0, 0.35, d / r))
    return g


def rusty(g, amount=0.5, size=0.35, seed=0, color=RUST):
    """Rust blooms: soft patches drift from paint towards rust."""
    base, count = np.zeros_like(g.v), np.zeros(len(g.v))
    for p, c in zip(g.f, g.c):
        base[list(p)] += c
        count[list(p)] += 1
    base = np.maximum(base / count[:, None], 0.004)
    k = smooth(0.4 - amount, 0.95 - amount, noise(g.v, size, seed) + 0.4 * noise(g.v, size * 0.35, seed + 1))[:, None]
    return g.tone(1 - k + k * lin(color) * (0.85 + 0.3 * noise(g.v, size * 0.4, seed + 2)[:, None]) / base)


def bolt_heads(points, r, axis, color=STEEL):
    """Little six-sided domes; axis is the way they stick out."""
    out = []
    for p in points:
        g = loft([ring((0, 0, 0), r, r, 6), ring((0, r * 0.6, 0), r * 0.8, r * 0.8, 6)], color)
        out.append(g.aim(p, np.add(p, axis)))
    return out


# ------------------------------------------------------------------ sandbags, wire, wood

def sandbag(rng, length=0.6, high=0.17, deep=0.32):
    """A filled bag with pinched ends, slumped a little."""
    prof = [(-0.5, 0.5, 0.62), (-0.42, 0.88, 0.9), (0, 1.04, 1.02), (0.42, 0.88, 0.92), (0.5, 0.48, 0.6)]
    g = loft([ring((x * length, 0, 0), high / 2 * h, deep / 2 * d, 7, 0.35, u=(0, 1, 0), v=(0, 0, 1)) for x, h, d in prof], mix(BAG, BAG_DARK, rng.uniform(0, 0.7)), angle=75)
    g.v += rng.uniform(-0.008, 0.008, g.v.shape)
    return g


def sandbags():
    rng = rng_of(1)
    parts, rows = [], 6
    step = 0.95 / rows
    for r in range(rows):
        shift = 0.3 if r % 2 else 0
        for z in (-0.145, 0.145):
            xs = [-0.9 + i * 0.6 for i in range(4)] if not shift else [-0.6 + i * 0.6 for i in range(3)]
            for x in xs:
                parts.append(sandbag(rng, 0.61, step * 1.16, 0.32).rot(0, rng.uniform(-0.07, 0.07), rng.uniform(-0.04, 0.04)).move((x, step * (r + 0.5), z * rng.uniform(0.94, 1.04))))
        if shift:
            for x in (-1.045, 1.045):       # header bags lie across the ends
                parts.append(sandbag(rng, 0.58, step * 1.16, 0.3).rot(0, math.pi / 2 + rng.uniform(-0.06, 0.06), 0).move((x, step * (r + 0.5), 0)))
    return shade(join(parts), reach=0.2, dark=0.7, edge=0.1, ground=0)


def sandbag_nest():
    rng = rng_of(2)
    parts, rows = [], 6
    step = 0.95 / rows
    for r in range(rows):
        for radius, n in ((1.45, 8), (1.74, 9)):
            for i in range(n):
                a = math.pi * (1 + (i + 0.5 + (0.25 if r % 2 else -0.25)) / n)
                if r == rows - 1 and radius > 1.6 and i in (2, 6):
                    continue
                g = sandbag(rng, math.pi * radius / n * 1.05, step * 1.16, 0.32).rot(0, -a + math.pi / 2 + rng.uniform(-0.06, 0.06), 0)
                parts.append(g.move((math.cos(a) * radius, step * (r + 0.5), math.sin(a) * radius)))
    return shade(join(parts), reach=0.2, dark=0.7, edge=0.1, ground=0)


def beam_i(length, w=0.15, t=0.024, color=STEEL):
    """A rolled steel I-beam along Y, centred."""
    h, f = w / 2, t / 2
    o = [(-h, -h), (h, -h), (h, -h + t), (f, -h + t), (f, h - t), (h, h - t), (h, h), (-h, h), (-h, h - t), (-f, h - t), (-f, -h + t), (-h, -h + t)]
    return plate(o, length, color, angle=20).rot(math.pi / 2)


def hedgehog():
    rng = rng_of(3)
    c = np.array([0, 0.7, 0])
    parts = []
    dirs = [unit((1, 0.93, 0.35)), unit((-0.85, 0.95, 0.62)), unit((0.1, 0.92, -1.05))]
    for k, d in enumerate(dirs):
        n = [1.0, 0.98, 0.96][k]
        g = beam_i(2.0 * n).aim((0, 0, 0), d)
        parts.append(g.move(c + unit(np.cross(d, dirs[(k + 1) % 3])) * 0.05))
    parts.append(box((0.3, 0.3, 0.05), c, (0.4, 0.6, 0.2), STEEL_DARK, 0.1))
    parts.append(box((0.05, 0.28, 0.3), c, (0.3, 0.2, 0.5), STEEL_DARK, 0.1))
    g = join(parts)
    g.v[:, 1] = np.maximum(g.v[:, 1], -0.04)
    g.v[:, 0] *= 1.5 / np.ptp(g.v[:, 0])
    g.v[:, 2] *= 1.5 / np.ptp(g.v[:, 2])
    g.v[:, 1] *= 1.45 / g.v[:, 1].max()
    g = modified(g, ('TRIANGULATE', {}), keep=True)
    g = subdivide_long(g, 0.45)
    return shade(rusty(g.hard(25), 0.75, 0.3, 1), reach=0.3, dark=0.6, edge=0.25, ground=0)


def subdivide_long(g, size):
    """Splits long edges so rust and light have vertices to live on."""
    bm = to_bmesh(g)
    layer = bm.faces.layers.float_vector.new('paint')
    for f, c in zip(bm.faces, g.c):
        f[layer] = c
    for _ in range(4):
        long = [e for e in bm.edges if e.calc_length() > size]
        if not long:
            break
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    colors = np.array([f[layer][:] for f in bm.faces])
    out = from_bmesh(bm, angle=g.angle[0])
    out.c = colors
    return out


def wire():
    rng = rng_of(4)
    parts = []
    for x in (-1.42, 0.02, 1.4):
        parts.append(timber((x + 0.03, -0.25, -0.36), (x - 0.03, 0.86, 0.3), 0.032, rng, PLANK_OLD, sides=6, rows=3))
        parts.append(timber((x - 0.03, -0.25, 0.36), (x + 0.03, 0.9, -0.3), 0.032, rng, PLANK_OLD, sides=6, rows=3))
    solid = shade(join(parts), reach=0.2, dark=0.5, ground=0)
    turns, n = 9, 9 * 10
    t = np.arange(n + 1) / n
    a = t * turns * TAU
    k = 0.36 + 0.03 * np.sin(t * 40)
    coil = np.c_[-1.48 + 2.96 * t, 0.42 + np.sin(a) * k * 1.05, np.cos(a) * k]
    strands = [coil] + [np.array([(x, y + 0.04 * math.sin(x * 5 + s), z * (1 - 0.2 * abs(x))) for x in np.linspace(-1.45, 1.45, 9)]) for s, (y, z) in enumerate(((0.8, 0.25), (0.55, -0.24), (0.84, -0.2)))]
    metal = [tube(p, 0.0065, 3, '#6f6a64') for p in strands]
    for p in strands:
        for i in range(1, len(p) - 1, 2 if len(p) > 20 else 1):
            for _ in range(2):
                d = unit(rng.normal(size=3)) * 0.035
                metal.append(tube([p[i] - d, p[i] + d], [0.0055, 0.002], 3, '#8d8880'))
    return join(solid, rusty(join(metal), 0.6, 0.4, 2))


def trench_wall():
    rng = rng_of(5)
    parts = [box((1.98, 1.66, 0.03), (0, 0.83, 0.035), color=PLANK_OLD, bevel=0)]
    y, rows = 0.0, 7
    for r in range(rows):
        h = 1.7 / rows
        joint = rng.uniform(-0.5, 0.5) if r % 2 else None
        for x0, x1 in ([(-1, joint), (joint, 1)] if joint is not None else [(-1, 1)]):
            parts.append(board((x0 + 0.004, y + h / 2, 0.0), (x1 - 0.004, y + h / 2 + rng.uniform(-0.006, 0.006), 0.0), h * 0.965, 0.034, rng, PLANK))
        y += h
    for x in (-0.82, 0.05, 0.86):
        parts.append(timber((x, -0.3, -0.035), (x + rng.uniform(-0.03, 0.03), 1.7 + rng.uniform(-0.02, 0.05), -0.03), 0.042, rng, PLANK_OLD, sides=8, rows=4))
    nails = bolt_heads([(x + 0.09, (r + 0.5) * 1.7 / rows, -0.018) for x in (-0.82, 0.05, 0.86) for r in range(rows)], 0.009, (0, 0, -1))
    g = shade(join(parts + nails), reach=0.2, dark=0.65, edge=0.16, ground=0)
    return g.tone(lambda v: mix('#8a7560', '#ffffff', smooth(-0.05, 0.75, v[:, 1:2])))       # mud creeps up from the bottom


def duckboard():
    rng = rng_of(6)
    parts = [board((x, 0.024, -1), (x, 0.024, 1), 0.07, 0.045, rng, PLANK_OLD, face=(0, 1, 0)) for x in (-0.29, 0.29)]
    for i in range(11):
        z = -0.92 + i * 0.184
        if i == 7:
            continue
        parts.append(board((-0.4, 0.062, z), (0.4, 0.062 + rng.uniform(-0.004, 0.004), z + rng.uniform(-0.02, 0.02)), 0.12, 0.03, rng, PLANK, face=(0, 1, 0)))
    return shade(join(parts), reach=0.12, dark=0.6, edge=0.16, ground=0)


def crate(size=(0.8, 0.8, 0.8), slats=4, seed=7, color='#8d7650'):
    rng = rng_of(seed)
    w, h, d = size
    t = 0.035
    parts = [box((w - 2 * t, h - 2 * t, d - 2 * t), (0, h / 2, 0), color=PLANK_OLD, bevel=0)]
    for sx, sz, across, along in ((0, -1, w, d), (0, 1, w, d), (-1, 0, d, w), (1, 0, d, w)):
        out = np.array([sx, 0, sz], float)
        side = np.array([1, 0, 0]) if sz else np.array([0, 0, 1])
        face = out * (along / 2 - t * 0.6)
        for i in range(slats):
            y = (i + 0.5) * h / slats
            parts.append(board(face - side * across * 0.485 + [0, y, 0], face + side * across * 0.485 + [0, y, 0], h / slats * 0.95, t * 0.6, rng, color, face=out, split=0.1))
        rim = out * (along / 2 - t * 0.28)
        for s in (-1, 1):
            parts.append(board(rim + side * s * (across / 2 - 0.05) + [0, 0.005, 0], rim + side * s * (across / 2 - 0.05) + [0, h - 0.005, 0], 0.085, t * 0.56, rng, color, face=out, split=0.05))
        if h > 0.5:
            parts.append(board(rim - side * (across / 2 - 0.11) + [0, 0.1, 0], rim + side * (across / 2 - 0.11) + [0, h - 0.1, 0], 0.085, t * 0.5, rng, color, face=out, split=0.05))
    for i in range(slats):
        z = (i + 0.5) * d / slats - d / 2
        parts.append(board((-w / 2, h - t * 0.4, z), (w / 2, h - t * 0.4, z), d / slats * 0.96, t * 0.8, rng, color, face=(0, 1, 0), split=0.08))
    return parts


def ammo_box():
    parts = crate((0.64, 0.36, 0.36), 2, 8, '#6d7048')
    for s in (-1, 1):
        parts.append(tube(curve([(s * 0.315, 0.25, -0.1), (s * 0.336, 0.2, -0.05), (s * 0.336, 0.2, 0.05), (s * 0.315, 0.25, 0.1)], 7), 0.012, 5, '#b9a06a'))
        parts.append(box((0.05, 0.075, 0.02), (s * 0.2, 0.29, -0.183), color=STEEL, bevel=0.2))
        parts.append(box((0.06, 0.025, 0.03), (s * 0.2, 0.32, -0.185), color=STEEL_DARK, bevel=0.2))
    return shade(join(parts), reach=0.15, dark=0.6, edge=0.18, ground=0)


def barrel():
    prof = [(0.0, 0.03), (0.27, 0.03), (0.28, 0.0), (0.297, 0.004), (0.297, 0.03), (0.288, 0.045), (0.29, 0.28), (0.305, 0.295), (0.305, 0.32), (0.29, 0.335),
            (0.29, 0.57), (0.305, 0.585), (0.305, 0.61), (0.29, 0.625), (0.288, 0.86), (0.297, 0.87), (0.297, 0.896), (0.28, 0.9), (0.27, 0.875), (0.0, 0.875)]
    g = lathe(prof[1:-1], 16, '#6a6f45', angle=35)
    cap = loft([ring((0.12, 0.873, 0.1), 0.04, 0.04, 8), ring((0.12, 0.892, 0.1), 0.036, 0.036, 8)], STEEL_DARK)
    d = np.linalg.norm((g.v - [0.29, 0.45, -0.1]) * [1, 1, 1], axis=1)
    g.v[:, 0] -= 0.055 * smooth(0.26, 0.0, d)                       # a kick in the side
    return shade(rusty(join(g, cap), 0.45, 0.3, 4), reach=0.15, dark=0.55, edge=0.22, ground=0)


# ------------------------------------------------------------------ masonry

def wall(width, height, depth, openings=(), top=None, seed=0, cell=0.42, bare=0.45, skin=PLASTER, brick=(0.34, 0.15), arch=0.0, tint=(BRICK, BRICK_DARK), inner=None):
    """A masonry wall standing on y = 0, centred, facing -Z.

    openings are (x0, x1, y0, y1). top(x) is the height of the broken edge. bare is how much plaster has
    fallen off, showing bricks (inner is the same for the +Z side). Opening edges stay exactly where asked; everything else is uneven.
    """
    rng = rng_of(seed)
    top = top or (lambda x: height)

    def lines(lo, hi, marks):
        marks = sorted({lo, hi, *marks})
        out = [lo]
        for a, b in zip(marks, marks[1:]):
            out += list(np.linspace(a, b, max(1, round((b - a) / cell)) + 1)[1:])
        return np.array(out)
    mids = [(a + b) / 2 for a, b, _, _ in openings] if arch else []
    xs = lines(-width / 2, width / 2, [e for o in openings for e in o[:2]] + mids)
    ys = lines(0, height, [e for o in openings for e in o[2:]])
    nx, ny = len(xs), len(ys)
    P = np.stack(np.meshgrid(xs, ys), -1)                           # P[j, i] = (x, y)
    fixed = np.zeros((ny, nx), bool)
    fixed[0], fixed[:, 0], fixed[:, -1] = True, True, True
    solid = np.array([[(ys[j] + ys[j + 1]) / 2 < top((xs[i] + xs[i + 1]) / 2) for i in range(nx - 1)] for j in range(ny - 1)])
    for x0, x1, y0, y1 in openings:
        i0, i1, j0, j1 = (int(np.argmin(abs(g - e))) for g, e in ((xs, x0), (xs, x1), (ys, y0), (ys, y1)))
        solid[j0:j1, i0:i1] = False
        fixed[j0:j1 + 1, i0:i1 + 1] = True
        if arch and j1 < ny - 1:
            P[j1, i0 + 1:i1, 1] += arch * (1 - abs(xs[i0 + 1:i1] - (x0 + x1) / 2) / ((x1 - x0) / 2))
    room = np.stack(np.meshgrid(*[np.minimum(np.diff(a, prepend=-9), np.diff(a, append=99)) for a in (xs, ys)]), -1)
    P[~fixed] += (rng.uniform(-0.3, 0.3, P.shape) * np.minimum(room, cell * 0.55))[~fixed]
    P[..., 1] = np.clip(P[..., 1], 0, height)
    at = lambda i, j: solid[j, i] if 0 <= i < nx - 1 and 0 <= j < ny - 1 else False
    def fallen(bare):
        """Which cells have lost their plaster: soft patches, more of them at the foot and along the broken top."""
        return np.array([[noise([[xs[i], ys[j], seed]], 1.15, seed)[0] * 0.5 + 0.5 < bare + (0.2 if ys[j] < 0.3 else 0) + (0.22 if ys[j + 1] > top(xs[i]) - cell * 0.9 else 0)
                          for i in range(nx - 1)] for j in range(ny - 1)])
    parts, h = [], depth / 2

    def slab(cells, z0, z1, color):
        """Extrudes a set of lattice cells from z0 to z1 as one closed shell."""
        ids, v, f = {}, [], []

        def vid(i, j, z):
            if (i, j, z) not in ids:
                ids[i, j, z] = len(v)
                v.append((*P[j, i], z))
            return ids[i, j, z]
        has = lambda i, j: 0 <= i < nx - 1 and 0 <= j < ny - 1 and cells[j, i]
        for j in range(ny - 1):
            for i in range(nx - 1):
                if not cells[j, i]:
                    continue
                q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
                f.append([vid(*c, z1) for c in q])
                f.append([vid(*c, z0) for c in q[::-1]])
                for (a, b), n in zip(zip(q, q[1:] + q[:1]), ((i, j - 1), (i + 1, j), (i, j + 1), (i - 1, j))):
                    if not has(*n):
                        f.append([vid(*b, z1), vid(*a, z1), vid(*a, z0), vid(*b, z0)])
        g = Geo(v, f, color, 30) if f else None
        if g is not None:
            parts.append(g)
        return g
    core = slab(solid, -h + 0.03, h - 0.03, MORTAR)
    core.c = core.c * rng.uniform(0.85, 1.05, len(core.f))[:, None]
    for side in (-1, 1):
        z, shed = side * h, solid & fallen(bare if side < 0 or inner is None else inner)
        skinned = slab(solid & ~shed, *sorted((z, z - side * 0.032)), skin)
        if skinned is not None:
            skinned.c = skinned.c * (0.88 + 0.12 * noise(skinned.centres(), 1.3, seed + 5))[:, None]
        bw, bh = brick
        for r in range(int(height / bh)):
            y0, y1 = r * bh + 0.006, (r + 1) * bh - 0.006
            x = -width / 2 + (bw / 2 if r % 2 else 0)
            while x < width / 2 - 0.05:
                x0, x1 = x + 0.006, min(x + bw, width / 2) - 0.006
                x += bw
                for ox0, ox1, oy0, oy1 in openings:
                    if y1 > oy0 and y0 < oy1 + arch:
                        if x0 < ox0 < x1:
                            x1 = ox0
                        elif x0 < ox1 < x1:
                            x0 = ox1
                        elif ox0 <= x0 and x1 <= ox1:
                            x1 = x0
                if x1 - x0 < 0.07:
                    continue
                cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
                i, j = np.searchsorted(xs, cx) - 1, np.searchsorted(ys, cy) - 1
                near = [(i, j), (i + 1, j), (i - 1, j)]
                if not at(i, j) or cy + bh / 2 > top(cx) or not any(at(*n) and shed[n[1], n[0]] for n in near) or not (at(np.searchsorted(xs, x0) - 1, j) and at(np.searchsorted(xs, x1 - 1e-6) - 1, j)):
                    continue
                front, back, e = z - side * 0.008 * rng.uniform(0, 2.2), z - side * 0.04, 0.012
                v = [(x0, y0, back), (x1, y0, back), (x1, y1, back), (x0, y1, back), (x0 + e, y0 + e, front), (x1 - e, y0 + e, front), (x1 - e, y1 - e, front), (x0 + e, y1 - e, front)]
                g = Geo(v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], mix(*tint, rng.uniform(0, 0.8)) * rng.uniform(0.85, 1.12), 95)       # rounded, and cheap
                parts.append(g.outward())
    return parts


def loose_bricks(rng, spots, size=(0.25, 0.12, 0.13), tint=(BRICK, BRICK_DARK)):
    return [box(np.multiply(size, rng.uniform(0.7, 1.1, 3)), p, rng.uniform(-0.5, 0.5, 3) * [1, 6, 1], mix(*tint, rng.uniform(0, 0.8)), bevel=0.08) for p in spots]


def stained(g, height):
    """Damp and dirt at the foot of a wall, soot-free light at the top."""
    return g.tone(lambda v: mix('#8f8069', '#ffffff', smooth(-0.1, height * 0.3, v[:, 1:2] + 0.25 * noise(v, 0.9, 2)[:, None])))


def ruin(kind):
    rng = rng_of(11)
    if kind == 'window':
        gap, top = (-0.6, 0.6, 1.0, 2.2), lambda x: 3.62 - 0.9 * smooth(0.5, 2.5, x) - 0.35 * smooth(-1.2, -2.5, x) + 0.16 * math.sin(x * 5)
        parts = wall(5, 3.6, 0.4, [gap], top, 21)
        parts += [box((1.62, 0.17, 0.44), (0.02, 2.285, 0), color=PLANK_OLD, bevel=0.08, div=(4, 1, 1)), box((1.5, 0.09, 0.45), (0, 0.955, 0), color=CONCRETE, bevel=0.15, div=(4, 1, 1))]
    elif kind == 'door':
        gap, top = (-0.55, 0.55, 0.0, 2.1), lambda x: 3.62 - 1.2 * smooth(-0.8, -2.4, x) - 0.3 * smooth(1.4, 2.5, x) + 0.14 * math.sin(x * 6 + 1)
        parts = wall(5, 3.6, 0.4, [gap], top, 25)
        parts += [box((1.6, 0.18, 0.44), (0, 2.19, 0), color=PLANK_OLD, bevel=0.08, div=(4, 1, 1))]
        parts += [box((0.07, 2.1, 0.3), (s * 0.585, 1.05, 0), color='#5d6a58', bevel=0.12, div=(1, 4, 1)) for s in (-1, 1)]
    else:
        gap, top = None, lambda x: 1.82 - 1.1 * smooth(-0.6, 2.5, x) + 0.1 * math.sin(x * 7)
        parts = wall(5, 1.8, 0.4, [], top, 29, bare=0.6)
    xs = [x for x in rng.uniform(-2.3, 2.3, 7)]
    parts += loose_bricks(rng, [(x, min(top(x), 3.5 if gap else 1.72) - 0.03, rng.uniform(-0.08, 0.08)) for x in xs])
    feet = [x for x in rng.uniform(-2.4, 2.4, 9) if not gap or abs(x) > 0.85]
    parts += loose_bricks(rng, [(x, 0.05, rng.choice([-1, 1]) * rng.uniform(0.25, 0.32)) for x in feet])
    return stained(shade(join(parts), reach=0.35, dark=0.6, edge=0.14, ground=0), 3.6 if gap else 1.8)


def heap(rx, rz, high, seed, color='#83786b', sides=18):
    rng = rng_of(seed)
    g = loft([ring((0, y * high, 0), rx * k, rz * k, sides, shape=lambda a: 1 + 0.1 * np.sin(a * 3 + seed) + 0.06 * np.sin(a * 7)) for k, y in ((1, -0.15), (0.98, 0.02), (0.78, 0.3), (0.5, 0.66), (0.2, 0.86))], color, angle=35)
    return g.jitter(0.05 * rx, seed)


def rubble():
    rng = rng_of(31)
    parts = [heap(1.42, 1.42, 0.62, 3)]
    height = lambda r: 0.6 * (1 - (r / 1.45) ** 1.3)
    for k in range(58):
        a, r = rng.uniform(0, TAU), 1.38 * math.sqrt(rng.uniform(0, 1))
        parts += loose_bricks(rng, [(math.cos(a) * r, height(r) + 0.01, math.sin(a) * r)])
    for k in range(9):
        a, r = rng.uniform(0, TAU), rng.uniform(0.2, 1.1)
        parts.append(box(rng.uniform((0.25, 0.14, 0.2), (0.5, 0.26, 0.4)), (math.cos(a) * r, height(r), math.sin(a) * r), rng.uniform(-0.6, 0.6, 3) * [1, 5, 1], mix(PLASTER, PLASTER_DARK, rng.uniform(0, 1)), bevel=0.1))
    parts += [board((-1.1, 0.12, 0.3), (0.75, 0.62, -0.25), 0.14, 0.1, rng, PLANK_OLD, face=(0, 1, 0.2)), board((0.2, 0.62, 0.7), (0.95, 0.1, -0.85), 0.12, 0.09, rng, '#3c332c', face=(0, 1, 0))]
    return shade(join(parts), reach=0.3, dark=0.65, edge=0.18, ground=0)


def bunker():
    """A concrete pillbox. The shell is one piece with the slit, door and room cut out of it."""
    rng = rng_of(41)
    W, H, D, T = 6.0, 2.6, 5.0, 0.5
    g = box((W, H, D), (0, H / 2, 0), color=CONCRETE, bevel=0.045, seg=2, div=(8, 5, 7), angle=30)
    inside = mix(CONCRETE, CONCRETE_DARK, 0.7)
    g = cut(g, box((W - 2 * T, H - 0.45, D - 2 * T), (0, (H - 0.45) / 2 - 0.0, 0), color=inside, bevel=0, div=(6, 3, 5)),
            box((3.4, 0.42, 1.2), (0, 1.41, -D / 2 + 0.2), color=CONCRETE_DARK, bevel=0),
            box((1.1, 2.05 + 0.4, 1.2), (0, (2.05 - 0.4) / 2, D / 2 - 0.2), color=CONCRETE_DARK, bevel=0))
    g.angle[:] = 30
    c = g.centres()
    g.c *= (0.9 + 0.1 * np.where((np.floor(c[:, 1] / 0.52) % 2) > 0, 1, -1) * 0.6 + 0.08 * noise(c, 0.7, 4))[:, None]
    parts = [g]
    # Eyebrow over the slit, a lip round the roof, drain pipe, vents, rebar poking out of a broken corner.
    parts.append(box((4.3, 0.16, 0.3), (0, 1.76, -D / 2 - 0.06), color=CONCRETE, bevel=0.2, div=(6, 1, 1)))
    parts.append(box((4.0, 0.1, 0.16), (0, 1.13, -D / 2 - 0.02), color=CONCRETE_DARK, bevel=0.2, div=(6, 1, 1)))
    for x, z in ((-1.7, 0.9), (1.5, -0.6)):
        parts.append(lathe([(0.1, 0), (0.1, 0.22), (0.17, 0.24), (0.15, 0.32), (0.03, 0.36)], 10, STEEL).move((x, H - 0.28, z)))
    for s in (-1, 1):
        parts.append(box((0.12, 2.05, 0.12), (s * 0.61, 1.025, D / 2 - 0.02), color=STEEL, bevel=0.15, div=(1, 3, 1)))
    parts.append(box((1.36, 0.14, 0.14), (0, 2.12, D / 2 - 0.02), color=STEEL, bevel=0.15))
    for k in range(5):
        p = np.array([W / 2 - 0.1 - k * 0.09, H - 0.06, -D / 2 + 0.05 + k * 0.03])
        parts.append(tube(curve([p, p + [0.03, 0.12, -0.05], p + [0.1 + rng.uniform(-0.05, 0.05), 0.16, -0.14 - rng.uniform(0, 0.08)]], 4), 0.011, 5, RUST))
    parts += [box(rng.uniform((0.15, 0.1, 0.12), (0.34, 0.22, 0.28)), (W / 2 - rng.uniform(-0.1, 0.5), 0.06, -D / 2 - rng.uniform(0.05, 0.3)), rng.uniform(-0.5, 0.5, 3), CONCRETE, bevel=0.12) for _ in range(5)]
    g = shade(join(parts), reach=0.9, dark=0.62, edge=0.12, ground=0)
    # Rain streaks under the roof edge and mud at the foot.
    streak = lambda v: 1 - 0.16 * smooth(0.1, 0.5, noise(v * [1, 0.12, 1], 0.3, 8)) * smooth(0.9, 2.5, v[:, 1])
    return soot(stained(g.tone(streak), 2.6), (1.9, 1.5, -2.55, 0.8))


# ------------------------------------------------------------------ buildings

def place(parts, x, z, yaw):
    return [g.rot(0, yaw, 0).move((x, 0, z)) for g in parts]


def house():
    """A two-storey shell with the roof gone and one corner blown out."""
    rng = rng_of(51)
    W, H, D, T = 8.0, 6.5, 7.0, 0.4
    corner = lambda x: 6.5 - 3.6 * smooth(1.2, 3.6, x) + 0.2 * math.sin(x * 4)
    front = wall(W, H, T, [(-0.6, 0.6, 0, 2.1), (-3.0, -1.8, 1.0, 2.3), (1.9, 3.1, 1.0, 2.3), (-2.9, -1.9, 3.9, 5.1), (-0.5, 0.5, 3.9, 5.1)], corner, 61, cell=0.62, brick=(0.5, 0.22), inner=0.12, bare=0.3)
    back = wall(W, H, T, [(-2.8, -1.7, 1.0, 2.3), (1.6, 2.7, 1.0, 2.3), (-2.7, -1.8, 3.9, 5.1), (1.7, 2.6, 3.9, 5.1)], lambda x: 6.5 - 1.0 * smooth(1.5, 3.8, abs(x)) - 0.3 * math.sin(x * 3), 62, cell=0.62, brick=(0.5, 0.22), inner=0.12, bare=0.26)
    left = wall(D - 2 * T, H, T, [(-0.6, 0.6, 1.0, 2.3), (-0.55, 0.55, 3.9, 5.1)], lambda x: 6.4 - 0.35 * math.sin(x * 3 + 1) ** 2, 63, cell=0.62, brick=(0.5, 0.22), inner=0.12, bare=0.3)
    right = wall(D - 2 * T, H, T, [(-0.6, 0.6, 1.0, 2.3)], lambda x: 3.1 + 3.0 * smooth(-0.6, 2.6, x) + 0.2 * math.sin(x * 5), 64, cell=0.62, brick=(0.5, 0.22), inner=0.12, bare=0.42)
    # yaw turns each wall so it faces outwards.
    parts = place(front, 0, -D / 2 + T / 2, 0) + place(back, 0, D / 2 - T / 2, math.pi) + place(left, -W / 2 + T / 2, 0, math.pi / 2) + place(right, W / 2 - T / 2, 0, -math.pi / 2)
    for x0, x1, y1, z in ((-0.6, 0.6, 2.1, -1), (-3.0, -1.8, 2.3, -1), (1.9, 3.1, 2.3, -1), (-2.9, -1.9, 5.1, -1), (-0.5, 0.5, 5.1, -1), (1.7, 2.8, 2.3, 1), (-2.7, -1.6, 2.3, 1)):
        parts.append(box((x1 - x0 + 0.4, 0.2, 0.46), ((x0 + x1) / 2, y1 + 0.1, z * (D / 2 - T / 2)), color=PLANK_OLD, bevel=0.08))
        if y1 != 2.1:
            parts.append(box((x1 - x0 + 0.24, 0.1, 0.52), ((x0 + x1) / 2, (1.0 if y1 < 3 else 3.9) - 0.05, z * (D / 2 - T / 2)), color=CONCRETE, bevel=0.15))
    # Floor joists, some snapped, with part of the upper floor left.
    for i in range(8):
        z = -2.6 + i * 0.74
        end = 3.5 if i > 4 else rng.uniform(-1.4, 0.6)
        parts.append(board((-3.62, 3.05, z), (end, 3.05 - (0 if i > 4 else 0.25), z), 0.18, 0.12, rng, PLANK_OLD, face=(0, 0, 1)))
    for i in range(11):
        x = -3.5 + i * 0.3
        parts.append(board((x, 3.17, -0.4 + rng.uniform(-0.6, 0.6)), (x, 3.17, 3.05), 0.28, 0.04, rng, PLANK, face=(0, 1, 0)))
    # Rafters of the lost roof.
    for x, broken in ((-3.6, 0), (-2.5, 0.25), (-1.4, 0.55)):
        parts.append(board((x, 5.95, 3.05), (x + 0.05, 6.4 - 0.2 * broken, 3.05 - 2.2 * (1 - broken)), 0.15, 0.11, rng, '#40362e', face=(1, 0, 0)))
    chimney = wall(1.0, 6.5, 0.6, [], lambda x: 6.42, 65, cell=0.5, bare=1.0)
    parts += place(chimney, -3.0, D / 2 - 0.75, math.pi)
    parts += [heap(1.7, 1.5, 0.9, 5).move((2.5, 0, -1.9))] + loose_bricks(rng, [(2.5 + rng.uniform(-1.5, 1.2), 0.1 + rng.uniform(0, 0.55), -1.9 + rng.uniform(-1.2, 1.4)) for _ in range(26)], (0.34, 0.15, 0.16))
    parts += loose_bricks(rng, [(rng.uniform(1.4, 3.9), 0.06, -D / 2 - rng.uniform(0, 0.05)) for _ in range(6)], (0.34, 0.15, 0.16))
    g = join(parts)
    g.v[:, 1] = np.minimum(g.v[:, 1], 6.5)
    g = shade(g, reach=0.8, dark=0.55, edge=0.12, rays=20, ground=0)
    return soot(stained(g, 4), (-2.4, 5.2, -3.4, 1.3), (0.2, 5.3, -3.4, 1.1), (2.6, 2.6, -3.3, 1.2))


def church():
    """A village church: nave with pointed windows, half a slate roof, and a tower whose spire is gone."""
    rng = rng_of(71)
    parts = []
    stone = dict(skin='#bdb39d', brick=(0.68, 0.32), arch=0.62, tint=STONE, inner=0.1)
    nave_w, nave_d, nave_h, T, z0 = 9.0, 9.6, 5.6, 0.5, 2.2
    windows = [(-3.4, -2.4, 1.5, 3.4), (-0.5, 0.5, 1.5, 3.4), (2.4, 3.4, 1.5, 3.4)]
    parts += place(wall(nave_d, nave_h, T, windows, lambda x: 5.6 - 2.3 * smooth(0.6, 4.4, x) + 0.15 * math.sin(x * 4), 81, cell=0.8, bare=0.22, **stone), -nave_w / 2 + T / 2, z0, math.pi / 2)
    parts += place(wall(nave_d, nave_h, T, windows, lambda x: 5.6 - 0.8 * smooth(1.8, 4.6, x), 82, cell=0.8, bare=0.2, **stone), nave_w / 2 - T / 2, z0, -math.pi / 2)
    gable = lambda x: 8.6 - 0.66 * abs(x) * 1.0
    parts += place(wall(nave_w - 2 * T, 8.6, T, [(-0.9, 0.9, 2.0, 4.6)], gable, 83, cell=0.8, bare=0.2, **stone), 0, z0 + nave_d / 2 - T / 2, math.pi)
    parts += place(wall(nave_w - 2 * T, 8.6, T, [(-0.8, 0.8, 0, 2.6)], lambda x: gable(x) - 1.6 * smooth(1.5, 3.6, x), 84, cell=0.8, bare=0.2, **stone), 0, z0 - nave_d / 2 + T / 2, 0)
    # Tower: 4.2 m square in front of the nave.
    tw, tz = 4.2, -4.9
    ragged = [lambda x: 13.2 + 1.8 * smooth(-0.6, 1.9, x) + 0.3 * math.sin(x * 5), lambda x: 14.9 - 0.3 * math.sin(x * 4) ** 2, lambda x: 12.0 + 1.4 * smooth(1.6, -1.8, x), lambda x: 14.6 - 1.6 * smooth(-1.2, 1.8, x)]
    bell = (-0.7, 0.7, 9.6, 11.6)
    sides = [([(-0.75, 0.75, 0, 2.5), (-0.4, 0.4, 5.0, 6.6), bell], 0, tz - tw / 2 + T / 2, 0, tw), ([bell], 0, tz + tw / 2 - T / 2, math.pi, tw),
             ([(-0.35, 0.35, 5.0, 6.6), bell], -tw / 2 + T / 2, tz, math.pi / 2, tw - 2 * T), ([(-0.35, 0.35, 5.0, 6.6), bell], tw / 2 - T / 2, tz, -math.pi / 2, tw - 2 * T)]
    for k, (gaps, x, z, yaw, w) in enumerate(sides):
        parts += place(wall(w, 15, T, gaps, ragged[k], 85 + k, cell=0.8, bare=0.24, **stone), x, z, yaw)
    # Dressed stone: corner blocks, string courses and buttresses.
    trim = '#a79c86'
    for sx in (-1, 1):
        for sz in (-1, 1):
            for i in range(24):
                y = 0.24 + i * 0.48
                if y > 11.6:
                    break
                long = i % 2
                parts.append(box((0.62 if long else 0.4, 0.45, 0.4 if long else 0.62), (sx * (tw / 2 - (0.26 if long else 0.15)), y, tz + sz * (tw / 2 - (0.15 if long else 0.26))), color=mix(trim, '#c9bfa8', rng.uniform(0, 1)), bevel=0.07))
    for y in (4.2, 8.7):
        for s in (-1, 1):
            parts.append(box((tw + 0.3, 0.24, 0.3), (0, y, tz + s * (tw / 2 - 0.02)), color=trim, bevel=0.2))
            parts.append(box((0.3, 0.24, tw + 0.3), (s * (tw / 2 - 0.02), y, tz), color=trim, bevel=0.2))
    for z in (-1.9, 0.5, 3.9, 6.4):
        for s in (-1, 1):
            h = 3.6 if s > 0 or z > 0 else 2.4
            parts.append(plate([(0, 0), (0.62, 0), (0.62, h * 0.62), (0.34, h * 0.78), (0.34, h * 0.9), (0, h)], 0.55, trim, 0.03).scale(s, 1, 1).move((s * (nave_w / 2 - 0.62 + 0.3) - s * 0.28, 0, z)))
    # Roof: slates on the right half only, bare rafters on the left.
    slope = unit([4.5, -3.0, 0])
    for i in range(9):
        z = -2.2 + i * 1.08
        for s in (-1, 1):
            broken = s < 0 and i in (0, 1, 2, 5)
            end = np.array([s * 4.55, 5.45, z])
            peak = np.array([0, 8.5, z])
            parts.append(board(peak, peak + (end - peak) * (rng.uniform(0.25, 0.55) if broken else 1), 0.22, 0.14, rng, '#463c34', face=(0, 0, 1)))
    parts.append(board((0, 8.55, -2.4), (0, 8.55, 6.8), 0.24, 0.16, rng, '#463c34', face=(1, 0, 0)))
    for r in range(9):
        for i in range(12):
            z = -2.45 + i * 0.8 + (0.4 if r % 2 else 0)
            if z > 6.5 or noise([[z, r * 0.6, 3]], 2.2, 5)[0] > 0.28:
                continue
            p = np.array([0.05, 8.66, z + 0.4]) + slope * (0.35 + r * 0.6)
            parts.append(box((0.68, 0.05, 0.8), p, (0, 0, math.atan2(slope[1], slope[0]) + 0.05), mix('#4d5663', '#6b7480', rng.uniform(0, 1)), bevel=0))
    # What is left of the spire frame, and rubble at the foot.
    for s in (-1, 1):
        parts.append(board((s * 1.6, 13.0, tz + 1.5), (s * 0.7, 15.0 - (s < 0) * 0.7, tz + 0.7), 0.2, 0.16, rng, '#463c34', face=(0, 0, 1)))
    parts.append(heap(1.35, 1.3, 1.1, 7, '#8b8170').move((-3.15, 0, -3.7)))
    parts += loose_bricks(rng, [(-3.15 + math.cos(a) * r, 0.95 * (1 - r / 1.3) + 0.08, -3.7 + math.sin(a) * r) for a, r in zip(rng.uniform(0, TAU, 20), rng.uniform(0.15, 1.1, 20))], (0.55, 0.3, 0.34), STONE)
    parts += [box((0.62, 2.4, 0.09), (0.62, 1.2, tz - tw / 2 + 0.55), (0, 0.9, 0), '#5d4a37', bevel=0.1, div=(1, 4, 1))]
    g = join(parts)
    g.v[:, 1] = np.minimum(g.v[:, 1], 15)
    g = shade(g, reach=1.1, dark=0.55, edge=0.12, rays=16, ground=0)
    return soot(stained(g, 7), (0.4, 11.9, tz - 2, 1.6), (-4.4, 4.0, 4.5, 1.7))


# ------------------------------------------------------------------ wrecks

def disc_wheel(r, w, color, hub=STEEL_DARK, sides=14):
    """A road wheel standing upright, axle along X."""
    g = lathe([(r * 0.86, -w / 2), (r, -w * 0.42), (r, w * 0.42), (r * 0.86, w / 2), (r * 0.8, w * 0.3), (r * 0.42, w * 0.34), (r * 0.36, w * 0.62), (r * 0.12, w * 0.66)], sides, color, angle=35)
    g.c[:sides * 3] = lin(hub)
    return g.rot(0, 0, -math.pi / 2)


def track_links(path, width, color, closed=True, step=0.155):
    """Track shoes laid along a path in the YZ plane."""
    path = np.asarray(path, float)
    p = np.concatenate([path, path[:1]]) if closed else path
    seg = np.linalg.norm(np.diff(p, axis=0), axis=1)
    s = np.r_[0, np.cumsum(seg)]
    n = int(s[-1] / step)
    out = []
    for k in range(n):
        t = (k + 0.5) / n * s[-1]
        a, b = (np.array([np.interp(t + d, s, p[:, c]) for c in range(3)]) for d in (-step * 0.4, step * 0.4))
        d = unit(b - a)
        shoe = box((width, 0.045, step * 0.86), color=color, bevel=0)
        rib = box((width * 0.96, 0.03, step * 0.24), (0, 0.032, 0), color=color, bevel=0)
        out.append(join(shoe, rib).apply(np.stack([[1, 0, 0], np.cross(d, [1, 0, 0]), d], 1)).move((a + b) / 2))
    return out


def tank():
    rng = rng_of(91)
    parts, metal = [], []
    # Hull: a wedge-nosed tub between the tracks with a wider casemate on top.
    tub = [(-2.75, 0.62), (-2.45, 0.42), (2.5, 0.42), (2.8, 0.8), (2.8, 1.25), (-2.35, 1.25), (-2.85, 0.95)]
    parts.append(plate(tub, 1.76, PAINT, 0.03).rot(0, -math.pi / 2, 0))
    top = [(-2.2, 1.16), (2.86, 1.16), (2.8, 1.42), (2.3, 1.62), (-1.35, 1.66), (-1.62, 1.5)]
    parts.append(plate(top, 2.5, PAINT, 0.035).rot(0, -math.pi / 2, 0))
    for s in (-1, 1):
        parts.append(box((0.56, 0.035, 5.4), (s * 1.17, 1.17, 0.05), color=PAINT_DARK, bevel=0.2, div=(1, 1, 7)).warp(lambda v: v + np.c_[v[:, 0] * 0, 0.05 * np.sin(v[:, 2] * 2.6 + s) * (v[:, 2] < -0.6), v[:, 0] * 0]))
        parts.append(box((0.5, 0.03, 0.55), (s * 1.17, 1.06, -2.82), (0.55, 0, 0), PAINT_DARK, 0.2))
    # Running gear. The front wheel on the left is gone and its track lies in the mud.
    for s in (-1, 1):
        x = s * 1.19
        for i in range(6):
            if s < 0 and i == 0:
                continue
            z = -1.85 + i * 0.74
            metal.append(disc_wheel(0.31, 0.2, PAINT_DARK).scale(s, 1, 1).move((x, 0.4, z)))
        for z, r, y in ((-2.45, 0.3, 0.72), (2.46, 0.32, 0.7)):
            metal.append(disc_wheel(r, 0.24, STEEL).scale(s, 1, 1).move((x, y, z)))
            for k in range(10):
                a = k / 10 * TAU
                metal.append(box((0.08, 0.075, 0.07), (x, y + math.sin(a) * (r + 0.02), z + math.cos(a) * (r + 0.02)), (-a, 0, 0), STEEL, 0))
        for i in range(3):
            metal.append(disc_wheel(0.12, 0.16, STEEL_DARK, sides=10).scale(s, 1, 1).move((x, 0.93, -1.3 + i * 1.35)))
    loop = [(1.19, 0.045, -1.95), (1.19, 0.03, 0), (1.19, 0.045, 1.95), (1.19, 0.3, 2.68), (1.19, 0.72, 2.84), (1.19, 1.03, 2.58), (1.19, 1.05, 1.3), (1.19, 1.0, 0.7), (1.19, 1.06, 0.05), (1.19, 1.01, -0.7), (1.19, 1.06, -1.3), (1.19, 1.05, -2.5), (1.19, 0.76, -2.81), (1.19, 0.36, -2.6)]
    metal += track_links(loop, 0.44, STEEL_DARK)
    thrown = curve([(-1.19, 1.02, 2.55), (-1.19, 0.86, 2.86), (-1.2, 0.36, 2.82), (-1.2, 0.05, 2.4), (-1.18, 0.05, 1.0), (-1.2, 0.05, -0.8), (-1.28, 0.05, -1.9), (-1.2, 0.07, -2.6), (-1.24, 0.05, -2.98)], 24)
    metal += track_links(thrown, 0.44, STEEL_DARK, closed=False)
    # Turret, knocked half round, with a sagging gun.
    turret = []
    o = [(-0.78, 0.5), (-0.95, -0.1), (-0.62, -0.95), (0.62, -0.95), (0.95, -0.1), (0.78, 0.5), (0.55, 1.05), (-0.55, 1.05)]
    rings = [[(x * k, y, z * k + dz) for x, z in o] for y, k, dz in ((0, 0.96, 0), (0.04, 1.0, 0), (0.52, 0.84, 0.03), (0.56, 0.78, 0.04))]
    turret.append(loft(rings, PAINT, angle=25))
    turret.append(box((0.72, 0.42, 0.34), (0, 0.27, -0.94), color=PAINT_DARK, bevel=0.2, seg=2))
    droop = lambda t: (0.05, 0.28 - 0.42 * t * t * 0.55 - 0.12 * t, -1.05 - 1.72 * t)
    turret.append(tube([droop(t) for t in np.linspace(0, 1, 6)], [0.105, 0.092, 0.08, 0.075, 0.072, 0.07], 10, PAINT))
    tip = np.array(droop(1.0))
    turret.append(tube([tip + [0, 0.012, 0.05], tip, tip - [0, 0.05, 0.13], tip - [0, 0.1, 0.27]], [0.075, 0.105, 0.105, 0.09], 10, PAINT_DARK))
    turret.append(lathe([(0.3, 0), (0.3, 0.16), (0.27, 0.2), (0.24, 0.2), (0.22, 0.05)], 12, PAINT_DARK).move((-0.28, 0.54, 0.35)))
    turret.append(lathe([(0.24, 0), (0.24, 0.035), (0.2, 0.05)], 12, PAINT).rot(0, 0, 1.75).move((-0.56, 0.94, 0.35)))
    turret.append(box((0.5, 0.05, 0.44), (0.32, 0.58, 0.3), color=PAINT_DARK, bevel=0.3))
    turret.append(box((1.05, 0.34, 0.42), (0, 0.25, 1.2), (0.06, 0, 0), PAINT_DARK, 0.15))
    turret += bolt_heads([(math.cos(a) * 0.24 - 0.28, 0.745, math.sin(a) * 0.24 + 0.35) for a in np.arange(8) / 8 * TAU], 0.018, (0, 1, 0))
    hole = [ball(0.12, 1, (0.92, 0.27, 0.0), (0.3, 1, 1), '#0c0b0b'), tube(ring((0.9, 0.27, 0), 0.14, 0.14, 8, u=(0, 1, 0)), 0.03, 4, RUST_DARK, closed=True)]
    turret = join(turret + hole).rot(0.03, 0.42, 0.05).move((0.0, 1.66, -0.15))
    # Deck clutter: grilles, open hatch, tools, a tow cable, spare links.
    for i in range(7):
        parts.append(box((1.5, 0.035, 0.05), (0, 1.63 - i * 0.014, 1.35 + i * 0.13), (0.4, 0, 0), STEEL_DARK, 0))
    parts.append(box((0.5, 0.04, 0.46), (0.55, 1.68, -1.02), color=PAINT_DARK, bevel=0.25))
    parts.append(box((0.5, 0.46, 0.04), (-0.55, 1.9, -0.86), (0.25, 0, 0), PAINT_DARK, 0.25))
    parts.append(box((0.44, 0.02, 0.4), (-0.55, 1.665, -1.08), color='#0c0b0b', bevel=0))
    parts.append(box((0.4, 0.24, 0.85), (1.17, 1.31, 1.6), color=PAINT_DARK, bevel=0.12))
    parts.append(box((0.34, 0.3, 0.16), (-1.17, 1.34, 1.2), (0, 0.1, 0), '#6d7048', 0.15))
    parts.append(tube(curve([(-1.28, 1.24, -1.6), (-1.2, 1.25, -0.6), (-1.32, 1.24, 0.3), (-1.18, 1.25, 0.9)], 8), 0.022, 5, STEEL_DARK))
    parts.append(timber((-1.05, 1.23, -1.5), (-1.02, 1.23, 0.2), 0.02, rng, PLANK, sides=5, rows=2))
    for i in range(4):
        parts.append(box((0.38, 0.1, 0.15), (-0.62 + i * 0.41, 1.02, -2.83 + 0.0), (-0.98, 0, 0), STEEL_DARK, 0.15))
    parts += [lathe([(0.07, 0), (0.1, 0.05), (0.1, 0.12), (0.06, 0.12)], 10, STEEL).rot(-math.pi / 2).move((s * 1.05, 1.32, -2.36)) for s in (-1, 1)]
    parts.append(tube([(s * 0.72 - 0.1, 1.05 + 0.2 * k, 2.92) for s, k in ((-1, 0), (1, 0))], 0.11, 9, RUST))
    g = join(rusty(subdivide_long(join(parts), 0.8), 0.3, 0.7, 2), rusty(join(metal), 0.55, 0.5, 3), rusty(subdivide_long(turret, 0.6), 0.28, 0.6, 4))
    g.v[:, 1] *= 2.6 / g.v[:, 1].max()
    g.v[:, 0] = np.clip(g.v[:, 0], -1.47, 1.47)
    g = shade(g, reach=0.5, dark=0.62, edge=0.2, rays=20, ground=0)
    return soot(g, (0.2, 1.7, 1.7, 1.25), (0.85, 1.95, -0.3, 0.55), (-0.55, 1.7, -1.05, 0.55), (-1.2, 0.5, -1.9, 0.6))


def field_gun():
    rng = rng_of(93)
    parts = []
    # Shield: two layers of angled plate with a slot for the barrel.
    for x0, x1, k in ((-0.95, -0.13, -1), (0.13, 0.95, 1)):
        o = [(x0, 0.42), (x1, 0.42), (x1, 1.24 if k < 0 else 1.4), (x0 + (0.0 if k > 0 else 0.12), 1.4 if k > 0 else 1.24)]
        o = [(-0.95, 0.42), (-0.13, 0.42), (-0.13, 1.4), (-0.78, 1.4), (-0.95, 1.2)]
        g = plate([(x * -k, y) for x, y in o] if k > 0 else o, 0.022, PAINT, 0.005, 25)
        parts.append(g.warp(lambda v: v + np.c_[v[:, 0] * 0, v[:, 0] * 0, 0.16 * smooth(0.45, 0.95, abs(v[:, 0])) + 0.18 * (v[:, 1] - 0.42)]).move((0, 0, -0.52)))
    parts.append(box((0.3, 0.3, 0.022), (0, 0.55, -0.5), color=PAINT, bevel=0.1))
    parts += bolt_heads([(s * x, y, -0.53 + 0.18 * (y - 0.42) + 0.16 * float(smooth(0.45, 0.95, x))) for s in (-1, 1) for x in (0.22, 0.6) for y in (0.52, 0.9, 1.28)], 0.016, (0, 0, -1))
    # Barrel and cradle.
    b = lambda z: (0, 0.86 + 0.02 * (-z), z)
    parts.append(tube([b(0.62), b(0.6), b(0.3), b(0.28), b(-0.55), b(-0.6), b(-1.36), b(-1.38), b(-1.5)], [0.1, 0.115, 0.115, 0.088, 0.075, 0.064, 0.05, 0.075, 0.07], 10, PAINT))
    parts.append(tube([(0, 0.87 + 0.028, -1.49), (0, 0.87 + 0.028, -1.503)], 0.045, 8, '#0c0b0b'))
    parts.append(box((0.2, 0.22, 0.24), (0, 0.85, 0.55), color=STEEL, bevel=0.15))
    parts.append(tube([(0, 0.71, 0.3), (0, 0.72, -0.72)], 0.055, 8, PAINT_DARK))
    parts.append(box((0.34, 0.2, 0.5), (0, 0.6, -0.1), color=PAINT_DARK, bevel=0.15))
    # Wheels, one of them toed out on a bent axle.
    for s in (-1, 1):
        rim = lathe([(0.36, -0.06), (0.4, -0.07), (0.42, -0.03), (0.42, 0.03), (0.4, 0.07), (0.36, 0.06)], 18, STEEL_DARK, closed=True)
        disc = lathe([(0.37, -0.02), (0.2, 0.0), (0.12, 0.05), (0.05, 0.08), (0.05, -0.05), (0.2, -0.03)], 12, PAINT, closed=True, angle=30)
        holes = [loft([ring((math.cos(a) * 0.27, -0.045, math.sin(a) * 0.27), 0.05, 0.05, 6), ring((math.cos(a) * 0.27, 0.02, math.sin(a) * 0.27), 0.05, 0.05, 6)], '#1a1917') for a in np.arange(6) / 6 * TAU]
        parts.append(join([rim, disc] + holes).rot(0, 0, -math.pi / 2 * s).rot(0, 0.09 * (s > 0), -0.08 * (s > 0)).move((s * 0.72, 0.42, -0.12)))
    parts.append(tube([(-0.72, 0.44, -0.12), (0.72, 0.42, -0.12)], 0.045, 8, STEEL))
    # Split trail with spades.
    for s in (-1, 1):
        a, e = np.array([s * 0.16, 0.5, 0.05]), np.array([s * 0.62, 0.1, 1.4])
        parts.append(tube([a, a + (e - a) * 0.5, e], [(0.05, 0.07), (0.045, 0.06), (0.04, 0.05)], 6, PAINT, box=0.8))
        parts.append(box((0.3, 0.26, 0.03), e + [0, -0.02, 0.05], (0.4, s * 0.3, 0), STEEL, 0.1))
        parts.append(tube([e + [0, 0.04, -0.2], e + [s * 0.02, 0.16, -0.14], e + [s * 0.02, 0.16, 0.0], e + [0, 0.04, 0.04]], 0.014, 5, STEEL))
    parts.append(lathe([(0.09, -0.012), (0.1, 0), (0.09, 0.012), (0.075, 0)], 12, STEEL, closed=True).rot(0, 0, math.pi / 2).move((-0.26, 0.85, 0.22)))
    parts.append(box((0.05, 0.12, 0.09), (-0.2, 1.05, 0.2), color=STEEL_DARK, bevel=0.2))
    g = rusty(subdivide_long(join(parts), 0.4), 0.33, 0.35, 5)
    return shade(g, reach=0.3, dark=0.58, edge=0.22, ground=0)


def truck():
    """An army truck burnt down to its steel: bare rims, no glass, a few hoops over the bed."""
    rng = rng_of(95)
    parts, black = [], '#4a3a30'
    for s in (-1, 1):
        parts.append(box((0.1, 0.17, 5.2), (s * 0.42, 0.68, 0.05), color=RUST_DARK, bevel=0.1, div=(1, 1, 5)))
    for z in (-1.7, -0.3, 0.9, 2.3):
        parts.append(box((0.9, 0.1, 0.1), (0, 0.68, z), color=RUST_DARK, bevel=0.1))
    # Bonnet, radiator, wings.
    parts.append(plate([(-0.48, 0.8), (0.48, 0.8), (0.5, 1.22), (0.34, 1.42), (-0.34, 1.42), (-0.5, 1.22)], 1.25, RUST, 0.03).move((0, 0, -1.95)))
    parts.append(box((0.94, 0.66, 0.07), (0, 1.08, -2.6), color=RUST_DARK, bevel=0.15))
    parts += [box((0.05, 0.54, 0.04), (-0.36 + i * 0.12, 1.08, -2.64), color='#2a2522', bevel=0) for i in range(7)]
    for s in (-1, 1):
        arc = curve([(s * 0.8, 0.62, -2.68), (s * 0.8, 1.02, -2.5), (s * 0.8, 1.12, -2.05), (s * 0.8, 0.95, -1.55), (s * 0.82, 0.62, -1.2), (s * 0.84, 0.6, -0.6)], 11)
        parts.append(tube(arc, (0.27, 0.018), 8, RUST, box=0.9, up=(0, 1, 0), angle=60))
        parts.append(lathe([(0.03, 0), (0.11, 0.05), (0.12, 0.12), (0.1, 0.12), (0.08, 0.05)], 10, RUST_DARK).rot(-math.pi / 2).move((s * 0.62, 1.12, -2.58)))
        # Cab doors.
        door = plate([(-0.45, 0.0), (0.45, 0.0), (0.45, 0.62), (-0.45, 0.62)], 0.05, RUST, 0.012)
        posts = [box((0.05, 0.66, 0.05), (x, 0.95, 0), color=RUST, bevel=0.1) for x in (-0.42, 0.42)] + [box((0.89, 0.05, 0.05), (0, 1.28, 0), color=RUST, bevel=0.1)]
        d = join([door] + posts)
        parts.append(d.rot(0, math.pi / 2, 0).move((s * 0.86, 0.84, -0.88)))
    parts.append(box((1.74, 0.66, 0.05), (0, 1.17, -1.34), color=RUST_DARK, bevel=0.1))
    for s in (-1, 1):
        parts.append(box((0.06, 0.66, 0.06), (s * 0.84, 1.82, -1.32), (-0.05, 0, 0), RUST, 0.1))
    parts.append(box((0.05, 0.6, 0.04), (0, 1.82, -1.34), color=RUST, bevel=0.1))
    parts.append(box((1.76, 1.3, 0.05), (0, 1.5, -0.4), color=RUST, bevel=0.1, div=(3, 3, 1)))
    roof = box((1.8, 0.05, 1.02), (0, 2.16, -0.88), color=RUST, bevel=0.2, div=(5, 1, 4))
    roof.v[:, 1] += 0.06 * np.cos(roof.v[:, 0] * 1.6) - 0.16 * np.exp(-((roof.v[:, 0] - 0.3) ** 2 + (roof.v[:, 2] + 0.9) ** 2) / 0.08)
    parts.append(roof)
    parts += [box((1.5, 0.1, 0.42), (0, 1.02, -0.72), color='#2a2522', bevel=0.2), tube(ring((-0.42, 1.42, -1.05), 0.19, 0.19, 12, v=(0, 0.35, 0.94)), 0.014, 5, STEEL_DARK, closed=True), tube([(-0.42, 1.42, -1.05), (-0.42, 1.12, -1.28)], 0.02, 5, STEEL_DARK)]
    # Load bed with charred boards and bent canvas hoops.
    for i in range(8):
        if i in (2, 5):
            continue
        parts.append(board((-0.98 + i * 0.28, 0.86, -0.25 + rng.uniform(0, 0.1)), (-0.98 + i * 0.28, 0.86, 2.7 - (rng.uniform(0.3, 1.2) if i in (3, 6) else 0)), 0.25, 0.04, rng, '#3a302a', face=(0, 1, 0)))
    for s in (-1, 1):
        for y in (1.0, 1.24):
            parts.append(board((s * 1.06, y, -0.25), (s * 1.06, y, 2.72 if s > 0 or y < 1.1 else 1.4), 0.2, 0.035, rng, '#40342c', face=(s, 0, 0)))
        parts += [box((0.05, 0.6, 0.06), (s * 1.08, 1.08, z), color=RUST_DARK, bevel=0) for z in (-0.2, 0.75, 1.7, 2.66)]
    for z, lean in ((-0.15, 0.0), (0.8, 0.1), (1.75, -0.22)):
        hoop = [(-1.05, 1.3, z), (-1.05, 1.95, z + lean * 0.6), (-0.85, 2.27, z + lean), (0, 2.36, z + lean), (0.85, 2.27, z + lean), (1.05, 1.95, z + lean * 0.6), (1.05, 1.3, z)]
        parts.append(tube(curve(hoop, 13), 0.02, 5, RUST_DARK))
    # Bare rims; the front left one has collapsed.
    for s in (-1, 1):
        for z, twin in ((-2.0, False), (1.25, True), (2.05, True)):
            low = s < 0 and z < 0
            for off in ((0, 0.24) if twin else (0,)):
                rim = lathe([(0.26, -0.11), (0.31, -0.12), (0.31, -0.09), (0.27, -0.06), (0.27, 0.06), (0.31, 0.09), (0.31, 0.12), (0.26, 0.11), (0.2, 0.02), (0.07, 0.05), (0.07, -0.02), (0.2, -0.03)], 14, RUST, closed=True, angle=30)
                parts.append(rim.rot(0, 0, -math.pi / 2 * s).rot(0, 0, 0.3 if low else 0).move((s * (0.86 - off), 0.31, z)))
        parts.append(heap(0.3, 0.34, 0.05, 9, '#1d1b1a', 10).move((s * 0.86, 0, -2.0)))
    for z in (-2.0, 1.25, 2.05):
        parts.append(tube([(-0.8, 0.33, z), (0.8, 0.33, z)], 0.05, 6, RUST_DARK))
    parts.append(box((1.5, 0.14, 0.08), (0, 0.66, -2.74), color=RUST_DARK, bevel=0.2, div=(5, 1, 1)).warp(lambda v: v + np.c_[v[:, 0] * 0, v[:, 0] * 0, 0.1 * (v[:, 0] > 0.4) * (v[:, 0] - 0.4)]))
    g = rusty(subdivide_long(join(parts), 0.7), 0.42, 0.45, 6, '#a5683f')
    g = shade(g, reach=0.45, dark=0.62, edge=0.2, rays=20, ground=0)
    return soot(g, (0, 1.2, -1.9, 0.9), (0.2, 1.1, -0.7, 0.8), (-0.3, 1.0, 1.4, 1.0))


# ------------------------------------------------------------------ trees and poles

def dead_tree(seed):
    rng = rng_of(seed)
    a = np.arange(11) / 11 * TAU
    roots = np.clip(np.sin(a * 2.5 + seed), 0.1, 1)
    bend = rng.uniform(-0.05, 0.05, 2)
    parts, rings = [], []
    for y in (-0.4, 0, 0.18, 0.5, 1.2, 2.4, 3.6, 4.7):
        r = 0.22 * (1.05 - 0.09 * y) + 0.24 * roots * math.exp(-max(0, y + 0.1) * 4)
        r = r * (1 + 0.07 * np.sin(a * 3 + y * 2))
        rings.append(np.c_[np.cos(a) * r + bend[0] * y, np.full(11, y), np.sin(a) * r + bend[1] * y])
    # The top is shot off: long splinters on one side.
    tall = 0.25 + 1.05 * np.clip(np.cos(a - 1.2), 0, 1) ** 2 * rng.uniform(0.6, 1.1, 11) + rng.uniform(0, 0.25, 11)
    top = rings[-1].copy()
    top[:, 1] += tall
    top[:, [0, 2]] = top[:, [0, 2]] * 0.86 + np.array(bend) * 4.7 * 0.14
    inner = top * [0.6, 1, 0.6] + np.array([bend[0], 0, bend[1]]) * 4.7 * 0.4 - np.c_[a * 0, tall * 0.75 + 0.1, a * 0]
    g = loft(rings + [top, inner], '#3b332e', angle=50)
    n = 11 * len(rings)
    ridge = np.tile(rng.uniform(0.65, 1.35, 11), len(rings))
    g.c[:n] *= ridge[:, None]
    g.c[n:] = lin('#a4845d')
    parts.append(g)
    for k in range(7):
        y, t = rng.uniform(1.7, 4.6), k * 2.4 + rng.uniform(-0.4, 0.4)
        d = np.array([math.cos(t), rng.uniform(0.15, 0.6), math.sin(t)])
        base = np.array([bend[0] * y, y, bend[1] * y])
        length = rng.uniform(0.6, 1.5) * (1.2 - y / 7)
        path = curve([base + d * 0.05, base + d * length * 0.5, base + d * length + [0, rng.uniform(-0.1, 0.3), 0]], 4)
        parts.append(tube(path, [0.075, 0.055, 0.036, 0.014], 6, '#3b332e'))
        if k % 2 == 0:
            e = path[2]
            parts.append(tube([e, e + unit(d + rng.normal(size=3) * 0.6) * 0.4], [0.026, 0.008], 4, '#3b332e'))
    g = shade(join(parts), reach=0.3, dark=0.5, edge=0.2, ground=0)
    return g.tone(lambda v: 0.55 + 0.6 * smooth(-0.3, 0.5, noise(v * [1, 0.25, 1], 0.5, seed)))


def pole():
    rng = rng_of(97)
    parts = [timber((0, -0.6, 0), (0.05, 6.97, 0.03), 0.12, rng, '#6d5a48', sides=9, rows=6, rough=0.04, taper=0.7)]
    parts.append(board((-0.85, 6.32, -0.11), (0.95, 6.44, -0.11), 0.12, 0.09, rng, PLANK_OLD))
    parts.append(board((-0.32, 5.98, -0.1), (-0.02, 6.3, -0.1), 0.05, 0.03, rng, STEEL_DARK))
    parts.append(board((0.4, 5.98, -0.1), (0.1, 6.3, -0.1), 0.05, 0.03, rng, STEEL_DARK))
    for x in (-0.72, -0.36, 0.42, 0.8):
        y = 6.38 + x * 0.066
        parts.append(tube([(x, y, -0.11), (x, y + 0.17, -0.11)], 0.012, 5, STEEL))
        parts.append(lathe([(0.02, 0.0), (0.048, 0.02), (0.05, 0.055), (0.034, 0.065), (0.042, 0.1), (0.02, 0.125)], 8, '#dfe6e2').move((x, y + 0.1, -0.11)))
    parts.append(tube(curve([(0.8, 6.57, -0.11), (0.98, 6.1, -0.2), (0.7, 5.0, -0.34), (0.86, 3.9, -0.3), (0.72, 3.3, -0.42)], 10), 0.009, 4, STEEL_DARK))
    parts.append(tube(curve([(-0.72, 6.5, -0.11), (-1.0, 6.2, -0.05), (-0.92, 5.6, 0.05)], 6), 0.009, 4, STEEL_DARK))
    for i in range(5):
        s = -1 if i % 2 else 1
        parts.append(tube([(s * 0.09, 1.5 + i * 0.42, 0.02), (s * 0.22, 1.52 + i * 0.42, 0.02)], 0.012, 4, STEEL))
    return shade(join(parts), reach=0.25, dark=0.5, edge=0.16, ground=0)


def screen():
    """The barrier again, knocked together from planks. Same size and the same two gaps as screen0."""
    rng = rng_of(99)
    parts = []

    def row(y0, y1, x0, x1, z, seed_gap=0.0):
        parts.append(board((x0 - (rng.uniform(0, 0.04) if x0 < -1.4 else 0), (y0 + y1) / 2, z), (x1 + (rng.uniform(0, 0.04) if x1 > 1.4 else 0), (y0 + y1) / 2, z), y1 - y0, 0.045, rng, rng.choice([PLANK, PLANK_OLD, '#8f7657']), split=0.12))
    full = [(-0.3, -0.05), (-0.045, 0.19), (0.53, 0.71), (0.715, 0.89), (1.17, 1.33), (1.335, 1.5)]
    for z in (-0.055, 0.055):
        for y0, y1 in full:
            row(y0, y1, -1.5, 1.5, z + rng.uniform(-0.006, 0.006))
        for (gap, low, high), n in zip(GAPS, (2, 1)):
            for k in range(n):
                step = (high - low) / n
                for s in (-1, 1):
                    row(low + step * k + 0.002, low + step * (k + 1) - 0.002, *sorted((s * (gap + 0.02), s * 1.5)), z)
    for x in (-1.32, -0.7, 0.7, 1.32):
        for z in (-0.1, 0.1):
            parts.append(board((x + rng.uniform(-0.02, 0.02), -0.3, z), (x + rng.uniform(-0.02, 0.02), rng.uniform(1.42, 1.54), z), 0.1, 0.04, rng, PLANK_OLD, face=(0, 0, np.sign(z))))
    for s in (-1, 1):
        parts.append(board((s * 0.78, 0.0, 0.1), (s * 1.42, 0.98, 0.1), 0.09, 0.035, rng, PLANK, face=(0, 0, 1)))
    ys = [(a + b) / 2 for a, b in full]
    parts += bolt_heads([(x + rng.uniform(-0.02, 0.02), y, z * 0.121) for x in (-1.32, -0.7, 0.7, 1.32) for y in ys for z in (-1, 1)], 0.01, (0, 0, -1))
    return shade(join(parts), reach=0.2, dark=0.62, edge=0.18, ground=0)


def build():
    start()
    models = {
        'sandbags': sandbags(), 'sandbag_nest': sandbag_nest(), 'hedgehog': hedgehog(), 'wire': wire(), 'trench_wall': trench_wall(), 'duckboard': duckboard(),
        'crate': shade(join(crate()), reach=0.25, dark=0.6, edge=0.18, ground=0), 'ammo_box': ammo_box(), 'barrel': barrel(),
        'wall_window': ruin('window'), 'wall_door': ruin('door'), 'wall_broken': ruin('broken'), 'rubble': rubble(), 'bunker': bunker(),
        'tank': tank(), 'field_gun': field_gun(), 'truck': truck(), 'church': church(), 'house': house(),
        'dead_tree0': dead_tree(1), 'dead_tree1': dead_tree(2), 'pole': pole(), 'screen1': screen(),
    }
    for name, g in models.items():
        add(name, g)
    save('battlefield')


if __name__ == '__main__':
    build()
