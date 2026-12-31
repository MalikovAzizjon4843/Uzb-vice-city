# Progress

| Stage | State |
| --- | --- |
| 0. Foundation | done |
| 1. Driving: converter, world, vehicle and camera, HUD and minimap | done, see what is not checked |
| 2. City life: traffic, signals, pedestrians, weather, sound | done, see what is not checked |
| 3. Taxi | done, see what is not checked |
| 4. Backend: accounts, garage, wallet | done, see what is not checked |
| 5. Online race | done, see what is not checked |
| 6. Second city | done, see what is not checked |
| 7. Looks: A light and shadow, B facades, C streets, D cars, E landmarks | done and accepted, see what is not checked |
| 8. Phones and play over the internet | built, waits for the test on a real phone |
| 10. Realistic graphics | point 1, light, built and waits for the owner's answer; 2 surfaces, 3 trees and people, 4 motion not begun |

## Speed on the owner's computer

Measured on 28 December 2026: Windows 11, RTX 4060 Ti, Chrome in full screen at 1920x1024 with one device pixel per pixel and a
164 Hz screen, which is the upper limit of these numbers. A bot drove the longest race circuit of each city for a minute with
traffic and pedestrians, by day in clear weather. Draw calls and triangles are the highest seen.

| City | Level | FPS | 1% low | Draw calls | Triangles |
| --- | --- | --- | --- | --- | --- |
| tashkent | low | 165 | 140 | 126 | 255 000 |
| tashkent | medium | 164 | 116 | 160 | 349 000 |
| tashkent | high | 164 | 119 | 163 | 407 000 |
| tashkent | auto, on high after 8 s | 164 | 89 | 161 | 362 000 |
| samarkand | low | 165 | 150 | 165 | 319 000 |
| samarkand | medium | 163 | 84 | 179 | 364 000 |
| samarkand | high | 165 | 134 | 180 | 408 000 |
| samarkand | auto, on high after 8 s | 165 | 158 | 179 | 419 000 |

Single frames took up to 36 ms, once 103 ms. The 1% low does not follow the level, so it probably comes
from these single frames and not from the load of the graphics card. Not measured: night, rain, a race with ten cars, and screens with more device pixels.

## Stage 0

Done: contracts and block codec, city configs, game loop with fixed step, physics world with ground and
border walls, debug panel, test city `sandbox`, server that starts and migrates, CI.

Not checked yet:

- Phones, Safari and Firefox.

## Stage 1A: converter

Done: `npm run convert -- {cityId}` reads the Geofabrik map and Microsoft's building outlines and writes the
blocks. The first city, 2 x 2 km: 16 blocks, 272 KB, 982 buildings from OSM and 297 from Microsoft, 5317 road
pieces, 97% of drivable road length in one network. About 40% of the buildings have a guessed height, the rest
come from tags. First load with it: 1.89 MB. Looked at as a flat map and in Chromium at the spawn: 95 to 97 draw
calls and about 450 000 triangles with traffic.

Known gaps:

- Some of Microsoft's outlines are not real buildings. Those that a footpath crosses are dropped, others may
  remain.
- OSM has only 2 street lamps in this area, so the converter gives almost none.
- geofabrik.de resets connections from the cloud container, so blocks are generated on the owner's computer.

## Stage 1C: vehicle and camera

Done: ray-cast car with automatic gearbox, grip by surface, handbrake, return to the road, keyboard and
touch controls, chase, bonnet and orbit cameras. Simulated: 0-100 km/h in 7 s, top speed 207 km/h, 37 m
to stop from 100 km/h. Driven in Chromium with keys and emulated touch.

Checked by simulation in `sandbox` (crashes up to 200 km/h, walls, grass, night) and on the real city blocks:
30 minutes and 27 km along the streets without traffic, and 400 returns to the road from random places.
Nothing solid stands on the streets it drove. The other cars were not moving in this test.

Five cars for the garage in `web/src/vehicle/cars.ts`. Their top speed and 0-100 km/h are measured by a test. Only
Lochin was driven along the real streets.

Not checked yet:

- On a real phone, in Safari and Firefox.

## Stage 1B: world

Done: blocks are fetched, decoded and built in a Web Worker, added in small steps and freed behind the player;
two levels of detail; buildings with windows, pitched roofs and domes; roads with markings and crossings;
parks, water, trees and street objects; colliders; shadows; sun, moon, stars and lit windows. Checked in
Chromium with the sandbox and with a made-up city of 16 dense blocks (about 750 buildings each): 92 to 117
draw calls and 240 000 to 300 000 triangles without the car. Disposing leaves no geometry, texture or collider.

Checked on the 16 real blocks of the first city: 69 to 143 draw calls and 220 000 to 460 000 triangles in 12
views of the world alone, at most 101 draw calls and 500 000 triangles in a 24 s drive with traffic and people.
All 16 blocks can be loaded at once.

Not checked yet:

- Phones, Safari and Firefox.

## Stage 1D: HUD and minimap

Done: speed, gear, speed limit with a warning, game clock, street name, and a round minimap that turns with the
car and zooms out with speed. Checked in Chromium with the sandbox at 1280x720 and with emulated touch at
844x390, 568x320 and 360x740: nothing overlaps the driving buttons or the map credit.

Checked on the 16 real blocks: the tile of a block takes 4 to 9 ms once (19 ms for the first one) and a frame
0.5 ms after that, measured with software drawing in the cloud. Street names of up to 31 letters fit on
phone-sized screens.

Not checked yet:

- On a real phone, in Safari and Firefox.

## Stage 2B: weather and sound

Done: six kinds of weather that follow one another, haze, clouds, wet roads with less grip, falling rain and
splashes in two draw calls, lightning with thunder that arrives later. Sound of the engine, tyres, slides, hits,
wind, rain, birds, crickets and distant streets, all computed at the start, so there are no sound files. A mute
button and the M key, remembered for the next visit. Passing cars, horns, crashes and screams come
from the traffic system.

Checked in Chromium with the sandbox: pictures of rain and storm by day and at night, the button at 1280x720 and
at 568x320 with emulated touch, an offline recording of every sound, and 40 s
among traffic, parked and driving in a storm: passing cars, horns and hits sound and nothing clips.

On the real city blocks a storm and clear weather were run for 30 s each: rain, thunder, passing cars and hits work,
with 121 draw calls and 503 000 triangles at the end of the storm run.

Not checked yet:

- By ear. The balance and character of the sounds were only measured.
- A scream in the running game: none happened during the check.
- On a real phone, in Safari and Firefox.

## Stage 2: traffic, signals and pedestrians

Done: cars that keep lanes and distance, obey lights and priority, honk and change lanes around an obstacle, and
get pushed in a crash; traffic lights with stop lines and crossings; pedestrians who wait at lights, cross, jump
aside, fall and get up. Simulated for five minutes in the sandbox with 200 cars and in three made-up crooked
towns: nobody passes a red light and fewer than 0.2 % of checks find two cars overlapping. Seen in Chromium in the
sandbox by day and night: 60 to 71 draw calls, about 230 000 triangles.

Not checked yet:

- Phones, Safari and Firefox.
- On real blocks only three junctions were looked at, by day and night. The simulation runs on the whole city.

## Stage 3: taxi

Done: orders from passengers nearby, the way to them and to the destination as a line on the minimap with the next
turn, a marker at the stop, the passenger who gets in and out, fare, tip, stars, rating, and the money kept in the
browser. Checked with a bot that drove complete rides in Chromium in the
sandbox and in the real city, at 1280x720; the panel also with emulated touch at 844x390, 568x320 and 360x740.

Not checked yet:

- By a person: whether fares, times and stars feel fair.
- On a real phone, in Safari and Firefox.
- Offers and rides make no sound of their own.

## Stage 4: accounts, garage and wallet

Done: sign-up, sign-in and sign-out, a garage with five cars, a wallet with a history of every change, and distance
driven, all kept on the server; a menu for them in the game. `api/openapi.yaml` is the contract. To run it:
`docker compose up -d`, `npm run server`, `npm run dev`. Checked with a real server in Chromium at 1280x720 and with
emulated touch at 360x740 and 568x320: sign up, buy a car, drive it, reload, and the car, money and distance are
still there.

Taxi rides of a signed-in player are timed, priced, rated and paid by the server. Checked in Chromium on the real map
with a real server: order, passenger, drop-off, receipt and the money in the wallet. The car was put at both stops by
the test, not driven there. Without a server the game was opened and played as a guest.

Not done yet:

- The server cannot repeat the drive, so it believes hits, rough driving and speeding as reported (spec, section 7).
- Money earned as a guest does not move to an account.
- Nobody can restore a forgotten password, and an account cannot be deleted in the game.

Not checked yet:

- On a real phone, in Safari and Firefox, and on the owner's computer.
- The server has not been deployed anywhere.

## Stage 5: online race

Done: circuits in the city files, rooms by list or by link, up to 10 cars, bots, start, gates, order, results and prizes
decided by the server, and in the game the other cars with names, gates, the way on the minimap and the menu tab.
Two browsers with two bots drove a whole race against a real server in the sandbox: each saw the other in the right
place, both got the same results, the prize came into the wallet, and when the host left the guest became the host.
On the real map a race with nine bots started, was driven for part of a lap and was left again: at most 191 draw calls and
275 000 triangles. The panels were looked at in 1280x720 and with emulated touch in 844x390, 568x320 and 360x740.
Every circuit was driven to the end in a simulation on the server only.

Not checked yet:

- Over a real network with delay and loss: all checks were on one machine.
- With ten people: the most was two, the rest were bots.
- By a person: whether bots, gates and prizes feel fair.
- On a real phone, in Safari and Firefox.
- The server has not been deployed, so people can meet only in one local network or on one computer.

## Stage 6: second city

Done: a second city of 2.5 x 2 km, added with one JSON file, one converter run and one `npm run routes`: 20 blocks,
419 KB, 5188 buildings from OSM and 2779 from Microsoft, 96% of drivable road length in one network, three race
circuits. Its bounds are not symmetric, unlike those of the first city. First load with it: 1.97 MB. The menu tab
"Shahar" changes the city.

The new map found two faults that every later city could have met, both fixed for any city: a building outline that
crossed itself after a road was cut out of it, and taxi rides with a detour that the server refuses.

Checked in Chromium: changing from the first city to this one in the menu, the start, and the world alone from 10
places: at most 137 draw calls and 310 000 triangles. With traffic at the start: 103 draw calls and 360 000 triangles.

Known gaps:

- Monuments other than Registon and Bibixonim (stage 7E) are built from the map: brick walls with niches and a frieze,
  flat roofs and stepped domes, not their real shape. Most of their names are missing, because OSM has them on the outline
  and the converter uses the parts.
- The tombs of Shohizinda have no height in OSM and get 3 to 6 m.

Not checked yet:

- The race circuits by driving them. Tests check that they are clear of buildings and have a straight grid.
- A real phone, Safari and Firefox.

## Stage 7A: light and shadow

Done: a sharp shadow map near the camera and a wide one behind it, a smooth filter without steps, dark patches where
cars and people touch the ground, darker feet of walls, ACES tone mapping, a warmer sun. Compared
with the state before from the same places in both cities, by day, evening and night, and looked at in every weather.
At the start in the first city: 127 draw calls and 634 000 triangles instead of 99 and 463 000. The most seen in the
18 pictures and in a short drive was 141 draw calls and 662 000 triangles.

Known gaps:

- Shadows end about 150 m in front of the camera.
- Some buildings of the second city overlap in the map data, and their walls flicker where they lie in one plane.

Not checked yet:

- A real phone, Safari and Firefox.
- A race with ten cars and the taxi's stop ring under the new light. Before this a race took at most 191 draw calls.

## Stage 7B: facades

Done: a brighter night, so that the car and the road edges can be seen at 22:00. 19 designs of walls in one texture painted
by code: panel houses with ornaments, brick, glass, columned civic buildings, rows of shops, yard houses, sun screens, sheds
and monuments. Entrances, balconies, air conditioners, lit windows and shop fronts, dirt by age. Real cornices, balconies,
canopies, awnings and porticos within 90 m. No outside asset.

Cost: the added geometry is at most 11 700 triangles around any road node of both cities, 35 100 if both shadow maps
drew all of it. Painting the texture takes about 0.3 s once at the start in the cloud, and it needs about 16 MB of video memory.

Known gaps:

- Monuments without a model of their own (stage 7E) have brick, niches and a frieze, not their real shape.
- Lit shops do not throw light on the pavement.
- A street behind a block border is not seen, so such a building may have its entrance on another side.

Not checked yet:

- A real phone, Safari and Firefox.

## After stage 7B: road markings and tall glass buildings

Road markings were painted by the carriageway itself. So the round end of each road covered the lines of the road before it,
the dashes began anew on every piece between two junctions and were cut at its end, and edge lines stopped on both sides of a
junction. Now they are lines of their own on a layer above all carriageways, with one more draw call per block.

Tall glass buildings no longer turn into blue and white stripes at a distance: walls close to the shade of the glass, tinted
glass, three rhythms, a lobby floor and a crown on all sides.

Known gap: a block does not know the streets of the next one, so near a block border a line can run into a junction.

## Stage 7C: street and ground

Done: small textures for asphalt, slabs, concrete, soil and grass, painted by code, without visible repetition. Kerbs, soft
edges of grass, patches, cracks, manholes and tyre tracks. Ditches, medians with grass, trees and fences, street lamps,
benches, fences and bus stops. Four kinds of trees. Lamps and shop windows light the ground at night without light objects.
Levels of graphics in the menu: low, medium, high, auto.

Cost in 14 shots of both cities on the high level: at most +20 draw calls and +37 000 triangles, and up to 194 000 triangles
fewer where many trees are in view, because trees now have three levels of detail. Most seen: 168 draw calls and 446 000
triangles. A block takes about a third longer to build, in the worker. No outside asset.

Known gaps:

- Ditches are only painted, and kerbs have no colliders: a car rolls over both.
- Lamps and shop windows light the ground only, not cars, people or walls.
- No lamp, tree, bench or fence is placed within 5 m of a block border.

Not checked yet:

- A real phone, Safari and Firefox.

## Stage 7D: cars

Done: a model of its own for each of the five cars, with wheel arches, clear windows, seats, wheel, driver, lamps, plate,
mirrors and rims. Paint, metal, glass and plastic mirror the sky differently. Headlamps, tail, brake and reversing lamps and
indicators work. The body leans in bends, dives under braking and rocks on kerbs, with a sound. The garage shows the car in
3D and offers eight free colours, saved by the server or, for a guest, in the browser. Traffic has four new models at two
levels of detail, with turning wheels. How cars drive, their speed and their prices are as before. No outside asset.

Known gaps:

- Cars mirror the sky and a plain street, not the buildings around them. Street lamps do not light them.
- The front wheels of traffic cars do not steer.
- The plates of other racers are blank. Traffic plates have numbers up to 42 m, where the fine model ends.
- The jolt on a kerb is only seen and heard. It does not slow or turn the car.
- Other racers do not see the colour a player chose: in a race every place has its own.

Not checked yet:

- A real phone, Safari and Firefox.
- The sound of a kerb by ear.

## Stage 7E: landmarks

Done: the landmark system, and models of the hotel "O‘zbekiston", Registon with its three madrasas, the Palace of
Conventions, both clock towers, the Temurid museum with its fountain, and Bibixonim. An ordinary building is replaced when
its block is built, the collider follows the new shape, the minimap shows a sign, and each landmark has its own light at
night: orange, white, or white beams on the blind walls of the hotel. The clock towers show the time of the game: the hands
are drawn by the shader, compared with the set time at 6:50, 14:25, 15:00 and 21:40. Driven with a car in a test: it enters the niche of a
portal and stops at the gate, and stops at a pillar of the hotel's canopy. No outside asset.

| Landmark | Triangles near | far |
| --- | --- | --- |
| Hotel | 2 816 | 168 |
| Registon, all three | 14 760 | 880 |
| Palace of Conventions | 3 554 | 208 |
| Clock towers, both | 4 224 | 180 |
| Museum with its fountain | 9 318 | 496 |
| Bibixonim | 9 666 | 616 |

Street views with traffic: at most 145 draw calls and 479 000 triangles. All tiles together take about half a second to paint
when the game starts, and a city paints only those that it uses.

Where the sizes come from: outlines from OpenStreetMap, heights mostly from its height tags. By proportion from photos,
because the map disagrees with them or has nothing:

- the portal of Tilla-Kori (27.4 m, the map says 30), its dome (34.6 m, the map says 31) and the domes of Sherdor (28.4 m, the
  map says 24);
- the clock towers (30 m, the map says 20) and their halls (8 m, the map says 6);
- the museum: terrace 3 m, edge of the roof 15 m, dome 31 m (the map says 1, 10 and 16);
- the small domes of Bibixonim (29 m, the map says 25);
- the great dome of Bibixonim: its foot (24 m) and its width (21.6 m) by proportion from a photo from the south, its tip
  (40 m) from the height that Wikipedia gives, which fits the photo. Its shape is that of the photo.

Known gaps:

- Guessed, because no photo was at hand: the back of the hotel and its low hall, the yards and back walls of the madrasas,
  the sides and the back of the Palace of Conventions, the back of the
  museum, and of Bibixonim the front of the gate and the walls of the main mosque below its dome.
- Bibixonim differs from the photos: its small domes are slimmer, its towers are round and not eight-sided, and there is no
  gate in the northern wall. From the yard the portal hides the great dome.
- The ground is flat: the hotel's steps and the sunken middle of Registon are missing.
- The yards cannot be entered.
- The hexagonal trade dome behind Sherdor is still an ordinary building.

Not checked yet:

- A real phone, Safari and Firefox.

## Stage 8: phones and the internet

Done: `npm run share`; the server serves the built game next to `/api`; tests with the headers of a proxy for the secure
cookie, the player's own address in the login limit and the origin of a WebSocket; on phones a hint to turn the phone,
bigger buttons that fit under browser bars, automatic quality from the lowest level, and a pause in the background;
`server/Dockerfile` and `compose.prod.yaml`. Whoever loses the connection keeps the seat in the race room for 3 minutes and in a
running race for 30 s, and gets back without doing anything, also after the phone has loaded the page again.

Checked: Chromium with emulated touch at 844x390, 740x304, 568x320 and 360x740: nothing overlaps. Through an https proxy
of our own: gas and wheel with two fingers, pause and sound in the background and after it, sign-up with a secure cookie, the
race lobby over `wss`. The production containers start healthy, the server used 166 MB when idle.

Checked on the owner's Windows with `npm run share` and two Chrome windows driven by a bot. Through the real Cloudflare tunnel: the
host of a room was cut off for 90 s and was back in it 2 s after the connection, and both drove a whole race with two bots to
the results, one of them with a break of 10 s. After a break that the browser does not notice, the car is put back to
where the server last saw it. On the local address: sign-up, reload, a whole taxi ride and its money in the wallet. The accounts
were still there after the database had been killed.

Known gaps:

- The login limit counts every IPv6 address by itself, though one home has very many of them.
- `compose.prod.yaml` has no https, no backups and no monitoring. They depend on where the game will run.

Not checked yet:

- Signing up through the real tunnel.
- A real phone, Safari and Firefox, FPS on a phone, a race between two phones.

## Stage 10, point 1: light

Done: the level Ultra. Physical materials for the city, a photographed evening sky that lights the city, occlusion, haze from the
colour of the sky, glow and colour grading (spec, section 6). `?time=` for comparing pictures. The benchmark is the way from the
start of the first city to the Palace of Conventions at sunset.

Measured on 28 December 2026 on the owner's computer, RTX 4060 Ti, 1920x1080, 18:12, clear, with traffic.
Milliseconds of the graphics card, medians at three places:

| Part | ms |
| --- | --- |
| Scene with shadows and 4 samples | 2.4 to 4.8 (high: 2.6 to 3.1) |
| Occlusion | 0.26 |
| Haze | 0.05 to 0.08 |
| Glow | 0.09 |
| Colours and tone mapping | 0.04 |

A bot drove the benchmark at 50 km/h, 16 s each time. With the screen's 164 Hz as the limit: 165 FPS, 1% low 161, at night 159. Without a
limit: 311 to 316 FPS, 1% low 58 to 60, because single frames take up to 24 ms; high has such frames too (17 to 21 ms).
At most 177 draw calls and 604 000 triangles. Ultra loads 1.86 MB more.

Low, medium and high were compared with the state before: everything that does not move has the same pixels, and the speed
is the same within the noise. Changing the level in the game leaves no buffers behind.

Known gaps:

- The reference video was not available, so the colours were chosen by eye.
- The only photographed sky is that of a clear evening. By day, at night and in bad weather the sky is still painted.
- Asphalt, slabs and walls have the old painted textures, trees and people the old simple shapes. They are points 2 and 3, and
  the new light makes them more visible.
- Leaves let no light through, and in the low sun they are too yellow.
- Reflections show the sky and a made-up street, not the real buildings.

Not checked yet:

- The cost of the physical materials and of the larger shadow map by themselves: the differences were smaller than the noise.
- Ultra in the second city, in a race with ten cars, in a storm, fog and dust, and on another graphics card.

## Stage 10, point 1 again and point 2: shade, plants

Done: lighter, nearly grey shade; AgX instead of ACES on Ultra; the HUD no longer makes the picture wait. Planes (4 models),
elms, spruces, poplars, bushes (3 each) and flower beds (2) made with Blender by code. Leaf cards with normals that point out of the
crown, light through leaves, wind, three levels of detail with a gradual change, grass, bushes and flowers beside roads.

Measured on 30 December 2026 on the owner's computer, RTX 4060 Ti, 1920x1080, 18:12, clear, with traffic:

- The plants cost 1.4 to 1.8 ms of the graphics card: simple trees with all shadows 0.7 to 1.0, close trees 0.2 to 0.5, grass 0.2, far
  trees 0.1 to 0.2.
- With the screen's 164 Hz as the limit: 163 to 165 FPS, 1% low 108 to 155 in four of five drives and 79 in one, worst frame 12 to 18 ms.
- Without a limit: 188 to 199 FPS, 1% low 26 to 59. The goal of 100 is not met there. Before the plants it was 83 to 101.
  Every 30th frame waits 15 to 20 ms for the browser to take pictures the screen cannot show, and once or twice in 16 s a frame
  takes 40 to 180 ms. No single draw call, shader or upload was found that explains the latter.
- At most 260 draw calls and 2.16 million triangles at 25 places in four directions. Ultra loads 4.15 MB more.

Low, medium and high look the same as before (what moves aside) and are as fast. Changing the level leaves no buffers behind.

Known gaps:

- Bushes and flower beds have no colliders: cars drive through them.
- Trunks of small planes are up to about 20 cm thicker than their colliders, which the lower levels share.
- Far trees are about 5% lighter than close ones, and have no shade of their own.
- The first colour of the player's car is orange-red by definition (`#c2410c`).
- The plants were not looked at in the second city, in a storm or in dust.

### Correction of the trees, 30 December 2026

The goal for Ultra is now a drive of three minutes with the screen's 164 Hz as the limit: 1% low at least 90, no frame over 33 ms.
The goal without a limit is dropped.

Crowns are 4 to 7 clouds of leaves on limbs of their own, with sky between them; planes are 14 to 20 m high. Grass has the colour of
the ground under it. More light of the sky at noon, and no haze then up to about 270 m.

A bot drove the big circuit of the first city at 18:12, clear, with traffic, 1920x1080, RTX 4060 Ti:

| Speed | FPS | 1% low | Longest frame |
| --- | --- | --- | --- |
| 50 km/h | 164.7 | 139.7 | 18.2 ms |
| 50 km/h | 164.5 | 123.0 | 30.3 ms |
| 80 km/h | 164.8 | 146.7 | 24.3 ms |

A fourth drive does not count: the browser window was hidden during it. At most 1.68 million triangles and 259 draw calls at 25
places in four directions.

## Stage 10: asphalt and wet roads

Done, on Ultra only: asphalt with relief of two sizes, polished wheel tracks, patches, oil, manholes, dust along kerbs, sparse cracks
and a few holes with parallax within 15 m, worn lines, slabs, kerbs and concrete. Relief and roughness of brick, plaster, panels, tiles
and glass. Rain darkens the ground, fills low places and wheel tracks, and dries slowly. Wet ground mirrors buildings, trees,
cars and lamps; at night signals, headlights and shop windows draw long streaks.

Done on every level: bends of streets are curves, made while a block is built. The block files did not change.

Measured on 31 December 2026 on the owner's computer, RTX 4060 Ti, 1920x1080, with traffic, 164 Hz as the limit. A bot drove the
big circuit of the first city at up to 50 km/h for three minutes each time:

| Drive | FPS | 1% low | Longest frame | Frames over 33 ms |
| --- | --- | --- | --- | --- |
| 18:12, dry | 165.0 | 161.2 | 6.3 ms | 0 |
| 18:12, rain begins after 15 s and ends after 100 s | 165.0 | 160.2 | 18.2 ms | 0 |
| 21:30, rain | 165.0 | 160.7 | 12.2 ms | 0 |

- The first version did not reach the goal: 1% low 76 to 88. Ground under asphalt, and asphalt under asphalt, was shaded for nothing.
  Counting the layers first brought the scene from 6.4 to 3.0 ms at a wide junction; before this stage it was 5.5 ms there.
- The mirror costs 0.2 ms, and only while the ground is wet.
- At 25 places in four directions: at most 1.74 million triangles and 273 draw calls dry, 1.81 million and 357 wet.
- Low, medium and high: the same picture as before to the pixel with the curves switched off, up to 8 pixels in a view that differ
  by one step or a few. The curves add up to about 30 000 triangles there.

Known gaps:

- The mirror is flat, at y = 0: things on a raised kerb are mirrored a hand too low, and grass is not mirrored.
- Headlights are mirrored as points, not as streaks, close to the cars. Tyres leave no trail in water and throw no spray.
- The dust beside a kerb also follows the edge of a street where it runs into another, as a brown strip across the junction.
- 8 places of the first city where one street goes on in a wider one still have a step in their edge: a road has one width.
- Some trees beside curved streets stand a little elsewhere than before.
- Bends right at a block border stay as the map has them.

Not checked: Ultra in the second city, in a race with ten cars, on another graphics card, and with the new curves the lower levels' FPS.
