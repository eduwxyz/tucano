"""Gray fur on each character's body, on nothing. See README.md.

    blender -b --factory-startup -P scripts/felt/fur.py -- <folder> <ids|all> [pixels] [samples]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from studio import body, cloth, fur, scene

folder, ids, *rest = sys.argv[sys.argv.index('--') + 1:]
pixels, samples = (int(n) for n in (*rest, *('512', '128')[len(rest):]))
folder = os.path.abspath(folder)
with open(os.path.join(folder, 'meshes.json')) as f:
    meshes = json.load(f)

sc = scene(samples, [((-1.6, -3.2, 3.6), 190, 1.6), ((2.6, -3, .6), 40, 3), ((.2, 1.6, 3.4), 260, 1.2), ((-3.4, 1.2, 1), 110, 1)], .35)
sc.render.resolution_x = sc.render.resolution_y = pixels
gray = cloth((.10, .10, .10), (.75, .75, .75), .3)

for name in meshes if ids == 'all' else ids.split(','):
    v, f = meshes[name]['vertices'], meshes[name]['faces']
    # From the character's 100-wide box, y down, to a body 2 wide around the middle, z up.
    points = [((v[i] - 50) / 50, -v[i + 2] / 50, (50 - v[i + 1]) / 50) for i in range(0, len(v), 3)]
    o = body(name, points, [f[i:i + 3] for i in range(0, len(f), 3)], gray)
    fur(o, 26000, .017, .008, (.006, 0, -.014), .0030, .010, .012, .12)
    sc.render.filepath = os.path.join(folder, 'out', name + '.png')
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(o)
    print('done:', name)
