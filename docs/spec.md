# Specification

How the parts of the game fit together. The types in `web/src/contracts` are the source of truth for
names and fields; this document explains the rules that types cannot express.

## 1. Units and axes

| Thing | Rule |
| --- | --- |
| Length, time, angle | metres, seconds, radians. A name says so when it differs (`speedLimit` is km/h) |
| World frame | origin at the city centre, **+X east, +Y up, +Z south**, right-handed |
| Ground | flat, y = 0 everywhere. Terrain height is not part of format 1 |
| Heading | 0 is north, clockwise. `rotation.y = -heading` for an object facing -Z |
| Vehicle frame | forward -Z, right +X |
| Projection | `createProjection(city.center)`, WGS84 tangent plane. Do not write another one |

Coordinates stay relative to the city centre at run time. There is no floating origin: within 10 km
Float32 is exact to about a millimetre.

## 2. Cities

`cities/{cityId}.json` is written by hand and validated by `parseCityConfig`. The game finds the files by
itself, so a new city is one new JSON file and one converter run.

- `?city={id}` opens a city. Without it the visible city with the lowest `order` opens.
- The menu tab "Shahar" lists the visible cities by `order`. Choosing one opens the page again with its `?city=`,
  so nothing of the old city stays in memory.
- `hidden: true` keeps a city out of menus. `sandbox` is the only one: a generated street grid.
- `bounds` are metres from the centre and multiples of 512. ±1024 is 16 blocks, 2048 x 2048 m.
- `spawns` are approximate. The converter moves each to the nearest drivable road, adds the road's
  heading and writes the result to the manifest. The game uses only the manifest's spawns.
- `races` are circuits: a few checkpoints in driving order, back to the first one, which is the start and finish. Put it
  on a wide straight with 60 m of straight road before it. `npm run routes -- {cityId}` finds the streets between
  them on the committed blocks and writes `cities/routes/{cityId}.json`. Run it after the converter, too: a test
  compares the file with the blocks. A city without races needs neither.
- Changing `center` makes all generated files of that city wrong. Run the converter again.

### Landmarks

`cities/{cityId}/landmarks.json` lists the famous buildings of a city and is optional. It is written by hand and validated
by `parseLandmarks`. A landmark has `id`, `name`, `icon` (`dome`, `tower`, `columns` or `clock`, for the minimap), a position and one or more
`parts`. A part names a `model` from `web/src/world/landmarks/models`, says where the middle of its front stands and where
the front looks (`heading`, degrees clockwise from north), and `replaces` an outline: a building of the map whose centre is
inside is not drawn and has no collider. This happens when a block is built in the game, so the blocks stay as they are.

## 3. Generated files

```
web/public/cities/{cityId}/manifest.json
web/public/cities/{cityId}/blocks/{bx}_{bz}.bin
```

`writeCity()` in `tools/src/writeCity.ts` writes both. The manifest lists only blocks that exist. Load a
block through `blockUrl()`, which adds the content hash, so files can be cached forever.

A missing manifest means that the city has not been converted. `loadManifest()` returns null for it.

## 4. Blocks

Block `(bx, bz)` covers `[bx*512, (bx+1)*512)` east and `[bz*512, (bz+1)*512)` south. Its coordinates are
relative to its north-west (minimum) corner.

### What the converter guarantees

- **Buildings are never cut.** A building belongs to the block that contains its centroid and may stick
  out of it. So the neighbour of a loaded block can have a building that reaches into it.
- **Roads and areas are cut at the border.** All their points are within 0..512. The cut point is the same
  world point in both blocks: snap world coordinates with `snapToGrid` before subtracting the origin.
- **Roads are split at every junction and border.** Inner points are never shared with another road.
- **Node ids are unique in the city**, and a border cut has the same id on both sides. The roads of all
  loaded blocks therefore form one connected graph with no extra file.
- One-way roads run from the first point to the last. Reverse the points of an OSM `oneway=-1`.
- Rings are open, simple, outer CCW and holes CW seen from above. Use `orientRing`. The encoder refuses
  a wrong orientation, a road outside its block and any number that does not fit.
- Height: the `height` tag, else `building:levels` x 3.2, else a guess from the kind. `heightSource` says
  which.
- Road nodes within 0.5 m of a block border are moved onto it, and road nodes closer than that to each other
  are merged. A piece can still be very short where a road cuts the corner of a block, so readers must accept
  any length above zero.
- Areas are stored in drawing order: a later one lies on top of an earlier one.
- A drivable road does not run into a building, though a driveway may end at its wall. Where one goes
  through a building, the part above it starts at 4.5 m (`minHeight`), and so do canopies.
- Signals and crossings on a road also split it, so they have a graph node. Their heading is along the road.
  Lamps, stops and filling stations face the nearest road.
- A spawn is in the right-hand lane of a street that belongs to the main road network.

### Running the converter

`npm run convert -- {cityId}` downloads the map once into a folder outside the repository
(`CITY_DATA_DIR`, by default `%LOCALAPPDATA%\city-game-data` or `~/.cache/city-game-data`) and replaces the
city's generated files. Delete the `.osm.pbf` there to get newer data. `--osm file.osm.pbf` uses another file
and `--no-footprints` leaves out the satellite outlines. `tools/test/generatedCities.test.ts` checks the
committed files of every city.

### Byte layout, format 1

Little-endian, no padding. `encodeBlock` and `decodeBlock` in `blockCodec.ts` are the only
implementation; tools and the game share it.

```
header    u32 magic "CBLK" | u16 version | u16 sectionCount | i32 bx | i32 bz
section   u32 id | u32 offset from file start | u32 byteLength | u32 recordCount      (x sectionCount)

1 strings    u16 byteLength, UTF-8
2 buildings  u32 seed | u8 kind | u8 roof | u8 heightSource | u16 height dm | u16 minHeight dm
             | u16 name | rings
3 roads      u8 class | u8 flags | u8 lanes | i8 layer | u16 width cm | u8 speedLimit | u16 name
             | u32 startNode | u32 endNode | points
4 areas      u8 kind | u16 name | rings
5 points     u8 kind | u8 heading (1/256 turn) | u32 node | i16 x | i16 z

rings   u8 count, then points for each
points  u16 count, then i16 x, i16 z for each, in 1/32 m
name    index into strings, 0xFFFF when there is none
flags   1 oneway, 2 bridge, 4 tunnel, 8 roundabout, 16 unpaved
node    0xFFFFFFFF when there is none
```

Int16 at 1/32 m reaches ±1024 m from the corner, enough for any building that overhangs.

Readers skip unknown sections, so adding one does not raise `BLOCK_FORMAT_VERSION`. Changing an existing
record does, and then every city is generated again. Enum numbers are stored: append, never renumber.

### Known limits of format 1

Bridges and tunnels lie on the ground (`layer` gives draw order only), there are no turn restrictions,
and the ground is flat.

## 5. Game loop

`web/src/core/createGame.ts` creates everything and is the only place that steps physics or renders.

```
start   renderer -> physics -> createWorld -> world.loadAround(spawn) -> createVehicle -> createTraffic -> createCamera -> createHud
         -> createTaxi -> createRace -> createPrecipitation -> createAudio
step    weather -> fixedUpdate (all) -> physics.step -> postPhysics (all)          exactly 1/60 s, 0 to 5 per frame
frame   world.setFocus -> update: vehicle, world, traffic, camera, taxi, race, hud, rain, audio -> render
```

- Simulation code uses `dt` from `fixedUpdate`, never the frame time.
- After a stall longer than 5 steps the game drops the lost time.
- `Game.setPaused` stops the loop and tells the systems (`GameSystem.setPaused`): sound stops, pedals are let go.
- Bodies move only in steps. `VehicleState` holds the pose interpolated with `alpha`; camera, HUD and
  world read that, not the body.
- `dispose()` must free geometries, materials, textures, colliders, workers and listeners.

## 6. Who provides what

| Module | Creates | Colliders |
| --- | --- | --- |
| core | renderer, scene, camera object, physics world | ground (top at y = 0), walls on the city border |
| world | lights, sky, ground cover, roads, buildings, props | buildings and props, added and removed with their block |
| vehicle | car body, meshes, player input (keyboard, touch) | the car |
| traffic | other cars, traffic lights with stop lines and crossings, pedestrians | cars near the player, light poles |
| camera | its button, moves `ctx.camera` | none |
| weather | `ctx.weather`, rain and splashes | none |
| audio | all sound, the mute button | none |
| taxi | orders, the passenger, stop markers, the roof sign, its panel | none |
| race | the other racers, the gates, its panel | none |
| hud | speed, gear, limit, clock, street name, minimap (DOM and 2D canvas) | none |

- World: `loadAround` resolves only when colliders exist too, so the car never appears inside a wall that
  has not loaded. Block work (fetch, decode, meshes) belongs in a Web Worker. Roads have no colliders:
  they lie on the ground plane.
- `ctx.quality` (`web/src/contracts/quality.ts`) is the level of graphics as plain numbers that change in place: pixel
  ratio, shadow maps, share of trees, cars and people. Whoever draws something reads it every frame or step. Only
  `core/quality.ts` writes it, from the menu or, on "auto", from the frame time: down within about 5 s when a picture
  takes longer than 22 ms, up after 9 s of smooth ones. A level that was too slow is not tried again for a minute, then two.
  "Auto" starts where it ended last time, but on phones always at "low": a phone that was cool yesterday may be warm now.
  "Auto" never goes to Ultra, which loads more files. Only the player can choose it.
- `quality.realistic` is true on Ultra only. Then light has no upper limit until the end of the frame:
  - Materials of the world are `MeshStandardMaterial` instead of Lambert. Both come from the same shader text in
    `world/materials.ts` and `world/landmarks/shader.ts`; what only Ultra has stands in `#ifdef STANDARD`.
  - In a clear evening the sky is a photo (`world/realSky.ts`, `web/public/skies`), turned so that its sun stands where the
    game's sun is. At other times it is the painted sky of the lower levels, turned into light. The same sky gives the light
    from above, from the side of the sun, in reflections and in the haze.
  - `web/src/picture` draws the frame: scene with 4 samples, occlusion, haze, glow, colours with tone mapping. The scene has
    no fog of its own there. The passes read `WorldApi.air`, which is null on the lower levels. Something new that is
    transparent and far away gets the haze of what is behind it.
  - Roads have a shader of their own there, and walls and paving get relief (`world/surface`). The graphics card paints its
    textures when the level is chosen. Cracks, holes, worn paint and puddles are found by their place in the world, so a line on
    a road breaks where the road does. Cracks and holes have parallax within 15 m.
  - Streets lie up to five deep at a junction. Before anything flat, `cover` (`world/materials.ts`) counts the layers of asphalt
    in the stencil, so that the shader of the ground runs only for the last one. Whatever is painted on the ground there
    must be asphalt, or drawn after it.
  - Wet ground mirrors the scene. `picture/wetMirror.ts` draws it once more from below, half as wide and high, with trees as
    photos, whenever `WorldApi.wetGround.wetness` is above 2%, and hands the picture to the ground shaders, which blur it.
    Flat things (`renderOrder` below 0), transparent ones and those that write no depth are left out, and so is every mesh
    with `userData.mirrored = false`. The mirror is always the plane y = 0.
  - Rain wets the ground within about 18 s and it dries in about 70 s (`weather/weather.ts`): first the wheel tracks, last the puddles.
  - Whoever paints white squares on the road uses `WorldApi.roadPaint` when it is not null.
- `?time=18.2` keeps one hour of the day for the whole game.
- World loads blocks within 900 m of the focus and frees them beyond 1100 m. Fog ends at `weather.visibility`,
  900 m at most, so nothing appears in the open. Cells of 256 m within 260 m of the focus show detailed buildings, the rest simple ones.
- After `loadAround` that place stays loaded for 5 s even if the focus is elsewhere, so load first and then
  move the player. It rejects when a block still fails after three attempts.
- A game day takes 24 minutes and starts at 10:00. `setTimeOfDay` jumps, and time goes on from there.
- Ground, roads and water have no depth of their own. They are painted at y = 0 in `renderOrder` -10 to -6.5,
  so keep these numbers free, and draw decals on the road with a higher one. Traffic paints at -6, the taxi's
  stop ring at -5, the dark patches under cars and people (`world/contactShadow.ts`) at -4.
- The ground is painted by two shaders in `world/materials.ts` from one array of five small tiles that code paints
  (`world/groundTextures.ts`): asphalt, slabs, concrete, soil, grass. Each vertex says what it is (`Ground` and `roadCode` in
  `world/build/ground.ts`) and how far it is from the middle of its road, so kerbs, ditches, patches, cracks, manholes and
  tyre tracks need no geometry. These layers blend with what is below them, which gives grass a soft edge.
- Order in the ground mesh: areas, verge with ditch, pavement, footpaths, medians, kerb. Kerbs come last so that only
  carriageways interrupt them. Within 90 m kerb stones also rise 13 cm (`world/build/kerbs.ts`). They have no colliders.
- Ditches are only painted: a car rolls over them.
- The strip between two one-way carriageways of one street is found by `world/build/medians.ts` and gets grass, with trees
  from 3 m width and a fence below. Nobody walks there.
- On Ultra `world/plants` draws everything that grows. It is a file of its own, loaded with `web/public/plants` when the level is
  chosen; until then the trees of the other levels stay. Models come from `tools/blender`. A tree has all its leaves up to about
  45 m, a tenth of the cards up to about 115 m, and is a photo from one of 16 sides beyond, taken on the graphics card at the start.
  They change pixel by pixel. Grass tufts stand within 33 m, where a map of the ground, drawn from above, says so: a mesh is on
  that map when it is on `GRASS_LAYER`.
- `world/build/bends.ts` turns the bends of streets, which the map has as a few straight pieces, into curves when a block is
  built, on every level. No point moves farther than about a metre; junctions, corners and block borders stay. `WorldApi`
  gives the curved roads to everyone, so traffic and the minimap follow what is drawn. Routes of races come from the block files.
- `world/build/flora.ts` places bushes and flower beds in the worker. They are only drawn on Ultra and have no colliders.
- Lamps, street trees, benches and fences are not in the map. `world/build/streetside.ts` places them along streets, never on a
  carriageway, in a building, in water or within 5 m of a block border, behind which it cannot see the streets.
- Trees, lamps and everything else that stands around are one instanced mesh for each model and level of detail for the whole city
  (`world/propField.ts`), filled from cells of 64 m that are in view. On lower levels of quality some trees are left out, in
  the picture and in the physics alike (`keptOf`).
- Street lamps and shop windows are not lights of three.js. Each block brings a picture of the light on its ground, 2 m per
  texel (`world/build/lightTile.ts`), and `world/groundLight.ts` puts them together into one texture that the ground shaders
  read. Cars, people and walls are not lit by it.
- Road markings are lines of their own (`world/build/markings.ts`) above all carriageways, never part of the road below.
  A line ends where it would run into another street, dashes are never cut, and lane lines leave room for crossings and
  stop lines. A block does not know the streets of the next one, so a line may run into a street right behind a border.
- World turns on `renderer.shadowMap`. Meshes that should cast a shadow set `castShadow`. There are two maps, on the
  highest level of 2048 texels: a sharp one (3 cm) for about the first 27 m in front of the camera and a wide one (18 cm) up to about 150 m
  (`world/sunShadow.ts`). Whatever casts a shadow near the car is therefore drawn up to three times per frame.
- Facades are painted, not built. A wall is a grid of bays and floors; `world/build/facades.ts` picks a design from the
  kind, floors and area of the building and says which tile stands in each bay, and the shader (`world/materials.ts`) reads
  that from a small table. The tiles are one texture array painted by code (`world/facadeAtlas.ts`). Its channels are shares
  of wall, glass, frame and accent, so every building brings its own colours. Neighbours within 70 m never share both design
  and wall colour unless eight tries fail.
- Entrances and shops are on walls that look at a street of the same block within 45 m, else on the longest wall.
- Landmarks (`world/landmarks`) are built by code and there from the start of the game. One landmark with all its parts has
  at most 15 000 triangles near and 1 000 far; it changes at 170 m from its edge, and a test enforces the limits. Each is
  one mesh per level. The collider is a simpler shape of the same model, so a car can drive into a portal's niche. Tiles
  and light at night are painted by `tileAtlas.ts` and `shader.ts`, and only for the layers that the city uses.
- Cornices, balconies, canopies, awnings and porticos are real geometry (`world/build/buildingTrim.ts`) in cells of 128 m
  within 90 m of the focus. Only the columns of porticos have colliders; they never stand on a carriageway.
- World sets tone mapping (ACES) for everything lit. On Ultra the last pass does it, with AgX (`world/toneCurve.ts`), which keeps red paint red. Sky, fog and other shaders of our own are painted in their final
  colours. A bright glow turns pale under it, so lamps use pure colours and little intensity.
- `WorldApi.reflections` is a small cube picture of sky and street that shiny things mirror (`world/reflections.ts`). One of
  its faces is painted per frame, with a pause between rounds, and it costs one draw call in such a frame. It holds the sky
  and a plain ground, never the real buildings.
- Signals and trees mapped on a carriageway are moved to its edge. Parks and forests also get trees that are
  not in the map data. Traffic signals are
  drawn and switched by the traffic module.
- Vehicle: grip comes from `world.surfaceAt`, and returning to the road from `world.nearestRoad`.
  `setInput` replaces the player with any `DriveInputSource`, and `hold` keeps the car on its brakes before a start.
- Cars are listed in `web/src/vehicle/cars.ts`, which loads neither three.js nor Rapier, so menus may import it.
  `carId` of `createVehicle` picks one and `setCar` swaps it in place. The server knows only ids and prices.
- `setCar(carId, paint)` with the same car and another colour only paints it. The eight colours are in `vehicle/paints.ts`.
- Car models are built by code in `vehicle/model` from numbers (`looks.ts`) at three levels: the player's car (at most
  25 000 triangles), near traffic and other racers (4 000) and far traffic (500). Tests enforce this. Everything on the
  body is one geometry; the attribute `finish` says how rough and metallic a vertex is and to which lamp it belongs.
- What the springs show is only for the eye (`vehicle/motion.ts`): lean, dive, and the jolt on a kerb. Kerbs have no
  colliders. A wheel meets one when `surfaceAt` changes near the edge of a road that has a pavement. Each jolt adds one to
  `VehicleState.bumps`, and audio plays it. Indicators come on by themselves when the car turns at low speed.
- Every car stays below 70 m/s: the server treats anything faster as cheating.
- `VehicleState.resets` grows when the car is put somewhere. The camera jumps then instead of turning slowly.
- `VehicleState.position` is on the road under the middle of the car, not its centre of mass.
- The vehicle asks `surfaceAt` for one wheel per step. A body on its roof for 2.5 s, R and the touch button
  all put the car back on `nearestRoad`, moved along it to a place where it touches nothing, or at its last
  start when there is none.
- Camera modes are `chase`, `hood` and `orbit`. Chase and orbit stop at colliders of the `Building` group.
- Touch controls take the bottom corners and the camera button the top right one, on touch screens only. The wheel can be
  grabbed a little outside of its picture. A phone on its side has all pedals in one row, because browser bars leave it
  only about 300 px of height.
- `web/src/ui/pause.ts` decides about pauses. The game stops while its page is hidden. A phone then waits for a tap, whose
  gesture also lets iPhones play sound again; a computer goes on by itself. An online race never waits, it runs on the server.
- `ui/TurnHint.vue` asks a phone held upright to be turned. It can be refused and then stays away until the page is
  opened again. The game works both ways.
- Minimap and traffic read roads from `world.loadedBlocks`, which also has the block's points.
- `web/src/contracts/traffic.ts` is what other modules may read about other cars and pedestrians.
- The HUD is plain DOM, not Vue, because it changes every frame. It takes no pointer events. With a mouse the
  map is bottom left and the speed bottom right; after the first touch both move to the top left.
- The minimap turns with the car and draws each nearby block once into a tile, at most one tile per frame.
  The red line is the city border. `WorldApi.landmarks` are shown as signs while they are inside the map's circle.
- `HudApi.map` takes one route line and markers for the minimap. One module at a time uses it: the taxi, or a race.
- `web/src/navigation` finds ways for the player. `RoadMap` remembers the roads of every block seen so far, also of
  unloaded ones. `RouteField` searches once per target; a route from anywhere is then cheap enough for every frame.
  The taxi stays on its route while the car is within 5 m of that carriageway, because at a fork the closest road is
  often the wrong branch. It obeys one-way streets, and there are no turn restrictions in the data.
- `ctx.weather` is plain numbers that change in place. World turns them into light, haze and wet roads, the
  vehicle multiplies its grip by `weather.grip`, and audio plays rain and thunder. Nobody else writes to it.
  `Weather.hold(kind)` keeps one kind at once, for a race, and `hold(null)` lets it change again.
- The weather changes by itself every 2.5 to 5.5 minutes. `?weather=rain` keeps one kind for the whole game
  (`clear`, `cloudy`, `rain`, `storm`, `fog`, `dust`). There is no snow, because the season is fixed: late spring.
- Audio only reads: `VehicleState`, `surfaceAt`, `ctx.weather`, `TrafficApi`. It finds the player's hits from
  jumps in the car's velocity. All samples are computed in `web/src/audio/samples.ts`; there are no sound files.
- Browsers allow sound only after a key or a touch, so the game is silent until then. It is also silent in a
  hidden tab.
- `web/src/account` talks to the server and `web/src/ui` is the menu (Vue). Neither runs in the frame loop: `App.vue`
  calls `game.setCar` when the player's current car or its colour changes and reads `game.metresDriven` every 30 s.
- The menu is a modal `<dialog>`, opened by its button or Escape. It stops `keydown` but lets `keyup` through, so no
  pedal stays pressed. The game goes on behind it.
- Every collider sets its group with `collisionGroups()`.
- Traffic builds one graph from the loaded blocks and changes only what a new or freed block touches. Cars use
  roads from motorway to residential and living streets that are wide enough, not service roads.
- Cars follow lanes and reserve their way through a junction. A way is free when no crossing way is reserved,
  the light allows it, nobody with priority is close, and there is room behind the junction.
- Signals of the map within 75 m of each other are one junction with one plan. A light is a pure function of
  time and the smallest node id of the junction, so every player can compute the same one.
- A traffic car is kinematic until something is about to hit it. Then it becomes a dynamic body, and when it has
  come to rest upright it drives back to its lane.
- Number plates begin with 00, which is no region's code, so none belongs to a real car (`vehicle/model/plate.ts`). A traffic
  car gets its number from the seed of the traffic and its turn, and the shader writes it.
- Traffic draws two models per type of car, fine up to 42 m (times `quality.propDistance`). The simple one throws the
  shadow of both, and cars out of sight are only in the shadow pass.
- Pedestrians have no colliders. They react to the player's position and speed, and cars brake for them.
- Cars and people appear and disappear out of sight or far away. Their number follows the hour, the weather and the level of graphics;
  touch devices get about half. Limits are in `traffic/index.ts`.
- `TrafficApi.setActive(false)` empties the streets for a race. Traffic lights go on.
- Extra debug lines: `ctx.debug.set('Blocks', 9)`.

A module that is still a placeholder is marked PLACEHOLDER and can be replaced alone. `?city=sandbox` has blocks with every record type.

## 7. Taxi

T starts and ends work, E accepts, X refuses or gives up; the panel has the same buttons. An order goes
searching -> offer (20 s) -> pickup -> boarding -> ride -> receipt. `Shift` in `web/src/taxi/shift.ts` has all the
rules and draws nothing.

- A stop is on the right side of the street. The car has to stand within 8 m of it. Streets wider than 10 m are
  entered from that side only.
- `TaxiLedger` in `web/src/contracts/taxi.ts` is the only way to money and stars: it gets a `RideReport` and answers
  with a `RideReceipt`. `web/src/account/taxiLedger.ts` books the rides of a signed-in player on the server and
  gives those of a guest to `localLedger.ts`, which keeps them in `localStorage`. A ride stays where it began. `begin` is called when the passenger gets in, `finish` once at the end, also for an abandoned
  ride. Nothing in the fare or the stars is random; only the choice of passenger and stops is.
- `fare.ts` is integer arithmetic only, so the server can repeat it exactly:
  - fare = (6000 + 3000 per km + 500 per expected minute) x rate, down to a multiple of 500 so'm. The distance is the
    planned one, not the driven one. The rate is 100 %, +20 from 22:00 to 6:00, +15 in rain, storm, fog or dust.
  - 5 stars, less 0.75 per hit, 0.1 per second of rough driving after the first 6 s (1.5 at most), 0.04 per second more
    than 10 km/h over the limit (1 at most) and 0.2 per tenth of the expected time of delay (2 at most), rounded, never
    under 1. The tip is 15 % for 5 stars and 5 % for 4.
  - A ride that the player ends early pays nothing and gets 1 star.
- `TaxiApi.setActive(false)` is for other modes such as races: the taxi disappears, frees the minimap overlay and books
  nothing.
- The rating is the average of the last 50 rides.
- The server (`game.server.taxi`) takes its own time from `begin` to `finish`, computes fare, stars and tip itself and
  pays once per ride id. `api/taxi-fares.json` has examples that tests of both sides check, so change both formulas
  together. `Plausibility.java` refuses impossible orders and rides faster than any car; the game offers no ride with a detour above 2900 m; `web/test/taxi.test.ts` checks
  that no city's orders come near those limits.
- What the server still has to believe: seconds driven, hits, rough and speeding seconds, that the order was really
  offered, and the night and weather rate. A cheater can therefore earn several times more than an honest driver.

## 8. Budgets

| Budget | Limit | Checked by |
| --- | --- | --- |
| Draw calls per frame | 300, on Ultra 600 | debug panel |
| Triangles per frame | 1 000 000, on Ultra 2 500 000 | debug panel |
| 1% low on Ultra | at least 60 FPS on the owner's RTX 4060 Ti | by hand |
| First load, gzip | 10 MB: the app, the manifest and the nine largest blocks | build |
| Files only for Ultra, gzip | 30 MB, loaded only when Ultra is chosen | build |

Rapier's WebAssembly takes about 1.6 MB of the first load.

## 9. Server

Java 21, Spring Boot, PostgreSQL, Flyway. `/actuator/health` tells whether it runs. Settings:

| Variable | Meaning |
| --- | --- |
| `DB_URL`, `DB_USER`, `DB_PASSWORD` | the database, by default the one of `compose.yaml` |
| `FORWARD_HEADERS` | `native` behind a proxy that tells the player's address and https |
| `WEB_FILES` | folder of the built game as a URL that ends with `/`. Then the server also serves the game |
| `SERVER_ADDRESS`, `SERVER_PORT` | where to listen, by default port 8080 of every network |

- `api/openapi.yaml` is the contract. `npm run api` writes `web/src/contracts/api.ts` from it. Server tests check
  every answer against it and that no operation is missing on either side.
- In development Vite sends `/api` to `localhost:8080`. Everywhere else the server has `WEB_FILES`. Either way the page, the
  API and the WebSocket have one origin.
- Files with a hash in their address (`/assets`, blocks) may be kept forever, all others are asked for each time.
- Behind a proxy the cookie is `Secure` when the player came over https, the login limit counts the last address of
  `X-Forwarded-For` that is not a private one, and a WebSocket needs an `Origin` with the same scheme, host and port as
  the page (`BehindProxyTest`). So the port must be reachable by the proxy only: anybody else could claim any address.
- The game works without the server and without an account. Then nothing is saved.
- An account is a nickname and a password. There is no e-mail, so a forgotten password cannot be restored yet.
- A session is a random token in an HttpOnly cookie for 60 days. The database has only its hash.
  `Sessions.find` gives the account of a token, also for other transports.
- Every request that is not a GET needs the header `X-Game-Client`, which other sites cannot send. A WebSocket
  handshake cannot carry it, so there the `Origin` has to be checked instead.
- Money is whole so'm and changes only in `Wallet.change`, which writes an entry in the same transaction. An entry is
  unique by its kind and subject, so nothing is paid twice.
- `CarCatalogue` has ids and prices; `web/src/vehicle/cars.ts` has how the cars drive. A new car needs both.
- Colours are free. `PUT /api/garage/{carId}/paint` saves one for an own car, and `Profile.paints` has only the cars that were
  painted. A guest's colours are in `localStorage` (`account/localPaints.ts`) and do not move into an account. A new colour
  needs `openapi.yaml`, `PaintCatalogue` and `paints.ts`.
- Distance driven is reported by the client as a growing total for each time the game is opened. The server cuts off
  what exceeds 70 m/s. No money depends on it.
- The build copies `cities/*.json`, so the server knows a new city after it is built again.
- Tests use the schema `game_test` of the local database.

### On the internet

- `npm run share` (`tools/src/share.ts`) builds everything, starts the server on a free port of 127.0.0.1 and opens a
  Cloudflare quick tunnel to that port, with a QR code in the terminal. It is for tests: the address changes every time, and
  Cloudflare gives no guarantee and allows 200 requests at once. Before it builds anything it
  checks Java, cloudflared and the database (`share/needs.ts`) and lists all that is missing.
- It looks for a JDK 21 or later itself: `JAVA_HOME`, `PATH`, then `~/.jdks` and Program Files. Maven and the server get it
  as their own `JAVA_HOME`; the one of the system stays as it is.
- The database is the one of `DB_URL` or, without it, `game` on port 5432. When that cannot be used, Windows gets a
  PostgreSQL of our own (`share/portable.ts`): programs from npm, a free port of 127.0.0.1, a random password, and data in
  `data/postgres`, which git ignores and which stays for the next time. Deleting that folder deletes all accounts in it.
  Other systems get the SQL for the missing user or database instead. No other PostgreSQL is ever changed, except by the
  server's migrations in a database that is empty or ours.
- `server/Dockerfile` builds one image with the server and the game. `compose.prod.yaml` runs it with PostgreSQL and limits of
  memory and CPU. It publishes one port, on the machine itself; https is the task of a proxy in front of it. Nothing is
  deployed.

## 10. Online race

`web/src/race` is the client and `game.server.race` the server, joined by a WebSocket at `/api/race`. The messages are
`RaceClientMessage` and `RaceServerMessage` in `api/openapi.yaml`.

- A room has up to 10 cars. Its oldest player is the host, who chooses the circuit and the number of bots and starts.
  An open room is in everybody's list, a closed one is found by its code only. Rooms live in memory: a restart of the
  server ends them, and there can be only one server.
- `RaceHall` owns everything in one thread. Nothing there may wait for the network or the database.
- Guests can race. Only an account gets a prize.
- Each browser simulates its own car and reports it 15 times a second. The server does not know the buildings; it checks
  the city border, that the car is never more than 120 m ahead of 70 m/s, and that gates are passed in order and in the
  right direction. It alone decides about gates, order, times and prizes. A whole race faster than `Track.IMPOSSIBLE`
  does not count. So a cheat can still win with a script that drives well, but not by jumping or flying.
- Bots are driven by the server along the line of the route, without physics. Nothing can stop them.
- Racers pass through each other, because every browser sees the others a moment late and would feel hits that did not
  happen for the other one.
- The first player at the finish gives the others 60 s. Bots still on the way then get the time they would have needed.
- A prize is 4 000 so'm for each signed-in player behind who has finished and 1 500 for any other car behind, times the
  length of the race divided by 3 km. The wallet entry has the kind `race` and the id of the run.
- Weather and hour come from the server, so all have the same grip and the same light.
- Whoever loses the connection keeps the seat in the room for 3 minutes after the last sign of life, also as the host and when
  nobody else is there, and the place in a running race for 30 s. `RaceRoom.seat` is the secret for `resume`, which works
  only for the same account. A race that starts meanwhile starts without the absent player.

In the browser:

- `session.ts` holds the connection and what the menu shows (Vue refs, changed by a few messages a minute). What
  changes every frame goes from it to `RaceApi` in the game, past Vue. `?room=CODE` in the address joins that room.
- The browser is connected only while the race tab is open or the player is in a room.
- When the connection breaks, `session.ts` takes the seat again by itself. The car is held until then. Phones often do not
  tell that they have cut a connection, so the game asks the server when its page comes into view (`wake`). `seat.ts`
  keeps the seat in `sessionStorage`, because phones also throw whole pages away and load them again.
- `ServerClock` learns the server's time from the quickest pings. The start, the times and the positions use it.
- Rivals are shown 180 ms in the past, between two known places. Without news they drive straight on for a short time.
- From `begin` to `end` the race turns off traffic and the taxi, holds the weather and uses the minimap. `end` gives
  everything back, also when the player does not get back into the race.
