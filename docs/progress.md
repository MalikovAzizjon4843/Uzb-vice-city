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
- `web/src/vehicle`: a box that falls to the ground and cannot be driven
- `web/src/camera`: one fixed offset, modes do nothing

Not checked yet:

- FPS on the owner's computer. The scene is nearly empty, so it would say nothing yet.
- Phones, Safari and Firefox.
