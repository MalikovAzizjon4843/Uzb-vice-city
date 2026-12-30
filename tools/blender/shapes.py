"""Shapes of trees, bushes and flower beds. Metres, y up, the foot at the origin.

A plant is bark (tubes) and cards: rectangles with a picture of a twig on them. The normal of a card points out of the crown
and not out of the card, which makes a crown look like one soft volume. The colour of a vertex is not a colour: red is how open
the place is to the sky, green a number that is different for every card, blue how much the wind moves it, and alpha tells
leaves (1) from bark (0).
"""
import math

import numpy as np

from leaves import ATLAS, SIDE


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


class Plant:
    def __init__(self, height):
        self.height = height
        self.parts = []

    def _add(self, position, normal, uv, color, index):
        self.parts.append((position, normal, uv, color, index))

    def tube(self, points, radii, sides, flex=0.0):
        points, radii = np.asarray(points, float), np.asarray(radii, float)
        n = len(points)
        along = unit(np.gradient(points, axis=0))
        side = unit(np.cross(along, np.array([0.31, 0.12, 0.94])))
        other = np.cross(along, side)
        a = np.linspace(0, 2 * math.pi, sides, endpoint=False)
        ring = side[:, None] * np.cos(a)[None, :, None] + other[:, None] * np.sin(a)[None, :, None]
        position = points[:, None] + ring * radii[:, None, None]
        i, j = np.meshgrid(np.arange(n - 1), np.arange(sides), indexing='ij')
        k = (j + 1) % sides
        a0, a1, b0, b1 = i * sides + j, i * sides + k, (i + 1) * sides + j, (i + 1) * sides + k
        index = np.stack([a0, a1, b0, a1, b1, b0], -1).reshape(-1)
        color = np.zeros((n * sides, 4))
        color[:, 0] = np.repeat(np.linspace(0.95, 0.45, n), sides)
        color[:, 2] = np.clip(position[..., 1].reshape(-1) / self.height, 0, 1) * flex
        self._add(position.reshape(-1, 3), ring.reshape(-1, 3), np.zeros((n * sides, 2)), color, index)

    def cards(self, foot, along, across, normals, cells, openness, phase, flex):
        """foot: middle of the lower edge. along, across: edges of the card with their length."""
        n = len(foot)
        corners = np.stack([foot - across / 2, foot + across / 2, foot + along + across / 2, foot + along - across / 2], 1)
        cell = np.array(cells, float)
        inset = 0.004
        u = np.stack([cell[:, 0] + inset, cell[:, 0] + 1 - inset, cell[:, 0] + 1 - inset, cell[:, 0] + inset], 1) / SIDE
        v = np.stack([cell[:, 1] + 1 - inset, cell[:, 1] + 1 - inset, cell[:, 1] + inset, cell[:, 1] + inset], 1) / SIDE
        color = np.ones((n, 4, 4))
        color[..., 0] = openness[:, None] if openness.ndim == 1 else openness
        color[..., 1] = phase[:, None]
        color[..., 2] = flex[:, None] * np.array([0.75, 0.75, 1, 1])
        first = np.arange(n)[:, None] * 4
        index = (first + np.array([0, 1, 2, 0, 2, 3])).reshape(-1)
        if normals.ndim == 2:
            normals = np.repeat(normals[:, None], 4, 1)
        self._add(corners.reshape(-1, 3), unit(normals.reshape(-1, 3)), np.stack([u, v], -1).reshape(-1, 2), color.reshape(-1, 4), index)

    def arrays(self):
        position, normal, uv, color = (np.concatenate([p[i] for p in self.parts]) for i in range(4))
        index, first = [], 0
        for p in self.parts:
            index.append(p[4] + first)
            first += len(p[0])
        return position, normal, uv, np.clip(color, 0, 1), np.concatenate(index)


def bow(rng, a, b, steps, wobble, sag=0.0):
    """A limb from a to b that leaves a steeper than it arrives."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.linspace(0, 1, steps)[:, None]
    straight = a + (b - a) * t
    length = np.linalg.norm(b - a)
    straight[:, 1] += (np.sin(t * math.pi) * length * (0.10 - sag))[:, 0]
    shake = np.cumsum(rng.normal(0, wobble * length / steps, (steps, 3)), 0)
    return straight + shake * np.sin(t * math.pi)


def scatter(rng, n):
    """n directions, evenly spread."""
    i = np.arange(n) + 0.5
    y = 1 - 2 * i / n
    a = i * 2.399963 + rng.uniform(0, 6.28)
    r = np.sqrt(1 - y * y)
    return unit(np.stack([np.cos(a) * r, y, np.sin(a) * r], -1) + rng.normal(0, 0.12, (n, 3)))


def crown(plant, rng, lumps, middle, size, cells, count, card, inner=0.25, droop=0.25, hollow=0.45, ragged=0.0):
    """Cards on and in balls of leaves. lumps: x, y, z, radius, squeeze in height."""
    lumps = np.asarray(lumps, float)
    middle, size = np.asarray(middle, float), np.asarray(size, float)
    share = lumps[:, 3] ** 2
    counts = np.maximum(4, (share / share.sum() * count).astype(int))
    for (x, y, z, r, squeeze), n in zip(lumps, counts):
        o = scatter(rng, n)
        depth = np.where(rng.random(n) < inner, rng.uniform(0.45, 0.85, n), rng.uniform(0.86, 1.06, n))
        # Single twigs that stick out.
        depth = np.where(rng.random(n) < ragged, rng.uniform(1.05, 1.38, n), depth)
        center = np.array([x, y, z])
        at = center + o * np.array([1, squeeze, 1]) * (r * depth)[:, None]
        # Nothing to see deep inside the crown.
        rel = (at - middle) / size
        deep = np.linalg.norm(rel, axis=1)
        keep = deep > hollow
        o, at, rel, deep, depth = o[keep], at[keep], rel[keep], deep[keep], depth[keep]
        n = len(o)
        if n == 0:
            continue
        stands = rng.random(n) < 0.4
        face = unit(o + rng.normal(0, 0.45, (n, 3)))
        down = np.array([0, -droop, 0])
        flat = rng.normal(0, 1, (n, 3)) * 0.6 + down + o * 0.35
        along = np.where(stands[:, None], unit(o + rng.normal(0, 0.45, (n, 3)) + down * 0.6), unit(flat - face * np.sum(flat * face, 1, keepdims=True)))
        across = unit(np.cross(along, np.where(stands[:, None], rng.normal(0, 1, (n, 3)), face)))
        w = card * rng.uniform(0.78, 1.2, n)[:, None]
        foot = at - along * w * 0.5
        corners = np.stack([foot - across * w / 2, foot + across * w / 2, foot + along * w + across * w / 2, foot + along * w - across * w / 2], 1)
        normals = unit(corners - center) * 0.62 + unit((corners - middle) / size) * 0.5 + np.array([0, 0.16, 0])
        open_ = np.clip(0.30 + 0.62 * np.clip((deep - 0.45) / 0.55, 0, 1) * (0.72 + 0.28 * rel[:, 1]) + 0.26 * (o[:, 1] * 0.5) + (depth - 0.95) * 0.5, 0.12, 1)
        flex = np.clip(0.35 + 0.65 * np.linalg.norm(rel * np.array([1, 0.5, 1]), axis=1), 0, 1)
        plant.cards(foot, along * w, across * w, normals, [cells[i] for i in rng.integers(len(cells), size=n)], open_, rng.random(n), flex)


def broadleaf(kind, seed, *, height, clear, radius, limbs, trunk, lean, card, count, spread=1.0, top=1.0, stems=1, simple=False):
    """A plane or an elm: limbs that leave the trunk at different heights, each with a cloud of leaves of its own.

    Between the clouds the sky and the limbs show. spread: how far out the limbs reach at the bottom, top: at the top.
    """
    rng = np.random.default_rng(seed)
    bark = np.random.default_rng(seed + 1000)
    plant = Plant(height)
    tall = height - clear
    middle = np.array([lean * 0.6, clear + tall * 0.5, 0])
    size = np.array([radius, tall * 0.5, radius])
    # The trunk goes on into the crown, bent.
    ways = []
    for k in range(stems):
        side = 0 if stems == 1 else (k - 0.5) * 2 * radius * 0.34
        ways.append(np.array([[0, -0.15, 0], [0, 0.25, 0], [lean * 0.15, clear * 0.45, lean * 0.1], [lean * 0.35 + side * 0.25, clear, lean * 0.2],
                              [lean * 0.7 + side * 0.8, clear + tall * 0.35, -lean * 0.2], [lean + side, clear + tall * 0.68, lean * 0.2 + side * 0.2], [lean * 0.8 + side * 1.1, height - radius * 0.22, side * 0.25]]))
    turn = rng.uniform(0, 6.28)
    clouds, wood = [], []
    for i in range(limbs):
        t = (i + 0.5) / limbs
        way = ways[i % stems]
        leaves_at = clear + tall * (0.02 + 0.48 * t)
        start = np.array([np.interp(leaves_at, way[:, 1], way[:, c]) for c in range(3)])
        a = turn + i * 2.399963 + rng.uniform(-0.35, 0.35)
        reach = radius * (spread + (top - spread) * t) * rng.uniform(0.62, 0.86)
        end = np.array([start[0] + math.cos(a) * reach, min(height - radius * 0.3, leaves_at + tall * rng.uniform(0.18, 0.32)), start[2] + math.sin(a) * reach])
        r = radius * rng.uniform(0.19, 0.27)
        parts = [[*end, r, 0.7]]
        # Smaller ones follow the limb and its forks, so that a cloud is long and uneven, not a ball.
        out = unit(end - start)
        wide = np.array([-math.sin(a), 0, math.cos(a)])
        for along, side in ((-1.5, 0.5), (-0.8, -0.95), (0.35, 1.25), (0.9, -0.8), (1.25, 0.35)):
            o = out * along * rng.uniform(0.8, 1.3) + wide * side * rng.uniform(0.7, 1.4) + np.array([0, rng.uniform(-0.45, 0.75), 0])
            parts.append([*(end + o * r), r * rng.uniform(0.42, 0.88), rng.uniform(0.6, 0.85)])
        clouds.append(parts)
        wood.append((start, parts))
    for way in ways:
        r = radius * rng.uniform(0.2, 0.26)
        tip = way[-1] - [0, r * 0.2, 0]
        clouds.append([[*tip, r, 0.85]] + [[*(tip + unit(rng.normal(0, 1, 3) * [1, 0.8, 1] - [0, 0.5, 0]) * r * rng.uniform(1.0, 1.6)), r * rng.uniform(0.5, 0.85), 0.8] for _ in range(5)])

    for way in ways:
        plant.tube(way, trunk * (0.8 if stems > 1 else 1) * np.array([1.75, 1.18, 0.98, 0.84, 0.55, 0.3, 0.08]), 6 if simple else 11, 0.12)
    for start, parts in wood:
        end = np.array(parts[0][:3])
        limb = bow(bark, start - [0, 0.1, 0], end, 4 if simple else 7, 0.3)
        thick = trunk * bark.uniform(0.34, 0.46)
        plant.tube(limb, np.linspace(thick, thick * 0.25, len(limb)), 3 if simple else 6, 0.25)
        if simple:
            continue
        for part in parts[1:]:
            to = np.array(part[:3]) + bark.normal(0, 0.3, 3) * part[3]
            plant.tube(bow(bark, limb[bark.integers(3, 6)], to, 4, 0.3), np.linspace(thick * 0.32, thick * 0.07, 4), 4, 0.4)
    cells = ATLAS[kind][2:] if simple else ATLAS[kind][:2] * 2 + ATLAS[kind][2:]
    balls = [part for cloud in clouds for part in cloud]
    crown(plant, rng, balls, middle, size, cells, count, card, inner=0.12 if simple else 0.22, hollow=0.12, ragged=0.24)
    return plant


def poplar(seed, *, height, radius, trunk, count, card, simple=False):
    """A tall narrow one: all branches rise along the trunk."""
    rng = np.random.default_rng(seed)
    plant = Plant(height)
    sway = rng.normal(0, 0.10, (7, 3)) * np.linspace(0, 1, 7)[:, None]
    ys = np.linspace(-0.15, height * 0.93, 7)
    line = np.stack([sway[:, 0], ys, sway[:, 2]], 1)
    plant.tube(line, trunk * np.array([1.4, 0.95, 0.8, 0.62, 0.45, 0.28, 0.08]), 5 if simple else 9, 0.35)
    middle, size = np.array([0, height * 0.57, 0]), np.array([radius, height * 0.44, radius])
    y0, y1 = height * 0.14, height * 0.99

    def width(t):
        return radius * np.clip(np.minimum((t + 0.03) * 4.2, 1.0) * (1 - np.clip((t - 0.5) / 0.5, 0, 1) ** 1.9 * 0.93), 0.05, 1)

    if not simple:
        for i in range(34):
            t = 0.03 + 0.8 * i / 34
            a = i * 2.4 + rng.uniform(-0.4, 0.4)
            y = y0 + (y1 - y0) * t
            r = width(np.array(t)) * 0.75
            end = [math.cos(a) * r, y + rng.uniform(1.1, 1.9), math.sin(a) * r]
            plant.tube(bow(rng, [0, y - 0.3, 0], end, 5, 0.12, 0.2), np.linspace(0.055, 0.014, 5) * (1.2 - 0.6 * t), 4, 0.6)
    t = np.sort(rng.random(count) ** 0.92)
    # Wavy outline: branches end at different heights.
    a = rng.uniform(0, 2 * math.pi, count)
    lobes = 1 + 0.16 * np.sin(a * 3 + t * 17 + seed) + 0.10 * np.sin(a * 5 - t * 31)
    depth = np.where(rng.random(count) < 0.22, rng.uniform(0.35, 0.75, count), rng.uniform(0.82, 1.04, count))
    r = width(t) * lobes * depth
    o = np.stack([np.cos(a), np.zeros(count), np.sin(a)], -1)
    at = o * r[:, None] + np.stack([np.zeros(count), y0 + (y1 - y0) * t, np.zeros(count)], -1)
    along = unit(o * 0.45 + np.array([0, 1, 0]) + rng.normal(0, 0.28, (count, 3)))
    face = unit(o + rng.normal(0, 0.55, (count, 3)))
    across = unit(np.cross(along, face))
    w = card * rng.uniform(0.8, 1.2, count)[:, None]
    normals = o + np.array([0, 0.28, 0]) + rng.normal(0, 0.16, (count, 3))
    open_ = np.clip(0.36 + 0.6 * np.clip((depth * lobes - 0.45) / 0.6, 0, 1) * (0.7 + 0.3 * t), 0.15, 1)
    cells = ATLAS['poplar'][2:] if simple else ATLAS['poplar'][:2] * 2 + ATLAS['poplar'][2:]
    plant.cards(at - along * w * 0.5, along * w, across * w, normals, [cells[i] for i in rng.integers(len(cells), size=count)], open_, rng.random(count), 0.3 + 0.7 * t)
    return plant


def spruce(seed, *, height, radius, trunk, whorls, simple=False):
    """A cone of drooping branches."""
    rng = np.random.default_rng(seed)
    plant = Plant(height)
    plant.tube([[0, -0.1, 0], [0, 0.3, 0], [0.02, height * 0.5, 0], [0, height * 0.97, 0]], trunk * np.array([1.5, 1, 0.6, 0.08]), 5 if simple else 8, 0.2)
    foot, along, across, normals, cells, opens, phases, flexes = [], [], [], [], [], [], [], []
    choose = ATLAS['spruce'][2:] if simple else ATLAS['spruce']
    for i in range(whorls):
        t = (i + rng.uniform(-0.25, 0.25)) / whorls
        y = height * (0.07 + 0.89 * max(0.0, t))
        reach = radius * (1 - max(0.0, t)) ** 0.82 * rng.uniform(0.86, 1.1) + 0.10
        n = max(4, round((6 if simple else 9) * (1 - 0.45 * t)))
        for k in range(n):
            a = i * 1.9 + 2 * math.pi * k / n + rng.normal(0, 0.18)
            out = np.array([math.cos(a), 0, math.sin(a)])
            r = reach * rng.uniform(0.82, 1.1)
            tilt = -0.42 + 0.95 * t + rng.normal(0, 0.08)
            d = unit(out + np.array([0, tilt, 0]))
            side = unit(np.cross(d, [0, 1, 0]))
            start = np.array([0, y, 0]) + d * r * 0.06
            pieces = 1 if simple or r < 0.7 else 2
            for p in range(pieces):
                size = r * 1.02 if pieces == 1 else r * (0.66 if p == 0 else 0.62)
                begin = start + d * (r * 0.42 * p) + np.array([0, -0.10 * r * p, 0])
                dd = unit(d + np.array([0, -0.16 * p + 0.05, 0]))
                for roll in ((0.45, -0.8) if simple else (0.35, -0.75) if p == 0 else (0.2, 1.2)):
                    s = side * math.cos(roll) + np.cross(side, dd) * math.sin(roll)
                    foot.append(begin)
                    along.append(dd * size)
                    across.append(s * size * (1.15 if simple else 0.98))
                    normals.append(out * 0.8 + np.array([0, 0.62, 0]))
                    cells.append(choose[rng.integers(len(choose))])
                    inner = 0.30 if p == 0 and pieces == 2 else 0.42
                    opens.append([inner, inner, 0.95, 0.95])
                    phases.append(rng.random())
                    flexes.append(0.25 + 0.6 * t)
    tip = np.array([0, height * 0.9, 0])
    for a in (0.0, math.pi / 2):
        foot.append(tip)
        along.append(np.array([0, height * 0.115, 0]))
        across.append(np.array([math.cos(a), 0, math.sin(a)]) * height * 0.075)
        normals.append(np.array([0.2, 1, 0.1]))
        cells.append(choose[0])
        opens.append([0.8, 0.8, 1, 1])
        phases.append(0.5)
        flexes.append(1)
    plant.cards(*map(np.array, (foot, along, across, normals)), cells, np.array(opens), np.array(phases), np.array(flexes))
    return plant


def bush(seed, *, height, radius, count, card, cells, stretch=1.0):
    rng = np.random.default_rng(seed)
    plant = Plant(height)
    lumps = [[rng.uniform(-0.5, 0.5) * radius * stretch, height * rng.uniform(0.42, 0.60), rng.uniform(-0.4, 0.4) * radius, radius * rng.uniform(0.5, 0.68), height * 0.40 / (radius * 0.6)] for _ in range(6)]
    for i in range(5):
        a = i * 1.26 + rng.uniform(0, 0.5)
        plant.tube([[0, -0.05, 0], [math.cos(a) * radius * 0.25, height * 0.35, math.sin(a) * radius * 0.25], [math.cos(a) * radius * 0.5, height * 0.7, math.sin(a) * radius * 0.5]], [0.02, 0.013, 0.004], 3, 0.3)
    crown(plant, rng, lumps, [0, height * 0.42, 0], [radius * (1 + 0.4 * (stretch - 1)), height * 0.55, radius], cells, count, card, inner=0.1, droop=-0.15)
    return plant


def bed(seed, *, length, depth, height, count, card, cells, green):
    """Flowers side by side: heads on top, leaves around."""
    rng = np.random.default_rng(seed)
    plant = Plant(height * 2)
    for size, n, kinds, rise in ((card * 1.05, count // 2, green, 0.0), (card, count, cells, 0.5)):
        x, z = rng.uniform(-0.5, 0.5, n) * length, rng.uniform(-0.5, 0.5, n) * depth
        edge = np.clip(1 - np.maximum(np.abs(x) / (length / 2), np.abs(z) / (depth / 2)) ** 5, 0.2, 1)
        lies = rng.random(n) < rise
        up = np.where(lies[:, None], rng.normal(0, 1, (n, 3)) * [1, 0.12, 1], rng.normal(0, 0.35, (n, 3)) + [0, 1, 0])
        along = unit(up)
        across = unit(np.cross(along, np.where(lies[:, None], [[0, 1, 0]], rng.normal(0, 1, (n, 3)) * [1, 0.1, 1])))
        w = size * rng.uniform(0.8, 1.15, n)[:, None]
        foot = np.stack([x, np.where(lies, height * edge * rng.uniform(0.85, 1.05, n), 0.0), z], -1) - np.where(lies[:, None], along * w / 2, 0)
        tall = np.where(lies[:, None], w, np.maximum(w * edge[:, None], 0.12))
        plant.cards(foot, along * tall, across * w, np.tile([0.0, 1.0, 0.0], (n, 1)) + rng.normal(0, 0.3, (n, 3)), [kinds[i] for i in rng.integers(len(kinds), size=n)],
                    np.stack([np.where(lies, 0.95, 0.35)] * 2 + [np.full(n, 1.0)] * 2, 1), rng.random(n), np.full(n, 0.5))
    return plant


def everything():
    """Name -> (near, middle). A middle model has a tenth of the cards, each bigger and with more leaves on it."""
    out = {}

    def both(name, make, near, middle):
        out[name] = (make(**near), make(**middle, simple=True))

    # In turn: broad and even, low and wide like an umbrella, tall and narrow, two stems.
    planes = [
        dict(seed=3, height=17.2, clear=5.6, radius=4.7, limbs=6, trunk=0.42, lean=0.3, spread=1.0, top=0.75),
        dict(seed=5, height=16.3, clear=6.2, radius=5.7, limbs=5, trunk=0.46, lean=-0.7, spread=0.85, top=1.1),
        dict(seed=8, height=17.8, clear=6.8, radius=3.9, limbs=7, trunk=0.38, lean=0.1, spread=1.0, top=0.6),
        dict(seed=13, height=16.6, clear=4.9, radius=5.1, limbs=4, trunk=0.44, lean=0.6, spread=1.05, top=0.9, stems=2),
    ]
    for i, base in enumerate(planes):
        both(f'plane{i}', broadleaf, dict(base, kind='plane', count=2300, card=0.98), dict(base, kind='plane', count=330, card=1.85))
    elms = [
        dict(seed=23, height=6.9, clear=2.0, radius=2.4, limbs=5, trunk=0.19, lean=0.2, spread=1.0, top=0.8),
        dict(seed=25, height=5.8, clear=2.1, radius=2.8, limbs=5, trunk=0.18, lean=-0.35, spread=0.95, top=1.15),
        dict(seed=29, height=7.8, clear=2.4, radius=2.1, limbs=6, trunk=0.20, lean=0.1, spread=1.0, top=0.6),
    ]
    for i, base in enumerate(elms):
        both(f'elm{i}', broadleaf, dict(base, kind='elm', count=1250, card=0.66), dict(base, kind='elm', count=200, card=1.15))
    for i, (seed, height, radius) in enumerate([(41, 7.4, 1.95), (42, 6.8, 1.75), (43, 7.9, 1.85)]):
        base = dict(seed=seed, height=height, radius=radius, trunk=0.14)
        both(f'spruce{i}', spruce, dict(base, whorls=21), dict(base, whorls=15))
    for i, (seed, height, radius) in enumerate([(51, 12.9, 1.35), (52, 13.8, 1.25), (53, 12.0, 1.5)]):
        base = dict(seed=seed, height=height, radius=radius, trunk=0.22)
        both(f'poplar{i}', poplar, dict(base, count=1700, card=0.78), dict(base, count=230, card=1.75))
    green = ATLAS['bush'] + ATLAS['hedge']
    for i, (seed, height, radius, stretch) in enumerate([(61, 1.15, 0.85, 1.0), (62, 0.85, 0.75, 1.5), (63, 1.45, 0.95, 1.0)]):
        base = dict(seed=seed, height=height, radius=radius, stretch=stretch)
        out[f'bush{i}'] = (bush(**base, count=760, card=0.31, cells=green), bush(**base, count=70, card=0.85, cells=ATLAS['bush']))
    for i, name in enumerate(('rose', 'marigold')):
        base = dict(seed=71 + i, length=2.6, depth=1.0, height=0.42 - 0.12 * i, cells=ATLAS[name], green=ATLAS['bush'])
        out[f'flowers{i}'] = (bed(**base, count=150, card=0.42), bed(**base, count=26, card=0.8))
    return out
