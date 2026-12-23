"""Reads the exported .glb files back and checks what the game relies on.

Runs at the end of build.py, or alone: python models/check.py
"""
import json
import subprocess
import sys

import numpy as np

from glb import OUT, Glb

# name: triangle budget
FOREST = {**{f'spruce{i}': 9000 for i in range(4)}, **{f'spruce{i}_far': 900 for i in range(4)}, 'young0': 3000, 'young1': 3000, 'young0_far': 400, 'young1_far': 400,
          'bush0': 900, 'bush1': 900, **{f'fern{i}': 250 for i in range(3)}, **{f'grass{i}': 120 for i in range(3)}, **{f'rock{i}': 2000 for i in range(4)},
          'log0': 1500, 'log1': 1500, 'stump0': 1500, 'screen0': 4000, 'leanto': 4000, 'den': 4000, 'campfire': 3000}
# name: (width, height, depth) above ground, as the colliders use them
BATTLEFIELD = {
    'sandbags': (2.4, 0.95, 0.6), 'sandbag_nest': (3.8, 0.95, 2.1), 'hedgehog': (1.5, 1.45, 1.5), 'wire': (3, 0.9, 0.8), 'trench_wall': (2, 1.7, 0.12), 'duckboard': (0.8, 0.08, 2),
    'crate': (0.8, 0.8, 0.8), 'ammo_box': (0.7, 0.36, 0.36), 'barrel': (0.6, 0.9, 0.6), 'wall_window': (5, 3.6, 0.4), 'wall_door': (5, 3.6, 0.4), 'wall_broken': (5, 1.8, 0.4),
    'rubble': (3, 0.7, 3), 'bunker': (6, 2.6, 5), 'tank': (2.9, 2.6, 6), 'field_gun': (1.9, 1.4, 3), 'truck': (2.2, 2.4, 5.5), 'church': (9, 15, 14), 'house': (8, 6.5, 7),
    'dead_tree0': (None, 6, None), 'dead_tree1': (None, 6, None), 'pole': (None, 7, None), 'screen1': (3, 1.5, 0.24)}
SKINNED = ['body', 'arms', 'head_mesh', 'soldier_body', 'soldier_arms']
GUY = SKINNED + ['eye_ball', 'eye_pupil', 'eye_lid', 'bag_body', 'bag_flap', 'bandage_roll', 'hat_beanie', 'hat_tophat', 'hat_cowboy', 'hat_ushanka', 'hat_bucket', 'hat_helmet',
                 'hair_afro', 'hair_flattop', 'hair_mohawk', 'hair_bowl', 'hair_bun', 'beard_full', 'beard_goatee', 'beard_moustache', 'beard_lumberjack', 'extra_shades', 'extra_monocle', 'extra_scarf']
SNIPER = ['stock', 'metal', 'scope', 'bolt', 'rifle']
# Openings that must stay clear: (x0, x1, y0, y1) seen along Z, between two depths.
GAPS = {('forest', 'screen0'): [(-0.6, 0.6, 0.2, 0.52, -9, 9), (-0.4, 0.4, 0.9, 1.16, -9, 9)], ('battlefield', 'screen1'): [(-0.6, 0.6, 0.2, 0.52, -9, 9), (-0.4, 0.4, 0.9, 1.16, -9, 9)],
        ('battlefield', 'wall_window'): [(-0.6, 0.6, 1.0, 2.2, -9, 9)], ('battlefield', 'wall_door'): [(-0.55, 0.55, 0.02, 2.1, -9, 9)],
        ('battlefield', 'bunker'): [(-1.7, 1.7, 1.2, 1.62, -9, -1.95), (-0.55, 0.55, 0.02, 2.05, 1.95, 9)], ('battlefield', 'house'): [(-0.6, 0.6, 0.02, 2.1, -9, -3.05)]}
WHITE = 992 / 1024                                                     # solids in the forest sit on this opaque white spot of foliage.png

problems = []


def expect(ok, text):
    if not ok:
        problems.append(text)


def hits(v, tris, origins, direction):
    """Distances along parallel rays to the nearest triangle; inf where nothing is hit."""
    d = np.asarray(direction, float)
    a, e1, e2 = v[tris[:, 0]], v[tris[:, 1]] - v[tris[:, 0]], v[tris[:, 2]] - v[tris[:, 0]]
    p = np.cross(d, e2)
    det = (e1 * p).sum(1)
    ok = np.abs(det) > 1e-12
    a, e1, e2, p, det = a[ok], e1[ok], e2[ok], p[ok], det[ok]
    out = np.full(len(origins), np.inf)
    for i, o in enumerate(np.asarray(origins, float)):
        s = o - a
        u = (s * p).sum(1) / det
        q = np.cross(s, e1)
        w, t = (q @ d) / det, (q * e2).sum(1) / det
        good = (u >= 0) & (w >= 0) & (u + w <= 1) & (t > 0)
        if good.any():
            out[i] = t[good].min()
    return out


def closed(label, v, tris):
    """Every piece must be watertight, wound one way, and face outwards."""
    _, weld = np.unique(np.round(v / 2e-6).astype(np.int64), axis=0, return_inverse=True)
    t = weld.ravel()[tris]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    n = weld.max() + 1
    edges = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    key, count = np.unique(np.concatenate([edges[:, 0] * n + edges[:, 1], edges[:, 1] * n + edges[:, 0]]), return_counts=True)
    there = np.zeros(len(key), int)
    np.add.at(there, np.searchsorted(key, edges[:, 0] * n + edges[:, 1]), 1)
    back = np.zeros(len(key), int)
    np.add.at(back, np.searchsorted(key, edges[:, 1] * n + edges[:, 0]), 1)
    expect((there == back).all(), f'{label}: {(there != back).sum() // 2} open or badly wound edges')
    # Pieces, by following shared vertices.
    root = np.arange(n)
    while True:
        low = root[t].min(1)
        new = root.copy()
        np.minimum.at(new, t.ravel(), np.repeat(low, 3))
        new = new[new]
        if (new == root).all():
            break
        root = new
    p = np.zeros((n, 3))
    p[weld.ravel()] = v
    vol = np.einsum('ij,ij->i', p[t[:, 0]], np.cross(p[t[:, 1]], p[t[:, 2]])) / 6
    piece = np.bincount(root[t[:, 0]], vol, n)
    expect((piece > -1e-9).all(), f'{label}: {(piece <= -1e-9).sum()} pieces inside out')


def look(name, wanted):
    glb = Glb(name)
    expect(set(wanted) <= set(glb.nodes), f'{name}: missing {set(wanted) - set(glb.nodes)}')
    expect('images' not in glb.doc, f'{name}: has images inside')
    out = {}
    for n in wanted:
        node = glb.nodes[n]
        expect(not {'translation', 'rotation', 'scale', 'matrix'} & set(node), f'{n}: has a transform')
        m = out[n] = glb.mesh(n)
        expect({'POSITION', 'NORMAL', 'COLOR_0'} <= set(m), f'{n}: attributes are {list(m)}')
        a, b, c = m['POSITION'].astype(float)[m['tris'].T]
        flat = (np.linalg.norm(np.cross(b - a, c - a), axis=1) < 1e-12).sum()
        expect(not flat, f'{n}: {flat} triangles without any area')
        lo, hi = m['POSITION'].min(0), m['POSITION'].max(0)
        print(f"  {n:16} {len(m['tris']):6} tris  {len(m['POSITION']):6} verts  size {' x '.join(f'{x:.2f}' for x in hi - lo)}  y {lo[1]:.2f}..{hi[1]:.2f}")
    return glb, out


def forest():
    glb, m = look('forest', FOREST)
    for n, budget in FOREST.items():
        g = m[n]
        expect(len(g['tris']) <= budget, f"{n}: {len(g['tris'])} triangles, budget {budget}")
        (snow, sway), plain = g['TEXCOORD_1'].T, (np.abs(g['TEXCOORD_0'] - WHITE) < 0.001).all(1)
        solid = (plain & (sway == 0))[g['tris']].all(1)
        expect(solid.any() or n.startswith(('fern', 'grass')), f'{n}: no solid part')
        if solid.any():
            closed(n, g['POSITION'], g['tris'][solid])
        plant = n.startswith(('spruce', 'young', 'bush', 'fern', 'grass'))
        expect(sway.min() == 0 and sway.max() > 0.9 if plant else sway.max() <= 0.2, f'{n}: sway {sway.min():.2f}..{sway.max():.2f}')
        expect(snow.max() > 0.9 or n.startswith(('rock', 'log', 'campfire')), f'{n}: no snow')
    for i in range(4):
        v = m[f'spruce{i}']['POSITION']
        expect(11.5 < v[:, 1].max() < 12.5 and v[:, 1].min() < -0.55, f'spruce{i}: height {v[:, 1].max():.2f}')
        expect(np.abs(np.linalg.norm(m[f'rock{i}']['POSITION'], axis=1).max() - 1) < 0.05, f'rock{i} does not fit the unit sphere')
    return m


def battlefield():
    glb, m = look('battlefield', BATTLEFIELD)
    for n, size in BATTLEFIELD.items():
        v = m[n]['POSITION']
        closed(n, v, m[n]['tris'])
        wall = v[v[:, 1] > 0.3] if size[1] > 1.6 else v               # fallen bricks may lie outside the footprint
        got = [np.ptp(wall[:, 0]), v[:, 1].max(), np.ptp(wall[:, 2])]
        for axis, want, have in zip('xyz', size, got):
            expect(want is None or abs(want - have) <= max(0.06, want * 0.06), f'{n}: {axis} is {have:.2f}, asked for {want}')
    return m


def guy():
    glb, m = look('guy', GUY)
    for n in GUY:
        closed(n, m[n]['POSITION'], m[n]['tris'])
    joints = [glb.doc['nodes'][i] for i in glb.doc['skins'][0]['joints']]
    script = "import('./src/character/skeleton.js').then(({REST, buildSkeleton}) => { const {bones} = buildSkeleton(); console.log(JSON.stringify(Object.fromEntries(Object.entries(REST).map(([k, v]) => [k, [v.toArray(), bones[k].parent?.name ?? '']])))) })"
    rest = json.loads(subprocess.run(['node', '-e', script], cwd=OUT.parent.parent, capture_output=True, text=True, check=True).stdout)
    names = [j['name'] for j in joints]
    expect(set(names) == set(rest), f'bones differ: {set(names) ^ set(rest)}')
    expect(len(glb.nodes) == len(glb.doc['nodes']), 'two nodes share a name')
    parent = {glb.doc['nodes'][c]['name']: n['name'] for n in glb.doc['nodes'] for c in n.get('children', [])}
    bind = glb.array(glb.doc['skins'][0]['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
    for name, j, b in zip(names, joints, bind):
        at, up = rest[name]
        expect(np.allclose(-b[:3, 3], at, atol=1e-4) and np.allclose(b[:3, :3], np.eye(3), atol=1e-4), f'bone {name} rests at {-b[:3, 3]}, skeleton.js says {at}')
        expect(np.allclose(j.get('rotation', [0, 0, 0, 1]), [0, 0, 0, 1], atol=1e-4), f'bone {name} is turned')
        expect(not up or parent[name] == up, f'bone {name} hangs on {parent.get(name)}, not {up}')
    for n in SKINNED:
        expect('WEIGHTS_1' not in m[n] and np.allclose(m[n]['WEIGHTS_0'].sum(1), 1, atol=1e-3), f'{n}: weights')
    for n in ('body', 'arms'):
        u = m[n]['TEXCOORD_0'][:, 0]
        expect(set(np.round(np.unique(u), 2)) == {0, 0.5, 1}, f'{n}: jacket mask is {np.unique(u)}')
    # The bag must take a hand: rays dropped in from above have to reach the bottom.
    a, b = np.array([(a, b) for a in np.linspace(-1, 1, 9) for b in np.linspace(-1, 1, 11) if abs(a) + abs(b) < 1.7]).T     # its corners are round
    down = hits(m['bag_body']['POSITION'], m['bag_body']['tris'], np.c_[0.0355 + a * 0.0375, np.full(len(a), 0.1), b * 0.1], (0, -1, 0))
    expect((down > 0.24).all(), f'bag opening blocked, depth {down.min() - 0.1:.3f}')
    return m


def sniper():
    glb, m = look('sniper', SNIPER)
    for n in SNIPER:
        closed(n, m[n]['POSITION'], m[n]['tris'])
    expect(abs(min(m[n]['POSITION'][:, 2].min() for n in ('metal',)) + 0.86) < 1e-3 and abs(m['rifle']['POSITION'][:, 2].min() + 0.86) < 1e-3, 'muzzle is not at z = -0.86')
    a = np.linspace(0, 2 * np.pi, 24)
    for r, reach in ((0.0155, 9), (0.0258, 0.122)):                    # light gets through, and the lens seat is open
        far = hits(m['scope']['POSITION'], m['scope']['tris'], np.c_[np.cos(a) * r, 0.142 + np.sin(a) * r, np.full(24, 0.2)], (0, 0, -1))
        expect((far > reach).all(), f'scope blocked at radius {r}: {far.min():.3f}')
    knob = np.linalg.norm(m['bolt']['POSITION'] - [0.086, -0.046, 0.051], axis=1)
    expect(knob.min() < 0.015, 'bolt knob is not where sniper.js expects it')
    return m


def run():
    models = {'forest': forest(), 'battlefield': battlefield(), 'guy': guy(), 'sniper': sniper()}
    for (name, node), gaps in GAPS.items():
        for x0, x1, y0, y1, z0, z1 in gaps:
            e = 0.004
            x, y = np.meshgrid(np.linspace(x0 + e, x1 - e, 25), np.linspace(y0 + e, y1 - e, 13))
            t = hits(models[name][node]['POSITION'], models[name][node]['tris'], np.c_[x.ravel(), y.ravel(), np.full(x.size, float(z0))], (0, 0, 1))
            expect((t > z1 - z0).all(), f'{node}: something hangs in the gap x {x0}..{x1}, y {y0}..{y1} ({(t <= z1 - z0).sum()} rays)')
    sizes = {p.name: p.stat().st_size / 1e6 for p in sorted(OUT.iterdir())}
    print('  ' + ', '.join(f'{k} {v:.2f} MB' for k, v in sizes.items()) + f', total {sum(sizes.values()):.2f} MB')
    expect(sum(sizes.values()) < 9, f'{sum(sizes.values()):.1f} MB is too heavy')
    print('\n'.join(['PROBLEMS', *problems]) if problems else 'ALL MODELS CHECK OUT')
    return len(problems) > 0


if __name__ == '__main__':
    sys.exit(run())
