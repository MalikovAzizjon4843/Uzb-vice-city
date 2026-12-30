---
name: "realistic-threejs-graphics"
description: "Use when making a real-time three.js game or scene look realistic: light, materials, trees, roads, water, cars, particles, post-processing, Blender-made models, or a graphics performance budget."
---

# Realistic real-time graphics in three.js

"Make it realistic" is not a task. Name the technique, add one at a time, measure it, and compare pictures.

## 1. Way of working

1. Read the project's own rules first (CLAUDE.md, spec, budgets). They win over this file.
2. Fix 3 camera places, one time of day and one weather. Take "before" pictures there.
3. Put the reference picture next to them and write down the 3 largest differences. Work on the largest one only.
4. Add one technique behind a quality level or a flag. Lower levels and phones must stay as they were.
5. Measure GPU ms, 1% low, draw calls, triangles and download size.
6. Take "after" pictures at the same places. Look at them yourself, zoomed in, before showing them. Say honestly what is still worse than the reference.
7. Prove a vertical slice (one street) before touching the whole world.

A reference video may be an offline render (Blender Cycles or Eevee). Copy its light, colour and composition. Do not promise its ray-traced reflections in real time.

## 2. Order of work

The order matters, because each step makes the next one visible.

| Step | Techniques |
| --- | --- |
| Light | HDRI sky as environment, one sun that matches it, tone mapping, colour grade |
| Silhouettes | Trees, people and cars that are not boxes. Low-poly shapes under good light look worse, not better |
| Surfaces | Procedural noise, normal, roughness, parallax occlusion, dirt, wetness |
| Grounding | Ambient occlusion, contact shadow, cascaded soft shadows |
| Reflection | Local cube map for the car, planar or screen-space for puddles |
| Air | Height fog, god rays, headlight beams, dust |
| Movement | Wheel particles, spray, smoke, per-object motion blur, camera shake, field of view |

## 3. Recipes

### Light
- Take the HDRI from Poly Haven (CC0). Use it for the background and, through `PMREMGenerator`, for `scene.environment`.
- Remove or clamp the sun disc in the environment, and give its energy to one `DirectionalLight` in the same direction. Otherwise the sun counts twice.
- The shade should be 4 to 8 times darker than the sun side at midday, 2 to 4 times at dusk. Shade is slightly blue, never saturated blue. If paint changes its hue in the sun, exposure or saturation is wrong.
- Tone map once, at the end of the chain. Compare ACES with AgX: ACES pushes red paint towards orange.
- Bloom only above display white, with low strength. If a white wall glows, the threshold is wrong.
- Grade last: small lift in the shadows, warm highlights, slight contrast, faint vignette.

### Trees and plants
- Trunk and branches as geometry, leaves as alpha cards grouped into twigs. 3 to 4 variants for each species, plus random turn, size and tint for each instance.
- Bend leaf normals outwards from the crown centre. This makes a crown read as one soft volume and removes the look of paper cards.
- `alphaTest` with `alphaToCoverage` and MSAA gives clean edges. Scale alpha in the mipmaps so that coverage stays the same, or far trees go bald.
- Translucency: light that comes from behind passes through. Add it to the direct light, multiplied by the shadow:

```glsl
// after <lights_fragment_end>; check the names in ShaderChunk of the installed version
vec3 L = directionalLights[0].direction;
float behind = saturate(dot(-normal, L));
float through = pow(saturate(dot(geometryViewDir, -L)), 4.0);
reflectedLight.directDiffuse += directionalLights[0].color * diffuseColor.rgb
  * uTranslucency * (0.35 * behind + through) * sunShadow;
```

- Keep the hue of leaves between olive and green. Yellow crowns mean too much translucency or a sun that is too warm.
- Wind in the vertex shader: slow sway of the whole tree, faster flutter at the leaf tips, phase from the instance position. Use the same movement in the depth material, or shadows come loose.
- Levels of detail: full model near, fewer cards in the middle, impostor (atlas of 8 or more directions with normals) far away. Dither the change over 5 to 10 m.
- Grass: instanced tufts within 25 to 40 m, shrinking to zero at the edge, with the ground texture in the same colour below.

### Roads and walls
- Two scales of noise: large (3 to 20 m) for stains and wear, small (1 to 5 cm) for grain. One scale alone looks like wallpaper. Break up tiling with a second sample at another scale and rotation.
- Roughness gives more realism than colour: dry asphalt 0.85 to 0.95, worn wheel tracks 0.7 to 0.8, wet 0.1 to 0.3, puddle 0.02 to 0.06.
- Cracks and potholes: parallax occlusion mapping, 8 to 24 steps by view angle, faded out after about 15 m, only near the camera. Cracks should be sparse. A road full of deep black cracks looks fake.
- Wetness: darken the colour to 50 to 70%, lower the roughness, flatten the normal in puddles. Water gathers in low places and wheel tracks.
- Never add a normal map without mipmaps and anisotropy. If it shimmers, raise the roughness with distance.
- Glass: interior mapping or a dark fake room, reflection of the environment, a slightly different tilt for each pane.

### Cars
- `MeshPhysicalMaterial`: clearcoat 1, clearcoatRoughness 0.03 to 0.08, base roughness 0.35 to 0.5. Metal flakes as a tiny normal noise in the base layer only, faded out with distance.
- A small cube map (128 to 256 px) around the player's car, one face for each frame, so that it mirrors the street.
- Dirt from below upwards and behind the wheels, dust on horizontal surfaces, dirty glass with clean wiper arcs.
- Panel gaps, rubber seals, thickness of glass and tyre sidewalls matter more than triangle count.

### Reflections of puddles
- Planar reflection at half resolution or less, only when a puddle or wet road is in view, with a reduced scene. Blur by roughness and stretch it vertically.
- Screen-space reflections are the alternative when many heights reflect. Fade them out at screen edges into the environment map.

### Air and particles
- God rays: radial blur of the bright sky from the sun position at quarter resolution, or a short ray march through the shadow map. Only when the sun is near the view.
- Headlight beams: a cone with soft depth fade and noise, stronger in fog, rain and dust, nearly invisible in dry clear air.
- Dust, spray and smoke: instanced soft billboards with depth fade, lit by the sun (brighter when lit from behind), with flow noise. Emit by wheel slip and surface, not by speed alone.

### Motion
- Per-object motion blur from a velocity buffer. The player's car moves with the camera, so it stays sharp. Limit it to about 2% of the screen width, 8 samples, off below 30 km/h, with a switch in the menu.
- Field of view grows by 5 to 10 degrees with speed. Shake is small and comes from the road surface.

## 4. Blender without an MCP server

`pip install bpy` gives Blender as a Python module, also on a machine without a screen. Pick a version that fits the installed Python. Use it to generate trees, cars and people from code, unwrap them, bake normal, occlusion and thickness maps, render impostor atlases, and export GLB.

- Keep the generating script in the repository, for example `tools/blender/`, with a fixed random seed. The GLB is a build result.
- Bake expensive things in Blender (Cycles) instead of computing them each frame.
- Compress: meshopt for geometry, KTX2 or WebP for textures. Load large files only on the level that needs them.
- Render a contact sheet of every model from 4 sides and look at it before it goes into the game.

A Blender MCP connector is only useful when a person has Blender open and wants to work in it together.

## 5. Performance

- Measure with `EXT_disjoint_timer_query_webgl2` and a fixed drive, on a real graphics card and in a visible window. Software rendering in the cloud says nothing about speed.
- Average FPS hides stutter. Record every frame time and explain each frame above 16 ms. Usual causes: shader compilation, texture upload, geometry merging on the main thread, garbage collection, several shadow or reflection updates in one frame.
- Remedies: `renderer.compileAsync(scene, camera)` for all material variants before the start, `renderer.initTexture` spread over frames, building in a worker, pools instead of new objects, one expensive update in each frame.
- Rough budget at 1080p for 60 FPS on a middle card: scene 5 ms, shadows 2, occlusion 0.5, reflections 1.5, air 0.7, blur 0.5, grade and anti-aliasing 0.5.
- Overdraw of leaves, grass and smoke is the usual reason for a slow picture. Check it before reducing triangles.
- Free every buffer when the level changes, and test that twice in a row.

## 6. Rights

- Only CC0 or licences that allow commercial use. Write source and licence of every file into the project's asset list.
- A reference picture shows quality and technique. Do not copy its scene, car, logo or characters. No real car brands or badges.

## 7. Before saying "done"

- Same 3 places: before, after, reference.
- Close-up of what is new, and a 10 s drive for shimmer, popping and stutter.
- Day, dusk, night and rain.
- Lower levels unchanged.
- Numbers from the real card, and a list of what was not tested.