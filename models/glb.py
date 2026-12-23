"""Reads and packs .glb and .png files without Blender's help."""
import json
import struct
import zlib
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / 'public' / 'models'
TYPES = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
CODES = {np.dtype(t): code for code, t in TYPES.items()}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(self, name):
        data = (OUT / f'{name}.glb').read_bytes()
        size = struct.unpack_from('<I', data, 12)[0]
        self.doc = json.loads(data[20:20 + size])
        self.bin = data[28 + size:]
        self.nodes = {n['name']: n for n in self.doc['nodes']}

    def array(self, index, raw=False):
        a = self.doc['accessors'][index]
        view = self.doc['bufferViews'][a['bufferView']]
        kind, k = np.dtype(TYPES[a['componentType']]), WIDTH[a['type']]
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        step = view.get('byteStride', kind.itemsize * k)
        out = np.ndarray((a['count'], k), kind, self.bin, start, (step, kind.itemsize)).copy()
        return out / np.iinfo(kind).max if a.get('normalized') and not raw else out

    def mesh(self, name):
        prim, = self.doc['meshes'][self.nodes[name]['mesh']]['primitives']
        out = {k: self.array(i) for k, i in prim['attributes'].items()}
        return out | {'tris': self.array(prim['indices']).reshape(-1, 3).astype(int)}


def small(key, x):
    """The most compact type that still holds the attribute: (array, normalised, bytes per vertex)."""
    if key == 'NORMAL':
        return np.c_[np.round(x * 127), np.zeros(len(x))].astype(np.int8), True
    if key == 'COLOR_0':
        return np.round(np.clip(x, 0, 1) * 255).astype(np.uint8), True
    if key.startswith('TEXCOORD'):
        return np.round(np.clip(x, 0, 1) * 65535).astype(np.uint16), True
    if key.startswith('WEIGHTS'):
        w = np.round(x * 255)
        w[np.arange(len(w)), w.argmax(1)] += 255 - w.sum(1)            # still adds up to exactly one
        return w.astype(np.uint8), True
    return x, False


def pack(name):
    """Halves a file: small normals, colours, UVs and weights (KHR_mesh_quantization), and equal vertices merged."""
    glb = Glb(name)
    doc, chunks, views, accessors = glb.doc, [], [], []

    def store(x, kind, normalized=False, target=None, bounds=False, old=None):
        view = {'buffer': 0, 'byteOffset': sum(map(len, chunks)), 'byteLength': x.nbytes}
        if target:
            view['target'] = target
        a = {'bufferView': len(views), 'componentType': CODES[x.dtype], 'count': len(x), 'type': kind}
        if normalized:
            a['normalized'] = True
        if WIDTH[kind] != x.shape[1]:
            view['byteStride'] = x.shape[1] * x.itemsize          # padded to four bytes, as glTF asks
        if bounds:
            a |= {'min': x.min(0).tolist(), 'max': x.max(0).tolist()}
        data = x.tobytes()
        chunks.append(data + b'\0' * (-len(data) % 4))
        views.append(view)
        accessors.append(a)
        return len(accessors) - 1

    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            keys = list(prim['attributes'])
            source = {k: doc['accessors'][i] for k, i in prim['attributes'].items()}
            parts = {}
            for k, i in prim['attributes'].items():
                x, norm = small(k, glb.array(i))
                parts[k] = (glb.array(i, raw=True), source[k].get('normalized', False)) if not norm else (x, True)
            rows = np.concatenate([np.ascontiguousarray(x).view(np.uint8).reshape(len(x), -1) for x, _ in parts.values()], 1)
            _, first, where = np.unique(rows, axis=0, return_index=True, return_inverse=True)
            order = np.argsort(first)                              # keep the exporter's order, it is good for the GPU cache
            rank = np.empty(len(order), int)
            rank[order] = np.arange(len(order))
            tris = rank[where.ravel()][glb.array(prim['indices'], raw=True).ravel().astype(int)]
            prim['indices'] = store(tris.astype(np.uint16 if len(first) < 65535 else np.uint32)[:, None], 'SCALAR', target=34963)
            for k in keys:
                x, norm = parts[k]
                prim['attributes'][k] = store(x[first[order]], source[k]['type'], norm, 34962, k == 'POSITION')
    for skin in doc.get('skins', []):
        skin['inverseBindMatrices'] = store(glb.array(skin['inverseBindMatrices'], raw=True), 'MAT4')
    blob = b''.join(chunks)
    doc |= {'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    for k in ('extensionsUsed', 'extensionsRequired'):
        doc[k] = sorted({*doc.get(k, []), 'KHR_mesh_quantization'})
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    total = 28 + len(text) + len(blob)
    (OUT / f'{name}.glb').write_bytes(struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(blob), b'BIN\0') + blob)


def write_png(path, rgba):
    """A tight PNG from rows of 0..1 RGBA, top row first. Colours are rounded to 64 steps, which nobody sees."""
    px = np.round(np.clip(rgba, 0, 1) * 255).astype(np.int16)
    px[..., :3] = np.minimum((px[..., :3] + 2) // 4 * 4, 255)
    h, w = px.shape[:2]
    left, up = np.zeros_like(px), np.zeros_like(px)
    left[:, 1:], up[1:] = px[:, :-1], px[:-1]
    ways = np.stack([px, px - left, px - up, px - (left + up) // 2]).astype(np.uint8).reshape(4, h, -1)
    best = np.abs(ways.view(np.int8).astype(int)).sum(2).argmin(0)          # the filter that leaves least per row
    rows = np.c_[np.array([0, 1, 2, 3], np.uint8)[best], ways[best, np.arange(h)]]
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    head = struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)
    Path(path).write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', head) + chunk(b'IDAT', zlib.compress(rows.tobytes(), 9)) + chunk(b'IEND', b''))
