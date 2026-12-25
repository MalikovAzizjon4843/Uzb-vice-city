# Progress

| Stage | State |
| --- | --- |
| 0. Foundation | done |
| 1. Driving: converter, world, vehicle and camera, then HUD and minimap | next |
| 2. City life: traffic, signals, pedestrians, weather, sound | |
| 3. Taxi | |
| 4. Backend: accounts, garage, wallet | |
| 5. Online race | |
| 6. Second city | |

## Stage 0

Done: contracts and block codec, city configs, game loop with fixed step, physics world with ground and
border walls, debug panel, test city `sandbox`, server that starts and migrates, CI.

Placeholders, to be replaced in stage 1:

- `web/src/world`: draws a grid, reads the manifest but loads no blocks

Not checked yet:

- FPS on the owner's computer. The scene is nearly empty, so it would say nothing yet.
- Phones, Safari and Firefox.

## Stage 1C: vehicle and camera

Done: ray-cast car with automatic gearbox, grip by surface, handbrake, return to the road, keyboard and
touch controls, chase, bonnet and orbit cameras. Simulated: 0-100 km/h in 7 s, top speed 207 km/h, 37 m
to stop from 100 km/h. Driven in Chromium with keys and emulated touch.

Not checked yet:

- Against real buildings, surfaces, roads and night: the world was still a placeholder.
- On a real phone, in Safari and Firefox, and FPS on the owner's computer.
