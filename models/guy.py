"""The guy, his wardrobe, his bag, and the soldiers who are after him.

Character space: feet on y = 0, facing +Z, his left is +X. Bones rest exactly where src/character/skeleton.js has them.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *

SKIN, SKIN_LIGHT, SKIN_DARK, BLUSH = '#e3ad84', '#f0c49f', '#c48a63', '#dd8468'
PANTS, PANTS_DARK = '#5b4a3c', '#46382d'
BOOT, SOLE = '#3a2a21', '#241a14'
LEATHER, SEAM, BRASS, THREAD, LINING = '#8b6a43', '#6a4e30', '#c9a56b', '#d8c08c', '#a8926a'
WOOL, GREY = '#f1ead9', [0.9] * 3                   # GREY is what the jacket colour gets multiplied with
MAIN, TRIM = 1, 0.5                                 # TEXCOORD_0.x: which jacket colour goes here
FIELD, FIELD_DARK, FIELD_PANTS, BLACK = '#66705f', '#4b5548', '#6a6e70', '#2b2522'
HAT, HAIR, BEARD = '#1b1d23', '#2a2024', '#4a2f22'
X, Y, Z = np.eye(3)
HINGE = np.array([0.2, 0.885, 0.02])
EYES = {'L': ((0.058, 1.632, 0.1), 0.05), 'R': ((-0.055, 1.617, 0.108), 0.0415)}


def layout():
    """The same table as LAYOUT in skeleton.js."""
    j = {'hips': (None, (0, 0.86, 0)), 'spine': ('hips', (0, 0.97, 0)), 'chest': ('spine', (0, 1.13, 0)), 'neck': ('chest', (0, 1.34, 0)),
         'head': ('neck', (0, 1.42, 0.015)), 'bagFlap': ('hips', tuple(HINGE))}
    for s, x in (('L', 1), ('R', -1)):
        elbow, wrist = 0.185 + 0.265, 0.185 + 0.265 + 0.245
        j |= {f'upperArm{s}': ('chest', (x * 0.185, 1.285, 0)), f'foreArm{s}': (f'upperArm{s}', (x * elbow, 1.285, 0)), f'hand{s}': (f'foreArm{s}', (x * wrist, 1.285, 0)),
              f'thumb{s}a': (f'hand{s}', (x * (wrist + 0.022), 1.279, 0.03)), f'thumb{s}b': (f'thumb{s}a', (x * (wrist + 0.047), 1.273, 0.058)),
              f'thigh{s}': ('hips', (x * 0.095, 0.845, 0)), f'shin{s}': (f'thigh{s}', (x * 0.095, 0.46, 0)), f'foot{s}': (f'shin{s}', (x * 0.095, 0.085, 0))}
        for f in range(4):
            z = 0.0345 - f * 0.0225
            j[f'finger{s}{f}a'] = f'hand{s}', (x * (wrist + 0.092 - abs(f - 1.3) * 0.0035), 1.285, z)
            j[f'finger{s}{f}b'] = f'finger{s}{f}a', (x * (wrist + 0.133 - abs(f - 1.3) * 0.005), 1.285, z)
    return {k: (p, np.array(at, float)) for k, (p, at) in j.items()}


JOINTS = layout()
at = lambda bone: JOINTS[bone][1]


# ------------------------------------------------------------------ who moves with what

def torso_weight(v):
    y = v[:, 1]
    hips, chest = smooth(0.96, 0.8, y), smooth(0.99, 1.15, y)
    return {'hips': hips, 'spine': 1 - hips - chest, 'chest': chest}


def leg_weight(v):
    x, y = v[:, 0], v[:, 1]
    w = 0.004 + 0.04 * smooth(0.7, 0.8, y)
    left, leg, shin, foot = smooth(-w, w, x), smooth(0.86, 0.73, y), smooth(0.52, 0.4, y), smooth(0.16, 0.09, y)
    out = {'hips': 1 - leg}
    for s, k in (('L', left), ('R', 1 - left)):
        out |= {f'thigh{s}': k * leg * (1 - shin), f'shin{s}': k * leg * shin * (1 - foot), f'foot{s}': k * leg * shin * foot}
    return out


def arm_weight(v):
    d = v[:, 0]
    up, fore, hand = smooth(0.1, 0.2, d), smooth(0.395, 0.505, d), 0.4 * smooth(0.66, 0.7, d)
    return {'chest': 1 - up, 'upperArmL': up * (1 - fore), 'foreArmL': up * fore * (1 - hand), 'handL': up * fore * hand}


def mirrored(g):
    """The other side: flipped across X, with L bones renamed to R."""
    m = g.copy().scale(-1, 1, 1)
    swap = lambda n: n.replace('L', 'R') if n[-1] == 'L' else n.replace('fingerL', 'fingerR').replace('thumbL', 'thumbR')
    m.w = {swap(k): w for k, w in m.w.items()}
    return m


def dye(g, which):
    return g.paint(GREY).mask(which)


# ------------------------------------------------------------------ the jacket

def quilt(stations, seam=0.955, puff=1.065):
    """Radii of a puffer: pinched at every station, full in between. Yields (position, factor, band)."""
    for i, (a, b) in enumerate(zip(stations, stations[1:])):
        for t, k in ((0, seam), (0.13, 1.0), (0.34, puff), (0.66, puff), (0.87, 1.0)):
            yield a + (b - a) * t, k, i
    yield stations[-1], seam, len(stations) - 1


def torso():
    table = np.array([[0.775, 0.168, 0.132], [0.88, 0.166, 0.14], [0.985, 0.17, 0.148], [1.09, 0.176, 0.144], [1.195, 0.186, 0.132], [1.285, 0.172, 0.112]])
    rows = []
    for y, k, band in quilt(table[:, 0]):
        rx, rz = (np.interp(y, table[:, 0], table[:, c]) for c in (1, 2))
        belly = 0.02 * math.exp(-((y - 0.97) / 0.13) ** 2)
        crinkle = 0.02 * (k < 1.03)
        rows.append(ring((0, y, belly), rx * k, rz * k, 28, 0.28, shape=lambda a: 1 + crinkle * np.sin(a * 11 + band * 2)))
    rows += [ring((0, 1.318, 0), 0.142, 0.1, 28), ring((0, 1.34, 0), 0.1, 0.082, 28)]
    shell = dye(loft(rows, angle=65), MAIN)
    hem = [ring((0, y, 0), rx, rz, 40, 0.28, shape=lambda a: 1 + 0.011 * np.cos(a * 20)) for y, rx, rz in ((0.735, 0.13, 0.1), (0.735, 0.158, 0.124), (0.75, 0.164, 0.129), (0.782, 0.164, 0.129), (0.792, 0.15, 0.118))]
    hem = dye(loft(hem, angle=50), TRIM)
    base = Surface(shell, hem)
    parts = [shell, hem]

    # Zip, storm flap, pockets.
    parts.append(dye(base.drape(box((0.058, 0.575, 0.011), (0, 1.04, 0.0055), bevel=0.35, div=(2, 22, 1))), TRIM))
    parts.append(base.drape(box((0.011, 0.57, 0.006), (0, 1.038, 0.0125), color=BRASS, bevel=0.3, div=(1, 22, 1))))
    parts.append(box((0.013, 0.03, 0.006), (0, 1.255, base.hit((0, 1.255, 0.5), -Z)[2] + 0.018), (0.12, 0, 0.12), BRASS, 0.3))
    for s in (-1, 1):
        parts.append(dye(base.drape(box((0.094, 0.082, 0.02), (s * 0.096, 0.856, 0.01), bevel=0.4, seg=2, div=(3, 2, 1))), TRIM))
        parts.append(dye(base.drape(box((0.104, 0.034, 0.028), (s * 0.096, 0.897, 0.014), bevel=0.4, seg=2, div=(3, 1, 1))), TRIM))
        parts.append(ball(0.0085, 1, (s * 0.096, 0.893, base.hit((s * 0.096, 0.893, 0.5), -Z)[2] + 0.028), (1, 1, 0.6), BRASS))
    return parts


def fleece(points, r, voxel, tris, seed=0, color=WOOL):
    """A sheepskin roll: lots of little balls melted together."""
    rng = np.random.default_rng(seed)
    g = fuse([ball(r * rng.uniform(0.75, 1.15), 1, p + rng.uniform(-0.3, 0.3, 3) * r) for p in points], voxel, 1, tris)
    return g.paint(color).hard(50)


def strap(path, surface, width, color, thick=0.009, lift=0.005, n=30):
    """A leather strap that lies on whatever it passes over."""
    pts = curve(path, n)
    out = unit(pts * [1, 0, 1])
    for i, p in enumerate(pts):
        core = np.array([p[0] * 0.3, min(p[1], 1.2), 0])
        q = surface.hit(core + (p - core) * 4, core - p, normal=True)
        if q and 0.02 < i / n < 0.97 and np.linalg.norm(q[0] - core) > np.linalg.norm(p - core) - 0.03:
            pts[i], out[i] = q
    for x in (pts, pts, out, out, out):
        x[1:-1] = (x[:-2] + x[1:-1] * 2 + x[2:]) / 4
    t = unit(np.gradient(pts, axis=0))
    out = unit(out - t * (out * t).sum(1, keepdims=True))
    rows = [ring(p + o * lift, width / 2, thick / 2, 8, 0.75, u=np.cross(o, d), v=o) for p, o, d in zip(pts, out, t)]
    return loft(rows, color, angle=40)


def satchel():
    """The bag, relative to its hinge: an open leather box with a lining, and the flap that covers it."""
    cx, w, d = 0.0355, 0.049, 0.111
    r = lambda y, k, inset=0.0: ring((cx, y, 0), (w - inset) * k, (d - inset) * k, 24, 0.86)
    shell = loft([r(-0.176, 0.86), r(-0.179, 0.93), r(-0.172, 0.985), r(-0.1, 1.0), r(-0.012, 0.99), r(-0.004, 0.985), r(-0.004, 0.985, 0.0065), r(-0.014, 0.985, 0.0068), r(-0.1, 0.985, 0.007), r(-0.166, 0.97, 0.007), r(-0.17, 0.9, 0.007)], LEATHER, angle=42)
    k = 24
    shell.c[k * 5:k * 6] = lin(SEAM)
    shell.c[k * 6:k * 10] = lin(LINING)
    shell.c[-k:] = lin(LINING) * 0.8
    body = [shell, tube(ring((cx, -0.004, 0), w * 0.985 - 0.0028, d * 0.985 - 0.0028, 24, 0.86), 0.0052, 6, SEAM, closed=True),
            tube(ring((cx, -0.172, 0), w * 0.96, d * 0.975, 24, 0.86), 0.0045, 5, SEAM, closed=True)]
    # Leather bands run under the bag, with the buckles on the front.
    front = cx + w
    for z in (-0.056, 0.056):
        body.append(tube([(front + 0.001, -0.066, z), (front + 0.003, -0.12, z), (front + 0.002, -0.165, z), (front - 0.012, -0.182, z), (cx - w + 0.012, -0.182, z), (cx - w - 0.001, -0.165, z)], (0.0035, 0.012), 8, SEAM, box=0.8, up=(0, 0, 1)))
        body.append(tube(ring((front + 0.0075, -0.118, z), 0.0135, 0.0165, 12, 0.7, u=Y, v=Z), 0.0028, 5, BRASS, closed=True))
    for s in (-1, 1):                                             # rings for the shoulder strap
        body.append(box((0.03, 0.05, 0.008), (cx, -0.035, s * (d + 0.001)), color=SEAM, bevel=0.3))
        body.append(tube(ring((cx, -0.008, s * (d + 0.004)), 0.014, 0.011, 10, 0.4, u=X, v=Y), 0.0028, 5, BRASS, closed=True))
    body.append(box((0.006, 0.03, 0.2), (cx - w - 0.0005, -0.016, 0), color=SEAM, bevel=0.3))

    spine = curve([(-0.008, -0.004, 0), (0.006, 0.0075, 0), (0.036, 0.011, 0), (0.07, 0.009, 0), (0.0905, -0.004, 0), (0.0955, -0.03, 0), (0.0955, -0.07, 0), (0.094, -0.098, 0)], 17)
    t = unit(np.gradient(spine, axis=0))
    wide = np.interp(np.arange(17), [0, 1, 13, 14.5, 16], [0.108, 0.116, 0.117, 0.113, 0.092])
    rows = [ring(p, h, 0.0043, 12, 0.85, u=Z, v=np.cross(u, Z)) for p, h, u in zip(spine, wide, t)]
    lid = loft(rows, SEAM, angle=40)
    lid.c *= 1.12
    flap = [lid]
    edge = curve([(0.0962, -0.026, -0.108), (0.0962, -0.07, -0.107), (0.0945, -0.091, -0.092), (0.0942, -0.0925, 0), (0.0945, -0.091, 0.092), (0.0962, -0.07, 0.107), (0.0962, -0.026, 0.108)], 27) + [0.004, 0, 0]
    for a, b in zip(edge[:-1:1], edge[1::1]):                      # stitching
        flap.append(box((0.0022, 0.0022, np.linalg.norm(b - a) * 0.55), color=THREAD, bevel=0).apply(np.stack([X, np.cross(unit(b - a), X), unit(b - a)], 1)).move((a + b) / 2))
    for z in (-0.056, 0.056):
        flap.append(tube([(0.096, -0.022, z), (0.1015, -0.05, z), (0.1015, -0.09, z), (0.0975, -0.118, z), (0.097, -0.132, z)], (0.003, 0.0105), 8, LEATHER, box=0.75, up=(0, 0, 1)))
        flap.append(tube(ring((0.1045, -0.1, z), 0.012, 0.0145, 12, 0.7, u=Y, v=Z), 0.0026, 5, BRASS, closed=True))
    return shade(join(body), reach=0.09, dark=0.6, edge=0.2), shade(join(flap), reach=0.03, dark=0.45, edge=0.2)


def trousers(legs, waist, color, seed, tris=1700):
    pelvis = loft([ring((0, y, 0), rx, rz, 24, 0.25) for y, rx, rz in waist], angle=80)
    parts = [pelvis]
    for s in (-1, 1):
        parts.append(loft([ring((s * 0.095 * (0.92 if y > 0.78 else 1), y, z), rx, rz, 18) for y, rx, rz, z in legs], angle=80))
    g = fuse(parts, 0.0105, 2, tris).paint(color).hard(75)
    return g.bump(0.006, 0.06, seed)


def boot(shaft, color, sole, laces=True):
    """A left boot at x = 0.095: one skin for shaft and foot, a welt, a chunky sole with a heel."""
    c = 0.095
    up = loft([ring((c, y, z), rx, rz, 18) for y, rx, rz, z in shaft])
    foot = loft([ring((c, y, z), rx, ry, 18, 0.15, v=Y) for z, y, rx, ry in ((-0.078, 0.06, 0.03, 0.04), (-0.066, 0.062, 0.052, 0.054), (-0.02, 0.068, 0.061, 0.062), (0.04, 0.066, 0.061, 0.06), (0.09, 0.059, 0.065, 0.049), (0.14, 0.052, 0.068, 0.041), (0.178, 0.047, 0.058, 0.034), (0.2, 0.043, 0.034, 0.024))])
    skin = fuse([up, foot], 0.0075, 3, 760).paint(color).hard(70)
    skin.tone(lambda v: 1 + 0.35 * smooth(0.128, 0.14, v[:, 2]) * smooth(0.12, 0.09, v[:, 1]))        # worn toe cap
    a = np.arange(26) / 26 * TAU
    x, z = np.cos(a), np.sin(a)
    outline = np.c_[c + x * (0.058 + 0.011 * smooth(-0.3, 0.6, z)), 0.06 + 0.145 * np.sign(z) * np.abs(z) ** 0.8]
    parts = [skin, plate(outline, 0.014, mix(sole, color, 0.6), 0.003).rot(math.pi / 2).move((0, 0.034, 0)), plate(outline * [1, 1] , 0.016, sole, 0.004).rot(math.pi / 2).move((0, 0.02, 0))]
    heel = outline[outline[:, 1] < -0.01]
    front = outline[outline[:, 1] > 0.045]
    parts += [plate(o, 0.018, sole, 0.004).rot(math.pi / 2).move((0, 0.009, 0)) for o in (heel, front)]
    if laces:
        s = Surface(skin)
        tongue = s.drape(box((0.042, 0.12, 0.008), (c, 0.15, 0.002), color=mix(color, '#000000', 0.25), bevel=0.3, div=(2, 5, 1)))
        parts.append(tongue)
        for i in range(4):
            y = 0.105 + i * 0.03
            for k in (-1, 1):
                p = [np.array([c + k * e * 0.026, y + e * 0.012, 0]) for e in (-1, -0.4, 0.4, 1)]
                parts.append(tube([s.hit(q * [1, 1, 0] + [0, 0, 0.5], -Z) + [0, 0, 0.009 + 0.003 * k] for q in p], 0.0034, 5, THREAD))
    return join(parts)


def body():
    legs = [(0.82, 0.084, 0.1, 0), (0.73, 0.092, 0.102, 0), (0.63, 0.085, 0.094, 0), (0.555, 0.078, 0.086, 0), (0.515, 0.084, 0.092, 0.006), (0.475, 0.073, 0.082, 0.01), (0.435, 0.081, 0.085, 0.004),
            (0.395, 0.072, 0.077, 0), (0.345, 0.08, 0.084, 0), (0.3, 0.07, 0.074, 0), (0.272, 0.084, 0.088, 0), (0.245, 0.07, 0.074, 0), (0.215, 0.058, 0.062, 0)]
    pants = trousers(legs, [(0.69, 0.09, 0.075), (0.74, 0.14, 0.108), (0.79, 0.157, 0.12), (0.86, 0.153, 0.12)], PANTS, 2)
    s = Surface(pants)
    lower = [pants]
    for k in (-1, 1):
        lower.append(s.drape(box((0.084, 0.1, 0.011), (k * 0.095, 0.468, 0.004), color=PANTS_DARK, bevel=0.35, seg=2, div=(4, 4, 1))))
        for y in (0.424, 0.512):
            for i in range(5):
                q = s.hit((k * 0.095 - 0.03 + i * 0.015, y, 0.5), -Z)
                lower.append(box((0.008, 0.0028, 0.003), q + [0, 0, 0.0105], color=THREAD, bevel=0))
    left = [boot([(0.245, 0.06, 0.064, 0), (0.2, 0.066, 0.07, 0), (0.15, 0.062, 0.068, 0.002), (0.1, 0.06, 0.07, 0.008), (0.06, 0.055, 0.06, 0.01)], BOOT, SOLE)]
    a = np.arange(12) / 12 * TAU
    left.append(fleece(np.c_[0.095 + np.cos(a) * 0.067, np.full(12, 0.232), np.sin(a) * 0.071], 0.024, 0.0085, 420, 3))
    left = join(left)
    lower = join(lower, left, left.copy().scale(-1, 1, 1)).weigh(leg_weight)

    coat = torso()
    hold = Surface(*coat)
    path = [(0.236, 0.872, 0.136), (0.2, 0.9, 0.15), (0.135, 0.94, 0.17), (0.055, 1.05, 0.18), (-0.035, 1.17, 0.16), (-0.095, 1.265, 0.128), (-0.115, 1.34, 0.045), (-0.115, 1.345, -0.035), (-0.09, 1.265, -0.125),
            (-0.03, 1.17, -0.155), (0.055, 1.05, -0.165), (0.135, 0.94, -0.15), (0.2, 0.9, -0.115), (0.236, 0.872, -0.096)]
    coat.append(strap(path, hold, 0.036, SEAM, n=40))
    q = hold.hit((-0.02, 1.15, 0.5), -Z)
    coat.append(tube(ring(q + [0, 0, 0.013], 0.024, 0.017, 12, 0.7, u=unit((0.6, -0.8, 0)), v=unit((0.8, 0.6, 0.0))), 0.004, 5, BRASS, closed=True))
    coat = join(coat).weigh(torso_weight)

    a = np.arange(20) / 20 * TAU
    rows = [np.c_[np.cos(a + o) * (0.092 + d), 1.342 + h - 0.012 * np.sin(a + o), np.sin(a + o) * (0.08 + d)] for o, d, h in ((0, 0, 0), (0.15, 0.012, 0.022), (0.08, 0.02, -0.004))]
    collar = fleece(np.concatenate(rows), 0.025, 0.011, 900, 5).weigh({'neck': 1})
    box_, flap = (g.copy().move(HINGE) for g in satchel())
    clothes = shade(join(coat, lower, collar), reach=0.1, dark=0.6, edge=0.13)
    return join(clothes, box_.weigh({'hips': 1}), flap.weigh({'bagFlap': 1}))


# ------------------------------------------------------------------ sleeves and hands

def hand():
    """His left hand, palm down. Modelled with the fingers fanned out so they stay apart, then closed to the rest pose."""
    w, y = at('handL')[0], 1.285
    lengths, sizes = [0.079, 0.087, 0.081, 0.064], [0.0114, 0.0118, 0.0114, 0.01]
    roots = [at(f'fingerL{f}a') for f in range(4)]
    mids = [at(f'fingerL{f}b')[0] - at(f'fingerL{f}a')[0] for f in range(4)]
    fan = [rotation(0, -(1.5 - f) * 0.15, 0) for f in range(4)]
    parts = [loft([ring((w + d, y + dy, dz), rz, ry, 22, 0.35, u=Z, v=Y) for d, rz, ry, dz, dy in (
        (-0.034, 0.0265, 0.0205, 0, 0), (-0.01, 0.0285, 0.021, 0, 0), (0.014, 0.0335, 0.021, 0.001, 0), (0.04, 0.0405, 0.0205, 0.001, 0), (0.07, 0.045, 0.0185, 0.001, 0.001), (0.09, 0.0435, 0.0155, 0.001, 0.001), (0.099, 0.037, 0.0105, 0.001, 0.001))])]
    parts += [ball(1, 2, (w + 0.036, y - 0.0125, 0.025), (0.031, 0.0155, 0.019)), ball(1, 2, (w + 0.04, y - 0.0115, -0.0265), (0.035, 0.0135, 0.0165)), ball(1, 2, (w + 0.083, y - 0.0105, 0), (0.014, 0.0085, 0.04))]
    for f in range(4):
        r, m, n = sizes[f], mids[f], lengths[f]
        d = [-0.026, -0.008, 0.002, 0.014, m - 0.012, m, m + 0.012, n - 0.018, n - 0.008, n - 0.002, n + 0.001]
        k = [0.95, 1.06, 1.12, 1.0, 0.95, 1.07, 0.97, 0.96, 0.84, 0.56, 0.2]
        finger = loft([ring((x, 0, 0), r * q, r * q * 1.02, 12, u=Z, v=Y) for x, q in zip(d, k)])
        parts.append(join(finger, ball(r * 1.02, 2, (0.001, 0.0062, 0)), ball(r * 0.86, 2, (m, 0.0035, 0))).apply(fan[f]).move(roots[f]))
    ta, tb = at('thumbLa'), at('thumbLb')
    along = unit(tb - ta)
    across, lift = unit(np.cross(along, Y)), unit(np.cross(np.cross(along, Y), along))
    thumb = lambda d, r: ring(ta + along * d, r, r * 0.92, 12, u=across, v=lift)
    parts.append(loft([thumb(d, r) for d, r in ((-0.032, 0.016), (-0.014, 0.0185), (0.004, 0.0178), (0.024, 0.0145), (0.0375, 0.0156), (0.052, 0.0152), (0.066, 0.0128), (0.076, 0.0082), (0.0795, 0.003))]))
    parts.append(ball(0.0135, 2, tb + lift * 0.004))
    g = fuse(parts, 0.0016, 5, 2300).paint(SKIN).hard(85)

    # Weights, measured while the fingers are still apart.
    v = g.v
    local = [(v - p) @ m for p, m in zip(roots, fan)]
    share = np.stack([smooth(0.0195, 0.0122, np.abs(q[:, 2])) * (q[:, 0] > -0.012) for q in local])
    share = share / np.maximum(share.sum(0), 1)
    bones, rest, used = {}, np.zeros_like(v), np.zeros(len(v))
    for f, q in enumerate(local):
        k, b = share[f] * smooth(-0.009, 0.011, q[:, 0]), smooth(mids[f] - 0.0075, mids[f] + 0.0075, q[:, 0])
        bones[f'fingerL{f}a'], bones[f'fingerL{f}b'] = k * (1 - b), k * b
        rest, used = rest + (q + roots[f]) * k[:, None], used + k
    g.v = v * (1 - used[:, None]) + rest
    d = (g.v - ta) @ along
    off = np.linalg.norm(g.v - ta - np.outer(d, along), axis=1)
    k, b = smooth(-0.008, 0.016, d) * smooth(0.032, 0.021, off) * (1 - used), smooth(0.029, 0.046, d)
    bones |= {'thumbLa': k * (1 - b), 'thumbLb': k * b}
    fore = 0.7 * smooth(0.004, -0.024, g.v[:, 0] - w)
    bones |= {'foreArmL': fore, 'handL': np.maximum(1 - used - k - fore, 0)}
    g.w = bones

    # Paint: rosy knuckles and fingertips, creases in the joints, a paler palm.
    x, top = g.v[:, 0], smooth(-0.2, 0.5, g.normals()[:, 1])
    rosy, crease = np.zeros(len(x)), np.zeros(len(x))
    for f in range(4):
        q = x - roots[f][0]
        near = np.abs(g.v[:, 2] - roots[f][2]) < 0.0125
        rosy += near * (0.5 * top * (np.exp(-((q - 0.001) / 0.008) ** 2) + np.exp(-((q - mids[f]) / 0.007) ** 2)) + 0.5 * smooth(lengths[f] - 0.02, lengths[f], q))
        crease += near * (1 - top) * (np.exp(-((q - mids[f]) / 0.003) ** 2) + 0.8 * np.exp(-((q - 0.014) / 0.003) ** 2))
    rosy += (off < 0.02) * (0.45 * np.exp(-((d - 0.038) / 0.008) ** 2) * top + 0.5 * smooth(0.06, 0.08, d))
    g.tint(BLUSH, np.clip(rosy, 0, 1) * 0.55, SKIN).tint(SKIN_LIGHT, 0.35 * (1 - top), SKIN).tint(SKIN_DARK, np.clip(crease, 0, 1) * 0.7, SKIN)
    return shade(g, reach=0.03, dark=0.6, edge=0.1, blur=1)


def puffer_sleeve():
    d = np.array([0.13, 0.215, 0.295, 0.375, 0.45, 0.53, 0.605, 0.665])
    r = np.array([0.066, 0.071, 0.067, 0.063, 0.059, 0.058, 0.054, 0.048])
    rows = []
    for x, k, band in quilt(d, 0.94, 1.1):
        q = np.interp(x, d, r) * k
        crinkle = 0.03 * (k < 1.05)
        rows.append(ring((x, 1.285 - 0.012 * float(smooth(0.2, 0.13, x)), 0), q * 1.05, q, 20, u=Z, v=Y, shape=lambda a: 1 + crinkle * np.sin(a * 7 + band * 2)))
    sleeve = dye(loft(rows, angle=65), MAIN)
    cuff = [ring((x, 1.285, 0), q * 1.04, q, 36, u=Z, v=Y, shape=lambda a: 1 + 0.018 * np.cos(a * 18)) for x, q in ((0.652, 0.036), (0.654, 0.047), (0.664, 0.05), (0.69, 0.0485), (0.699, 0.045), (0.699, 0.036), (0.688, 0.031))]
    return shade(join(sleeve, dye(loft(cuff, angle=50), TRIM)), reach=0.05, dark=0.55, edge=0.12).weigh(arm_weight)


def tunic_sleeve():
    d = np.array([0.125, 0.2, 0.3, 0.38, 0.42, 0.45, 0.48, 0.53, 0.6, 0.655])
    r = np.array([0.074, 0.07, 0.063, 0.058, 0.061, 0.055, 0.06, 0.056, 0.052, 0.05])
    rows = []
    for x in np.linspace(0.125, 0.655, 22):
        q = np.interp(x, d, r)
        rows.append(ring((x, 1.285 - 0.01 * float(smooth(0.2, 0.13, x)), 0), q * 1.05, q, 18, u=Z, v=Y))
    sleeve = loft(rows, FIELD, angle=75).bump(0.0045, 0.045, 7)
    cuff = loft([ring((x, 1.285, 0), q * 1.04, q, 20, u=Z, v=Y) for x, q in ((0.615, 0.045), (0.616, 0.0575), (0.625, 0.059), (0.69, 0.055), (0.697, 0.052), (0.697, 0.037), (0.685, 0.031))], FIELD_DARK, angle=45)
    return shade(join(sleeve, cuff), reach=0.05, dark=0.55, edge=0.14).weigh(arm_weight)


def arms(sleeve, fist):
    left = join(sleeve, fist)
    return join(left, mirrored(left))


# ------------------------------------------------------------------ the face

def ear():
    """A solid left ear like a satellite dish: a disc, a rolled rim, a hollow and a lobe."""
    disc = cut(ball(1, 3, (0, 0, 0), (0.046, 0.056, 0.017)), ball(1, 2, (0.002, 0.003, 0.0225), (0.031, 0.039, 0.0165)))
    rim = tube(ring((0, 0.002, 0.005), 0.042, 0.052, 20, u=X, v=Y), 0.0105, 8, closed=True)
    parts = [disc, rim, ball(1, 2, (-0.014, -0.052, 0.002), (0.017, 0.018, 0.012)), ball(1, 2, (-0.028, -0.004, 0.012), (0.012, 0.015, 0.011)), tube([(-0.05, 0, -0.012), (-0.012, 0, -0.006)], [0.028, 0.03], 10)]
    across, out = unit((0.83, 0, -0.55)), unit((0.55, 0.05, 0.83))
    return join(parts).apply(np.stack([across, Y, out], 1)).move(np.array([0.147, 1.565, -0.006]) + across * 0.012 - out * 0.004)


def grin(k=1.0, n=9):
    """The mouth opening: a lopsided bean. Returns its outline, upper edge first, left to right."""
    t = np.linspace(-1, 1, n)
    edge = lambda s: np.c_[t * 0.079 * k, 1.449 + s * 0.031 * k * (1 - 0.8 * t * t) + 0.006 * t + 0.007 * t * t]
    return np.concatenate([edge(1), edge(-1)[::-1][1:-1]])


def head():
    rng = np.random.default_rng(4)
    rows = ((1.372, 0.05, 0.05, 0.024), (1.384, 0.092, 0.092, 0.03), (1.408, 0.126, 0.124, 0.034), (1.462, 0.15, 0.142, 0.027), (1.525, 0.146, 0.138, 0.018), (1.59, 0.131, 0.13, 0.012),
            (1.655, 0.119, 0.125, 0.006), (1.72, 0.105, 0.113, -0.002), (1.76, 0.08, 0.087, -0.006), (1.782, 0.045, 0.05, -0.008), (1.788, 0.012, 0.012, -0.008))
    clay = [loft([ring((0, y, z), rx, rz, 64) for y, rx, rz, z in curve(rows, 40)]), tube([(0, 1.3, -0.006), (0, 1.36, -0.002), (0, 1.44, 0.004)], [0.061, 0.057, 0.06], 18)]
    left = ear()
    clay += [left, left.copy().scale(-1, 1, 1)]
    clay += [ball(1, 2, (s * 0.088, 1.482, 0.108), (0.052, 0.042, 0.046)) for s in (-1, 1)]                     # cheeks
    clay += [ball(1, 2, (0, 1.4, 0.132), (0.046, 0.026, 0.034)), ball(1, 2, (0, 1.69, 0.076), (0.074, 0.028, 0.042))]   # chin and brow
    for p, r in EYES.values():                                                                                  # fleshy sockets
        clay.append(ball(r * 1.2, 3, np.add(p, (0, -0.004, -r * 0.42))))
    clay += [tube([(0, 1.645, 0.112), (0.001, 1.6, 0.138), (0.003, 1.56, 0.158)], [0.017, 0.023, 0.03], 12), ball(1, 3, (0.004, 1.532, 0.17), (0.04, 0.036, 0.038))]
    clay += [ball(1, 2, (0.004 + s * 0.031, 1.524, 0.153), (0.02, 0.019, 0.022)) for s in (-1, 1)]
    skin = fuse(clay, 0.0052, 6, 3900).paint(SKIN).hard(80)
    face = Surface(skin)
    z_at = lambda x, y: face.hit((x, y, 0.6), -Z)[2]

    lip = grin()
    skin = cut(skin, plate(grin(0.98), 0.14, '#4a1519').move((0, 0, 0.175)), *[ball(1, 1, (0.004 + s * 0.015, 1.5005, 0.176), (0.0075, 0.006, 0.01), '#7a3d30') for s in (-1, 1)]).hard(80)
    # Paint: a red nose, warm cheeks and ears, a darker neck, contact shadows round the eyes.
    v = skin.v
    ball_at = lambda c, r, soft=0.6: smooth(1, soft, np.linalg.norm((v - c) / r, axis=1))
    side = np.abs(v) * [1, 0, 0] + v * [0, 1, 1]
    near = lambda c, r: smooth(1, 0.3, np.linalg.norm((side - c) / r, axis=1))
    skin.tint(BLUSH, 0.85 * ball_at((0.004, 1.527, 0.18), (0.05, 0.044, 0.05), 0.45), SKIN)
    skin.tint(BLUSH, 0.5 * near((0.098, 1.49, 0.125), (0.055, 0.045, 0.08)), SKIN)
    skin.tint(BLUSH, 0.45 * near((0.17, 1.565, 0), (0.05, 0.075, 0.05)), SKIN)
    skin.tint(SKIN_DARK, 0.75 * near((0.163, 1.568, 0.012), (0.036, 0.044, 0.024)), SKIN)
    skin.tint(SKIN_DARK, smooth(1.405, 1.37, v[:, 1]), SKIN)
    skin.tint(SKIN_LIGHT, 0.6 * smooth(1.66, 1.76, v[:, 1]), SKIN)
    for p, r in EYES.values():
        d = np.linalg.norm(v - p, axis=1) / r
        skin.tone(1 - 0.38 * smooth(1.32, 1.02, d) * smooth(-0.6, 0.1, (v[:, 2] - p[2]) / r))
    skin.weigh(lambda v: {'neck': smooth(1.4, 1.35, v[:, 1]), 'head': smooth(1.35, 1.4, v[:, 1])})

    extra = []
    loop = curve([(x, y, z_at(x, y)) for x, y in lip], 40, closed=True)
    upper = loop[:, 1] > 1.449 + 0.076 * loop[:, 0]
    lips = tube(loop, [tuple(np.array((0.0085, 0.0092) if u else (0.0098, 0.0112)) * (1 - 0.35 * smooth(0.06, 0.079, abs(p[0])))) for u, p in zip(upper, loop)], 8, '#c26a59', closed=True, up=(0, 0, 1))
    lips.c[np.repeat(~upper, 8)] = lin('#b75f4f')
    extra.append(lips)
    # A full row of ordinary, uneven teeth with one missing, and a shorter row below.
    cream = ['#f6efdc', '#f1e7cd', '#efe4c6', '#f6efdc', '#e9dcb4']
    for i in range(8):
        x = -0.0595 + i * 0.017
        if i == 5:
            continue
        t = x / 0.079
        h = 0.027 * rng.uniform(0.86, 1.14) * (1 - 0.25 * t * t)
        top = 1.449 + 0.0315 * (1 - 0.8 * t * t) + 0.006 * t + 0.007 * t * t
        extra.append(box((0.0162 * rng.uniform(0.94, 1.03), h, 0.0125), (x, top - h / 2 + 0.002, z_at(x, 1.449) - 0.0095 + rng.uniform(-0.0015, 0.0015)), (0.06, x * 4.2 + rng.uniform(-0.1, 0.1), rng.uniform(-0.09, 0.09)), cream[rng.integers(5)], 0.3, 2, taper=1.12))
    for i in range(7):
        x = -0.046 + i * 0.0152
        t = x / 0.079
        h = 0.0195 * rng.uniform(0.8, 1.2) * (1 - 0.3 * t * t)
        low = 1.449 - 0.0315 * (1 - 0.8 * t * t) + 0.006 * t + 0.007 * t * t
        extra.append(box((0.0142, h, 0.011), (x, low + h / 2 + 0.001, z_at(x, 1.42) - 0.0105), (-0.05, x * 4.2, rng.uniform(-0.12, 0.12)), cream[rng.integers(5)], 0.3, 2, taper=0.92))
    for y in (1.4745, 1.4225):                                      # gums and tongue
        extra.append(tube([(x, y - 0.0165 * math.copysign(abs(x / 0.079) ** 2, y - 1.449) + 0.076 * x, z_at(x, 1.449) - 0.0215) for x in np.linspace(-0.066, 0.066, 9)], 0.0085, 7, '#b4565a'))
    extra.append(ball(1, 2, (0.004, 1.424, 0.132), (0.034, 0.011, 0.028), '#b84f57'))
    # Eyebrows: one shocked, one unimpressed.
    for pts, k in ((((0.022, 1.694), (0.045, 1.708), (0.07, 1.714), (0.096, 1.704)), 1.0), (((-0.024, 1.669), (-0.045, 1.676), (-0.068, 1.671), (-0.09, 1.655)), 0.92)):
        path = curve([(x, y, z_at(x, y) + 0.007) for x, y in pts], 8)
        extra.append(tube(path, [(0.011 * k * q, 0.0125 * k * q) for q in (0.55, 0.85, 1, 1, 0.95, 0.8, 0.6, 0.32)], 7, BEARD, angle=70, up=(0, 0, 1)).jitter(0.0012, 3))
    return shade(join(skin, join(extra).weigh({'head': 1})), reach=0.05, dark=0.55, edge=0.06, blur=4)


def eye_parts():
    """For an eye of radius 1 looking down +Z."""
    white = ball(1, 3, color='#fbfaf5', angle=180)
    white.tint('#e7a79a', lambda v: 0.55 * smooth(0.45, -0.1, v[:, 2]), '#fbfaf5')
    dome = lambda r, z: ring((0, 0, z), r, r, 20, u=X, v=Y)
    pupil = loft([dome(0.4, 0.86), dome(0.41, 0.93), dome(0.385, 0.965), dome(0.28, 1.0), dome(0.14, 1.026), dome(0.03, 1.033)], '#16161c', angle=60)
    glint = ball(1, 2, (0.135, 0.155, 1.012), (0.085, 0.085, 0.03), '#ffffff')
    arc = lambda r, a: ring((0, r * math.sin(a), 0), r * math.cos(a), r * math.cos(a), 24)
    lid = loft([arc(1.15, 1.5), arc(1.15, 1.25), arc(1.15, 0.9), arc(1.15, 0.55), arc(1.15, 0.25), arc(1.17, 0.1), arc(1.175, 0.02), arc(1.14, -0.035), arc(1.06, -0.035), arc(1.035, 0.03), arc(1.035, 0.5), arc(1.035, 1.0), arc(1.035, 1.5)], SKIN, angle=60)
    lid.tint(SKIN_DARK, lambda v: 0.8 * smooth(0.1, 0.0, v[:, 1]) + 0.35 * np.exp(-((v[:, 1] - 0.42) / 0.07) ** 2), SKIN)
    lid.tint(SKIN_LIGHT, lambda v: 0.5 * smooth(0.5, 1.1, v[:, 1]), SKIN)
    return white, join(pupil, glint), lid


# ------------------------------------------------------------------ hats, hair, beards, extras

def rr(y, rx, rz, z=0.0, sides=28, shape=None, lift=None):
    """A level ring round the head; lift(angle) raises parts of it. The front is at a quarter turn."""
    p = ring((0, y, z - 0.004), rx, rz, sides, shape=shape)
    if lift:
        p[:, 1] += lift((np.arange(sides) + 0.5) / sides * TAU)
    return p


front = lambda a: np.maximum(0, np.sin(a))
ribs = lambda n, k: lambda a: 1 + k * np.cos(a * n)
hairline = lambda a: 0.08 * smooth(0.3, 0.75, np.sin(a))


def fluff(r, p, color, seed, sub=2):
    return ball(r, sub, p, color=color, angle=40).bump(r * 0.2, r * 0.45, seed)


def beanie():
    cuff = loft([rr(y, rx, rz, 0, 44, ribs(22, 0.014), lift=lambda a: 0.034 * front(a)) for y, rx, rz in ((1.65, 0.143, 0.151), (1.645, 0.156, 0.164), (1.66, 0.163, 0.171), (1.69, 0.163, 0.171), (1.708, 0.156, 0.164), (1.706, 0.143, 0.151))], '#2b2f39', closed=True, angle=50)
    dome = loft([rr(y, rx, rz, 0, 44, ribs(22, k)) for y, rx, rz, k in ((1.685, 0.146, 0.154, 0.01), (1.73, 0.146, 0.154, 0.012), (1.775, 0.133, 0.14, 0.014), (1.812, 0.108, 0.114, 0.016), (1.84, 0.07, 0.074, 0.016), (1.853, 0.03, 0.032, 0.01))], HAT, angle=50)
    return [cuff, dome, fluff(0.046, (0, 1.88, -0.008), '#3a3f4b', 1)]


def brim(y, inner, outer, curl, color, thick=0.014, sides=36):
    rows = [(0, inner - 0.004), (0, inner + (outer - inner) * 0.5), (0.001, outer * 0.97), (0.3, outer), (0.7, outer), (0.999, outer * 0.97), (1, inner + (outer - inner) * 0.5), (1, inner - 0.004)]
    reach = lambda r: (r - inner) / (outer - inner)
    return loft([rr(y + t * thick, r, r * 1.03, 0, sides, lift=lambda a, k=max(0, reach(r)): curl(a) * k ** 1.4) for t, r in rows], color, closed=True, angle=45)


def tophat():
    crown = loft([rr(y, rx, rz, 0, 32) for y, rx, rz in ((1.7, 0.134, 0.14), (1.76, 0.131, 0.137), (1.87, 0.134, 0.14), (1.95, 0.144, 0.15), (1.982, 0.151, 0.157), (1.992, 0.147, 0.153), (1.99, 0.136, 0.141), (1.984, 0.12, 0.125))], HAT, angle=40)
    band = loft([rr(y, r, r + 0.006, 0, 32) for y, r in ((1.716, 0.13), (1.716, 0.1375), (1.722, 0.139), (1.758, 0.1375), (1.763, 0.13))], '#9c2f35', closed=True, angle=40)
    bow = [box((0.016, 0.034, 0.036), (0.139, 1.74, 0.036 + s * 0.024), (0.0, 0.26, 0), '#b23a40', 0.35, taper=1.25 if s else 1).rot(0, 0, 0) for s in (-1, 1)] + [box((0.02, 0.022, 0.016), (0.141, 1.74, 0.036), (0, 0.26, 0), '#7d2429', 0.35)]
    return [brim(1.7, 0.132, 0.222, lambda a: 0.026 * np.cos(a) ** 2, HAT, 0.013), crown, band, *bow]


def cowboy():
    felt = '#25211f'
    crown = loft([rr(y, rx, rz, 0, 32, lift=lambda a, k=k: k * np.cos(a) ** 2 + 0.006 * (k > 0) * np.sin(a)) for y, rx, rz, k in (
        (1.7, 0.136, 0.144, 0), (1.75, 0.133, 0.142, 0), (1.81, 0.126, 0.139, 0), (1.85, 0.112, 0.131, 0.012), (1.87, 0.09, 0.115, 0.024), (1.868, 0.06, 0.092, 0.014), (1.852, 0.03, 0.066, 0))], felt, angle=50)
    band = loft([rr(y, r, r + 0.008, 0, 32) for y, r in ((1.714, 0.13), (1.714, 0.1385), (1.72, 0.1395), (1.744, 0.1385), (1.749, 0.13))], '#a07c4c', closed=True, angle=40)
    star = plate([(math.sin(i * TAU / 10) * (0.018 if i % 2 == 0 else 0.0085), math.cos(i * TAU / 10) * (0.018 if i % 2 == 0 else 0.0085)) for i in range(10)], 0.008, '#e0b04a', 0.002).move((0, 1.732, 0.146))
    return [brim(1.697, 0.134, 0.25, lambda a: 0.075 * np.cos(a) ** 2 - 0.022 * np.abs(np.sin(a)), felt, 0.013, 40), crown, band, star]


def ushanka():
    cloth = loft([rr(y, rx, rz) for y, rx, rz in ((1.65, 0.143, 0.15), (1.72, 0.15, 0.157), (1.785, 0.136, 0.143), (1.82, 0.1, 0.106), (1.836, 0.04, 0.044))], '#4a505c', angle=55)
    seam = tube([(0, 1.655 + math.sin(t) * 0.183, -0.004 + math.cos(t) * 0.155) for t in np.linspace(0.45, 2.7, 12)], 0.006, 5, '#383d47')
    fur = [box((0.2, 0.098, 0.045), (0, 1.728, 0.143), (-0.12, 0, 0), bevel=0.45, seg=2), box((0.23, 0.15, 0.05), (0, 1.625, -0.147), bevel=0.45, seg=2)]
    fur += [box((0.05, 0.2, 0.125), (s * 0.155, 1.585, -0.008), (0, 0, s * 0.08), bevel=0.45, seg=2) for s in (-1, 1)]
    fur += [tube(ring((0, 1.69, -0.004), 0.143, 0.15, 20), 0.024, 8, closed=True)]
    fur = fuse(fur, 0.0095, 2, 1500).paint('#2b2a2e').hard(38).bump(0.011, 0.021, 4)
    return [cloth, seam, fur]


def bucket():
    green, dark, pale = '#64794a', '#47582f', '#73895a'
    skirt = loft([rr(y, r, r + 0.006, 0, 32, lift=lambda a, k=(r - 0.14) / 0.08: 0.05 * front(a) * k) for y, r in ((1.722, 0.138), (1.668, 0.198), (1.654, 0.214), (1.66, 0.221), (1.668, 0.216), (1.688, 0.196), (1.736, 0.146))], pale, closed=True, angle=45)
    crown = loft([rr(y, rx, rz, 0, 32) for y, rx, rz in ((1.72, 0.142, 0.149), (1.77, 0.137, 0.144), (1.82, 0.127, 0.133), (1.834, 0.12, 0.126), (1.838, 0.1, 0.105))], green, angle=45)
    band = loft([rr(y, r, r + 0.007, 0, 32) for y, r in ((1.726, 0.136), (1.726, 0.1455), (1.732, 0.147), (1.748, 0.1455), (1.752, 0.136))], dark, closed=True, angle=40)
    holes = [tube(ring((s * 0.134, 1.785, z), 0.007, 0.007, 8, u=Y, v=Z), 0.0025, 4, '#c8b26a', closed=True) for s in (-1, 1) for z in (-0.02, 0.012)]
    return [skirt, crown, band, *holes]


def helmet():
    """A plain steel helmet with a flared brim over the ears and neck."""
    steel, dark = '#5b6256', '#454b42'
    low = lambda a: -0.052 * smooth(0.35, -0.35, np.sin(a)) + 0.03 * front(a)
    rows = [(1.835, 0.03, 0.034, 0), (1.822, 0.078, 0.086, 0), (1.79, 0.119, 0.13, 0), (1.74, 0.143, 0.156, 0.1), (1.695, 0.151, 0.166, 0.5), (1.672, 0.162, 0.18, 0.85), (1.655, 0.182, 0.203, 1), (1.65, 0.184, 0.205, 1), (1.652, 0.178, 0.198, 1),
            (1.672, 0.156, 0.173, 0.85), (1.695, 0.145, 0.16, 0.5), (1.74, 0.137, 0.15, 0.1), (1.785, 0.113, 0.124, 0), (1.812, 0.07, 0.078, 0), (1.822, 0.026, 0.03, 0)]
    shell = loft([rr(y, rx, rz, -0.002, 32, lift=lambda a, k=k: low(a) * k) for y, rx, rz, k in rows], steel, angle=45)
    shell.c[32 * 8:] = lin('#3a322b')
    shell.tone(lambda v: 0.93 + 0.14 * noise(v, 0.05, 3))
    knobs = [ball(0.011, 1, (s * 0.146, 1.727, 0.0), (0.6, 1, 1), dark) for s in (-1, 1)]
    strap_ = [tube(curve([(s * 0.146, 1.655, 0.02), (s * 0.156, 1.55, 0.045), (s * 0.135, 1.43, 0.075), (s * 0.07, 1.372, 0.12), (0, 1.362, 0.135)], 10), (0.0095, 0.0035), 6, '#2e2620', box=0.8, up=(0, 0, 1)) for s in (-1, 1)]
    return [shell, *knobs, *strap_]


def afro():
    rng = np.random.default_rng(9)
    lumps = [ball(1, 3, (0, 1.735, -0.035), (0.19, 0.155, 0.165))]
    for i in range(110):
        y = 1 - 2 * (i + 0.5) / 110
        a, r = i * 2.39996, math.sqrt(1 - y * y)
        n = np.array([math.cos(a) * r, y, math.sin(a) * r])
        if n[2] > 0.25 and n[1] < 0.2:
            continue
        lumps.append(ball(rng.uniform(0.032, 0.046), 1, np.array([0, 1.735, -0.035]) + n * [0.195, 0.16, 0.18]))
    return [fuse(lumps, 0.0135, 1, 1900).paint(HAIR).hard(50)]


def flattop():
    """Bristles standing up, cut level, and shaved shorter toward the ears and the neck."""
    spike = lambda k: lambda a: 1 + k * np.cos(a * 15) + k * 0.6 * np.cos(a * 23 + 1)
    drop = lambda a: 0.085 * smooth(0.1, 0.8, -np.sin(a))
    rows = ((1.595, 0.128, 0.126, 0, 1.2, 1), (1.605, 0.136, 0.135, 0.002, 1.1, 0.95), (1.635, 0.137, 0.138, 0.006, 0.8, 0.7), (1.67, 0.135, 0.139, 0.01, 0.4, 0.4), (1.71, 0.133, 0.138, 0.02, 0.1, 0.12),
            (1.76, 0.135, 0.139, 0.034, 0, 0), (1.8, 0.139, 0.143, 0.046, 0, 0), (1.812, 0.134, 0.138, 0.05, 0, 0), (1.806, 0.085, 0.088, 0.02, 0, 0))
    top = loft([rr(y, rx, rz, -0.012 + (y - 1.6) * 0.05, 46, spike(k), lift=lambda a, h=h, d=d: hairline(a) * h - drop(a) * d + k * 0.12 * np.cos(a * 9)) for y, rx, rz, k, h, d in rows], HAIR, angle=35)
    fade = lambda c: smooth(1.685, 1.56, c[:, 1] - 0.05 * smooth(-0.02, 0.1, c[:, 2]))[:, None] * 0.5
    return [top.paint(lambda c, n: lin(HAIR) * (1 - fade(c)) + lin(SKIN_DARK) * fade(c))]


def mohawk():
    parts = []
    for i in range(8):
        a = -0.52 + i * 0.32
        out, back = np.array([0, math.cos(a), -math.sin(a)]), np.array([0, -math.sin(a), -math.cos(a)])
        root = np.array([0, 1.66, -0.008]) + out * [0, 0.118, 0.128]
        h = 0.1 + 0.055 * math.sin(math.pi * (i + 1) / 9)
        path = curve([root - out * 0.03, root + out * h * 0.45 + back * 0.004, root + out * h * 0.85 + back * 0.022, root + out * h + back * 0.045], 7)
        parts.append(tube(path, [(0.024, 0.034), (0.025, 0.036), (0.023, 0.034), (0.019, 0.029), (0.014, 0.022), (0.009, 0.014), (0.002, 0.004)], 9, '#c23c33', angle=60, up=back))
        parts[-1].tone(lambda v: 0.72 + 0.5 * smooth(0, h, (v - root) @ out))
    return parts


def bowl():
    cut_ = lambda a: 0.098 * smooth(0.15, 0.4, np.sin(a))
    lock = lambda k: lambda a: 1 + k * np.cos(a * 13)
    rows = ((1.6, 0.138, 0.14, 0.0, 1), (1.578, 0.15, 0.152, 0.01, 1), (1.582, 0.163, 0.165, 0.016, 1), (1.625, 0.166, 0.169, 0.014, 0.75), (1.7, 0.158, 0.164, 0.01, 0.15), (1.76, 0.135, 0.142, 0.008, 0), (1.803, 0.09, 0.096, 0.005, 0), (1.82, 0.035, 0.038, 0, 0))
    return [loft([rr(y, rx, rz, -0.004, 52, lock(k), lift=lambda a, h=h: cut_(a) * h) for y, rx, rz, k, h in rows], '#7a4a26', angle=50)]


def bun():
    comb = lambda k: lambda a: 1 + k * np.cos(a * 14)
    cap = loft([rr(y, rx, rz, -0.014, 42, comb(k), lift=lambda a, h=h: hairline(a) * h) for y, rx, rz, k, h in (
        (1.6, 0.126, 0.13, 0, 1.25), (1.615, 0.134, 0.138, 0.008, 1.1), (1.68, 0.128, 0.134, 0.012, 0.45), (1.735, 0.113, 0.121, 0.014, 0.1), (1.785, 0.077, 0.084, 0.016, 0), (1.806, 0.035, 0.04, 0.01, 0))], HAIR, angle=50)
    c = np.array([0, 1.842, -0.045])
    swirl = [tube(curve([c + np.array([math.cos(a) * r, h, math.sin(a) * r]) for a, r, h in ((0 + o, 0.047, -0.018), (1.6 + o, 0.045, 0.004), (3.2 + o, 0.034, 0.026), (4.8 + o, 0.014, 0.041))], 9), [0.014, 0.022, 0.026, 0.027, 0.026, 0.024, 0.021, 0.017, 0.01], 8, HAIR, angle=60) for o in (0, 2.09, 4.19)]
    tie = tube(ring(c + [0, -0.03, 0.004], 0.04, 0.04, 16), 0.009, 6, '#9c2f35', closed=True)
    return [cap, ball(0.043, 2, c, color=HAIR), *swirl, tie]


def moustache(size, color=BEARD, curl=0.0):
    parts = []
    for s in (-1, 1):
        path = curve([(s * -0.003, 1.4945, 0.187), (s * 0.03 * size, 1.4985, 0.186), (s * 0.064 * size, 1.487, 0.166), (s * 0.09 * size, 1.489 + curl * 0.4, 0.145), (s * (0.103 + curl * 0.2) * size, 1.507 + curl, 0.135)], 11)
        r = np.array([0.011, 0.0145, 0.0165, 0.0165, 0.015, 0.013, 0.0105, 0.0085, 0.0065, 0.0045, 0.0018])
        parts.append(tube(path, [(x * (0.7 + 0.3 * size), x) for x in r], 9, color, angle=65, up=(0, 0, 1)))
    return parts


def beard(rows, color, locks=9):
    """Wraps the jaw and dips under the mouth, so the teeth stay on show."""
    lock = lambda k: lambda a: (1 + k * np.cos(a * locks * 2 + 0.6) + k * 0.5 * np.cos(a * locks + 1)) * (1 - 0.2 * smooth(-0.15, -0.55, np.sin(a)))      # tucked away at the back
    dip = lambda a, d: -d * front(a) ** 0.7
    return loft([rr(y, rx, rz, z, 48, lock(k), lift=lambda a, d=d: dip(a, d)) for y, rx, rz, z, k, d in rows], color, angle=48)


def full():
    return [beard([(1.562, 0.14, 0.13, 0.016, 0, 0.143), (1.556, 0.156, 0.146, 0.018, 0.01, 0.146), (1.51, 0.165, 0.158, 0.024, 0.016, 0.112), (1.455, 0.168, 0.165, 0.03, 0.022, 0.066), (1.405, 0.158, 0.16, 0.036, 0.03, 0.026),
                   (1.362, 0.132, 0.138, 0.04, 0.04, 0.008), (1.33, 0.092, 0.1, 0.046, 0.05, 0), (1.318, 0.04, 0.046, 0.05, 0.03, 0)], BEARD), *moustache(0.85)]


def goatee():
    path = curve([(0, 1.414, 0.15), (0, 1.39, 0.165), (0.002, 1.35, 0.17), (0.006, 1.31, 0.164), (0.012, 1.283, 0.15)], 9)
    strand = lambda x, k: tube(path + [x, 0, -abs(x) * 0.4], [(r * k, r * 0.85 * k) for r in (0.012, 0.022, 0.026, 0.026, 0.023, 0.018, 0.013, 0.008, 0.002)], 9, BEARD, angle=60, up=(1, 0, 0))
    return [strand(0, 1.0), strand(0.02, 0.72), strand(-0.02, 0.72)]


def lumberjack():
    c = '#8a4b23'
    return [beard([(1.572, 0.14, 0.13, 0.016, 0, 0.153), (1.566, 0.157, 0.147, 0.018, 0.01, 0.156), (1.51, 0.17, 0.164, 0.026, 0.018, 0.112), (1.45, 0.175, 0.172, 0.034, 0.026, 0.06), (1.38, 0.166, 0.164, 0.044, 0.034, 0.018),
                   (1.31, 0.146, 0.135, 0.062, 0.045, 0), (1.24, 0.116, 0.098, 0.082, 0.055, 0), (1.18, 0.075, 0.062, 0.096, 0.07, 0), (1.145, 0.028, 0.024, 0.104, 0.06, 0)], c, 8), *moustache(1.15, c)]


def shades():
    parts = []
    for s in (-1, 1):
        o = np.array([(-0.045, 0.026), (0.052, 0.031), (0.056, 0.012), (0.044, -0.027), (0.018, -0.037), (-0.024, -0.034), (-0.044, -0.01)]) * [s, 1]
        o = curve(o, 21, closed=True)
        turn = lambda g: g.rot(0, s * 0.2, 0).scale(1.07).move((s * 0.061, 1.633, 0.163))
        parts.append(turn(plate(o, 0.009, '#10141b', 0.003, 35)))
        parts.append(turn(tube(np.c_[o, np.full(len(o), 0.002)], 0.0055, 6, '#262a33', closed=True)))
        parts.append(turn(box((0.02, 0.006, 0.003), (s * -0.012, 0.012, 0.0052), (0, 0, 0.6), '#7f93ab', 0.2)))
        parts.append(tube([(s * 0.113, 1.648, 0.15), (s * 0.133, 1.648, 0.128), (s * 0.143, 1.645, 0.06), (s * 0.146, 1.636, 0.0), (s * 0.146, 1.61, -0.028)], (0.0045, 0.008), 6, '#262a33', box=0.5))
    parts.append(tube([(-0.022, 1.64, 0.1705), (0, 1.647, 0.176), (0.022, 1.64, 0.1705)], 0.0062, 6, '#262a33'))
    return parts


def monocle():
    gold, c = '#e0b04a', np.array([-0.056, 1.617, 0.158])
    rim = loft([ring(c + [0, 0, z], r, r, 24, u=X, v=Y) for r, z in ((0.0455, -0.005), (0.0545, -0.006), (0.0585, 0), (0.0545, 0.006), (0.0455, 0.005))], gold, closed=True, angle=45)
    chain = curve([c + [-0.053, -0.012, 0], (-0.128, 1.56, 0.14), (-0.142, 1.47, 0.118), (-0.13, 1.4, 0.118), (-0.118, 1.36, 0.13)], 24)
    links = [ball(0.0048, 1, p, color=gold) for p in chain]
    return [rim, tube(ring(c + [-0.0605, -0.012, 0], 0.006, 0.006, 8, u=X, v=Y), 0.002, 5, gold, closed=True), *links]


def scarf():
    red, cream = '#a93238', WOOL
    parts = []
    for i, (y, rx, r, tilt, z) in enumerate(((1.33, 0.112, 0.029, 0.05, 0.004), (1.374, 0.106, 0.031, -0.04, 0.012))):
        path = [(math.cos(a) * rx, y + math.sin(a * 2 + i) * 0.005 - math.sin(a) * tilt * 0.12, math.sin(a) * rx * 0.93 + z) for a in np.arange(26) / 26 * TAU]
        roll = tube(path, [(r * (1 + 0.09 * math.sin(k * 1.9 + i)), r * 0.92) for k in range(26)], 10, red, closed=True, angle=70)
        parts.append(roll)
    parts.append(fuse([ball(1, 2, (0.062, 1.338, 0.128), (0.04, 0.034, 0.028)), ball(1, 2, (0.055, 1.36, 0.122), (0.036, 0.02, 0.026))], 0.007, 2, 260).paint('#96292f').hard(60))
    for x, z, n, lean in ((0.076, 0.166, 6, 0.08), (0.046, 0.16, 5, -0.06)):
        steps = 13
        rows = [ring((x + lean * (t * 0.25), 1.33 - t * n * 0.048, z + 0.022 * math.sin(t * 2.4) - 0.012 * t), 0.041 + 0.005 * t, 0.0125, 12, 0.6, u=unit((1, 0, -0.12)), v=unit((0.12, 0, 1))) for t in np.linspace(0, 1, steps)]
        tail = loft(rows, red, angle=60)
        tail.c[:12 * (steps - 1)][(np.repeat(np.arange(steps - 1), 12) % 4) == 2] = lin(cream)
        parts.append(tail)
        end = rows[-1].mean(0)
        parts += [tube([end + [k * 0.012, 0.004, 0], end + [k * 0.0135, -0.03, 0.002 * k]], [0.0052, 0.0035], 5, cream) for k in range(-3, 4)]
    return parts


# ------------------------------------------------------------------ the soldiers

def soldier_body():
    """Field-grey tunic, belt with pouches, grey trousers and tall boots. Plain on purpose: no badges of any kind."""
    table = curve([(0.715, 0.186, 0.152), (0.8, 0.176, 0.142), (0.88, 0.16, 0.128), (0.935, 0.152, 0.122), (1.0, 0.158, 0.13), (1.1, 0.172, 0.137), (1.2, 0.184, 0.13), (1.27, 0.176, 0.114), (1.31, 0.145, 0.1), (1.335, 0.105, 0.086)], 24)
    rows = [ring((0, 0.735, 0), 0.15, 0.12, 28, 0.25)] + [ring((0, y, 0.004), rx, rz, 28, 0.28, shape=lambda a: 1 + 0.03 * float(smooth(0.86, 0.73, y)) * np.sin(a * 6)) for y, rx, rz in table]
    shell = loft(rows, FIELD, angle=70).bump(0.0045, 0.06, 5)
    cloth, parts = Surface(shell), [shell]
    parts.append(cloth.drape(box((0.05, 0.6, 0.007), (0.012, 1.02, 0.0035), color=mix(FIELD, FIELD_DARK, 0.35), bevel=0.3, div=(2, 18, 1))))
    z = lambda x, y: cloth.hit((x, y, 0.5), -Z)[2]
    parts += [ball(0.0088, 1, (0.012, y, z(0.012, y) + 0.008), (1, 1, 0.55), '#9a9c92') for y in (1.27, 1.19, 1.11, 1.03, 0.86)]
    for s in (-1, 1):
        for x, y, w, h in ((0.088, 1.13, 0.082, 0.085), (0.1, 0.825, 0.094, 0.1)):
            parts.append(cloth.drape(box((w, h, 0.013), (s * x, y, 0.0065), color=FIELD, bevel=0.35, div=(3, 3, 1))))
            parts.append(cloth.drape(box((w * 1.07, 0.03, 0.02), (s * x, y + h * 0.42, 0.01), color=FIELD_DARK, bevel=0.35, div=(3, 1, 1))))
            parts.append(ball(0.007, 1, (s * x, y + h * 0.4, z(s * x, y + h * 0.4) + 0.02), (1, 1, 0.5), '#9a9c92'))
    collar = [((0.092, 0.08), 1.318), ((0.1, 0.09), 1.335), ((0.094, 0.084), 1.372), ((0.088, 0.078), 1.38), ((0.08, 0.071), 1.372), ((0.082, 0.072), 1.325)]
    parts.append(loft([ring((0, y, 0.004), *r, 24, shape=lambda a: 1 - 0.06 * np.exp(-((a - math.pi / 2) / 0.16) ** 2)) for r, y in collar], FIELD_DARK, closed=True, angle=45))
    parts += [box((0.05, 0.062, 0.011), (s * 0.037, 1.327, 0.096), (-0.3, s * 0.28, s * 0.42), FIELD_DARK, 0.35) for s in (-1, 1)]

    belt = loft([ring((0, y, 0.004), 0.152 * k, 0.123 * k, 32, 0.28) for y, k in ((0.914, 1.0), (0.912, 1.055), (0.918, 1.07), (0.952, 1.07), (0.958, 1.055), (0.956, 1.0))], BLACK, closed=True, angle=45)
    around = Surface(shell, belt)
    kit_ = [belt, around.drape(box((0.052, 0.042, 0.009), (0.0, 0.935, 0.0045), color='#8f9288', bevel=0.3)), around.drape(box((0.03, 0.022, 0.013), (0.0, 0.935, 0.0065), color='#a7aa9f', bevel=0.3))]
    for s in (-1, 1):
        for i in range(3):
            a = 0.42 + i * 0.36
            n = np.array([s * math.sin(a), 0, math.cos(a)])
            q = around.hit(n * 0.5 + [0, 0.925, 0], -n)
            frame = np.stack([np.cross(Y, n), Y, n], 1)
            kit_.append(join(box((0.05, 0.066, 0.036), (0, 0, 0.016), color='#3a2c22', bevel=0.22, seg=2), box((0.054, 0.028, 0.042), (0, 0.022, 0.016), color='#33261e', bevel=0.25), box((0.011, 0.036, 0.006), (0, 0.0, 0.0375), color='#5a4735', bevel=0.2)).apply(frame).move(q))
        path = [(s * 0.082, 0.955, 0.13), (s * 0.085, 1.08, 0.142), (s * 0.09, 1.2, 0.132), (s * 0.1, 1.3, 0.07), (s * 0.095, 1.33, 0.0), (s * 0.08, 1.29, -0.08), (s * 0.045, 1.18, -0.13), (s * 0.02, 1.06, -0.135), (s * 0.02, 0.955, -0.125)]
        kit_.append(strap(path, Surface(shell), 0.026, BLACK, 0.007, 0.005, 30))
    # On the back: a bread bag, a water bottle and a fluted tin.
    bag = lambda g, x, y: g.rot(0, math.pi + x * 1.6, 0).move(around.hit((x, y, -0.5), Z))
    kit_.append(bag(join(box((0.12, 0.13, 0.05), (0, 0, 0.024), color='#6f6b52', bevel=0.3, seg=2), box((0.126, 0.07, 0.058), (0, 0.035, 0.026), color='#7c785d', bevel=0.3, seg=2)), 0.088, 0.875))
    kit_.append(bag(join(ball(1, 2, (0, 0, 0.03), (0.046, 0.062, 0.034), '#575c50'), tube([(0, 0.055, 0.03), (0, 0.085, 0.03)], [0.016, 0.016], 9, BLACK), tube(ring((0, 0.0, 0.03), 0.049, 0.037, 14, u=X, v=Z), 0.006, 5, '#33261e', closed=True)), 0.028, 0.865))
    tin = lathe([(0.045, 0), (0.05, 0.004), (0.05, 0.05), (0.053, 0.056), (0.053, 0.2), (0.057, 0.204), (0.057, 0.238), (0.045, 0.244)], 16, '#5f675a', angle=35)
    kit_.append(tin.move((0, -0.12, 0)).rot(0, 0, 1.25).move((-0.055, 0.985, -0.19)))
    parts = join(parts + kit_).weigh(torso_weight)

    legs = [(0.82, 0.084, 0.098, 0), (0.73, 0.091, 0.1, 0), (0.63, 0.083, 0.09, 0), (0.55, 0.076, 0.083, 0), (0.505, 0.081, 0.087, 0.005), (0.465, 0.073, 0.079, 0.008), (0.43, 0.08, 0.083, 0.004), (0.395, 0.072, 0.075, 0), (0.36, 0.06, 0.063, 0)]
    pants = trousers(legs, [(0.69, 0.09, 0.075), (0.74, 0.14, 0.108), (0.79, 0.152, 0.118), (0.86, 0.146, 0.115)], FIELD_PANTS, 6, 1300)
    left = boot([(0.405, 0.071, 0.075, -0.004), (0.33, 0.071, 0.077, -0.006), (0.25, 0.064, 0.071, -0.004), (0.18, 0.057, 0.064, 0), (0.12, 0.058, 0.066, 0.006), (0.06, 0.055, 0.06, 0.01)], BLACK, '#1c1816', laces=False)
    rim = tube(ring((0.095, 0.404, -0.004), 0.07, 0.074, 18), 0.0075, 6, '#3a322c', closed=True)
    left = join(left, rim)
    lower = join(pants, left, left.copy().scale(-1, 1, 1)).weigh(leg_weight)
    return shade(join(parts, lower), reach=0.1, dark=0.6, edge=0.14)


def bandage_roll():
    """A rolled strip of gauze lying along X; the spiral shows at both ends."""
    turns, n = 5.2, 84
    t = np.linspace(0, 1, n)
    a, r = t * turns * TAU, 0.0045 + (0.0325 - 0.0045) * t
    path = np.c_[t * 0, np.cos(a) * r, np.sin(a) * r]
    out = unit(path)
    rng = np.random.default_rng(1)
    rows = [ring(p + [rng.uniform(-0.0012, 0.0012), 0, 0], 0.034, 0.0021, 4, 1, u=X, v=o) for p, o in zip(path, out)]
    strip = loft(rows, WOOL, angle=35)
    strip.tone(lambda v: 0.86 + 0.14 * smooth(0.029, 0.032, np.linalg.norm(v[:, 1:], axis=1)))
    core = tube([(-0.0325, 0, 0), (0.0325, 0, 0)], 0.0325 - 0.003, 18, '#b9b19c')
    return shade(join(strip, core.scale(1, 0.86, 0.86)), reach=0.012, dark=0.5, edge=0.05)


WARDROBE = {
    'hat': {'beanie': beanie, 'tophat': tophat, 'cowboy': cowboy, 'ushanka': ushanka, 'bucket': bucket, 'helmet': helmet},
    'hair': {'afro': afro, 'flattop': flattop, 'mohawk': mohawk, 'bowl': bowl, 'bun': bun},
    'beard': {'full': full, 'goatee': goatee, 'moustache': lambda: moustache(1.2, curl=0.012), 'lumberjack': lumberjack},
    'extra': {'shades': shades, 'monocle': monocle, 'scarf': scarf},
}


def build():
    start()
    rig, fist = skeleton(JOINTS), hand()
    add('body', body(), uv=True, armature=rig)
    add('arms', arms(puffer_sleeve(), fist), uv=True, armature=rig)
    add('head_mesh', head(), armature=rig)                           # 'head' is a bone; two nodes with one name confuse GLTFLoader
    add('soldier_body', soldier_body(), armature=rig)
    add('soldier_arms', arms(tunic_sleeve(), fist), armature=rig)
    for name, g in zip(('eye_ball', 'eye_pupil', 'eye_lid'), eye_parts()):
        add(name, g)
    for name, g in zip(('bag_body', 'bag_flap'), satchel()):
        add(name, g)
    add('bandage_roll', bandage_roll())
    for slot, options in WARDROBE.items():
        for name, make in options.items():
            add(f'{slot}_{name}', shade(join(make()), reach=0.06, dark=0.6, edge=0.16))
    save('guy')


if __name__ == '__main__':
    build()
