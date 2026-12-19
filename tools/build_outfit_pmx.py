"""Rebuild the four custom PMX outfits over the existing 1883 rig.

Run python tools/build_outfit_pmx.py (numpy, Pillow, pymeshio).
The shipped WebP atlases and the 1883 source model are read-only inputs.
"""
from __future__ import annotations

import copy
import math
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from pymeshio.common import RGB, RGBA, Vector2, Vector3
from pymeshio.pmx import Bdef1, Bdef2, Bdef4, Material, Vertex
from pymeshio.pmx.reader import read_from_file
from pymeshio.pmx.writer import write_to_file

ROOT = Path(__file__).resolve().parents[1]
SRC_PMX = ROOT / "models" / "taffy1883" / "taffy.pmx"
SRC_TEX = ROOT / "models" / "taffy1883" / "tex"
OUT_ROOT = ROOT / "models" / "pmx"
SHARED = OUT_ROOT / "_shared"

HEAD, UPPER, UPPER2, HIP = 29, 25, 26, 27

INVENTOR_EXTRAS = [
    "CltohRoll",
    "Decorate",
    "Crack-NoLine",
    "BowknotUP-SG",
    "BowknotDown",
]
SKIRT_MATS = ["SkirtFront-SG", "SkirtBack-SG"]

# extra.png is a 4x4 atlas. UV inset avoids bleeding.
CELL = {
    "white": (0, 0),
    "navy": (1, 0),
    "sailor": (2, 0),
    "gold": (3, 0),
    "red": (0, 1),
    "green": (1, 1),
    "black": (2, 1),
    "pink": (3, 1),
    "plaid": (0, 2),
    "lace": (1, 2),
    "inner": (2, 2),
    "fur": (3, 2),
    "navyhem": (0, 3),
    "stargreen": (1, 3),
    "stripe": (2, 3),
    "brown": (3, 3),
}


def V3(x, y, z) -> Vector3:
    return Vector3(float(x), float(y), float(z))


def V2(x, y) -> Vector2:
    return Vector2(float(x), float(y))


def nrm(x, y, z):
    l = math.sqrt(x * x + y * y + z * z) or 1.0
    return V3(x / l, y / l, z / l)


def uv_cell(name, u=0.5, v=0.5):
    c, r = CELL[name]
    return ((c + 0.08 + 0.84 * u) / 4.0, (r + 0.08 + 0.84 * v) / 4.0)


def rgb_to_hsv(rgb):
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    df = mx - mn
    h = np.zeros_like(mx)
    s = np.zeros_like(mx)
    v = mx
    nz = df > 1e-5
    s[nz] = df[nz] / np.maximum(mx[nz], 1e-5)
    mr, mg, mb = (mx == r) & nz, (mx == g) & nz, (mx == b) & nz
    h[mr] = np.mod((g[mr] - b[mr]) / df[mr], 6.0)
    h[mg] = (b[mg] - r[mg]) / df[mg] + 2.0
    h[mb] = (r[mb] - g[mb]) / df[mb] + 4.0
    return h / 6.0, s, v


def hsv_to_rgb(h, s, v):
    i = np.floor(h * 6.0).astype(np.int32)
    f = h * 6.0 - i
    p = v * (1.0 - s)
    q = v * (1.0 - f * s)
    t = v * (1.0 - (1.0 - f) * s)
    i6 = i % 6
    r = np.choose(i6, [v, q, p, p, t, v])
    g = np.choose(i6, [t, v, v, q, p, p])
    b = np.choose(i6, [p, p, t, v, v, q])
    return np.stack([r, g, b], axis=-1)


def add_v(model, pos, normal, uv, deform, edge=1.0):
    if not isinstance(pos, Vector3):
        pos = V3(*pos)
    if isinstance(deform, int):
        deform = Bdef1(deform)
    else:
        deform = copy.deepcopy(deform)
    if not isinstance(normal, Vector3):
        normal = nrm(*normal)
    model.vertices.append(Vertex(pos, normal, V2(*uv), deform, float(edge)))
    return len(model.vertices) - 1


def add_tri(idxs, a, b, c, flip=False):
    if flip:
        idxs.extend([a, c, b])
    else:
        idxs.extend([a, b, c])


def add_grid(idxs, grid, flip=False):
    rows, cols = len(grid), len(grid[0])
    for i in range(rows - 1):
        for j in range(cols - 1):
            a, b = grid[i][j], grid[i][j + 1]
            c, d = grid[i + 1][j], grid[i + 1][j + 1]
            add_tri(idxs, a, c, d, flip)
            add_tri(idxs, a, d, b, flip)


def append_material(model, name, extra_tex, new_indices, shade=1):
    if not new_indices:
        return
    tmpl = model.materials[1]
    ambient = tmpl.ambient_color
    model.indices.extend(new_indices)
    model.materials.append(
        Material(
            name,
            name,
            RGB(shade, shade, shade),
            1.0,
            tmpl.specular_factor,
            RGB(tmpl.specular_color.r, tmpl.specular_color.g, tmpl.specular_color.b),
            RGB(ambient.r * shade, ambient.g * shade, ambient.b * shade),
            tmpl.flag | 1,
            RGBA(tmpl.edge_color.r, tmpl.edge_color.g, tmpl.edge_color.b, tmpl.edge_color.a),
            tmpl.edge_size,
            extra_tex,
            -1,
            0,
            1,
            0,
            "outfit extra",
            len(new_indices),
        )
    )


def strip_materials(model, names):
    names = set(names)
    start = 0
    new_idx = []
    for mat in model.materials:
        n = mat.vertex_count
        chunk = model.indices[start : start + n]
        start += n
        if mat.name in names:
            mat.vertex_count = 0
            mat.alpha = 0.0
        elif mat.name == "Cloth":
            # Two brass tabs are disconnected islands of Cloth on 1883,
            # separate from the belt itself. They poke through every sash.
            tabs = set(range(8104, 8179)) | set(range(8194, 8270))
            triangles = np.asarray(chunk).reshape(-1, 3)
            mask = np.isin(triangles, list(tabs))
            if not np.array_equal(mask.any(axis=1), mask.all(axis=1)) or mask.sum() != 192 * 3:
                raise ValueError("Unexpected 1883 belt topology")
            kept = triangles[~mask[:, 0]].ravel().tolist()
            new_idx.extend(kept)
            mat.vertex_count = len(kept)
        else:
            new_idx.extend(chunk)
    model.indices[:] = new_idx


# Geometry uses PMX space. The character faces -Z, so a strip drawn
# left-to-right, top-to-bottom has its exterior normal towards -Z.
TAU = 2 * math.pi
sin, cos = math.sin, math.cos
RIGHT_LEG, LEFT_LEG = 122, 126
FIRST_SKIRT = 213


def clamp(t):
    return min(1.0, max(0.0, t))


def smooth(t):
    t = clamp(t)
    return t * t * (3.0 - 2.0 * t)


def skirt_weights(angle, y):
    """Interpolate the 24 Q chains, including the 23 -> 0 seam.

    The original chains start at the waistband and descend at intervals
    of about 1.1 units. The new skirts end just below Q_2. Their trim and
    appliqués share the underlying fabric weights. Blend a small amount
    of each thigh at the hem for the exaggerated stomp and walk poses.
    """
    column = angle * 24 / TAU % 24
    i = math.floor(column)
    a, b = FIRST_SKIRT + i, FIRST_SKIRT + (i + 1) % 24
    u = column - i
    if y >= 6.95:
        w = smooth((y - 6.95) / 1.10)
        return Bdef4(a, b, UPPER, HIP,
                     (1 - w) * (1 - u), (1 - w) * u, w * .8, w * .2)
    if y > 5.36:
        level = 2 * (6.95 - y) / (6.95 - 5.36)
        n = min(1, int(level))
        v = smooth(level - n)
        a += 24 * n
        b += 24 * n
        return Bdef4(a, b, a + 24, b + 24,
                     (1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v)
    w = .18 * smooth((5.36 - y) / .95)
    left = smooth(.5 + sin(angle))
    return Bdef4(a + 48, b + 48, RIGHT_LEG, LEFT_LEG,
                 (1 - u) * (1 - w), u * (1 - w), w * (1 - left), w * left)


def torso_weights(y):
    return Bdef2(UPPER2, UPPER, smooth((y - 8.08) / 1.05))


def panel(model, idxs, cols, rows, point, swatch, skin, *, flip=False, wrap=False,
          shade=None, pleats=0):
    """Tessellate a fabric patch, with normals following pleats and piping."""
    points = np.array([[point(i / cols, j / rows) for i in range(cols + 1)]
                       for j in range(rows + 1)])
    dv, du = np.gradient(points, axis=(0, 1))
    if wrap:
        du[:, 0] = du[:, -1] = (points[:, 1] - points[:, -2]) * .5
    normals = np.cross(dv, du) if flip else np.cross(du, dv)
    grid = []
    for j in range(rows + 1):
        row = []
        for i in range(cols + 1):
            u, v = i / cols, j / rows
            deform = skin(u, v) if callable(skin) else skin
            # Reflect the check pattern across each panel so checks stay
            # square on a long narrow strip without discontinuous UVs.
            uv = (abs((8 * u) % 2 - 1), .4 + .2 * v) if swatch == "plaid" and wrap else (u, v)
            row.append(add_v(model, points[j, i], normals[j, i], uv_cell(swatch, *uv), deform))
        grid.append(row)
    if shade is None:
        add_grid(idxs, grid, flip=not flip)
    else:
        # A narrow shadow on the return of each fold keeps the pleats
        # readable even at desktop scale under the bright MMD toon lights.
        for i in range(cols):
            dest = shade if (i % (cols // pleats)) < cols // pleats // 4 else idxs
            add_grid(dest, [row[i:i + 2] for row in grid], flip=not flip)


def bead(model, idxs, center, size, color, bone, segments=12):
    """Closed ellipsoid, no duplicate triangles at the poles."""
    cx, cy, cz = center
    rx, ry, rz = size
    rings = []
    steps = segments // 2
    for j in range(steps + 1):
        phi = math.pi * j / steps
        ring = []
        for i in range(segments if 0 < j < steps else 1):
            a = TAU * i / segments
            x, y, z = sin(phi) * sin(a), cos(phi), -sin(phi) * cos(a)
            ring.append(add_v(model, (cx + x * rx, cy + y * ry, cz + z * rz),
                              (x / rx, y / ry, z / rz), uv_cell(color, .5 + x * .45, j / steps), bone))
        rings.append(ring)
    for top, bottom in zip(rings, rings[1:]):
        for i in range(segments):
            a, b = top[i % len(top)], top[(i + 1) % len(top)]
            c, d = bottom[i % len(bottom)], bottom[(i + 1) % len(bottom)]
            if a != b:
                add_tri(idxs, a, b, d)
            if c != d:
                add_tri(idxs, a, d, c)


def bow(model, idxs, center, scale, color, bone, jewel="gold", tilt=0, tail_depth=.24,
        on_skirt=False):
    """Gathered ribbon lobes, forked tails, a raised knot and a small jewel."""
    cx, cy, cz = center

    def position(x, y, z):
        return (cx + scale * (x * cos(tilt) - y * sin(tilt)),
                cy + scale * (x * sin(tilt) + y * cos(tilt)), cz + scale * z)

    for s in (-1, 1):
        def loop(u, v):
            h = (1 - 2 * v) * (.10 + .24 * sin(1.95 * u))
            return position(s * (.04 + .78 * u - .72 * h * h), h + .065 * u,
                            -.18 * sin(math.pi * u) + .05 * cos(TAU * v) - .035 * u)
        panel(model, idxs, 8, 6, loop, color, bone, flip=s < 0)

        def tail(u, v):
            x = (2 * u - 1) * (.09 + .065 * v)
            y = -v * (.72 + .14 * abs(2 * u - 1)) + .08 * u * v
            return position(s * (.08 + .29 * v + x), y, v * (.04 - tail_depth) - .06 * sin(math.pi * v))
        tail_skin = (lambda u, v: skirt_weights(0, tail(u, v)[1])) if on_skirt else bone
        panel(model, idxs, 4, 5, tail, color, tail_skin, flip=s < 0)

    bead(model, idxs, position(0, 0, -.14), (.18 * scale, .20 * scale, .14 * scale), color, bone)
    bead(model, idxs, position(0, 0, -.26), (.11 * scale, .12 * scale, .05 * scale), jewel, bone)


# Side and front radii differ considerably on this model. Its waist extends
# to |x|=1.8 and z=-1.94, the upper legs reach |x|=2.06 at y=5.9.
# Keep even the *valleys* of the new folds outside this envelope.
#                 length, side, depth, pleats, cloth, waistband, edging
CUTS = {
    "nurse":  (2.90, 2.94, 2.30, 24, "navy",  "navy",  "white"),
    "outing": (3.08, 3.11, 2.41, 16, "green", "plaid", "lace"),
    "maid":   (3.16, 3.16, 2.52, 16, "black", "white", "lace"),
    "xmas":   (3.14, 3.12, 2.46, 16, "red",   "brown", "fur"),
}


def skirt_point(cut, a, t, lift=0):
    length, side, depth, pleats, *_ = CUTS[cut]
    if cut == "nurse":
        f = (a * pleats / TAU) % 1
        ripple = .16 * (1 - min(f / .25, (1 - f) / .75))
    else:
        ripple = .065 * cos(pleats * a) + .024 * cos(pleats * 2 * a)
    dr = (.15 + .85 * t) * ripple + lift
    ease = t ** .88
    x = (1.93 + (side - 1.93) * ease + dr) * sin(a)
    z = -.35 + .17 * t - (1.68 + (depth - 1.68) * ease + dr) * cos(a)
    y = 7.59 - length * t + (.14 * sin(a) ** 2 + .03 * ripple) * t
    return x, y, z


def skirt(model, extra, cut):
    _, _, _, pleats, color, waist, edge = CUTS[cut]
    cloth, binding, folds = [], [], []
    segs = pleats * (4 if cut == "nurse" else 8)

    def band(start, stop, swatch):
        def locate(u, v):
            return TAU * u, start + (stop - start) * v

        def point(u, v):
            return skirt_point(cut, *locate(u, v))

        def skin(u, v):
            return skirt_weights(TAU * u, point(u, v)[1])

        panel(model, cloth, segs, max(1, round(10 * (stop - start))), point, swatch, skin,
              wrap=True, shade=folds if swatch == color else None, pleats=pleats)

    if cut == "nurse":
        band(0, .85, color)
        band(.85, .97, "sailor")
        band(.97, 1, color)
    elif cut == "outing":
        band(0, .76, color)
        band(.76, .79, "gold")
        band(.79, .97, "plaid")
        band(.97, 1, color)
    else:
        band(0, .90, color)
        band(.90, .93, "gold" if cut == "xmas" else "white")
        band(.93, 1, color)
    append_material(model, "JKPleatOut" if cut == "nurse" else "PleatedSkirt", extra, cloth)
    append_material(model, "PleatShadow", extra, folds, shade=.69 if cut == "nurse" else .85)

    if cut != "nurse":
        # The frill starts on the very same contour as the dress. Two
        # ripples per pleat keep it attached around the complete hem.
        def frill(u, v):
            a = TAU * u
            ripple = cos(a * pleats * 2)
            x, y, z = skirt_point(cut, a, 1, .09 * sin(math.pi * v) + v * (.08 + .07 * ripple))
            return x, y - v * (.31 + .06 * ripple), z

        panel(model, binding, segs, 4, frill, edge,
              lambda u, v: skirt_weights(TAU * u, skirt_point(cut, TAU * u, 1)[1]), wrap=True)
        append_material(model, "HemRuffle", extra, binding)
        binding = []

    def sash(u, v):
        a = u * TAU
        return ((1.82 + .24 * v) * sin(a), 8.04 - .63 * v,
                -.36 - (1.53 + .24 * v) * cos(a))

    panel(model, binding, 64, 5, sash, waist,
          lambda u, v: skirt_weights(TAU * u, sash(u, v)[1]), wrap=True)
    if cut == "xmas":
        for w, h, z, swatch in [(.40, .28, -2.15, "gold"), (.26, .17, -2.22, "brown")]:
            bead(model, binding, (0, 7.71, z), (w, h, .08), swatch, skirt_weights(0, 7.71))
    else:
        bow(model, binding, (0, 7.69, -2.18), .83,
            {"nurse": "navy", "maid": "black", "outing": "green"}[cut],
            skirt_weights(0, 7.69), tail_depth=.34, on_skirt=True)
    append_material(model, "WaistSash", extra, binding)


def stars(model, extra, cut):
    """Four-point embroidery tangent to the fabric, visible from the front."""
    idxs = []
    for i in range(16):
        a = i * TAU / 16
        t = (.59 if cut == "outing" else .68) + .04 * (i % 2)
        x, y, z = skirt_point(cut, a, t, .035)
        skin = skirt_weights(a, y)
        normal = nrm(sin(a), .3, -cos(a))
        c = add_v(model, (x + .06 * sin(a), y, z - .06 * cos(a)), normal, uv_cell("gold"), skin)
        pts = []
        for k in range(8):
            r = .22 if k % 2 == 0 else .088
            u, v = r * sin(k * math.pi / 4), r * cos(k * math.pi / 4)
            pt = x + u * cos(a) - .32 * v * sin(a), y + v, z + u * sin(a) + .32 * v * cos(a)
            pts.append(add_v(model, pt, normal, uv_cell("gold"), skin))
        for j, p in enumerate(pts):
            add_tri(idxs, c, p, pts[(j + 1) % len(pts)])
    append_material(model, "SkirtStars", extra, idxs)

def apron(model, extra):
    cloth, trim = [], []

    def front(u, v, ruffle=0):
        t = .76 * v
        a = (u - .5) * (1.18 + .52 * v)
        x, y, z = skirt_point("maid", a, t, .14 + ruffle)
        return x, y + .27 * (2 * u - 1) ** 4 * v, z

    def skin(u, v):
        return skirt_weights((u - .5) * (1.18 + .52 * v), front(u, v)[1])

    panel(model, cloth, 40, 10, front, "lace", skin)
    for s in (-1, 1):
        def side(u, v):
            w = .06 * u * (1.2 + .2 * sin(v * TAU * 8))
            return front(.5 + s * (.5 + w), v, .035 * sin(v * TAU * 8) * u)
        panel(model, trim, 3, 48, side, "white", lambda u, v: skin(.5 + s * .5, v), flip=s < 0)

    def frill(u, v):
        x, y, z = front(u, 1, .09 * v)
        return x, y - (.23 + .055 * cos(12 * TAU * u)) * v, z

    panel(model, trim, 72, 3, frill, "white", lambda u, v: skin(u, 1))

    def bib(u, v):
        x = (2 * u - 1) * (.91 - .22 * v)
        y = 9.83 - 1.90 * v
        return x, y, -1.09 - .76 * v + .16 * x * x

    panel(model, cloth, 12, 9, bib, "lace", lambda u, v: torso_weights(bib(u, v)[1]))
    for y in (8.46, 8.85, 9.24):
        bead(model, trim, (0, y, -1.16 - .4 * (9.83 - y)), (.076, .076, .06),
             "black", torso_weights(y), 8)
    append_material(model, "Apron", extra, cloth + trim)


def collar(model, extra, cut):
    """Bias-cut sailor collar and rolled winter cape over the measured bodice."""
    idxs = []
    if cut == "nurse":
        for s in (-1, 1):
            def wing(u, v):
                x = s * (.05 + .53 * (1 - v) + (.27 + .55 * (1 - v)) * u)
                y = 10.36 - 1.36 * v + .18 * u * v
                return x, y, -.86 - .57 * v + .215 * x * x - .05 * sin(math.pi * u)

            # Stripes follow the outside edge of the V on both halves.
            panel(model, idxs, 10, 8, lambda u, v: wing(v, u), "sailor", UPPER2, flip=s > 0)

        def flap(u, v):
            x = (2 * u - 1) * (1.36 - .16 * v)
            return x, 10.36 - 1.22 * v, .55 + .28 * v - .09 * x * x

        panel(model, idxs, 12, 8, flap, "sailor", UPPER2, flip=True)
        append_material(model, "SailorCollar", extra, idxs)
    if cut == "xmas":
        def fur(u, v):
            a = TAU * u
            puff = sin(math.pi * v) * (.18 + .04 * cos(16 * a))
            return ((.77 + .68 * v + puff) * sin(a), 10.57 - .73 * v - .14 * cos(a) * v,
                    -.15 - (.65 + .29 * v + puff) * cos(a))

        panel(model, idxs, 80, 6, fur, "fur", UPPER2, wrap=True)
        append_material(model, "FurCollar", extra, idxs)

    ribbon = []
    color = {"nurse": "red", "outing": "plaid", "maid": "black", "xmas": "green"}[cut]
    bow(model, ribbon, (0, 9.72, -1.30), .97, color, UPPER2, tail_depth=.50)
    append_material(model, "NeckRibbon", extra, ribbon)


def headband(model, extra, maid=False):
    """The fringe peaks at y=16.2 at z=-1.0; follow it over both temples."""
    band, trim = [], []

    def arc(a, up, z):
        return (sin(a) * (2.70 + up), 13.69 + cos(a) * (2.66 + up), z)

    def ribbon(u, v):
        a = (2 * u - 1) * 1.33
        return arc(a, .09 - .17 * v - .09 * sin(a) ** 2, -.85 - .66 * v)

    panel(model, band, 52, 6, ribbon, "black" if maid else "navyhem", HEAD)
    if maid:
        def ruffle(u, v):
            a = (2 * u - 1) * 1.03
            wave = cos(18 * TAU * u)
            return arc(a, .10 + (1 - v) * (.51 + .08 * wave),
                       -1.09 + .09 * wave * (1 - v) - .16 * v)

        panel(model, band, 108, 5, ruffle, "lace", HEAD)
        for s in (-1, 1):
            bow(model, trim, (2.36 * s, 14.90, -1.48), .67, "black", HEAD, "white", -.42 * s)
    else:
        bow(model, trim, (1.95, 15.52, -1.52), .96, "red", HEAD, tilt=-.51)
    append_material(model, "MaidCrown" if maid else "Headband", extra, band)
    append_material(model, "HeadBow", extra, trim)


def ears(model, extra):
    ears, inner = [], []
    for s in (-1, 1):
        def shell(u, v):
            a = TAU * u
            width = (.053 + .87 * v ** .82) * (1.0 - .09 * v)
            return (s * (2.10 - .61 * v) + width * sin(a),
                    17.57 - 1.91 * v, -.52 - .45 * v - .55 * width * cos(a))

        panel(model, ears, 24, 8, shell, "pink", HEAD, wrap=True)

        def lining(u, v):
            x, y, z = shell(.25 * (u - .5), .19 + .55 * v)
            return x, y, z - .025

        panel(model, inner, 10, 6, lining, "inner", HEAD)
    bow(model, inner, (1.83, 15.74, -1.53), .90, "plaid", HEAD, tilt=-.40)
    append_material(model, "CatEar", extra, ears)
    append_material(model, "CatEarIn", extra, inner)


def santa_hat(model, extra):
    velvet, fur = [], []
    # Nonlinear centre line turns the cap tip down over the side of the head.
    profile = [
        (1.85, 16.72, -1.30, .12), (1.76, 17.22, -1.14, .28),
        (1.43, 17.66, -.82, .50), (.92, 17.86, -.46, .75),
        (.49, 17.54, -.27, 1.08), (.25, 17.10, -.19, 1.34),
        (.08, 16.71, -.17, 1.58), (0, 16.13, -.16, 1.92),
        (0, 15.79, -.15, 2.04),
    ]
    # Round the fold above the pompom with a corner-cutting pass.
    profile = np.array(profile)
    profile = [profile[0]] + [a + (b - a) * t for a, b in zip(profile, profile[1:])
                              for t in (.25, .75)] + [profile[-1]]

    def cap(u, v):
        k = round(v * (len(profile) - 1))
        x, y, z, r = profile[k]
        # Distribute the half turn across the upper three quarters. A
        # tangent frame at the tight bend would invert the inner triangles.
        turn = -math.pi * (1 - smooth(v / .75))
        a = TAU * u
        r *= 1 + .022 * cos(10 * a)
        return x + r * sin(a) * cos(turn), y + r * sin(a) * sin(turn), z - r * cos(a)

    def brim(u, v):
        a = TAU * u
        r = 1.96 + .10 * v + sin(math.pi * v) * (.22 + .025 * sin(24 * a))
        return r * sin(a), 16.24 - .70 * v - .16 * sin(a) + .025 * cos(a * 20), -.17 - r * cos(a)

    panel(model, velvet, 48, len(profile) - 1, cap, "red", HEAD, wrap=True)
    panel(model, fur, 96, 7, brim, "fur", HEAD, wrap=True)
    bead(model, fur, (1.89, 16.68, -1.42), (.40, .42, .40), "fur", HEAD, 16)
    append_material(model, "SantaHat", extra, velvet)
    append_material(model, "SantaFur", extra, fur)


def dress(model, extra, cut):
    strip_materials(model, INVENTOR_EXTRAS + SKIRT_MATS)
    skirt(model, extra, cut)
    collar(model, extra, cut)
    if cut in ("xmas", "outing"):
        stars(model, extra, cut)
    if cut == "nurse":
        headband(model, extra)
    elif cut == "outing":
        ears(model, extra)
    elif cut == "maid":
        apron(model, extra)
        headband(model, extra, maid=True)
    elif cut == "xmas":
        santa_hat(model, extra)


# ---------- textures ----------
def _cell_box(col, row, size):
    return col * size, row * size, (col + 1) * size, (row + 1) * size


def _fill_noise(im, box, color, amp=12):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    arr = np.zeros((h, w, 4), np.uint8)
    c = np.array(color, dtype=np.int16)
    rng = np.random.default_rng(col_seed(color))
    n = rng.integers(-amp, amp + 1, size=(h, w, 1), dtype=np.int16)
    # soft vertical fold
    gy = np.linspace(-amp // 2, amp // 2, h, dtype=np.int16).reshape(h, 1, 1)
    rgb = np.clip(c[:3] + n + gy, 0, 255).astype(np.uint8)
    a = np.full((h, w, 1), c[3] if len(c) > 3 else 255, np.uint8)
    arr = np.concatenate([rgb, a], axis=2)
    tile = Image.fromarray(arr, "RGBA")
    im.paste(tile, (x0, y0))


def col_seed(color):
    return abs(hash(tuple(color))) % (2**31)


def _stripes(im, box, bg, fg, n=2, thick=0.12, gap=0.18, y0=0.22):
    _fill_noise(im, box, bg, 8)
    d = ImageDraw.Draw(im)
    x0, y0b, x1, y1 = box
    h = y1 - y0b
    for i in range(n):
        yy = y0b + int(h * (y0 + i * (thick + gap)))
        d.rectangle([x0 + 4, yy, x1 - 5, yy + int(h * thick)], fill=tuple(fg))


def _plaid(im, box, bg, line):
    _fill_noise(im, box, bg, 10)
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = box
    step = 18
    for x in range(x0 + 6, x1, step):
        d.rectangle([x, y0, x + 3, y1], fill=tuple(line))
    for y in range(y0 + 6, y1, step):
        d.rectangle([x0, y, x1, y + 3], fill=tuple(line))
    for x in range(x0 + 15, x1, step):
        d.rectangle([x, y0, x + 1, y1], fill=(245, 245, 245, 160))


def _lace(im, box):
    _fill_noise(im, box, (248, 244, 236, 255), 6)
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = box
    # scallop along bottom
    for x in range(x0, x1, 18):
        d.ellipse([x, y1 - 22, x + 18, y1 + 4], outline=(230, 220, 210, 255), width=2)
    for y in range(y0 + 10, y1 - 20, 16):
        for x in range(x0 + 10, x1 - 8, 16):
            d.ellipse([x, y, x + 4, y + 4], fill=(236, 228, 218, 255))


def _fur(im, box):
    _fill_noise(im, box, (244, 240, 232, 255), 18)
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = box
    rng = np.random.default_rng(7)
    for _ in range(80):
        x = int(rng.integers(x0, x1))
        y = int(rng.integers(y0, y1))
        d.ellipse([x, y, x + int(rng.integers(4, 10)), y + int(rng.integers(6, 14))], fill=(255, 252, 246, 180))


def _stars(im, box):
    _fill_noise(im, box, (28, 78, 42, 255), 8)
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = box

    def star(cx, cy, r):
        pts = []
        for k in range(8):
            ang = -math.pi / 2 + math.pi * k / 4
            rad = r if k % 2 == 0 else r * 0.38
            pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
        d.polygon(pts, fill=(248, 248, 242, 255))

    for i in range(3):
        for j in range(3):
            star(x0 + 40 + j * 72, y0 + 40 + i * 72, 16)


def write_extra_png(path: Path):
    size = 256
    im = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    paints = {
        "white": lambda b: _fill_noise(im, b, (245, 242, 232, 255), 10),
        "navy": lambda b: _fill_noise(im, b, (30, 48, 96, 255), 8),
        "sailor": lambda b: _stripes(im, b, (30, 48, 96, 255), (245, 242, 232, 255), 2, 0.13, 0.16, 0.28),
        "gold": lambda b: _fill_noise(im, b, (220, 176, 96, 255), 8),
        "red": lambda b: _fill_noise(im, b, (186, 42, 48, 255), 10),
        "green": lambda b: _fill_noise(im, b, (32, 92, 48, 255), 8),
        "black": lambda b: _fill_noise(im, b, (28, 26, 32, 255), 6),
        "pink": lambda b: _fill_noise(im, b, (244, 176, 196, 255), 8),
        "plaid": lambda b: _plaid(im, b, (46, 122, 64, 255), (232, 240, 220, 255)),
        "lace": lambda b: _lace(im, b),
        "inner": lambda b: _fill_noise(im, b, (255, 214, 224, 255), 6),
        "fur": lambda b: _fur(im, b),
        "navyhem": lambda b: _stripes(im, b, (30, 48, 96, 255), (220, 176, 96, 255), 1, 0.10, 0.0, 0.55),
        "stargreen": lambda b: _stars(im, b),
        "stripe": lambda b: _stripes(im, b, (245, 242, 232, 255), (30, 48, 96, 255), 2, 0.10, 0.18, 0.3),
        "brown": lambda b: _fill_noise(im, b, (92, 64, 42, 255), 8),
    }
    for name, (c, r) in CELL.items():
        paints[name](_cell_box(c, r, size))
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path)


def recolor_cloth(src: Path, dest: Path, spec: dict):
    im = Image.open(src).convert("RGBA")
    arr = np.asarray(im).astype(np.float32) / 255.0
    rgb, a = arr[..., :3], arr[..., 3]
    h, s, v = rgb_to_hsv(rgb)
    hh, ss, vv = h.copy(), s.copy(), v.copy()
    navy = (h > 0.50) & (h < 0.78) & (s > 0.15) & (v > 0.07) & (v < 0.70) & (a > 0.2)
    gold = (h > 0.09) & (h < 0.16) & (s > 0.38) & (v > 0.42) & (v < 0.90) & (a > 0.2)
    red = (((h < 0.04) | (h > 0.96)) & (s > 0.45) & (v > 0.25) & (v < 0.85) & (a > 0.2))
    for mask, key in ((navy, "navy"), (gold, "gold"), (red, "red")):
        pal = spec.get(key)
        if not pal:
            continue
        if "h" in pal:
            hh[mask] = pal["h"]
        if "sat_mul" in pal:
            ss[mask] = np.clip(s[mask] * pal["sat_mul"], 0, 1)
        elif "s" in pal:
            ss[mask] = pal["s"]
        if "val_mul" in pal:
            vv[mask] = np.clip(v[mask] * pal["val_mul"], 0, 1)
        elif "v" in pal:
            vv[mask] = pal["v"]
    out = np.dstack([np.clip(hsv_to_rgb(hh, ss, vv), 0, 1), a])
    dest.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray((out * 255).astype(np.uint8), "RGBA").save(dest)


def src_tex(name: str) -> Path:
    """贴图可能已被 tools/optimize_textures.py 压成 .webp：优先 PNG，其次 WebP。"""
    p = SRC_TEX / name
    if p.exists():
        return p
    alt = p.with_suffix(".webp")
    if alt.exists():
        return alt
    raise FileNotFoundError(str(p))


def copy_png(src: Path, dst: Path):
    dst.parent.mkdir(parents=True, exist_ok=True)
    if src.suffix.lower() == ".png":
        shutil.copyfile(src, dst)
    else:
        Image.open(src).save(dst)


def prepare_shared():
    SHARED.mkdir(parents=True, exist_ok=True)
    for name in ("hair.png", "face.png", "BiaoQing01.png", "BiaoQing02.png", "BiaoQing03.png", "BiaoQing04.png"):
        dst = SHARED / name
        src = src_tex(name)
        if not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime:
            copy_png(src, dst)


def retarget_textures(model, extra_src: Path, dest_dir: Path, cloth_src: Path):
    tex_dir = dest_dir / "tex"
    tex_dir.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(cloth_src, tex_dir / "cloth.png")
    shutil.copyfile(extra_src, tex_dir / "extra.png")
    model.textures = [
        "tex/cloth.png",
        "../_shared/hair.png",
        "../_shared/face.png",
        "../_shared/BiaoQing01.png",
        "../_shared/BiaoQing04.png",
        "../_shared/BiaoQing02.png",
        "../_shared/BiaoQing03.png",
        "tex/extra.png",
    ]
    return 7


# ---------- outfit builds ----------
PAL = {
    "nurse": {
        "navy": {"h": 0.10, "s": 0.05, "v": 0.93},
        "gold": {"h": 0.62, "s": 0.48, "v": 0.38},
        "red": {"h": 0.62, "s": 0.55, "v": 0.32},
    },
    "outing": {
        "navy": {"h": 0.36, "s": 0.58, "v": 0.22},
        "gold": {"h": 0.12, "s": 0.08, "v": 0.92},
        "red": {"h": 0.12, "s": 0.06, "v": 0.94},
    },
    "maid": {
        "navy": {"h": 0.66, "s": 0.12, "v": 0.10},
        "gold": {"h": 0.10, "s": 0.06, "v": 0.92},
        "red": {"h": 0.10, "s": 0.05, "v": 0.93},
    },
    "xmas": {
        "navy": {"h": 0.00, "s": 0.72, "v": 0.52},
        "gold": {"h": 0.12, "s": 0.08, "v": 0.94},
        "red": {"h": 0.00, "s": 0.15, "v": 0.92},
    },
}



OUTFITS = {
    "nurse": "JK水手服",
    "outing": "JSK郊游裙",
    "maid": "洛丽塔女仆",
    "xmas": "洛丽塔圣诞",
}


def check_rig(base):
    bones = {HEAD: "頭", UPPER: "上半身", UPPER2: "上半身2", HIP: "下半身",
             LEFT_LEG: "左足D", RIGHT_LEG: "右足D"}
    for j in range(3):
        for i in range(24):
            bones[FIRST_SKIRT + j * 24 + i] = f"Q_{j}_{i}"
    for index, name in bones.items():
        if base.bones[index].name != name:
            raise ValueError(f"Unexpected 1883 bone at {index}, expected {name}")


def check_geometry(base, model):
    """Validate generated fabric before replacing any individual PMX file."""
    if (sum(mat.vertex_count for mat in model.materials) != len(model.indices)
            or len(model.indices) % 3 or not 0 <= min(model.indices) <= max(model.indices) < len(model.vertices)):
        raise ValueError("Invalid PMX face table")
    new_vertices = model.vertices[len(base.vertices):]
    for v in new_vertices:
        if not (0 <= v.uv.x <= 1 and 0 <= v.uv.y <= 1):
            raise ValueError("UV outside the texture atlas")
        skin = v.deform
        if isinstance(skin, Bdef4):
            weights = (skin.weight0, skin.weight1, skin.weight2, skin.weight3)
            if not (min(weights) >= 0 and abs(sum(weights) - 1) < 1e-6):
                raise ValueError("Invalid four-bone skin weights")
        elif isinstance(skin, Bdef2) and not 0 <= skin.weight0 <= 1:
            raise ValueError("Invalid two-bone skin weight")

    count = sum(mat.vertex_count for mat in model.materials[len(base.materials):])
    ids = np.array(model.indices[-count:]).reshape(-1, 3) - len(base.vertices)
    positions = np.array([(v.position.x, v.position.y, v.position.z) for v in new_vertices])
    normals = np.array([(v.normal.x, v.normal.y, v.normal.z) for v in new_vertices])
    tris = positions[ids]
    area = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    if not np.all(np.sum(area * normals[ids].mean(axis=1), axis=1) > 1e-8):
        raise ValueError("Reversed or degenerate garment face")


def textures(model, cut, dest):
    """Re-use the bundled atlas without re-encoding its WebP files."""
    files = ["tex/cloth.webp", "../_shared/hair.webp", "../_shared/face.webp",
             "../_shared/BiaoQing01.webp", "../_shared/BiaoQing04.webp",
             "../_shared/BiaoQing02.webp", "../_shared/BiaoQing03.webp", "tex/extra.webp"]
    if all((dest / file).is_file() for file in files):
        model.textures = files
        return len(files) - 1
    # A checkout without generated assets can still bootstrap the PNGs.
    prepare_shared()
    extra_png = SHARED / "extra.png"
    write_extra_png(extra_png)
    cloth_png = dest / "tex" / "_cloth_src.png"
    recolor_cloth(src_tex("cloth.png"), cloth_png, PAL[cut])
    extra = retarget_textures(model, extra_png, dest, cloth_png)
    cloth_png.unlink(missing_ok=True)
    return extra


def main():
    base = read_from_file(str(SRC_PMX))
    check_rig(base)
    for cut, title in OUTFITS.items():
        # Only the material table, vertex list, index list and names change.
        # Existing vertex records, rig and morphs are intentionally left intact.
        m = copy.copy(base)
        m.materials = copy.deepcopy(base.materials)
        m.vertices = base.vertices.copy()
        m.indices = base.indices.copy()
        m.name, m.english_name = f"Taffy_{cut}", title
        m.comment = (m.comment or "") + f"\noutfit {title}"
        dest = OUT_ROOT / cut
        dest.mkdir(parents=True, exist_ok=True)
        extra = textures(m, cut, dest)
        dress(m, extra, cut)
        check_geometry(base, m)
        path = dest / "taffy.pmx"
        tmp = path.with_suffix(".pmx.tmp")
        write_to_file(m, str(tmp))
        tmp.replace(path)
        print(f"{cut}: {len(m.vertices)} vertices, {len(m.indices)//3} faces")


if __name__ == "__main__":
    main()
