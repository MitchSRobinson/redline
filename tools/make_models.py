"""Builds the low-poly kit in Blender and writes public/models/kit.glb.

Run:  blender -b --python tools/make_models.py

Each model is one flat-shaded mesh whose faces are painted "white", "red", "black" or "grey". Here z is up and +y is
forward; in the game that becomes y up and -z forward. Props stand on z = 0. Towers hang down from their roof at z = 0.
Body parts hang from their joint along -z.
"""

import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "public/models/kit.glb")
PAINTS = {"white": (0.9, 0.9, 0.9), "red": (1, 0.05, 0.03), "black": (0.02, 0.02, 0.02), "grey": (0.5, 0.5, 0.5)}
QUARTER = math.pi / 2

bpy.ops.wm.read_factory_settings(use_empty=True)
materials = {}


def material(paint):
    if paint not in materials:
        materials[paint] = bpy.data.materials.new(paint)
        materials[paint].diffuse_color = (*PAINTS[paint], 1)
    return materials[paint]


def turned(at, rot):
    x, y, z = rot
    return Matrix.Translation(at) @ Matrix.Rotation(z, 4, "Z") @ Matrix.Rotation(y, 4, "Y") @ Matrix.Rotation(x, 4, "X")


class Part:
    """Collects simple shapes into one model."""

    def __init__(self, name):
        self.name = name
        self.mesh = bmesh.new()
        self.paints = []

    def _add(self, shape, paint, bevel=0, place=Matrix.Identity(4)):
        if bevel:
            bmesh.ops.bevel(shape, geom=shape.edges[:], offset=bevel, segments=1, affect="EDGES", clamp_overlap=True)
        shape.transform(place)
        if paint not in self.paints:
            self.paints.append(paint)
        for f in shape.faces:
            f.material_index = self.paints.index(paint)
            f.smooth = False
        piece = bpy.data.meshes.new("piece")
        shape.to_mesh(piece)
        shape.free()
        self.mesh.from_mesh(piece)
        bpy.data.meshes.remove(piece)
        return self

    def box(self, at, size, paint="white", bevel=0, rot=(0, 0, 0)):
        b = bmesh.new()
        bmesh.ops.create_cube(b, size=1.0, matrix=Matrix.Diagonal((*size, 1)))
        return self._add(b, paint, bevel, turned(at, rot))

    def cyl(self, at, r, h, paint="white", n=10, top=None, rot=(0, 0, 0)):
        """A cylinder, or a cone if its top has another radius."""
        b = bmesh.new()
        bmesh.ops.create_cone(b, cap_ends=True, segments=n, radius1=r, radius2=r if top is None else top, depth=h)
        return self._add(b, paint, 0, turned(at, rot))

    def beam(self, a, b, w, paint="white", ends=True):
        """A square bar from a to b. Leave out its ends where they are buried in something else."""
        a, b = Vector(a), Vector(b)
        along = b - a
        k = bmesh.new()
        bmesh.ops.create_cube(k, size=1.0, matrix=Matrix.Diagonal((w, w, along.length, 1)))
        if not ends:
            caps = [f for f in k.faces if abs(f.normal.z) > 0.9]
            bmesh.ops.delete(k, geom=caps, context="FACES_ONLY")
        turn = along.to_track_quat("Z", "Y").to_matrix().to_4x4()
        return self._add(k, paint, 0, Matrix.Translation((a + b) / 2) @ turn)

    def lathe(self, outline, paint="white", n=12, at=(0, 0, 0), rot=(0, 0, 0)):
        """An outline of (radius, height), from bottom to top, turned about the upright."""
        b = bmesh.new()
        rows = []
        for r, z in outline:
            spin = [i * 2 * math.pi / n for i in range(n if r > 0 else 1)]
            rows.append([b.verts.new((math.cos(a) * r, math.sin(a) * r, z)) for a in spin])
        for low, high in zip(rows, rows[1:]):
            for i in range(n):
                j = (i + 1) % n
                face = [low[i % len(low)], low[j % len(low)], high[j % len(high)], high[i % len(high)]]
                b.faces.new(list(dict.fromkeys(face)))
        return self._add(b, paint, 0, turned(at, rot))

    def hull(self, points, paint="red"):
        """The tightest solid around some points."""
        b = bmesh.new()
        for p in points:
            b.verts.new(p)
        r = bmesh.ops.convex_hull(b, input=b.verts[:])
        inside = [g for g in r["geom_interior"] if isinstance(g, bmesh.types.BMVert)]
        if inside:
            bmesh.ops.delete(b, geom=inside, context="VERTS")
        bmesh.ops.dissolve_limit(b, angle_limit=0.01, verts=b.verts[:], edges=b.edges[:])
        bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
        return self._add(b, paint)

    def sweep(self, x, w, side, paint="white"):
        """A side view, as convex points of (y, z), swept across a width."""
        return self.hull([(x + s * w / 2, y, z) for s in (-1, 1) for y, z in side], paint)

    def done(self):
        mesh = bpy.data.meshes.new(self.name)
        self.mesh.to_mesh(mesh)
        self.mesh.free()
        for paint in self.paints:
            mesh.materials.append(material(paint))
        bpy.context.scene.collection.objects.link(bpy.data.objects.new(self.name, mesh))


# --- roofs ------------------------------------------------------------------------------------------------------------
def fan(p, x, y, z, r):
    """A cooling fan looking up: a raised ring around a dark well with four blades."""
    p.lathe([(r + 0.05, 0), (r + 0.05, 0.12), (r, 0.12), (r, 0.0)], "grey", 10, (x, y, z))
    p.cyl((x, y, z + 0.012), r, 0.02, "black", 10)
    p.cyl((x, y, z + 0.07), 0.07, 0.1, "grey", 6)
    for i in range(4):
        a = i * QUARTER + 0.4
        middle = (x + math.cos(a) * r * 0.55, y + math.sin(a) * r * 0.55, z + 0.06)
        p.box(middle, (r * 0.8, 0.13, 0.015), "grey", 0, (0.35, 0, a))


p = Part("ac")
p.box((0, 0, 0.64), (1.7, 1.1, 0.96), bevel=0.035)
for y in (-0.4, 0.4):
    p.box((0, y, 0.08), (1.8, 0.12, 0.16), "grey")
for x in (-0.41, 0.41):
    fan(p, x, 0, 1.12, 0.33)
p.box((-0.2, -0.553, 0.66), (1.06, 0.02, 0.66), "black")
for i in range(6):
    p.box((-0.2, -0.575, 0.37 + i * 0.115), (1.06, 0.05, 0.05), "grey", 0, (0.5, 0, 0))
p.box((0.6, -0.56, 0.72), (0.3, 0.03, 0.5), "white", 0.01)
p.beam((0.86, 0.2, 0.55), (1.0, 0.2, 0.55), 0.09, "grey")
p.beam((1.0, 0.2, 0.59), (1.0, 0.2, 0), 0.09, "grey")
p.done()

p = Part("vent")
p.lathe([(0.34, 0), (0.34, 0.06), (0.24, 0.12), (0.2, 0.2), (0.2, 0.62), (0.27, 0.68)], n=10)
p.lathe([(0.24, 0.66), (0.24, 1.1)], "black", 10)
for i in range(10):
    a = i * math.pi / 5
    for r, z, lean in ((0.31, 0.785, 0.4), (0.31, 0.985, -0.4)):
        p.box((math.cos(a) * r, math.sin(a) * r, z), (0.03, 0.12, 0.23), "white", 0, (0, lean, a))
p.lathe([(0.27, 1.08), (0.3, 1.12), (0.16, 1.21), (0, 1.25)], n=10)
p.done()

p = Part("duct")
p.box((0, 0.2, 0.62), (0.8, 3.6, 0.62), bevel=0.03)
for y in (-1.5, -0.5, 0.5, 1.5):
    p.box((0, y, 0.62), (0.88, 0.07, 0.7), "grey")
for y in (-1.0, 1.0):
    for x in (-0.36, 0.36):
        p.box((x, y, 0.16), (0.06, 0.06, 0.34), "grey")
    p.box((0, y, 0.02), (0.9, 0.2, 0.04), "grey")
p.sweep(0, 0.8, ((-1.6, 0.31), (-1.6, 0.93), (-1.8, 0.31), (-2.0, 0.55), (-2.0, 0.93)))
p.box((0, -1.8, 0.16), (0.8, 0.4, 0.32))
p.box((0, 2.01, 0.62), (0.7, 0.02, 0.52), "black")
for i in range(4):
    p.box((0, 2.03, 0.44 + i * 0.12), (0.72, 0.05, 0.04), "grey", 0, (-0.5, 0, 0))
p.done()

p = Part("antenna")
p.box((0, 0, 0.05), (0.5, 0.5, 0.1), "grey")
p.cyl((0, 0, 1.6), 0.075, 3.2, "grey", 6)
p.cyl((0, 0, 4.6), 0.045, 3.4, "grey", 6)
for z, w in ((4.5, 1.3), (4.9, 1.05), (5.3, 0.8), (5.7, 0.55), (6.05, 0.35)):
    p.beam((-w / 2, 0, z), (w / 2, 0, z), 0.035, "grey")
p.box((0, 0, 3.24), (0.2, 0.2, 0.14), "grey")
for i in range(3):
    a = i * 2 * math.pi / 3
    p.beam((0, 0, 3.2), (math.cos(a) * 1.1, math.sin(a) * 1.1, 0), 0.02, "grey", ends=False)
    p.box((math.cos(a) * 1.1, math.sin(a) * 1.1, 0.04), (0.16, 0.16, 0.08), "grey")
p.lathe([(0.0, 0), (0.2, 0.05), (0.26, 0.16), (0.23, 0.16), (0, 0.06)], n=10, at=(0, 0.06, 3.7), rot=(-QUARTER, 0, 0))
p.lathe([(0.07, 6.3), (0.07, 6.44), (0, 6.51)], "red", 6)
p.done()

p = Part("dish")
p.lathe([(0.3, 0), (0.3, 0.06), (0.08, 0.1), (0.07, 0.95)], "grey", 8)
p.box((0, 0.06, 0.98), (0.3, 0.16, 0.22), "grey", 0.02)
bowl = [(0, 0), (0.28, 0.05), (0.5, 0.15), (0.64, 0.29), (0.61, 0.3), (0.47, 0.19), (0.27, 0.1), (0, 0.06)]
p.lathe(bowl, n=14, at=(0, -0.03, 1.12), rot=(1.05, 0, 0))
tip = Vector((0, -0.55, 1.43))
for a in (0.5, 2.6, 4.71):
    foot = turned((0, -0.03, 1.12), (1.05, 0, 0)) @ Vector((math.cos(a) * 0.58, math.sin(a) * 0.58, 0.26))
    p.beam(foot, tip, 0.022, "grey", ends=False)
p.box(tip, (0.09, 0.12, 0.09), "red", 0, (0.5, 0, 0))
p.done()

p = Part("tank")
legs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
for (x, y), (x2, y2) in zip(legs, legs[1:] + legs[:1]):
    p.box((x * 1.06, y * 1.06, 0.04), (0.34, 0.34, 0.08), "grey")
    p.beam((x * 1.05, y * 1.05, 0), (x * 0.92, y * 0.92, 2.2), 0.13, "grey", ends=False)
    p.beam((x * 1.03, y * 1.03, 0.35), (x2 * 0.94, y2 * 0.94, 1.85), 0.045, "grey", ends=False)
    p.beam((x * 0.94, y * 0.94, 1.85), (x2 * 1.03, y2 * 1.03, 0.35), 0.045, "grey", ends=False)
    p.beam((x * 0.93, y * 0.93, 2.1), (x2 * 0.93, y2 * 0.93, 2.1), 0.14, "grey", ends=False)
p.lathe([(0, 2.18), (1.52, 2.18), (1.5, 2.3), (1.5, 4.9)], n=14)
for z in (2.55, 3.25, 3.95, 4.65):
    p.lathe([(1.545, z - 0.045), (1.545, z + 0.045), (1.5, z + 0.045)], "grey", 14)
p.lathe([(1.5, 4.88), (1.66, 4.86), (1.66, 4.94), (0.3, 5.56), (0.3, 5.66), (0, 5.72)], n=14)
p.cyl((0, 0, 1.1), 0.14, 2.2, "grey", 8)
for x in (-0.2, 0.2):
    p.beam((x, -1.62, 0.3), (x, -1.62, 5.1), 0.045, "grey")
for i in range(10):
    p.beam((-0.2, -1.62, 0.6 + i * 0.47), (0.2, -1.62, 0.6 + i * 0.47), 0.035, "grey", ends=False)
p.done()

p = Part("skylight")
p.box((0, 0, 0.14), (2.6, 1.8, 0.28), bevel=0.03)
wedge = [(-0.78, 0.28), (0.78, 0.28), (0.5, 0.93)]
p.sweep(0, 2.36, wedge, "grey")
for x in (-1.18, -0.59, 0, 0.59, 1.18):
    for (y0, z0), (y1, z1) in zip(wedge, wedge[1:] + wedge[:1]):
        if z0 != z1:
            p.beam((x, y0, z0 + 0.02), (x, y1, z1 + 0.02), 0.06, ends=False)
p.beam((-1.22, 0.5, 0.95), (1.22, 0.5, 0.95), 0.08)
p.done()

p = Part("rail")
for x in (-1, 0, 1):
    p.box((x, 0, 0.5), (0.05, 0.05, 1.0), "grey")
    p.box((x, 0, 0.015), (0.16, 0.16, 0.03), "grey")
p.box((0, 0, 1.0), (2.05, 0.07, 0.06), "white", 0.012)
for z in (0.38, 0.69):
    p.box((0, 0, z), (2.0, 0.03, 0.03), "grey")
p.box((0, 0, 0.1), (2.0, 0.025, 0.13))
p.done()

p = Part("shed")
p.box((0, 0, 1.3), (2.6, 2.2, 2.6), bevel=0.04)
p.box((0, 0, 2.68), (2.9, 2.5, 0.16), bevel=0.03)
p.box((0, -1.09, 1.08), (1.2, 0.1, 2.16), "grey", 0.015)
p.box((0, -1.13, 1.04), (0.94, 0.06, 2.0), "red", 0.012)
p.box((0, -1.165, 1.55), (0.5, 0.02, 0.5), "black")
p.box((0.36, -1.18, 1.05), (0.04, 0.08, 0.2), "black")
p.box((0, -1.36, 2.3), (1.4, 0.5, 0.06), "white", 0.012)
for x in (-0.6, 0.6):
    p.beam((x, -1.1, 2.0), (x, -1.55, 2.28), 0.04, "grey", ends=False)
p.box((1.31, 0.2, 1.8), (0.02, 0.9, 0.5), "black")
for i in range(4):
    p.box((1.33, 0.2, 1.62 + i * 0.12), (0.05, 0.94, 0.04), "grey", 0, (0, 0.5, 0))
p.beam((-1.34, 0.6, 0), (-1.34, 0.6, 2.6), 0.09, "grey", ends=False)
p.lathe([(0.12, 2.74), (0.12, 3.05), (0.2, 3.08), (0.2, 3.16), (0, 3.22)], "grey", 8, (-0.8, 0.6, 0))
p.done()

p = Part("pipes")
for x, r in ((-0.34, 0.12), (0, 0.09), (0.3, 0.12)):
    p.cyl((x, 0, 0.34), r, 5.6, n=7, rot=(QUARTER, 0, 0))
    for y in (-1.55, 1.55):
        p.cyl((x, y, 0.34), r + 0.04, 0.09, "grey", 7, rot=(QUARTER, 0, 0))
    for s in (-1, 1):
        p.sweep(x, r * 1.8, ((s * 2.8, 0.34 + r), (s * 2.8, 0.34 - r), (s * 3.0, 0.34 - r), (s * 3.0, 0.38)))
        p.cyl((x, s * (3.0 - r), 0.13), r, 0.26, n=6)
for y in (-2.3, 0, 2.3):
    p.box((0, y, 0.09), (1.0, 0.12, 0.18), "grey")
    p.box((0, y, 0.21), (0.9, 0.05, 0.06), "grey")
p.cyl((0, 0.75, 0.52), 0.025, 0.24, "grey", 6)
p.lathe([(0.12, 0.6), (0.16, 0.6), (0.16, 0.64), (0.12, 0.64), (0.12, 0.6)], "grey", 10, (0, 0.75, 0))
p.beam((-0.13, 0.75, 0.62), (0.13, 0.75, 0.62), 0.03, "grey", ends=False)
p.beam((0, 0.62, 0.62), (0, 0.88, 0.62), 0.03, "grey", ends=False)
p.done()

# Holds one end of a wire, which passes through the wheel at a height of 3.15.
p = Part("pylon")
for x in (-0.55, 0.55):
    p.box((x, 0, 1.55), (0.15, 0.2, 3.1), "white", 0.02)
    p.box((x, 0, 0.03), (0.34, 0.4, 0.06), "grey", 0.012)
    p.sweep(x, 0.06, ((-0.55, 0.06), (0.55, 0.06), (0, 0.9)), "grey")
p.box((0, 0, 3.15), (1.6, 0.24, 0.24), "red", 0.03)
p.beam((-0.52, 0, 0.35), (0.52, 0, 2.85), 0.06, "grey", ends=False)
p.beam((0.52, 0, 0.35), (-0.52, 0, 2.85), 0.06, "grey", ends=False)
p.cyl((0, 0, 1.6), 0.12, 0.09, "grey", 8, rot=(QUARTER, 0, 0))
p.lathe([(0, -0.09), (0.21, -0.09), (0.15, 0), (0.21, 0.09), (0, 0.09)], "white", 10, (0, 0, 3.15), (0, QUARTER, 0))
p.done()

# The red deck is thrown up when it launches you; the rest stays where it is. It is lower in front.
p = Part("spring")
p.box((0, 0, 0.035), (2.2, 1.9, 0.07), "white", 0.02)
for x in (-1.0, 1.0):
    p.sweep(x, 0.1, ((-0.86, 0.07), (0.86, 0.07), (0.86, 0.13), (-0.86, 0.29)), "grey")
for y in (-0.55, 0.45):
    p.box((0, y, 0.11), (1.7, 0.16, 0.08), "black")
p.sweep(0, 1.84, ((-0.82, 0.21), (0.82, 0.08), (-0.82, 0.31), (-0.79, 0.335), (0.79, 0.165), (0.82, 0.14)), "red")
p.done()

p = Part("crane")
corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
for (x, y), (x2, y2) in zip(corners, corners[1:] + corners[:1]):
    p.beam((x, y, 0), (x, y, 48), 0.22, ends=False)
    for z in range(0, 48, 3):
        p.beam((x, y, z), (x2, y2, z + 3), 0.12, ends=False)
p.box((0, 0, 46.6), (2.9, 2.9, 0.5), "grey", 0.08)
p.box((0, 0, 47.6), (2.5, 2.5, 1.4), "red", 0.1)
p.box((1.75, 0.9, 46.9), (1.1, 1.7, 1.9), "white", 0.1)
p.box((1.75, 1.77, 47.1), (0.9, 0.04, 1.1), "black")
for end, top, n in ((36.4, 49.6, 11), (-13, 49.2, 4)):
    for x, z in ((-0.8, 48), (0.8, 48), (0, top)):
        p.beam((x, 0, z), (x, end, z), 0.16)
    for i in range(n):
        a, b = end * i / n, end * (i + 1) / n
        p.beam((-0.8, a, 48), (0, b, top), 0.1, ends=False)
        p.beam((0.8, a, 48), (0, b, top), 0.1, ends=False)
        p.beam((-0.8, b, 48), (0.8, a, 48), 0.1, ends=False)
for y in (-10.4, -11.5, -12.6):
    p.box((0, y, 46.8), (2.2, 0.95, 2.6), "grey", 0.08)
p.beam((0, 0, 48), (0, 0, 55), 0.4)
p.beam((0, 0, 55), (0, 28, 49.6), 0.1, "grey", ends=False)
p.beam((0, 0, 55), (0, -11, 49), 0.1, "grey", ends=False)
p.box((0, 26, 47.85), (1.3, 1.0, 0.3), "grey")
p.beam((0, 26, 48), (0, 26, 26), 0.08, "grey", ends=False)
p.box((0, 26, 25), (1.6, 1.6, 1.6), "red", 0.05)
p.done()


# --- skyline ----------------------------------------------------------------------------------------------------------
DEEP = 120


def tower(name, blocks):
    """A building made of blocks: centre x and y, width, depth, top, height."""
    p = Part(name)
    for x, y, w, d, top, h in blocks:
        p.box((x, y, top - h / 2), (w, d, h), "white", 0.12)
    return p


def lip(p, x, y, w, d, z):
    """A low wall around a roof."""
    for s in (-1, 1):
        p.box((x + s * (w / 2 - 0.25), y, z + 0.35), (0.5, d, 0.7))
        p.box((x, y + s * (d / 2 - 0.25), z + 0.35), (w - 1, 0.5, 0.7))


p = tower("tower_a", [(0, 0, 16, 16, 0, DEEP), (0, 0, 11, 11, 5, 8), (2, 1, 5, 5, 9, 6)])
lip(p, 0, 0, 16, 16, 0)
p.box((-3.4, -3, 5.8), (2.6, 2.2, 1.6), "grey")
p.beam((2, 1, 9), (2, 1, 21), 0.25, "grey")
p.beam((1, 1, 15), (3, 1, 15), 0.12, "grey")
p.beam((1.3, 1, 17), (2.7, 1, 17), 0.12, "grey")
p.box((2, 1, 21), (0.6, 0.6, 0.6), "red")
p.done()

p = tower("tower_b", [(0, 0, 13, 22, 0, DEEP), (0, -7, 13, 8, 7, 9), (3, 5, 4, 6, 2.6, 4)])
for i in range(7):
    for x in (-6.7, 6.7):
        p.box((x, -9 + i * 3, -30), (0.5, 0.7, 58))
p.box((-3, 6, 0.9), (3, 4, 1.8), "grey")
p.box((-3, 0.5, 0.6), (2, 2, 1.2), "grey")
p.done()

p = tower("tower_c", [(-4, 0, 8, 14, 0, DEEP), (4.5, 1, 9, 10, -9, DEEP - 9), (-4, 0, 5, 9, 3, 4)])
lip(p, 4.5, 1, 9, 10, -9)
p.box((5, 2, -8), (3, 3, 2), "grey")
p.cyl((-4, 2, 4.2), 1.2, 2.4, "grey", 10)
p.done()

p = Part("tower_d")
p.cyl((0, 0, -DEEP / 2), 9, DEEP, n=16)
p.cyl((0, 0, 1.2), 9.6, 1.6, n=16)
p.cyl((0, 0, 4), 6, 4, n=16)
p.cyl((0, 0, 6.3), 6.4, 0.6, n=16)
p.beam((0, 0, 6), (0, 0, 17), 0.3, "grey")
p.beam((-1.2, 0, 13), (1.2, 0, 13), 0.14, "grey")
p.done()

ledges = [(0, 0, 20.8, 12.8, -5 - i * 6, 1.2) for i in range(3)]
p = tower("tower_e", [(0, 0, 20, 12, 0, DEEP), *ledges, (-6, 0, 5, 8, 4, 5)])
p.box((3, -2, 1), (4, 3, 2), "grey")
p.box((3, 3, 0.7), (6, 2, 1.4), "grey")
p.done()

# --- crystals ---------------------------------------------------------------------------------------------------------
random.seed(4)


def rough(x):
    """A number between -x and x."""
    return random.uniform(-x, x)


# A cut stone: long crown, narrow waist, short point. Uneven enough to look found, not made.
points = [(0.02, 0.01, 0.77), (-0.01, 0, -0.62)]
for r, z, shift in ((0.22, 0.4, 0.5), (0.385, 0.08, 0), (0.29, -0.21, 0.5)):
    for i in range(6):
        a = (i + shift) * math.pi / 3 + rough(0.12)
        k = r * (1 + rough(0.09))
        points.append((math.cos(a) * k, math.sin(a) * k, z + rough(0.035)))
Part("core").hull(points).done()


# The exit: a blade in five pieces, each (height, half width, half depth) at its lower cut, and how the cut slants.
CUTS = (
    (0, 0.62, 0.26, 0),
    (0.8, 0.84, 0.31, 0.3),
    (1.52, 0.93, 0.31, -0.24),
    (2.2, 0.82, 0.27, 0.34),
    (2.86, 0.6, 0.21, -0.3),
)


def slab(k):
    """One piece of the exit, with a ridge down each side."""
    points = []
    for (z, w, d, slant), gap in zip(CUTS[k : k + 2], (0.012, -0.012)):
        outline = ((w, 0), (0.3 * w, d), (-0.55 * w, 0.8 * d), (-w, 0), (-0.25 * w, -d), (0.6 * w, -0.8 * d))
        points += [(x, y, z + slant * x + (gap if z else 0)) for x, y in outline]
    return points if k < 4 else [*points, (0.2, 0, 4.15)]


whole = Part("monolith")
for k in range(5):
    Part(f"slab_{k}").hull(slab(k)).done()
    whole.hull(slab(k))
whole.done()

for i in range(6):
    points = [(rough(0.5), rough(0.275), rough(0.4)) for _ in range(6)]
    Part(f"shard_{i}").hull(points).done()


# --- body -------------------------------------------------------------------------------------------------------------
def limb(name, length, w0, w1, d0, d1, rings=((0, 0.92), (0.28, 1.06), (0.62, 0.96), (1.0, 0.84))):
    """A tapering six-sided limb, w wide and d deep at each end. Rings are (how far along, how thick)."""
    b = bmesh.new()
    n = 6
    rows = []
    for t, s in rings:
        w = (w0 + (w1 - w0) * t) * s
        d = (d0 + (d1 - d0) * t) * s
        row = []
        for i in range(n):
            a = i * 2 * math.pi / n + 0.52
            x, y = math.cos(a) * w * (1 + rough(0.05)), math.sin(a) * d * (1 + rough(0.05))
            row.append(b.verts.new((x, y, -length * t)))
        rows.append(row)
    for near, far in zip(rows, rows[1:]):
        for i in range(n):
            j = (i + 1) % n
            b.faces.new((near[i], near[j], far[j], far[i]))
    b.faces.new(rows[0])
    b.faces.new(rows[-1][::-1])
    bmesh.ops.triangulate(b, faces=b.faces[:])
    bmesh.ops.recalc_face_normals(b, faces=b.faces[:])
    return Part(name)._add(b, "grey")


def both(*points):
    """Points on the right, and the same on the left."""
    return [(s * x, y, z) for x, y, z in points for s in (-1, 1)]


limb("upper_arm", 0.30, 0.062, 0.050, 0.062, 0.050).done()
limb("forearm", 0.27, 0.054, 0.036, 0.050, 0.034).box((0, 0, -0.235), (0.088, 0.08, 0.035), "red", 0.008).done()
limb("thigh", 0.46, 0.098, 0.070, 0.10, 0.074).done()
limb("shin", 0.46, 0.070, 0.044, 0.076, 0.046, ((0, 0.95), (0.25, 1.12), (0.6, 0.92), (1.0, 0.85))).done()

p = Part("foot")
sole = ((0.055, -0.19, -0.075), (0.042, -0.215, -0.055))
p.hull(both((0.045, 0.09, 0.02), (0.05, 0.10, -0.075), (0.052, -0.10, -0.02), *sole, (0.045, 0.02, 0.045)), "red")
p.box((0, -0.05, -0.088), (0.115, 0.30, 0.024), "white", 0.006)
p.done()

knuckles = [(-0.046, -0.017, -0.035), (0.046, -0.017, -0.03), (-0.046, 0.018, -0.035), (0.046, 0.018, -0.03)]
tips = [(-0.045, -0.014, -0.092), (0.045, -0.014, -0.098), (-0.045, 0.013, -0.092), (0.045, 0.013, -0.098)]
Part("palm").hull([*both((0.030, -0.016, 0), (0.030, 0.016, 0)), *knuckles, *tips]).done()

joint = both((0.0105, -0.010, 0.004), (0.0105, 0.010, 0.004), (0.0095, -0.009, -0.040), (0.0095, 0.009, -0.040))
Part("finger").hull([*joint, (0, 0, -0.045)]).done()

waist = ((0.13, -0.07, -0.02), (0.13, 0.08, -0.02))
chest = ((0.20, -0.09, 0.34), (0.20, 0.10, 0.34), (0.17, -0.12, 0.24))
Part("torso").hull(both(*waist, *chest, (0.09, -0.06, 0.47), (0.10, 0.07, 0.47)), "grey").done()
hips = ((0.14, -0.08, 0.02), (0.14, 0.09, 0.02), (0.12, -0.08, -0.14), (0.12, 0.08, -0.14))
Part("pelvis").hull(both(*hips), "grey").done()

p = Part("head")
skull = [(0, -0.12, 0.05), (-0.03, -0.10, 0), (0.03, -0.10, 0)]
for i in range(26):
    z = (i + 0.5) / 13 - 1
    r = math.sqrt(1 - z * z)
    skull.append((math.cos(i * 2.399) * r * 0.092, math.sin(i * 2.399) * r * 0.112, z * 0.135 + 0.12))
p.hull(skull, "grey")
p.cyl((0, 0, -0.02), 0.05, 0.08, "grey", 6)
p.hull([*both((0.05, 0.09, 0.16), (0.03, 0.22, -0.02)), (0, 0.20, 0.13), (0, 0.12, 0.05)], "red")
p.done()

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_apply=True, export_yup=True, export_texcoords=False)
faces = sum(len(o.data.polygons) for o in bpy.data.objects)
print(f"{len(bpy.data.objects)} models, {faces} faces, {os.path.getsize(OUT) // 1024} KB: {OUT}")
