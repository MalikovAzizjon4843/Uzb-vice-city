"""Makes the plants of the Ultra level: web/public/plants/{plants.glb, leaves.webp}.

    pip install bpy==4.5.18 pillow
    python tools/blender/plants.py [--out folder] [--sheet picture.png] [--keep-leaves]

--sheet also renders every model from two sides. --keep-leaves uses the leaf picture that is already there.
"""
import argparse
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

from glb import write_glb  # noqa: E402
from leaves import bleed, paint_atlas  # noqa: E402
from shapes import everything  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    ask = argparse.ArgumentParser()
    ask.add_argument('--out', default=os.path.join(HERE, '../../web/public/plants'))
    ask.add_argument('--sheet')
    ask.add_argument('--keep-leaves', action='store_true')
    args = ask.parse_args()
    os.makedirs(args.out, exist_ok=True)
    leaves = os.path.join(args.out, 'leaves.webp')
    if not args.keep_leaves:
        with tempfile.TemporaryDirectory() as folder:
            file = os.path.join(folder, 'leaves.png')
            paint_atlas(file)
            with Image.open(file) as picture:
                Image.fromarray(bleed(np.asarray(picture.convert('RGBA')))).save(leaves, quality=88, alpha_quality=90, method=6, exact=True)
    plants = everything()
    meshes = {f'{name}_{tier}': plant.arrays() for name, tiers in plants.items() for tier, plant in zip(('near', 'middle'), tiers)}
    write_glb(os.path.join(args.out, 'plants.glb'), meshes)
    for name, m in meshes.items():
        print(f'{name:18s} {len(m[4]) // 3:6d} triangles  {m[0][:, 1].max():5.1f} m high  {np.abs(m[0][:, [0, 2]]).max():4.1f} m wide')
    for f in ('plants.glb', 'leaves.webp'):
        print(f, os.path.getsize(os.path.join(args.out, f)) // 1024, 'KB')
    if args.sheet:
        from sheet import render_sheet
        render_sheet(args.sheet, meshes, leaves)


if __name__ == '__main__':
    main()
