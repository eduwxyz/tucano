"""What fur.py and hat.py share: the scene, its light, the camera and the fur."""
import math
import bpy
from mathutils import Vector


def scene(samples, lights, world):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    for kind in ('OPTIX', 'CUDA', 'METAL', 'HIP', 'ONEAPI'):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        if any(d.type == kind for d in prefs.devices):
            break
    for d in prefs.devices:
        d.use = d.type != 'CPU'
    sc.cycles.device = 'GPU'
    sc.cycles.samples = samples
    sc.cycles.use_denoising = False  # it smears the fibers
    sc.render.film_transparent = True
    sc.view_settings.view_transform = 'Standard'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    for at, energy, size in lights:
        light = bpy.data.lights.new('light', 'AREA')
        light.energy, light.size, light.shape = energy, size, 'DISK'
        o = bpy.data.objects.new('light', light)
        sc.collection.objects.link(o)
        o.location = at
        o.rotation_euler = (-Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    w = bpy.data.worlds.new('world')
    sc.world = w
    w.use_nodes = True
    next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND').inputs[1].default_value = world
    # From the front, with no perspective. A character is 2 wide, so 2.4 leaves room for its fur.
    cam = bpy.data.cameras.new('camera')
    cam.type, cam.ortho_scale = 'ORTHO', 2.4
    o = bpy.data.objects.new('camera', cam)
    sc.collection.objects.link(o)
    o.location, o.rotation_euler = (0, -8, 0), (math.pi / 2, 0, 0)
    sc.camera = o
    return sc


def cloth(root, tip, specular):
    """Fibers dark at the root and light at the tip."""
    m = bpy.data.materials.new('cloth')
    m.use_nodes = True
    t = m.node_tree
    shader = next(n for n in t.nodes if n.type == 'BSDF_PRINCIPLED')
    ramp = t.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (*root, 1)
    ramp.color_ramp.elements[1].color = (*tip, 1)
    t.links.new(t.nodes.new('ShaderNodeHairInfo').outputs['Intercept'], ramp.inputs[0])
    t.links.new(ramp.outputs[0], shader.inputs['Base Color'])
    shader.inputs['Roughness'].default_value = .6
    shader.inputs['Specular IOR Level'].default_value = specular
    return m


def body(name, vertices, faces, material):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    mesh.materials.append(material)
    for f in mesh.polygons:
        f.use_smooth = True
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return o


def fur(o, count, length, uneven, comb, radius, rough, ends, clump, children=34):
    """`comb` leans the fibers (right, back, up); `rough` and `clump` keep it from looking brushed."""
    o.modifiers.new('fur', 'PARTICLE_SYSTEM')
    s = o.particle_systems[-1].settings
    s.type, s.count, s.use_advanced_hair = 'HAIR', count, True
    s.hair_length, s.hair_step, s.render_step = .4, 5, 5
    s.normal_factor, s.object_align_factor, s.factor_random = length, comb, uneven
    s.emit_from, s.use_even_distribution = 'FACE', True
    s.child_type, s.rendered_child_count, s.child_percent = 'INTERPOLATED', children, 4
    s.clump_factor, s.clump_shape = clump, .2
    s.roughness_1, s.roughness_1_size = rough, .5
    s.roughness_2, s.roughness_2_size = rough * .6, .2
    s.roughness_endpoint = ends
    s.root_radius, s.tip_radius, s.radius_scale = 1, .15, radius
