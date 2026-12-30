"""One picture of all models, to judge them outside the game."""
import math

import bpy
import numpy as np


def render_sheet(file, meshes, leaves):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    material = bpy.data.materials.new('plant')
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes['Principled BSDF']
    picture, kind, mix, both = nodes.new('ShaderNodeTexImage'), nodes.new('ShaderNodeVertexColor'), nodes.new('ShaderNodeMix'), nodes.new('ShaderNodeMath')
    picture.image = bpy.data.images.load(leaves)
    picture.image.alpha_mode = 'CHANNEL_PACKED'
    kind.layer_name = 'Col'
    mix.data_type = 'RGBA'
    mix.inputs[6].default_value = (0.25, 0.21, 0.15, 1)
    both.operation = 'MAXIMUM'
    invert = nodes.new('ShaderNodeMath')
    invert.operation = 'SUBTRACT'
    invert.inputs[0].default_value = 1
    links.new(kind.outputs[1], mix.inputs[0])
    links.new(picture.outputs[0], mix.inputs[7])
    links.new(mix.outputs[2], shader.inputs['Base Color'])
    links.new(kind.outputs[1], invert.inputs[1])
    links.new(invert.outputs[0], both.inputs[0])
    links.new(picture.outputs[1], both.inputs[1])
    links.new(both.outputs[0], shader.inputs['Alpha'])
    shader.inputs['Roughness'].default_value = 0.7

    names = [n for n in meshes if n.endswith('_near')]
    step = 9.5
    columns = 9
    for i, near in enumerate(names):
        for k, name in enumerate((near, near.replace('_near', '_middle'))):
            position, normal, uv, color, index = meshes[name]
            mesh = bpy.data.meshes.new(name)
            # Blender's z is up.
            points = np.stack([position[:, 0], -position[:, 2], position[:, 1]], 1)
            mesh.from_pydata(points.tolist(), [], index.reshape(-1, 3).tolist())
            layer = mesh.uv_layers.new()
            layer.data.foreach_set('uv', np.stack([uv[index, 0], 1 - uv[index, 1]], 1).astype(np.float32).ravel())
            mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', color.astype(np.float32).ravel())
            mesh.normals_split_custom_set_from_vertices(np.stack([normal[:, 0], -normal[:, 2], normal[:, 1]], 1).tolist())
            mesh.materials.append(material)
            o = bpy.data.objects.new(name, mesh)
            o.location = ((i % columns) * step, 0, -(i // columns * 2 + k) * 15.0)
            scene.collection.objects.link(o)
    rows = math.ceil(len(names) / columns) * 2
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = columns * step
    camera.location = ((columns - 1) * step / 2, -80, -(rows - 1) * 7.5 + 6.3)
    camera.rotation_euler = (math.pi / 2, 0, 0)
    scene.collection.objects.link(camera)
    scene.camera = camera
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 4
    sun.rotation_euler = (0.9, 0.2, -0.7)
    scene.collection.objects.link(sun)
    world = bpy.data.worlds.new('world')
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.65, 0.8, 1)
    scene.world = world
    render = scene.render
    render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.transparent_max_bounces = 48
    render.resolution_x = 2000
    render.resolution_y = int(2000 * rows * 15 / (columns * step))
    render.filepath = file
    bpy.ops.render.render(write_still=True)
