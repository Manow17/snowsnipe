"""The snowy forest: spruces, bushes, ferns, grass, rocks, logs, shelters and the peek-through barrier.

Foliage is cards cut out of one painted atlas (foliage.png). Every shape in the atlas is modelled here too.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *

SIZE = 1024
# Atlas cells in pixels: x, y (from the top), width, height. Stems start in the middle of the left edge.
CELLS = {
    'bough0': (0, 0, 512, 256), 'bough1': (512, 0, 512, 256), 'bough2': (0, 256, 512, 256), 'snow0': (512, 256, 512, 256),
    'leaf0': (0, 512, 256, 256), 'leaf1': (256, 512, 256, 256), 'snow1': (512, 512, 512, 256),
    'frond': (0, 768, 512, 192), 'clump': (512, 768, 256, 256), 'white': (960, 960, 64, 64),
}
MOSS, NEEDLE, CROWN = lin('#7f9a45'), lin('#467a56'), lin('#4f8577')
BARK, BARK_DARK = lin('#6b5142'), lin('#3d2d28')
SNOW, SNOW_SHADE = lin('#f3f7fb'), lin('#a9bfdb')
WOOD = lin('#b98d5f')


def uv(cell, u, v):
    """Atlas coordinates; u runs along the cell and v from bottom to top, both 0..1."""
    x, y, w, h = CELLS[cell]
    return np.c_[(x + 2 + np.asarray(u) * (w - 4)) / SIZE, 1 - (y + h - 2 - np.asarray(v) * (h - 4)) / SIZE]


WHITE = uv('white', [0.5], [0.5])[0]


# ------------------------------------------------------------------ the painted atlas

def blade(at, angle, length, width, base, tip, z, bend=0.0):
    """A pointed leaf with one light and one dark half, like a brush stroke."""
    s = np.array([0, 0.3, 0.68, 1.0])
    half = np.array([0.35, 1.0, 0.72, 0.0]) * width
    a = angle + bend * s
    x, y = np.cos(a) * s * length, np.sin(a) * s * length
    nx, ny = -np.sin(a), np.cos(a)
    mid = np.c_[x, y]
    side = np.c_[nx, ny] * half[:, None]
    v = np.concatenate([mid, mid + side, mid - side]) + at
    f = [(i, i + 1, i + 5, i + 4) for i in range(3)] + [(i + 1, i, i + 8, i + 9) for i in range(3)]
    g = Geo(np.c_[v, np.full(12, z)], f)
    t = np.tile(s, 3)[:, None]
    g.shade = lin(base) * (1 - t) + lin(tip) * t
    g.shade[4:8] *= 1.1
    g.shade[8:] *= 0.86
    return g


def disc(at, r, color, z, sides=18, wobble=0.0, seed=0):
    a = np.arange(sides) / sides * TAU
    k = r * (1 + wobble * np.sin(a * 3 + seed) + wobble * 0.6 * np.sin(a * 5 + seed * 2.3))
    v = np.c_[at[0] + np.cos(a) * k, at[1] + np.sin(a) * k, np.full(sides, z)]
    return Geo(v, [tuple(range(sides))], color)


DEEP, MID, LIT = np.array([0.13, 0.2, 0.21]), np.array([0.44, 0.55, 0.42]), np.array([1.0, 0.97, 0.5])


def paint_bough(rng, twigs=13, fan=0.225):
    """Seen from above: a stem with feathery side twigs, dark inside and sunlit at the tips."""
    out, z = [], 0.0
    for layer, (reach, low, high) in enumerate([(1.0, DEEP * 0.8, MID * 0.7), (0.9, DEEP, MID * 1.1), (0.72, MID * 0.75, LIT)]):
        for i in range(twigs):
            t = (i + 0.35 + rng.uniform(-0.25, 0.25)) / twigs * 0.93
            for side in (1, -1):
                angle = side * (1.08 - 0.62 * t + rng.uniform(-0.1, 0.1))
                length = fan * reach * (0.42 + 0.95 * math.sin(math.pi * min(1, t * 0.92 + 0.16) ** 0.85)) * rng.uniform(0.8, 1.12)
                root = np.array([t, 0])
                out.append(blade(root, angle, length, 0.006, low, low * 1.2, z - 1e-5))
                steps = 7
                for k in range(steps):
                    s = (k + 0.4) / steps
                    at = root + np.array([math.cos(angle), math.sin(angle)]) * length * s * 0.86
                    for fork in (1, -1):
                        z += 1e-5
                        glow = smooth(0.1, 1.0, s) * rng.uniform(0.6, 1.0)
                        tip = low * (1 - glow) + high * glow
                        out.append(blade(at, angle + fork * rng.uniform(0.25, 0.62) - side * 0.12, rng.uniform(0.05, 0.075), rng.uniform(0.008, 0.0125),
                                         low * rng.uniform(0.7, 1), tip * rng.uniform(0.85, 1.1), z, bend=-side * 0.25))
                z += 1e-5
                end = root + np.array([math.cos(angle), math.sin(angle)]) * length * 0.8
                out.append(blade(end, angle, 0.06, 0.011, low, high, z, bend=-side * 0.2))
        for k in range(16):
            t = k / 16 * 0.93
            for side in (1, -1):
                z += 1e-5
                out.append(blade((t, 0), side * rng.uniform(0.15, 0.5), rng.uniform(0.06, 0.085), 0.011, low, (low + high) * 0.6, z))
        z += 0.01
    return join(out)


def snow_blobs(spots):
    """Overlapping discs, stepped from a blue rim to a white middle, so the pillow looks thick."""
    steps = [(0, SNOW_SHADE * 0.8), (0.01, mix(SNOW_SHADE, SNOW, 0.3)), (0.022, mix(SNOW_SHADE, SNOW, 0.7)), (0.038, SNOW)]
    return join([disc((x + d * 0.3, y + d * 0.3), max(r - d, 0.004), color, k * 0.01 + i * 1e-5, wobble=0.05, seed=i)
                 for k, (d, color) in enumerate(steps) for i, (x, y, r) in enumerate(spots)])


def paint_snow(rng, lobes=11):
    """A long drooping pillow of snow with scalloped edges."""
    spots = []
    for i in range(lobes):
        t = i / (lobes - 1)
        w = 0.15 * math.sin(math.pi * (0.14 + 0.8 * t) ** 0.8) + 0.01
        x = 0.11 + t * 0.82
        spots += [(x + rng.uniform(-0.02, 0.02), side * w * rng.uniform(0.75, 1.15), rng.uniform(0.05, 0.072) * (1.1 - 0.4 * t)) for side in (1, -1)]
        spots.append((x, 0, 0.05 + w * 0.6))
    return snow_blobs(spots)


def paint_clump(rng):
    """A round dollop of snow for bushes, ferns and grass."""
    return snow_blobs([(0.5 + math.cos(a) * 0.24, math.sin(a) * 0.22, rng.uniform(0.15, 0.21)) for a in np.arange(9) / 9 * TAU] + [(0.5, 0, 0.3)])


def paint_leaves(rng, count=78):
    out, z = [], 0.0
    for a in np.arange(7) / 7 * TAU + 0.3:
        out.append(blade((0.5, 0), a, 0.4, 0.007, (0.3, 0.2, 0.14), (0.36, 0.26, 0.17), -0.01))
    for i in range(count):
        t = i / count
        r = 0.37 * (1 - t) ** 0.55 + 0.01
        a = i * 2.39996 + rng.uniform(-0.3, 0.3)
        z += 1e-4
        low, high = DEEP * (0.75 + 0.6 * t), MID * (1 - t) * 0.85 + np.array([1, 1, 0.62]) * t
        at = np.array([0.5 + math.cos(a) * r * 0.72, math.sin(a) * r * 0.72])
        out.append(blade(at, a + rng.uniform(-0.6, 0.6), rng.uniform(0.15, 0.21), rng.uniform(0.034, 0.05), low, high * rng.uniform(0.85, 1.08), z, bend=rng.uniform(-0.4, 0.4)))
    return join(out)


def paint_frond(rng, pairs=17):
    out, z = [blade((0, 0), 0, 0.97, 0.006, (0.4, 0.42, 0.25), (0.7, 0.8, 0.4), 0.05)], 0.0
    for i in range(pairs):
        t = (i + 0.5) / pairs
        for side in (1, -1):
            z += 1e-4
            length = 0.172 * (0.35 + 0.95 * math.sin(math.pi * (0.2 + 0.74 * t))) * rng.uniform(0.9, 1.06)
            out.append(blade((t * 0.95, 0), side * (1.18 - 0.45 * t), length, 0.019 * (1.15 - 0.5 * t), DEEP * 1.25, mix(MID, LIT, 0.35 + 0.55 * t), z, bend=-side * 0.35))
    return join(out)


def paint_atlas():
    rng = np.random.default_rng(11)
    art = {'bough0': paint_bough(rng), 'bough1': paint_bough(rng, 11, 0.235), 'bough2': paint_bough(rng, 15, 0.2),
           'snow0': paint_snow(rng), 'snow1': paint_snow(rng, 9), 'leaf0': paint_leaves(rng), 'leaf1': paint_leaves(rng, 64),
           'frond': paint_frond(rng), 'clump': paint_clump(rng), 'white': Geo([(0, -.5, 0), (1, -.5, 0), (1, .5, 0), (0, .5, 0)], [(0, 1, 2, 3)])}
    start()
    for name, g in art.items():
        x, y, w, h = CELLS[name]
        g.v = g.v * [w - 4, w - 4, 1] * ([1, 1, 1] if name == 'white' else [0.94, 0.94, 1]) + [x + 2 + (0 if name == 'white' or h != w else w * 0.03), SIZE - y - h / 2, 0]
        me = bpy.data.meshes.new(name)
        me.from_pydata(g.v.tolist(), [], g.f)
        faces = np.repeat(np.arange(len(g.f)), [len(p) for p in g.f])
        rgb = g.c[faces] * g.shade[np.concatenate(g.f).astype(int)]
        me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER').data.foreach_set('color', np.c_[rgb, np.ones(len(rgb))].ravel())
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        m = bpy.data.materials.get('ink') or bpy.data.materials.new('ink')
        if not m.node_tree.nodes.get('glow'):
            m.node_tree.nodes.clear()
            glow, out = m.node_tree.nodes.new('ShaderNodeEmission'), m.node_tree.nodes.new('ShaderNodeOutputMaterial')
            glow.name = 'glow'
            tint = m.node_tree.nodes.new('ShaderNodeVertexColor')
            tint.layer_name = 'Color'
            m.node_tree.links.new(tint.outputs[0], glow.inputs[0])
            m.node_tree.links.new(glow.outputs[0], out.inputs[0])
        me.materials.append(m)
    scene = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type, cam.data.ortho_scale, cam.location = 'ORTHO', SIZE, (SIZE / 2, SIZE / 2, 50)
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = 'CYCLES'
    scene.cycles.samples, scene.cycles.use_denoising, scene.cycles.max_bounces = 32, False, 0
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    scene.render.film_transparent = True
    scene.view_settings.view_transform = 'Standard'
    scene.render.image_settings.color_mode = 'RGBA'
    path = OUT / 'foliage.png'
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    bleed(path)


def bleed(path):
    """Spreads colour past the cut-out edges, so no dark fringe shows when the texture is shrunk."""
    img = bpy.data.images.load(str(path))
    px = np.empty(SIZE * SIZE * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(SIZE, SIZE, 4)
    known = px[..., 3] > 0.5
    rgb = np.where(known[..., None], px[..., :3], 0)
    for _ in range(24):
        total, count = np.zeros_like(rgb), np.zeros(known.shape)
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            total += np.roll(rgb, step, axis) * np.roll(known, step, axis)[..., None]
            count += np.roll(known, step, axis)
        new = ~known & (count > 0)
        rgb[new] = total[new] / count[new][:, None]
        known |= new
    rgb[~known] = rgb[known].mean(0)
    px[..., :3] = rgb
    bpy.data.images.remove(img)
    write_png(path, px[::-1])


# ------------------------------------------------------------------ foliage cards

def card(spine, across, width, cell, color, *, columns=(-1, 0, 1), sag=0.0, arch=0.0, snow=0.0, sway=(0, 1), up=0.75, half=None):
    """A strip of atlas along a spine. sag folds the sides down like a roof, arch rounds the middle up."""
    spine = np.asarray(spine, float)
    k = len(spine)
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(spine, axis=0), axis=1))]
    t /= t[-1]
    width = np.broadcast_to(width, k)
    col = np.asarray(columns, float)
    v = np.concatenate([spine + np.outer(width * c, across) + np.outer(width * (arch * (1 - c * c) - sag * abs(c)), (0, 1, 0)) for c in col])
    n = len(col)
    g = Geo(v, [(j * k + i, j * k + i + 1, (j + 1) * k + i + 1, (j + 1) * k + i) for j in range(n - 1) for i in range(k - 1)], color)
    lo, hi = half or (0, 1)
    g.uv = np.concatenate([uv(cell, t, np.full(k, lo + (hi - lo) * (c + 1) / 2)) for c in col])
    g.shade *= np.tile(0.66 + 0.62 * t, n)[:, None] if snow < 1 else 1
    g.uv1 = np.c_[np.tile(np.broadcast_to(snow, k), n), np.tile(sway[0] + (sway[1] - sway[0]) * t, n)]
    out = unit(np.cross(across, (0, 1, 0)))
    if out @ (spine[-1] - spine[0]) < 0:
        out = -out
    g.n = unit(np.concatenate([np.outer(np.ones(k), out * 0.62 + np.array([0, up, 0]) + np.asarray(across) * c * 0.5) for c in col]))
    up_side = g.face_normals() @ np.array([0, 1, 0])
    g.f = [p[::-1] if d < 0 else p for p, d in zip(g.f, up_side)]
    return g


def bark(g, snow=0.0):
    """Marks solid parts of a plant: white texel, no sway."""
    g.uv[:] = WHITE
    g.uv1[:] = (snow, 0)
    return g


def trunk(rng, height, r, sides, rings, flare=0.5):
    """Tapered and a little crooked, with rounded roots gripping the ground."""
    a = np.arange(sides) / sides * TAU
    roots = np.clip(np.sin(a * 5 / 2 + rng.uniform(0, 6)) ** 2, 0.15, 1) if sides > 7 else np.full(sides, 0.6)
    lean = rng.uniform(-0.012, 0.012, 2)
    out = []
    for y in rings:
        t = max(0, y / height)
        rad = r * (1.06 - 1.0 * t ** 1.1) + r * flare * 2.2 * roots * math.exp(-max(0, y + 0.1) * 3.2)
        out.append(np.c_[np.cos(a) * rad + lean[0] * y, np.full(sides, y), np.sin(a) * rad + lean[1] * y])
    g = loft(out, angle=60)
    ridge = np.tile(rng.uniform(0.7, 1.2, sides), len(g.f) // sides + 1)[:len(g.f)]
    g.paint(lambda c, n: mix(BARK_DARK, BARK, 0.6) * ridge[:, None])
    g.tone(lambda v: 0.6 + 0.5 * smooth(0, 2.4, v[:, 1]))
    return bark(g)


def bough(rng, angle, y, length, width, tint, *, rise, droop, curl, snow, near, sway=1.0, root=0.0):
    """One branch: a roof of needles, more needles hanging under it, and a thick pillow of snow on top."""
    out_dir, across = np.array([math.cos(angle), 0, math.sin(angle)]), np.array([-math.sin(angle), 0, math.cos(angle)])
    rows = [0, 0.3, 0.58, 0.8, 1] if near else [0, 0.55, 1]
    twist = rng.uniform(-0.12, 0.12)

    def spine(ts, lift=0.0):
        return np.array([out_dir * (root + length * t) + across * twist * length * t * t
                         + np.array([0, y + length * (rise * t - droop * t ** 1.8 + curl * t ** 3.2) + lift, 0]) for t in ts])
    cell = f'bough{rng.integers(3)}'
    shape = np.interp(rows, [0, 0.3, 0.7, 1], [0.8, 1, 1, 0.9]) * width
    parts = [card(spine(rows), across, shape, cell, tint, sag=0.62, snow=0.25 * snow, sway=(0.05, sway))]
    if near:
        # A second, darker card hangs straight down from the stem and fills the side view.
        under = card(spine(rows[:4] + [0.97], -0.02), (0, -1, 0), shape * 0.62, f'bough{rng.integers(3)}', tint * 0.72, columns=(0, 1), sway=(0.05, sway), half=(0, 1))
        under.n = unit(np.tile(out_dir * 0.7 + np.array([0, 0.5, 0]), (len(under.v), 1)))
        parts.append(under)
    if snow > 0.05:
        ts = [0.05, 0.36, 0.7, 0.94] if near else [0.08, 0.9]
        cap = card(spine(ts, 0.012), across, np.interp(ts, [0, 0.4, 1], [0.76, 1, 0.84]) * width * snow, f'snow{rng.integers(2)}', '#ffffff',
                   columns=(-1, -0.45, 0.45, 1) if near else (-1, 0, 1), sag=0.6, arch=0.4 if near else 0.3, snow=1, sway=(0.05, sway), up=1.1)
        parts.append(cap)
    return parts


def spruce(seed, near=True):
    rng = np.random.default_rng(seed)
    height, low, top = 12.0, 2.35 + rng.uniform(0, 0.25), 11.35
    reach = rng.uniform(2.45, 2.85)
    parts = [trunk(rng, height, 0.368, 14 if near else 5, [-0.6, 0, 0.16, 0.38, 0.75, 1.4, 2.6, 5, 8, 10.6, 11.8] if near else [-0.6, 0.1, 0.6, 5, 11.6])]
    tiers = 16 if near else 10
    spin = rng.uniform(0, TAU)
    for i in range(tiers):
        t = i / (tiers - 1)
        y = low + (top - low) * t ** 0.86
        length = reach * (1 - t) ** 0.82 * rng.uniform(0.92, 1.08) + 0.34
        count = round(8.5 - 3 * t) if near else (7 if t < 0.6 else 5)
        spin += 2.4
        # Mossy and bare at the bottom, cooler and buried in snow towards the crown.
        tint = MOSS * (1 - smooth(0.0, 0.34, t)) + NEEDLE * smooth(0.0, 0.34, t)
        tint = tint * (1 - 0.7 * smooth(0.55, 1, t)) + CROWN * 0.7 * smooth(0.55, 1, t)
        snow = float(0.5 + 0.5 * smooth(0, 0.35, t))
        for k in range(count):
            wild = rng.uniform(0.68, 1.16) if near else 1
            parts += bough(rng, spin + (k + rng.uniform(-0.16, 0.16)) / count * TAU, y + rng.uniform(-0.24, 0.24) * (1 if near else 0.4), length * wild,
                           (length * wild * 0.25 + 0.17) * (1 if near else 1.5), tint * rng.uniform(0.88, 1.12),
                           rise=0.16 + 0.3 * t, droop=(0.88 - 0.25 * t) * rng.uniform(0.85, 1.15), curl=0.3, snow=snow * rng.uniform(0.85, 1.08), near=near)
    # Leader: a few short boughs pointing up, and a snowy tip.
    for k in range(4 if near else 3):
        parts += bough(rng, k / 4 * TAU + spin, 11.25, 0.3, 0.13, CROWN, rise=2.7, droop=0.3, curl=0, snow=0.7, near=False)
    if near:
        for k in range(6):
            a, y = rng.uniform(0, TAU), rng.uniform(0.9, 2.3)
            d = np.array([math.cos(a), rng.uniform(-0.3, 0.1), math.sin(a)])
            parts.append(bark(tube([d * 0.3 + [0, y, 0], d * rng.uniform(0.55, 0.95) + [0, y, 0]], [0.035, 0.008], 4, BARK_DARK * 1.3)))
    return join(parts)


def young(seed, near=True):
    rng = np.random.default_rng(seed)
    height, reach = 3.0, rng.uniform(0.95, 1.1)
    parts = [trunk(rng, height, 0.09, 6 if near else 4, [-0.3, 0.05, 0.4, 1.5, 2.85] if near else [-0.3, 2.8], 0.3)]
    tiers, spin = 9 if near else 5, 0.0
    for i in range(tiers):
        t = i / (tiers - 1)
        length = reach * (1 - t) ** 0.8 + 0.2
        spin += 2.4
        tint = MOSS * (1 - 0.8 * smooth(0, 0.5, t)) + NEEDLE * 0.8 * smooth(0, 0.5, t)
        count = round(7 - 2.5 * t) if near else (6 if t < 0.6 else 4)
        for k in range(count):
            wild = rng.uniform(0.85, 1.12)
            parts += bough(rng, spin + (k + rng.uniform(-0.15, 0.15)) / count * TAU, 0.3 + 2.42 * t ** 0.95 + rng.uniform(-0.05, 0.05), length * wild,
                           (length * 0.27 + 0.07) * (1 if near else 1.35), tint * rng.uniform(0.9, 1.12), rise=0.2 + 0.4 * t, droop=0.6 - 0.1 * t, curl=0.12,
                           snow=0.62 + 0.33 * t, near=near, sway=0.6)
    parts += [p for k in range(3) for p in bough(rng, k / 3 * TAU, 2.68, 0.2, 0.08, CROWN, rise=2.4, droop=0.3, curl=0, snow=0.8, near=False, sway=0.6)]
    return join(parts)


# ------------------------------------------------------------------ undergrowth

def tuft(at, normal, size, cell, color, rng, *, dome=0.3, snow=0.0, sway=0.4, light=(0, 1, 0)):
    """A square cut-out facing along normal, with its middle pushed out so it never looks flat."""
    n = unit(normal)
    side = unit(np.cross(n, (0.31, 0.2, 0.93)))
    turn = rng.uniform(0, TAU)
    x = side * math.cos(turn) + np.cross(n, side) * math.sin(turn)
    y = np.cross(n, x)
    corners = [(a, b) for b in (-1, 0, 1) for a in (-1, 0, 1)] if snow == 1 else [(-1, -1), (1, -1), (1, 1), (-1, 1), (0, 0)]
    faces = [(k, k + 1, 4) if k in (0, 1) else (k + 1, k, 4) for k in (0, 1, 6, 7)] + [(k + 3, k, 4) if k in (0, 3) else (k, k + 3, 4) for k in (0, 3, 2, 5)] \
        if snow == 1 else [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)]
    g = Geo([np.asarray(at) + (x * a + y * b) * size / 2 + n * size * dome * (0.5 - 0.5 * (a * a + b * b)) for a, b in corners], faces, color)
    g.uv = np.concatenate([uv(cell, [(a + 1) / 2], [(b + 1) / 2]) for a, b in corners])
    g.uv1[:] = (snow, sway)
    g.n = unit([n * 0.6 + np.asarray(light, float) + (x * a + y * b) * 0.35 for a, b in corners])
    return g


def bush(seed):
    rng = np.random.default_rng(seed)
    parts, crown = [], [(np.array([0, 1.05, 0]), 0.42)]
    for k in range(8):
        a = k / 8 * TAU + rng.uniform(-0.25, 0.25)
        spread, high = rng.uniform(0.42, 0.78), rng.uniform(0.5, 1.12)
        tip = np.array([math.cos(a) * spread, high, math.sin(a) * spread])
        path = curve([(math.cos(a) * 0.05, -0.15, math.sin(a) * 0.05), tip * [0.5, 0.45, 0.5], tip], 4)
        parts.append(bark(tube(path, [0.03, 0.022, 0.015, 0.007], 3, BARK * 0.8)))
        crown.append((tip, rng.uniform(0.28, 0.36)))
    centre = np.array([0, 0.45, 0])

    def leaf(at, size):
        t = smooth(0.1, 1.35, at[1] + 0.25 * np.hypot(at[0], at[2]))
        tint = mix('#2c5527', '#93ad46', t) * rng.uniform(0.82, 1.18)
        parts.append(tuft(at, unit(at - centre) + [0, 0.25, 0], size, f'leaf{rng.integers(2)}', tint, rng, snow=0.12 * t, sway=0.35 * t))
    for tip, r in crown:
        for k in range(8):
            leaf(tip + unit(rng.normal(size=3) + [0, 0.5, 0]) * r * [0.95, 0.7, 0.95], rng.uniform(0.36, 0.5))
    for k in range(26):
        a = k * 2.4
        leaf(np.array([math.cos(a) * rng.uniform(0.3, 0.52), 0.12 + 0.55 * rng.uniform(0, 1), math.sin(a) * rng.uniform(0.3, 0.52)]), rng.uniform(0.36, 0.5))
    for tip, r in crown:
        for k in range(2 if tip[1] > 0.75 else 1):
            at = tip + [rng.uniform(-0.15, 0.15), r * 0.62, rng.uniform(-0.15, 0.15)]
            parts.append(tuft(at, unit((at - centre) * [0.4, 1, 0.4]), rng.uniform(0.36, 0.48), 'clump', '#ffffff', rng, dome=0.55, snow=1, sway=0.35))
    return join(parts)


def fern(seed):
    rng = np.random.default_rng(seed)
    parts = []
    for k in range(10):
        a = k * 2.4 + rng.uniform(-0.25, 0.25)
        d, across = np.array([math.cos(a), 0, math.sin(a)]), np.array([-math.sin(a), 0, math.cos(a)])
        inner = k >= 7
        length, high = (rng.uniform(0.3, 0.38), 0.5) if inner else (rng.uniform(0.48, 0.62), rng.uniform(0.3, 0.44))
        spine = [d * length * x + np.array([0, high * y, 0]) for x, y in ((0.02, 0), (0.24, 0.62), (0.55, 1.0), (0.82, 0.86), (1.0, 0.45))]
        tint = mix('#4d7a33', '#a3b84c', rng.uniform(0.1, 0.7) + 0.25 * inner)
        parts.append(card(spine, across, 0.105, 'frond', tint, sag=0.3, snow=0.1, sway=(0, 0.35), up=1.0))
        if k in (1, 3, 6):
            parts.append(tuft(spine[2] + [0, 0.02, 0], (0, 1, 0), 0.17, 'clump', '#ffffff', rng, dome=0.3, snow=1, sway=0.2))
    return join(parts)


def grass(seed):
    """Broad painted blades, dark at the root and sunlit at the tip."""
    rng = np.random.default_rng(seed)
    parts = []
    for k in range(18):
        a, r = rng.uniform(0, TAU), rng.uniform(0, 0.12)
        root = np.array([math.cos(a) * r, -0.03, math.sin(a) * r])
        lean = np.array([math.cos(a + rng.uniform(-0.6, 0.6)), 0, math.sin(a + rng.uniform(-0.6, 0.6))])
        side = unit(np.cross(lean, (0, 1, 0)))
        high, bend, w = rng.uniform(0.2, 0.43), rng.uniform(0.05, 0.2), rng.uniform(0.02, 0.034)
        at = lambda t: root + np.array([0, high * (t - 0.16 * t ** 3), 0]) + lean * bend * t * t
        v = [at(0) - side * w * 0.7, at(0) + side * w * 0.7, at(0.4) - side * w, at(0.4) + side * w, at(0.76) - side * w * 0.62, at(0.76) + side * w * 0.62, at(1)]
        g = Geo(v, [(0, 1, 3, 2), (2, 3, 5, 4), (4, 5, 6)], '#ffffff')
        low, tip = lin('#38531f'), mix('#8da545', '#cdbd62', rng.uniform(0, 1) ** 2)
        t = np.array([0, 0, 0.4, 0.4, 0.76, 0.76, 1])[:, None]
        g.shade = low * (1 - t) + tip * t
        g.n = np.tile(unit(lean * 0.35 + [0, 1, 0]), (7, 1))
        g.uv[:] = WHITE
        g.uv1 = np.c_[np.zeros(7), t[:, 0] * 0.4]
        parts.append(g)
    for k in range(2):
        a = k * 2.6 + rng.uniform(0, 1)
        parts.append(tuft((math.cos(a) * 0.08, 0.035, math.sin(a) * 0.08), (0, 1, 0), rng.uniform(0.14, 0.2), 'clump', '#ffffff', rng, dome=0.36, snow=1, sway=0))
    return join(parts)


# ------------------------------------------------------------------ rocks and wood

def rock(seed, top='#98a3b2', low='#4f5a69', cuts=15, worn=0.045):
    """A boulder split along flat planes with a notch broken out of it, then worn at the edges."""
    rng = np.random.default_rng(seed)
    bm = to_bmesh(ball(1.1, 2))
    for k in range(cuts):
        n = unit(rng.normal(size=3) * [1, 0.85, 1])
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n * rng.uniform(0.66, 0.9), plane_no=n, clear_outer=True)
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary])
    g = from_bmesh(bm).outward()
    if worn:
        for k in range(2):
            a = rng.uniform(0, TAU)
            g = cut(g, box((0.9, 0.7, 0.9), (math.cos(a) * 0.98, rng.uniform(0.45, 0.75), math.sin(a) * 0.98), (rng.uniform(-0.4, 0.4), -a, rng.uniform(-0.3, 0.3)), bevel=0))
        g = modified(g, ('DECIMATE', {'decimate_type': 'DISSOLVE', 'angle_limit': math.radians(9)}),
                     ('BEVEL', {'width': worn, 'segments': 2, 'limit_method': 'ANGLE', 'angle_limit': math.radians(14)}), ('TRIANGULATE', {}))
        bm = to_bmesh(g)
        bmesh.ops.dissolve_degenerate(bm, edges=bm.edges[:], dist=1e-4)
        g = from_bmesh(bm)
    g.v /= np.linalg.norm(g.v, axis=1).max()
    g.outward().hard(20)
    n = g.face_normals()
    g.paint(lambda c, _: mix(low, top, 0.5)[None] * (0.74 + 0.4 * smooth(-0.7, 0.9, n[:, 1]))[:, None] * (1 + 0.12 * noise(c, 0.5, seed))[:, None])
    return bark(shade(g, reach=0.5, dark=0.45, edge=0.3) if worn else g)


def log(seed):
    rng = np.random.default_rng(seed)
    parts = [timber((0, 0, -2), (0, 0, 2), 0.35, rng, sides=13, rows=9, rough=0.09, taper=0.97)]
    for _ in range(3):
        a, z = rng.uniform(0.2, math.pi - 0.2), rng.uniform(-1.4, 1.4)
        d = np.array([math.cos(a), math.sin(a), 0.35])
        parts.append(timber(d * [0.25, 0.25, 0] + [0, 0, z], d * 0.52 + [0, 0, z], 0.07, rng, sides=7, rows=2))
    g = shade(join(parts), reach=0.25, dark=0.6, edge=0.16)
    # Moss creeps along one side.
    g.tint(MOSS * 0.7, lambda v: 0.8 * smooth(0.0, 0.75, noise(v, 0.5, seed) + 0.7 * v[:, 0] / 0.35) * (abs(v[:, 2]) < 1.93), '#6b5142')
    return bark(g)


def snow_cap(at, rx, rz, high, seed, sides=14):
    """A closed cushion of snow with a soft uneven rim."""
    wob = lambda a: 1 + 0.09 * np.sin(a * 3 + seed) + 0.06 * np.sin(a * 5 + seed * 2)
    rows = [(0.86, -0.12), (1.0, 0.12), (0.93, 0.5), (0.66, 0.86), (0.28, 1.0)]
    g = loft([ring((0, y * high, 0), rx * k, rz * k, sides, shape=wob) for k, y in rows], SNOW, angle=80)
    g.tone(lambda v: mix(SNOW_SHADE, '#ffffff', 0.45 + 0.55 * smooth(-0.1, 0.7, v[:, 1:2] / high)))
    g.move(at)
    g.uv[:], g.uv1[:] = WHITE, (1, 0)
    return g


def stump():
    rng = np.random.default_rng(5)
    a = np.arange(16) / 16 * TAU
    roots = np.clip(np.sin(a * 2.5 + 1), 0, 1) ** 1.5
    rows = [(-0.25, 1.5), (-0.02, 1.35), (0.1, 1.12), (0.28, 1.0), (0.52, 0.96)]
    rings = [np.c_[np.cos(a) * r, np.full(16, y + (rng.uniform(-0.03, 0.05, 16) if y > 0.5 else 0)), np.sin(a) * r]
             for y, k in rows for r in [0.36 * (k + roots * 0.7 * smooth(0.3, -0.2, y))]]
    inner = rings[-1] * [0.84, 1, 0.84]
    g = loft(rings + [inner, inner * [0.5, 1, 0.5]], BARK, angle=50)
    n = 16 * len(rows)
    g.c[:n - 16] *= np.tile(rng.uniform(0.7, 1.15, 16), len(rows) - 1)[:, None]
    g.c[n - 16:] = WOOD
    return join(bark(shade(g, reach=0.3, dark=0.5, edge=0.15, ground=0)), snow_cap((-0.04, 0.53, 0.02), 0.27, 0.24, 0.13, 2))


# Shared with battlefield.py: the two gaps every barrier leaves open (half width, low, high).
GAPS = [(0.6, 0.2, 0.52), (0.4, 0.9, 1.16)]


def screen():
    """A barricade of stacked logs held by stakes. One gap to lie behind, one to crouch behind."""
    rng = np.random.default_rng(8)
    parts = []

    def row(y0, y1, x0, x1):
        r = (y1 - y0) / 2
        ends = rng.uniform(0, 0.05, 2)
        g = timber((x0 - (ends[0] if x0 < -1.4 else 0), (y0 + y1) / 2, 0), (x1 + (ends[1] if x1 > 1.4 else 0), (y0 + y1) / 2, 0), r * 1.1, rng, rows=6, rough=0.045, taper=rng.uniform(0.95, 1.0))
        g.v[:, 2] *= min(1.25, 0.115 / r)
        parts.append(g)
    for y0, y1 in ((-0.3, -0.05), (-0.05, 0.19), (0.53, 0.71), (0.71, 0.89), (1.17, 1.34), (1.34, 1.5)):
        row(y0, y1, -1.5, 1.5)
    for (gap, low, high), n in zip(GAPS, (2, 1)):
        for k in range(n):
            step = (high - low) / n
            for s in (-1, 1):
                row(low + step * k, low + step * (k + 1), *sorted((s * (gap + 0.03), s * 1.5)))
    for x in (-1.36, -0.69, 0.72, 1.33):
        for z in (-0.125, 0.125):
            top = rng.uniform(1.42, 1.62) if abs(x) > 1 else rng.uniform(1.4, 1.5)
            parts.append(timber((x + rng.uniform(-0.02, 0.02), -0.3, z), (x + rng.uniform(-0.02, 0.02), top, z * 0.96), 0.035, rng, sides=6, rows=3, bark='#7a5c45'))
    for x in (-1.36, 1.33):
        for y in (0.45, 1.25):
            loop = [(x + math.sin(a) * 0.012, y + rng.uniform(-0.01, 0.01), 0) + np.array([math.cos(a) * 0.055, 0, math.sin(a) * 0.17]) for a in np.arange(8) / 8 * TAU]
            parts.append(tube(loop, 0.012, 5, '#b9a06a', closed=True))
    g = bark(shade(join(parts), reach=0.2, dark=0.6, edge=0.16, ground=0))
    caps = [snow_cap((x, 1.485, 0), w, 0.125, 0.075, k) for k, (x, w) in enumerate([(-0.95, 0.55), (0.02, 0.48), (0.98, 0.5)])]
    return join(g, caps)


def leanto():
    rng = np.random.default_rng(21)
    poles = [timber((-1.7, 1.75, 1.7), (1.7, 1.8, 1.7), 0.07, rng), timber((-1.5, -0.1, 1.6), (-1.5, 1.95, 1.75), 0.08, rng), timber((1.5, -0.1, 1.6), (1.5, 1.95, 1.75), 0.08, rng)]
    poles += [timber((-1.6 + i * 0.4, 1.84, 1.6), (-1.6 + i * 0.4 + rng.uniform(-0.1, 0.1), -0.15, 3.4), 0.045, rng, sides=7) for i in range(9)]
    poles += [timber((-1.75, y, 1.72 + (1.8 - y) * 0.93), (1.75, y + 0.04, 1.72 + (1.8 - y) * 0.93), 0.035, rng, sides=6) for y in (1.25, 0.65)]
    parts = [bark(shade(join(poles), reach=0.3, dark=0.5))]
    # Thatched with spruce branches from the bottom up, tips pointing down the slope.
    down = unit([0, -1.95, 1.8])
    for r, y in enumerate((0.75, 1.3, 1.86)):
        for i in range(8):
            x = -1.62 + i * 0.46 + rng.uniform(-0.08, 0.08)
            top = np.array([x, y + 0.07, 1.6 + (1.84 - y) * 0.92])
            length = rng.uniform(0.85, 1.05)
            tilt = np.array([rng.uniform(-0.12, 0.12), 0, 0])
            spine = [top + (down + tilt) * length * t + [0, 0.05 * math.sin(t * 3), 0] for t in (0, 0.35, 0.7, 1)]
            parts.append(card(spine, (1, 0, 0), 0.3, f'bough{rng.integers(3)}', mix(MOSS, NEEDLE, rng.uniform(0, 1)), sag=0.2, snow=0.3, sway=(0, 0.1), up=1))
    # A slab of snow slides down over the thatch and stops at a wavy lip.
    x = np.linspace(-1.78, 1.78, 15)
    lip = [(a, -0.42 - 0.22 * math.sin(a * 2.3 + 0.6) - 0.1 * math.sin(a * 5.1) - rng.uniform(0.14, 0.2)) for a in x]
    slab = plate(lip + [(a, 1.2 + rng.uniform(-0.05, 0.05)) for a in x[::-1]], 0.17, SNOW, bevel=0.055, angle=80)
    slab.tone(lambda v: mix(SNOW_SHADE, '#ffffff', 0.55 + 0.45 * smooth(-0.9, -0.1, v[:, 1:2])))
    slab = slab.rot(-math.atan2(1.8, 1.95)).move((0, 1.06, 2.54)).bump(0.03, 0.5, 3)
    slab.uv[:], slab.uv1[:] = WHITE, (1, 0)
    parts.append(slab)
    return join(parts)


def den():
    """An arch of cut snow blocks, sunk into a drift."""
    rng = np.random.default_rng(33)
    blocks = []
    for row, z in enumerate((1.5, 2.15, 2.8)):
        for i in range(9):
            a = (i + (row % 2) * 0.5 - 0.0) / 8 * math.pi
            if a > math.pi + 0.05 or (row == 2 and i in (3, 6)):
                continue
            at = (math.cos(a) * 1.5, 0.15 + math.sin(a) * 1.75, z + rng.uniform(-0.03, 0.03))
            g = box((0.66 + rng.uniform(-0.05, 0.03), 0.42, 0.64), at, (rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), a + math.pi / 2 + rng.uniform(-0.05, 0.05)),
                    mix('#a9c3dc', '#e6eff8', rng.uniform(0.2, 1)), bevel=0.2, seg=2)
            blocks.append(g.bump(0.015, 0.25, i + row * 9))
    g = shade(join(blocks), reach=0.4, dark=0.45, edge=0.1, ground=0)
    drifts = [snow_cap((s * 1.75, -0.05, z), 0.6, 0.55, 0.42, k + z) for k, s in enumerate((-1, 1)) for z in (1.4, 2.1, 2.8)]
    g = bark(g, 0.3)
    return join(g, drifts)


def campfire():
    rng = np.random.default_rng(4)
    parts = []
    for i in range(6):
        a = i / 6 * TAU + rng.uniform(-0.1, 0.1)
        g = timber((math.cos(a) * 0.44, 0.04, math.sin(a) * 0.44), (-math.cos(a) * 0.05, 0.4 + rng.uniform(-0.03, 0.05), -math.sin(a) * 0.05), 0.055, rng, sides=8, rows=4)
        parts.append(g.tone(lambda v: 1 - 0.85 * smooth(0.14, 0.36, v[:, 1])))        # charred where the flames lick
    for i in range(10):
        a = i / 10 * TAU
        s = rng.uniform(0.12, 0.17)
        parts.append(rock(60 + i, cuts=9, worn=0).rot(0, rng.uniform(0, 6), 0).scale(s, s * 0.78, s).move((math.cos(a) * 0.64, 0.045, math.sin(a) * 0.64)))
    ash = loft([ring((0, y, 0), r, r, 14) for r, y in ((0.52, -0.05), (0.5, 0.02), (0.3, 0.045))], '#2b2a2c')
    embers = [ball(rng.uniform(0.02, 0.035), 1, (rng.uniform(-0.2, 0.2), 0.05, rng.uniform(-0.2, 0.2)), color='#ff7a2a') for _ in range(9)]
    g = shade(join(parts + [ash]), reach=0.2, dark=0.6, edge=0.12)
    return bark(join([g] + embers))


def build():
    paint_atlas()
    start()
    models = {}
    for i in range(4):
        models |= {f'spruce{i}': spruce(31 + i), f'spruce{i}_far': spruce(31 + i, near=False), f'rock{i}': rock(40 + i)}
    for i in range(2):
        models |= {f'young{i}': young(71 + i), f'young{i}_far': young(71 + i, near=False), f'bush{i}': bush(81 + i), f'log{i}': log(91 + i)}
    for i in range(3):
        models |= {f'fern{i}': fern(51 + i), f'grass{i}': grass(61 + i).scale(1.22)}
    models |= {'stump0': stump(), 'screen0': screen(), 'leanto': leanto(), 'den': den(), 'campfire': campfire()}
    for name, g in models.items():
        if name.startswith(('young', 'bush', 'fern', 'grass')):
            g.uv1[:, 1] /= g.uv1[:, 1].max()                          # 0 at the root, 1 at the furthest tip
        add(name, g, uv1=True)
    save('forest')


if __name__ == '__main__':
    build()
