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

Not checked yet:

- FPS on the owner's computer. The scene is nearly empty, so it would say nothing yet.
- Phones, Safari and Firefox.

## Stage 1C: vehicle and camera

Done: ray-cast car with automatic gearbox, grip by surface, handbrake, return to the road, keyboard and
touch controls, chase, bonnet and orbit cameras. Simulated: 0-100 km/h in 7 s, top speed 207 km/h, 37 m
to stop from 100 km/h. Driven in Chromium with keys and emulated touch.

Not checked yet:

- On real city blocks. In `sandbox` crashes up to 200 km/h, walls, grass, return to the road, the camera
  next to a building and night were checked.
- On a real phone, in Safari and Firefox, and FPS on the owner's computer.

## Stage 1B: world

Done: blocks are fetched, decoded and built in a Web Worker, added in small steps and freed behind the player;
two levels of detail; buildings with windows, pitched roofs and domes; roads with markings and crossings;
parks, water, trees and street objects; colliders; shadows; sun, moon, stars and lit windows. Checked in
Chromium with the sandbox and with a made-up city of 16 dense blocks (about 750 buildings each): 92 to 117
draw calls and 240 000 to 300 000 triangles without the car. Disposing leaves no geometry, texture or collider.

Not checked yet:

- FPS on the owner's computer, phones, Safari and Firefox.

## Stage 1D: HUD and minimap

Done: speed, gear, speed limit with a warning, game clock, street name, and a round minimap that turns with the
car and zooms out with speed. Checked in Chromium with the sandbox at 1280x720 and with emulated touch at
844x390, 568x320 and 360x740: nothing overlaps the driving buttons or the map credit.

Not checked yet:

- On real city blocks: long street names, and the time to draw the tile of a dense block.
- On a real phone, in Safari and Firefox, and FPS on the owner's computer.
