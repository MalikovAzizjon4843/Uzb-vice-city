"""Writes meshes into one GLB file with small numbers (KHR_mesh_quantization): 20 bytes for each vertex."""
import json
import struct

import numpy as np

"""Positions are whole millimetres."""
UNIT = 0.001


def write_glb(file, meshes):
    """meshes: name -> (position, normal, uv, color, index)."""
    views, accessors, out_meshes, nodes, blob = [], [], [], [], bytearray()

    def view(data, target, stride=None):
        while len(blob) % 4:
            blob.append(0)
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': data.nbytes, 'target': target, **({'byteStride': stride} if stride else {})})
        blob.extend(data.tobytes())
        return len(views) - 1

    def accessor(**kw):
        accessors.append(kw)
        return len(accessors) - 1

    for name, (position, normal, uv, color, index) in meshes.items():
        n = len(position)
        assert n < 65536, name
        vertex = np.zeros(n, dtype=[('p', '<i2', 4), ('n', 'i1', 4), ('u', '<u2', 2), ('c', 'u1', 4)])
        p = np.round(position / UNIT).astype(np.int32)
        assert np.abs(p).max() < 32768, name
        vertex['p'][:, :3] = p
        vertex['n'][:, :3] = np.round(normal * 127)
        vertex['u'] = np.round(np.clip(uv, 0, 1) * 65535)
        vertex['c'] = np.round(color * 255)
        v = view(vertex, 34962, 20)
        attributes = {
            'POSITION': accessor(bufferView=v, byteOffset=0, componentType=5122, count=n, type='VEC3', min=p.min(0).tolist(), max=p.max(0).tolist()),
            'NORMAL': accessor(bufferView=v, byteOffset=8, componentType=5120, normalized=True, count=n, type='VEC3'),
            'TEXCOORD_0': accessor(bufferView=v, byteOffset=12, componentType=5123, normalized=True, count=n, type='VEC2'),
            'COLOR_0': accessor(bufferView=v, byteOffset=16, componentType=5121, normalized=True, count=n, type='VEC4'),
        }
        indices = accessor(bufferView=view(index.astype('<u2'), 34963), componentType=5123, count=len(index), type='SCALAR')
        out_meshes.append({'name': name, 'primitives': [{'attributes': attributes, 'indices': indices}]})
        nodes.append({'name': name, 'mesh': len(out_meshes) - 1, 'scale': [UNIT] * 3})
    while len(blob) % 4:
        blob.append(0)
    head = json.dumps({
        'asset': {'version': '2.0', 'generator': 'tools/blender/plants.py'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': out_meshes, 'accessors': accessors, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}],
    }, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    with open(file, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(head) + 8 + len(blob)))
        f.write(struct.pack('<I4s', len(head), b'JSON') + head + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
