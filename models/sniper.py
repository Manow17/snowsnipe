"""The rifles. Gun space: muzzle to -Z, up +Y, origin at the trigger; every point in GUN (src/weapon/sniper.js) holds."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import *

STOCK, STOCK_LIGHT, STOCK_DARK = '#8aa46d', '#a2bd83', '#647851'
METAL, METAL_LIGHT, METAL_DARK, BLACK = '#2e4866', '#405a80', '#1a2636', '#0b141b'
BOLT, BOLT_DARK = '#cfe0ed', '#9aa8b2'
WOOD, WOOD_LIGHT, WOOD_DARK, STEEL, STEEL_LIGHT, STEEL_DARK = '#7d5130', '#9a6a42', '#56351e', '#3a4044', '#565e63', '#23272a'
X, Y, Z = np.eye(3)
BORE, SCOPE, AXIS = 0.058, 0.142, np.array([0, 0.066, 0.052])       # barrel height, scope height, bolt axis


def slices(rows, color, sides=14, box_=0.3, angle=35):
    """A loft along Z from (z, y, half width, half height)."""
    return loft([ring((0, y, z), rx, ry, sides, box_, u=X, v=Y) for z, y, rx, ry in rows], color, angle=angle)


def pipe(rows, color, y=0.0, sides=20, closed=False, shape=None, angle=35):
    """A turned part along Z from (z, radius)."""
    return loft([ring((0, y, z), r, r, sides, u=X, v=Y, shape=shape) for z, r in rows], color, cap=not closed, closed=closed, angle=angle)


def lit(g, base, light, dark):
    """Paler on top, deeper below, the way the picture is painted."""
    up = g.normals()[:, 1]
    return g.tint(light, 0.9 * smooth(0.25, 0.75, up), base).tint(dark, 0.9 * smooth(-0.2, -0.7, up), base)


def screw(p, side, r=0.005, color=METAL_LIGHT):
    p, side = np.asarray(p, float), np.asarray(side, float)
    head = lathe([(r * 0.9, -0.002), (r, 0.0006), (r * 0.8, 0.0018)], 10, color).aim(p, p + side)
    slot = box((r * 1.5, 0.0006, r * 0.3), (0, 0.0019, 0), color=BLACK, bevel=0).aim(p, p + side)
    return [head, slot]


def guard(points, color, wide=0.0065, thick=0.0028, n=18):
    return tube(curve(points, n), (thick, wide), 8, color, box=0.7, up=X, angle=40)


def trigger(color):
    return tube(curve([(0, -0.012, 0.0), (0, -0.026, 0.0035), (0, -0.038, 0.0015), (0, -0.047, -0.0055)], 8), [(0.0045, 0.0042)] * 5 + [(0.004, 0.0038), (0.0034, 0.0034), (0.002, 0.0026)], 8, color, up=X, angle=50)


def grip(rows):
    """The part the right hand closes round: slim, swollen in the palm, with room for the fingers in front."""
    return loft([ring((0, y, z), rx, rz, 16, 0.15) for y, z, rx, rz in rows])


def stock():
    spine = slices([(0.372, -0.052, 0.0215, 0.071), (0.345, -0.048, 0.0235, 0.0735), (0.29, -0.034, 0.025, 0.066), (0.23, -0.014, 0.0245, 0.049), (0.17, 0.006, 0.0225, 0.034), (0.12, 0.016, 0.021, 0.0275), (0.08, 0.018, 0.0225, 0.03),
                    (0.04, 0.016, 0.027, 0.035), (-0.03, 0.014, 0.0275, 0.036), (-0.12, 0.013, 0.0265, 0.035), (-0.16, 0.012, 0.0235, 0.034), (-0.3, 0.014, 0.0225, 0.032), (-0.39, 0.023, 0.0205, 0.025), (-0.435, 0.032, 0.0165, 0.0165), (-0.452, 0.038, 0.0105, 0.01)], STOCK, 20, 0.42)
    held = grip([(0.02, 0.052, 0.017, 0.026), (-0.012, 0.061, 0.0158, 0.0245), (-0.035, 0.0675, 0.0152, 0.0235), (-0.058, 0.0745, 0.0166, 0.025), (-0.08, 0.082, 0.0165, 0.0245), (-0.097, 0.0885, 0.0178, 0.0265), (-0.106, 0.0915, 0.0165, 0.024)])
    cheek = box((0.037, 0.03, 0.145), (0, 0.028, 0.247), (0.075, 0, 0), bevel=0.35, seg=2)
    g = fuse([spine, held, cheek], 0.0036, 2, 2300).paint(STOCK).hard(36)
    skin = Surface(g)
    parts = [lit(g, STOCK, STOCK_LIGHT, STOCK_DARK)]
    # Rubber-look panels with ridges, on the grip and under the fore-end.
    for s in (-1, 1):
        for i in range(6):
            y = -0.03 - i * 0.0105
            z = 0.0665 + (-0.035 - y) * 0.31
            q = skin.hit((s * 0.1, y, z), (-s, 0, 0))
            parts.append(box((0.0026, 0.0052, 0.03), q + [s * 0.0002, 0, 0], color=STOCK_DARK, bevel=0.3))
        for i in range(9):
            z = -0.17 - i * 0.0155
            q = skin.hit((s * 0.1, 0.008, z), (-s, 0, 0))
            parts.append(box((0.0026, 0.027, 0.0075), q + [s * 0.0002, 0, 0], (0.35, 0, 0), STOCK_DARK, 0.3))
        for z, y in ((0.0, 0.03), (-0.115, 0.03)):
            parts += screw(skin.hit((s * 0.1, y, z), (-s, 0, 0)), (s, 0, 0))
    parts.append(slices([(0.3735, -0.052, 0.0222, 0.0718), (0.369, -0.052, 0.0232, 0.073), (0.364, -0.0515, 0.0232, 0.073), (0.3595, -0.051, 0.0222, 0.0718)], '#dfe6cf', 20, 0.42))   # pale spacer
    for z, y in ((0.3, -0.099), (-0.36, -0.006)):                      # sling studs
        parts.append(tube(ring((0, y - 0.008, z), 0.009, 0.0085, 12, u=Z, v=Y), 0.0022, 6, METAL, closed=True))
    return shade(join(parts), reach=0.05, dark=0.55, edge=0.16)


def metalwork():
    parts = []
    pad = slices([(0.372, -0.052, 0.0232, 0.073), (0.379, -0.0525, 0.0245, 0.0755), (0.396, -0.053, 0.0245, 0.0765), (0.404, -0.053, 0.0205, 0.0715)], METAL_DARK, 20, 0.42)
    parts += [pad, *[slices([(z, -0.053, 0.0252, 0.077), (z + 0.003, -0.053, 0.0252, 0.077)], BLACK, 20, 0.42) for z in (0.382, 0.389)]]
    # Receiver, opened up on the right so the bolt can be seen working.
    body = slices([(0.106, BORE, 0.0165, 0.016), (0.1, BORE, 0.0205, 0.0195), (0.06, BORE, 0.0215, 0.0205), (-0.142, BORE, 0.0215, 0.0205), (-0.152, BORE, 0.0185, 0.0175)], METAL, 20, 0.12)
    body = cut(body, box((0.05, 0.05, 0.062), (0.027, BORE + 0.027, -0.022), color=BLACK, bevel=0), box((0.05, 0.05, 0.07), (0.0265, BORE + 0.0235, 0.082), color=BLACK, bevel=0), pipe([(0.12, 0.0168), (-0.06, 0.0168)], BLACK, AXIS[1]))
    parts.append(lit(body.hard(35), METAL, METAL_LIGHT, METAL_DARK))
    barrel = pipe([(-0.145, 0.0165), (-0.152, 0.0195), (-0.172, 0.0195), (-0.18, 0.0175), (-0.3, 0.0152), (-0.56, 0.0134), (-0.79, 0.0126)], METAL, BORE)
    parts.append(lit(barrel, METAL, METAL_LIGHT, METAL_DARK))
    # Muzzle brake with a real bore and slots all the way through.
    brake = pipe([(-0.77, 0.0135), (-0.774, 0.0182), (-0.782, 0.0192), (-0.848, 0.0192), (-0.8575, 0.0178), (-0.86, 0.0155), (-0.86, 0.0082), (-0.82, 0.0076)], METAL, BORE)
    brake = cut(brake, *[box((0.06, 0.013, 0.0085), (0, BORE, z), color=BLACK, bevel=0) for z in (-0.796, -0.8135, -0.831)]).hard(35)
    brake.c[np.linalg.norm(brake.centres()[:, :2] - [0, BORE], axis=1) < 0.0076] = lin(BLACK)
    parts.append(lit(brake, METAL, METAL_LIGHT, METAL_DARK))
    parts.append(pipe([(-0.758, 0.0128), (-0.76, 0.0152), (-0.768, 0.0152), (-0.77, 0.0128)], METAL_DARK, BORE))
    # Trigger group and magazine.
    parts += [guard([(0, -0.016, 0.044), (0, -0.036, 0.0415), (0, -0.052, 0.03), (0, -0.0585, 0.004), (0, -0.0565, -0.024), (0, -0.041, -0.038), (0, -0.02, -0.041)], METAL_DARK), trigger(METAL_LIGHT)]
    parts.append(box((0.024, 0.006, 0.17), (0, -0.0225, -0.03), color=METAL, bevel=0.4))
    parts.append(box((0.031, 0.05, 0.074), (0, -0.036, -0.087), (0.05, 0, 0), METAL_DARK, 0.16, 2))
    parts += [box((0.0335, 0.0035, 0.06), (0, -0.034 - i * 0.0085, -0.087 - i * 0.0004), (0.05, 0, 0), METAL, 0.3) for i in range(3)]
    parts.append(box((0.0345, 0.008, 0.08), (0, -0.0625, -0.0885), (0.05, 0, 0), METAL, 0.35, 2))
    parts.append(box((0.013, 0.016, 0.006), (0, -0.032, -0.0455), (0.25, 0, 0), METAL_LIGHT, 0.3))
    # Safety catch and rail.
    parts.append(tube([(0.018, 0.047, 0.066), (0.026, 0.05, 0.068), (0.029, 0.056, 0.066)], [0.004, 0.0038, 0.0045], 7, '#c8594a'))
    parts.append(box((0.021, 0.0085, 0.205), (0, 0.0805, -0.062), color=METAL_DARK, bevel=0.25))
    parts += [box((0.0265, 0.0062, 0.0085), (0, 0.0868, 0.032 - i * 0.0145), color=METAL, bevel=0.2) for i in range(14)]
    return shade(join(parts), reach=0.035, dark=0.6, edge=0.22)


def scope():
    knurl = lambda n, k: lambda a: 1 + k * np.cos(a * n)
    outer = [(0.0922, 0.0302), (0.0925, 0.0322), (0.089, 0.0336), (0.071, 0.0336), (0.067, 0.0322), (0.05, 0.032), (0.024, 0.0216), (0.017, 0.0205), (-0.15, 0.0205), (-0.158, 0.0214), (-0.212, 0.0364), (-0.222, 0.0376), (-0.262, 0.0376), (-0.266, 0.0386), (-0.29, 0.0386), (-0.294, 0.0372), (-0.2945, 0.035)]
    inner = [(-0.2905, 0.0333), (-0.278, 0.0327), (-0.27, 0.0318), (-0.215, 0.029), (-0.15, 0.0165), (0.02, 0.0165), (0.05, 0.0252), (0.077, 0.0262), (0.084, 0.0265), (0.0905, 0.0274)]
    n = 36
    body = lit(pipe(outer + inner, METAL, SCOPE, n, closed=True), METAL, METAL_LIGHT, METAL_DARK)
    body.c[n * (len(outer) - 1):n * (len(outer) + len(inner) - 1)] = lin(BLACK)
    body.shade[n * len(outer):] = 1
    parts = [body, pipe([(0.0855, 0.0328), (0.0845, 0.0348), (0.0755, 0.0348), (0.0745, 0.0328)], METAL_DARK, SCOPE, 48, closed=True, shape=knurl(24, 0.014))]
    # Turrets, with white index marks.
    c = np.array([0, SCOPE, -0.065])
    saddle = [(-0.036, 0.0212, 0.35), (-0.042, 0.0235, 0.35), (-0.088, 0.0235, 0.35), (-0.094, 0.0212, 0.35), (-0.094, 0.0185, 0), (-0.036, 0.0185, 0)]     # a sleeve round the tube
    parts.append(loft([ring((0, SCOPE, z), r, r, 20, square, u=X, v=Y) for z, r, square in saddle], METAL, closed=True, angle=35))
    turned = lambda rows: loft([ring((0, y, 0), r, r, 32, shape=knurl(16, 0.03 if 0.0315 < y < 0.0485 else 0)) for y, r in rows], METAL, angle=35)
    top = [turned([(0.018, 0.0165), (0.03, 0.0165), (0.0305, 0.0195), (0.032, 0.0205), (0.048, 0.0205), (0.05, 0.0192), (0.053, 0.0175), (0.0535, 0.013)]), lathe([(0.0052, 0.052), (0.0052, 0.0545), (0.004, 0.0552)], 10, METAL_LIGHT)]
    top += [box((0.0012, 0.004, 0.0012), (0, 0.0275, 0.0166), color='#eef4f8', bevel=0).rot(0, a, 0) for a in np.linspace(-1.2, 1.2, 7)]
    parts += [join(top).move(c), join(top).move((0, 0.001, 0)).scale(0.92).rot(0, 0, -math.pi / 2).move(c)]
    parts.append(turned([(0.018, 0.0165), (0.026, 0.0165), (0.028, 0.015)]).move((0, 0.001, 0)).scale(0.92).rot(0, 0, math.pi / 2).move(c))
    # Mounts: split rings with clamp screws, on posts that bite the rail.
    for z in (0.0, -0.13):
        parts.append(pipe([(z + 0.0105, 0.0208), (z + 0.0105, 0.0238), (z + 0.0088, 0.0254), (z - 0.0088, 0.0254), (z - 0.0105, 0.0238), (z - 0.0105, 0.0208)], METAL_DARK, SCOPE, 24, closed=True))
        parts.append(box((0.024, 0.036, 0.021), (0, 0.1045, z), color=METAL_DARK, bevel=0.14, seg=2, taper=0.9))
        parts.append(box((0.034, 0.012, 0.019), (0, 0.088, z), color=METAL_DARK, bevel=0.25))
        for s in (-1, 1):
            parts.append(box((0.009, 0.009, 0.0205), (s * 0.0262, SCOPE, z), color=METAL_DARK, bevel=0.2))
            for k in (-0.0055, 0.0055):
                parts += screw((s * 0.0262, SCOPE + 0.0045, z + k), Y, 0.003)
        parts += screw((0.017, 0.088, z), X, 0.0048)
    return shade(join(parts), reach=0.03, dark=0.5, edge=0.22)


def bolt():
    """Around its own axis, so it can turn and slide. The knob is where knob() in sniper.js says."""
    body = pipe([(0.0465, 0.0085), (0.0455, 0.0112), (0.039, 0.0125), (0.038, 0.0158), (0.0345, 0.0165), (0.0055, 0.0165), (0.004, 0.0152), (0.0, 0.0145), (-0.096, 0.0145), (-0.1, 0.012)], BOLT, 0, 20)
    parts = [lit(body, BOLT, '#e6f1fa', BOLT_DARK)]
    parts += [box((0.0024, 0.004, 0.075), np.array([math.cos(a), math.sin(a), 0]) * 0.0142 + [0, 0, -0.05], (0, 0, a), BOLT_DARK, 0.2) for a in (0.5, 1.6, 2.7, 3.8, 5.6)]
    path = curve([(0.01, -0.002, 0.02), (0.022, -0.005, 0.0205), (0.038, -0.0125, 0.0255), (0.058, -0.0245, 0.0345), (0.075, -0.0375, 0.0435), (0.0835, -0.044, 0.049)], 12)
    parts.append(tube(path, [(0.0088 - 0.0042 * float(smooth(0, 0.45, t)), 0.0085 - 0.0036 * float(smooth(0, 0.45, t))) for t in np.linspace(0, 1, 12)], 10, BOLT, angle=60))
    along = unit(path[-1] - path[-2])
    knob = lathe([(0.0055, -0.0125), (0.0095, -0.0105), (0.0128, -0.004), (0.0133, 0.002), (0.0118, 0.0085), (0.007, 0.0125), (0.0025, 0.0135)], 16, BOLT, angle=60)
    parts.append(lit(knob.aim((0, 0, 0), along).move((0.086, -0.046, 0.051)), BOLT, '#e6f1fa', BOLT_DARK))
    return shade(join(parts), reach=0.02, dark=0.5, edge=0.14)


def service_rifle():
    """A 1940s infantry rifle for the soldiers: one long walnut stock, bent bolt, iron sights. No markings."""
    wood = slices([(0.352, -0.071, 0.019, 0.06), (0.335, -0.07, 0.0215, 0.0625), (0.27, -0.06, 0.0225, 0.0535), (0.2, -0.045, 0.021, 0.0415), (0.14, -0.026, 0.0185, 0.031), (0.1, -0.012, 0.0178, 0.0285), (0.06, 0.004, 0.0205, 0.031), (0.02, 0.014, 0.0245, 0.0335),
                   (-0.1, 0.0135, 0.0245, 0.0345), (-0.16, 0.013, 0.0225, 0.0345), (-0.3, 0.0165, 0.0215, 0.0325), (-0.45, 0.026, 0.0195, 0.026), (-0.6, 0.035, 0.0175, 0.0205), (-0.655, 0.038, 0.0155, 0.017)], WOOD, 18, 0.3)
    held = grip([(0.0, 0.058, 0.0165, 0.026), (-0.03, 0.0675, 0.0155, 0.025), (-0.056, 0.077, 0.0162, 0.0255), (-0.076, 0.087, 0.015, 0.0225), (-0.085, 0.092, 0.0105, 0.015)])
    g = fuse([wood, held], 0.0036, 3, 2100).paint(WOOD).hard(45)
    lit(g, WOOD, WOOD_LIGHT, WOOD_DARK).tone(lambda v: 1 + 0.13 * noise(v * [1, 1, 0.1], 0.008, 3))            # grain
    skin = Surface(g)
    top = slices([(-0.2, 0.062, 0.0175, 0.0175), (-0.204, 0.0625, 0.0195, 0.0195), (-0.41, 0.0615, 0.0175, 0.0172), (-0.414, 0.061, 0.0155, 0.015)], WOOD, 18, 0.2)
    parts = [g, lit(top, WOOD, WOOD_LIGHT, WOOD_DARK)]
    steel = lambda m: lit(m, STEEL, STEEL_LIGHT, STEEL_DARK)
    parts.append(steel(slices([(0.35, -0.071, 0.0205, 0.0615), (0.358, -0.0715, 0.0205, 0.0615), (0.361, -0.0715, 0.018, 0.058)], STEEL, 18, 0.3)))
    body = slices([(0.105, 0.052, 0.012, 0.0115), (0.098, 0.054, 0.0165, 0.0155), (0.03, 0.057, 0.0185, 0.0175), (-0.135, 0.058, 0.0195, 0.0185), (-0.15, 0.058, 0.0165, 0.0155)], STEEL, 18, 0.1)
    parts.append(steel(cut(body, box((0.05, 0.03, 0.085), (0.004, 0.079, -0.03), color=STEEL_DARK, bevel=0)).hard(35)))
    barrel = pipe([(-0.13, 0.0155), (-0.2, 0.0145), (-0.42, 0.0112), (-0.7, 0.0096), (-0.852, 0.009), (-0.859, 0.0082), (-0.86, 0.0066), (-0.86, 0.0045), (-0.84, 0.004)], STEEL, BORE, 14)
    barrel.c[14 * 7:14 * 8] = lin(BLACK)
    parts.append(steel(barrel))
    parts.append(pipe([(0.03, 0.0105), (0.0275, 0.0118), (-0.07, 0.0118), (-0.072, 0.0105)], '#aab4ba', 0.064, 14))
    parts.append(steel(pipe([(0.128, 0.008), (0.126, 0.0125), (0.088, 0.0135), (0.086, 0.011)], STEEL, 0.058, 14)))
    path = curve([(0.01, 0.06, 0.072), (0.028, 0.054, 0.071), (0.043, 0.036, 0.071), (0.048, 0.012, 0.073)], 9)
    parts += [tube(path, [0.0068, 0.006, 0.0052, 0.005, 0.005, 0.005, 0.005, 0.0052, 0.0055], 8, '#aab4ba', angle=60), ball(0.0118, 2, (0.0487, 0.002, 0.0735), color='#aab4ba')]
    # Bands, sights, rod, guard, sling.
    for z, y, rx, ry in ((-0.418, 0.0395, 0.0205, 0.0385), (-0.635, 0.0465, 0.0182, 0.0285)):
        rows = [(z + 0.0085, 1.0), (z + 0.0085, 1.07), (z - 0.0085, 1.07), (z - 0.0085, 1.0)]
        parts.append(steel(loft([ring((0, y, q), rx * k, ry * k, 18, 0.3, u=X, v=Y) for q, k in rows], STEEL, closed=True)))
    parts.append(steel(slices([(-0.65, 0.0385, 0.0165, 0.018), (-0.664, 0.04, 0.0165, 0.0175), (-0.668, 0.0405, 0.0135, 0.0145)], STEEL, 18, 0.3)))
    parts.append(pipe([(-0.66, 0.0042), (-0.755, 0.0042), (-0.757, 0.0055), (-0.768, 0.0055), (-0.77, 0.0035)], STEEL, 0.0345, 8))
    parts += [box((0.018, 0.014, 0.06), (0, 0.0795, -0.185), (0.06, 0, 0), STEEL, 0.2), box((0.0125, 0.005, 0.066), (0, 0.0885, -0.187), (0.1, 0, 0), STEEL_LIGHT, 0.25), box((0.02, 0.009, 0.0085), (0, 0.0925, -0.158), color=STEEL_DARK, bevel=0.25)]
    parts += [box((0.011, 0.008, 0.026), (0, 0.0695, -0.832), color=STEEL, bevel=0.2), box((0.0026, 0.014, 0.008), (0, 0.079, -0.832), color=STEEL_LIGHT, bevel=0.15)]
    parts.append(tube([(math.cos(a) * 0.0105, 0.0795 + math.sin(a) * 0.0115, -0.832) for a in np.linspace(-0.6, math.pi + 0.6, 11)], (0.0012, 0.0085), 6, STEEL, box=0.8, up=Z))
    parts += [guard([(0, -0.012, 0.05), (0, -0.034, 0.041), (0, -0.05, 0.026), (0, -0.0555, 0.002), (0, -0.052, -0.024), (0, -0.036, -0.036), (0, -0.018, -0.04)], STEEL), trigger(STEEL_LIGHT), box((0.023, 0.009, 0.12), (0, -0.0215, -0.092), color=STEEL, bevel=0.35)]
    parts.append(tube(ring((0, -0.108, 0.27), 0.011, 0.0065, 10, u=Z, v=Y), 0.0022, 5, STEEL, closed=True))
    sling = curve([(-0.021, 0.026, -0.418), (-0.034, -0.012, -0.36), (-0.037, -0.052, -0.24), (-0.034, -0.082, -0.08), (-0.031, -0.112, 0.08), (-0.024, -0.122, 0.2), (-0.006, -0.112, 0.268)], 24)
    parts.append(tube(sling, (0.0016, 0.0125), 6, '#5d432c', box=0.8, up=Y, angle=40))
    for s in (-1, 1):
        for z, y in ((0.012, 0.024), (-0.128, 0.024)):
            parts += screw(skin.hit((s * 0.1, y, z), (-s, 0, 0)), (s, 0, 0), 0.0045, STEEL_LIGHT)
    return shade(join(parts), reach=0.045, dark=0.55, edge=0.18)


def build():
    start()
    for name, g in (('stock', stock()), ('metal', metalwork()), ('scope', scope()), ('bolt', bolt()), ('rifle', service_rifle())):
        add(name, g)
    save('sniper')


if __name__ == '__main__':
    build()
