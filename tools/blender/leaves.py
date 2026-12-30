"""Models twigs leaf by leaf and photographs them from the front: the texture of all leaf cards.

The picture has 4 x 4 cells. Light comes evenly from everywhere, so what is left in it is the colour of the leaves and the
shade between them. ATLAS says what is in which cell.
"""
import math

import bpy
import numpy as np

SIDE = 4
CELL = 512
"""Column and row of every cell, from the top left."""
ATLAS = {
    'plane': [(0, 0), (1, 0), (2, 0)], 'elm': [(0, 1), (1, 1), (2, 1)], 'spruce': [(0, 2), (1, 2), (2, 2)],
    'poplar': [(0, 3), (1, 3), (2, 3)], 'bush': [(3, 0)], 'rose': [(3, 1)], 'marigold': [(3, 2)], 'hedge': [(3, 3)],
}


def outline(kind):
    """Half of a leaf from the stalk (0, 0) to the tip (0, 1), as points (x, y)."""
    if kind == 'plane':  # five pointed lobes
        return [(0.10, 0.02), (0.30, -0.06), (0.36, 0.08), (0.60, 0.16), (0.48, 0.30), (0.66, 0.48), (0.42, 0.46), (0.24, 0.50), (0.28, 0.68), (0.14, 0.76), (0.0, 1.0)]
    if kind == 'poplar':  # a broad triangle
        return [(0.20, 0.0), (0.46, 0.14), (0.48, 0.28), (0.36, 0.50), (0.20, 0.72), (0.07, 0.90), (0.0, 1.0)]
    if kind == 'bush':
        return [(0.14, 0.10), (0.27, 0.32), (0.30, 0.55), (0.22, 0.80), (0.0, 1.0)]
    return [(0.13, 0.04), (0.27, 0.18), (0.31, 0.36), (0.29, 0.55), (0.18, 0.78), (0.07, 0.92), (0.0, 1.0)]  # elm


class Soup:
    """Triangles with a colour each."""

    def __init__(self):
        self.points, self.faces, self.colors = [], [], []

    def add(self, points, faces, color):
        first = len(self.points)
        self.points += [tuple(p) for p in points]
        self.faces += [tuple(first + i for i in f) for f in faces]
        self.colors += [tuple(color)] * len(faces)

    def leaf(self, rng, kind, at, angle, size, color, z):
        half = outline(kind)
        fold, lean, turn = rng.uniform(0.1, 0.45), rng.normal(0, 0.45), rng.normal(0, 0.45)
        ca, sa = math.cos(angle), math.sin(angle)

        def put(x, y):
            depth = abs(x) * fold + y * lean + x * turn - 0.25 * y * y
            return (at[0] + (x * ca - y * sa) * size, at[1] + (x * sa + y * ca) * size, z + depth * size)

        for side in (-1, 1):
            shade = 1 + side * 0.06
            ring = [put(side * x, y) for x, y in half]
            middle = [put(0, max(0.0, min(1.0, y))) for _, y in half]
            faces = []
            n = len(half)
            for i in range(n - 1):
                faces += [(i, i + 1, n + i + 1), (i, n + i + 1, n + i)]
            self.add(ring + middle, faces, [c * shade for c in color])
        # The midrib, lighter than the blade.
        w = 0.012
        self.add([put(-w, -0.25), put(w, -0.25), put(w * 0.4, 0.9), put(-w * 0.4, 0.9)], [(0, 1, 2, 3)], [c * 1.5 + 0.02 for c in color])

    def stick(self, a, b, width, color, z):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = math.hypot(dx, dy) or 1
        nx, ny = -dy / length * width / 2, dx / length * width / 2
        self.add([(a[0] - nx, a[1] - ny, z), (a[0] + nx, a[1] + ny, z), (b[0] + nx * 0.5, b[1] + ny * 0.5, z), (b[0] - nx * 0.5, b[1] - ny * 0.5, z)], [(0, 1, 2, 3)], color)


GREEN = {'plane': (0.105, 0.205, 0.030), 'elm': (0.070, 0.160, 0.026), 'poplar': (0.092, 0.190, 0.036), 'bush': (0.055, 0.135, 0.024), 'spruce': (0.040, 0.098, 0.042)}
WOOD = (0.10, 0.075, 0.045)


def tint(rng, color):
    """No two leaves are alike: young ones are lighter and yellower."""
    k = rng.normal(1, 0.16)
    young = max(0.0, rng.normal(-0.1, 0.25))
    return [max(0.005, c * k * f) for c, f in zip(color, (1 + 0.8 * young, 1 + 0.35 * young, 1 - 0.2 * young))]


def twig(soup, rng, kind, leaf, shoots, dense=1.0):
    """A shoot that rises from the middle of the lower edge, with side shoots. The cell is 1 x 1."""
    def shoot(a, angle, length, level):
        steps = max(3, int(length / (leaf * 0.42) * dense))
        x, y = a
        for i in range(steps):
            bend = rng.normal(0, 0.10)
            angle += bend
            nx, ny = x - math.sin(angle) * length / steps, y + math.cos(angle) * length / steps
            soup.stick((x, y), (nx, ny), 0.012 * (1 - 0.6 * i / steps) / (level + 1), WOOD, 0.0)
            x, y = nx, ny
            if not (0.04 < x < 0.96 and y < 0.95):
                return
            side = 1 if i % 2 else -1
            if level == 0 and i > 0 and i % max(1, steps // shoots) == 0:
                shoot((x, y), angle + side * rng.uniform(0.6, 1.1), length * rng.uniform(0.38, 0.62), 1)
            for s in ((side, -side) if rng.random() < 0.6 else (side,)):
                size = leaf * rng.uniform(0.7, 1.15)
                place(x, y, angle + s * rng.uniform(0.7, 1.5), size)
        place(x, y, angle, leaf)

    def place(x, y, angle, size):
        # Leaves stay inside the cell, or the card would show a straight cut.
        tx, ty = x - math.sin(angle) * size * 1.05, y + math.cos(angle) * size * 1.05
        if min(tx, x) < 0.03 or max(tx, x) > 0.97 or ty > 0.97 or ty < 0.02:
            return
        soup.leaf(rng, kind, (x, y), angle, size, tint(rng, GREEN[kind]), rng.uniform(0.0, 0.09))

    shoot((0.5, 0.0), rng.normal(0, 0.08), 0.92, 0)


def cluster(soup, rng, kind, leaf, count):
    """Many leaves of several twigs, for the simpler model. Ragged, not round."""
    lumps = [(rng.uniform(0.3, 0.7), rng.uniform(0.28, 0.72), rng.uniform(0.18, 0.30)) for _ in range(7)]
    for a in rng.uniform(0, 2 * math.pi, 9):
        soup.stick((0.5, 0.45), (0.5 + math.cos(a) * 0.40, 0.45 + math.sin(a) * 0.40), 0.008, WOOD, -0.05)
    for _ in range(count):
        x, y, r = lumps[rng.integers(len(lumps))]
        a, d = rng.uniform(0, 2 * math.pi), r * math.sqrt(rng.random())
        px, py = x + math.cos(a) * d, y + math.sin(a) * d
        size = leaf * rng.uniform(0.7, 1.2)
        away = math.atan2(-(px - 0.5), py - 0.4) + rng.normal(0, 0.8)
        tx, ty = px - math.sin(away) * size, py + math.cos(away) * size
        if min(px, tx) < 0.02 or max(px, tx) > 0.98 or min(py, ty) < 0.02 or max(py, ty) > 0.98:
            continue
        soup.leaf(rng, kind, (px, py), away, size, tint(rng, GREEN[kind]), rng.uniform(0.0, 0.16))


def frond(soup, rng, shoots, spread, needle):
    """A branch of a conifer: side shoots on both sides, each full of needles."""
    def needles(a, b, z):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        along = math.atan2(-(b[0] - a[0]), b[1] - a[1])
        soup.stick(a, b, 0.007, WOOD, z)
        color = tint(rng, GREEN['spruce'])
        for i in range(int(length / 0.0065)):
            t = i * 0.0065 / length
            x, y = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t
            for s in (-1, 1):
                angle = along + s * rng.uniform(0.45, 1.0)
                size = needle * rng.uniform(0.75, 1.15) * (1 - 0.35 * t)
                soup.stick((x, y), (x - math.sin(angle) * size, y + math.cos(angle) * size), 0.0062, [c * rng.uniform(0.75, 1.3) * (1 + 0.5 * t) for c in color], z + rng.uniform(0, 0.02))

    needles((0.5, 0.0), (0.5 + rng.normal(0, 0.02), 0.93), 0.03)
    for i in range(shoots):
        t = 0.04 + 0.84 * i / shoots
        for s in (-1, 1):
            length = spread * (0.35 + 0.9 * math.sin(math.pi * min(1, 0.22 + t * 0.82))) * rng.uniform(0.75, 1.08) * (1 - 0.45 * t)
            angle = -s * rng.uniform(0.75, 1.0)
            a = (0.5, t)
            b = (0.5 - math.sin(angle) * length, t + math.cos(angle) * length)
            b = (min(0.96, max(0.04, b[0])), min(0.96, b[1]))
            needles(a, b, rng.uniform(-0.02, 0.02))
            if length > 0.2:
                m = (a[0] + (b[0] - a[0]) * 0.5, a[1] + (b[1] - a[1]) * 0.5)
                needles(m, (m[0], min(0.96, m[1] + length * 0.4)), rng.uniform(-0.02, 0.03))


def flowers(soup, rng, colors, count, petals, size):
    cluster(soup, rng, 'bush', 0.13, 220)
    for _ in range(count):
        a, d = rng.uniform(0, 2 * math.pi), 0.40 * math.sqrt(rng.random())
        x, y = 0.5 + math.cos(a) * d, 0.5 + math.sin(a) * d
        color = colors[rng.integers(len(colors))]
        for ring in range(3):
            for i in range(petals):
                angle = 2 * math.pi * (i + ring * 0.5) / petals + rng.normal(0, 0.1)
                r = size * (1 - 0.27 * ring)
                k = rng.uniform(0.8, 1.15) * (1 - 0.12 * ring)
                soup.leaf(rng, 'poplar', (x, y), angle, r * 0.55, [min(0.9, c * k) for c in color], 0.2 + 0.03 * ring)


def mesh_of(soup, name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(soup.points, [], soup.faces)
    colors = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    values = np.repeat(np.array([(*c, 1.0) for c in soup.colors], np.float32), [len(f) for f in soup.faces], axis=0)
    colors.data.foreach_set('color', values.ravel())
    return mesh


def paint_atlas(file):
    """Renders all cells and returns the picture as rows of RGBA, 0..1, first row at the top."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    material = bpy.data.materials.new('leaf')
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    nodes.clear()
    color, diffuse, out = nodes.new('ShaderNodeVertexColor'), nodes.new('ShaderNodeBsdfDiffuse'), nodes.new('ShaderNodeOutputMaterial')
    color.layer_name = 'Col'
    links.new(color.outputs[0], diffuse.inputs[0])
    links.new(diffuse.outputs[0], out.inputs[0])

    def cell(where, seed, draw):
        soup = Soup()
        draw(soup, np.random.default_rng(seed))
        mesh = mesh_of(soup, f'cell{where}')
        mesh.materials.append(material)
        o = bpy.data.objects.new(mesh.name, mesh)
        o.location = (where[0], SIDE - 1 - where[1], 0)
        scene.collection.objects.link(o)

    for kind, leaf in (('plane', 0.21), ('elm', 0.135), ('poplar', 0.15)):
        a, b, c = ATLAS[kind]
        cell(a, 11, lambda s, r: twig(s, r, kind, leaf, 4, 1.25))
        cell(b, 12, lambda s, r: twig(s, r, kind, leaf * 0.92, 5, 1.35))
        cell(c, 13, lambda s, r: cluster(s, r, kind, leaf * 0.62, int(5.2 / leaf ** 2 * 1.4)))
    a, b, c = ATLAS['spruce']
    cell(a, 21, lambda s, r: frond(s, r, 13, 0.40, 0.050))
    cell(b, 22, lambda s, r: frond(s, r, 11, 0.44, 0.055))
    cell(c, 23, lambda s, r: frond(s, r, 18, 0.46, 0.062))
    cell(ATLAS['bush'][0], 31, lambda s, r: cluster(s, r, 'bush', 0.105, 620))
    cell(ATLAS['hedge'][0], 34, lambda s, r: twig(s, r, 'bush', 0.12, 6, 1.7))
    cell(ATLAS['rose'][0], 32, lambda s, r: flowers(s, r, [(0.62, 0.02, 0.05), (0.70, 0.10, 0.22), (0.75, 0.55, 0.50)], 15, 6, 0.10))
    cell(ATLAS['marigold'][0], 33, lambda s, r: flowers(s, r, [(0.80, 0.30, 0.01), (0.82, 0.50, 0.02), (0.70, 0.12, 0.01)], 20, 9, 0.085))

    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = SIDE
    camera.location = (SIDE / 2, SIDE / 2, 5)
    scene.collection.objects.link(camera)
    scene.camera = camera
    world = bpy.data.worlds.new('world')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1)
    scene.world = world
    render = scene.render
    render.engine = 'CYCLES'
    scene.cycles.samples = 48
    scene.cycles.use_denoising = False
    scene.cycles.seed = 1
    render.film_transparent = True
    render.resolution_x = render.resolution_y = SIDE * CELL
    scene.view_settings.view_transform = 'Standard'
    render.image_settings.file_format = 'PNG'
    render.image_settings.color_mode = 'RGBA'
    render.filepath = file
    bpy.ops.render.render(write_still=True)


def bleed(rgba):
    """Gives clear pixels the colour of the leaves next to them, or smaller mipmaps would get dark edges."""
    color, alpha = rgba[..., :3].astype(np.float32), rgba[..., 3:].astype(np.float32) / 255
    total, weight = color * alpha, alpha.copy()
    out, known = color.copy(), alpha > 0.5
    size = rgba.shape[0]
    while size > SIDE:
        size //= 2
        total = total.reshape(size, 2, size, 2, 3).sum((1, 3))
        weight = weight.reshape(size, 2, size, 2, 1).sum((1, 3))
        k = rgba.shape[0] // size
        mean = np.repeat(np.repeat(np.where(weight > 0, total / np.maximum(weight, 1e-6), 0), k, 0), k, 1)
        here = np.repeat(np.repeat(weight > 0.5, k, 0), k, 1)
        fill = here & ~known
        out = np.where(fill, mean, out)
        known = known | here
    return np.concatenate([out, rgba[..., 3:].astype(np.float32)], -1).round().astype(np.uint8)
