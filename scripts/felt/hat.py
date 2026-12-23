"""The Christmas hat in the same fur: red cloth folding to one side, a white rim and a bobble. See README.md.

    blender -b --factory-startup -P scripts/felt/hat.py -- <folder> [pixels] [samples]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from studio import body, cloth, fur, scene

folder, *rest = sys.argv[sys.argv.index('--') + 1:]
# pictures.py cuts the hat out of a 640 picture.
pixels, samples = (int(n) for n in (*rest, *('640', '96')[len(rest):]))
sc = scene(samples, [((-1.6, -3.2, 3.6), 190, 1.6), ((2.6, -3, .6), 40, 3), ((.2, 1.6, 3.4), 200, 1.2), ((-3.4, 1.2, 1), 90, 1), ((0, -6, .4), 150, 4)], .45)
sc.render.resolution_x = sc.render.resolution_y = pixels
red = cloth((.16, .004, .005), (.72, .022, .022), .25)
white = cloth((.86, .83, .78), (1, 1, .98), .25)


def tube(name, path, radii, material, depth, sides=48):
    """Circles along a path that faces the camera, closed at both ends. `depth`: how deep they are for their width."""
    points, faces = [], []
    for i, (p, r) in enumerate(zip(path, radii)):
        along = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        across = Vector((along.z, 0, -along.x))
        for j in range(sides):
            a = 2 * math.pi * j / sides
            points.append(p + across * r * math.cos(a) + Vector((0, 1, 0)) * r * math.sin(a) * depth)
    for i in range(len(path) - 1):
        for j in range(sides):
            k = (j + 1) % sides
            faces.append((i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j))
    faces += [tuple(range(sides)), tuple(range((len(path) - 1) * sides, len(path) * sides))]
    return body(name, points, faces, material)


def at(x, z, y=0):
    return Vector((x, y, z))


# The cloth: up from the rim, over, and down on the right, with soft folds.
def fold(t):
    a, b, c, d = at(-.04, -.40), at(-.16, .52), at(.44, .78), at(.80, -.02)
    return a * (1 - t) ** 3 + b * 3 * t * (1 - t) ** 2 + c * 3 * t * t * (1 - t) + d * t ** 3


def width(t):
    return (.70 * (1 - t) ** 1.25 + .085) * (1 + .045 * math.sin(t * 19 + .6) * min(1, t * 4) * (1 - t))


steps = [i / 60 for i in range(61)]
o = tube('cloth', [fold(t) for t in steps], [width(t) for t in steps], red, .55)
smooth = o.modifiers.new('smooth', 'SMOOTH')
smooth.iterations = 6
bpy.context.view_layer.objects.active = o
bpy.ops.object.modifier_apply(modifier='smooth')
fur(o, 26000, .016, .0072, (.004, 0, -.010), .0030, .010, .012, .12)

# The rim: a roll that curves with the head, round at its ends.
steps = [i / 40 for i in range(41)]
o = tube('rim', [at(-.78 + 1.52 * t, -.50 + .09 * (1 - (2 * t - 1) ** 2), -.40) for t in steps], [.128 * max(.02, 1 - abs(2 * t - 1) ** 5) ** .5 for t in steps], white, 1.8)
fur(o, 16000, .024, .0108, (0, 0, -.006), .0034, .018, .0216, .30, 40)

bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=.155, location=(.83, -.34, -.10))
o = bpy.context.object
o.data.materials.append(white)
for f in o.data.polygons:
    f.use_smooth = True
fur(o, 8000, .028, .0126, (0, 0, -.004), .0034, .020, .024, .30, 40)

sc.render.filepath = os.path.join(os.path.abspath(folder), 'out', 'hat.png')
bpy.ops.render.render(write_still=True)
print('done: hat')
