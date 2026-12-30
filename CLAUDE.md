# Working in this repository

Browser 3D driving game on real city maps. Read `docs/spec.md` before changing how modules talk to
each other. Code, comments and commits are in English; text the player sees is in Uzbek.

## Commands

- `npm run dev`: the game. Add `?city=sandbox` for the test city, `?debug=1` for the stats panel.
- `npm run server`: accounts, garage and wallet on port 8080. Needs a JDK 21 and the database.
- `npm run share`: the whole game on one port, and a temporary https address to it for a phone. Needs cloudflared.
- `npm run api`: regenerate `web/src/contracts/api.ts` after changing `api/openapi.yaml`.
- `npm run check`: typecheck, test and build for `web/` and `tools/`.
- `npm run check:server`: the same for `server/`. Needs a JDK 21 and the database.
- The database is `docker compose up -d`, or a local PostgreSQL with a user and a database `game`, password `game`. Maven comes
  with the repository: `node server/maven.mjs <goals>` runs its wrapper on every system.
- `npm run sandbox`: regenerate the test city after changing the block format or its generator.
- `npm run sky -- file.hdr name`: make a sky for the Ultra level from a panorama. Needs ffmpeg.
- `python tools/blender/plants.py --sheet picture.png`: make the plants of the Ultra level again. Needs `pip install bpy==4.5.18 pillow`.
- `?time=18.2` keeps one hour of the day and `?weather=clear` one weather, for comparing pictures.

## Git

- Commit small, straight to `main`. No pull requests, no force-push, no history rewriting.
- Before every push: `git pull --rebase origin main`, then `npm run check`, and `npm run check:server`
  if `server/` changed. If anything fails, fix it first.
- On a conflict keep both sides' work.

## Who owns what

| Folder | Owner |
| --- | --- |
| `tools/`, `web/public/cities/` | converter |
| `web/src/world`, `web/src/picture`, `web/public/skies` | world streaming and rendering |
| `web/src/vehicle`, `web/src/camera` | driving, input, camera |
| `web/src/hud` | HUD and minimap |
| `server/`, `api/`, `web/src/account`, `web/src/ui` | backend and menu |
| `web/src/contracts`, `web/src/core`, `docs/spec.md` | shared |

Stay in your folder. A change to a shared one is its own commit, updates `docs/spec.md` when behaviour
changes, and is announced to the coordinator. `web/src/{world,vehicle,camera}/index.ts` keep exporting
`createWorld`, `createVehicle` and `createCamera`: `core/createGame.ts` already wires them together.

## Rules that tests enforce

- No real city id or name in code. Use `cityId` or `CityConfig`. (`tools/test/repoRules.test.ts`)
- The game's name and logo only in `web/src/config/brand.ts`. (same test)
- First load at most 10 MB. What only the Ultra level loads: at most 30 MB more, and only when Ultra is chosen.
  (`web/scripts/check-size.mjs`, part of the build)

## Rules that nothing enforces

- Low, medium and high: at most 300 draw calls and 1 million triangles per frame. Ultra: at most 600 and 2.5 million, and a
  1% low of at least 60 FPS on the owner's RTX 4060 Ti. The debug panel turns red above the limits of the level in use.
- FPS counts only when measured on the owner's computer. In the cloud the GPU line says SwiftShader:
  never report that number as a result.
- Do not call something done if it was not checked. Say what was not checked.
- "© OpenStreetMap contributors" stays visible on every screen.
- Never commit `.osm.pbf`. Keep downloads outside the repository.
- No code, models, textures or panoramas from other games, Yandex or Google. Car names are invented.
- Every outside asset or data source goes into `docs/assets.md` with its licence.
- Vue is for menus and HUD only. Nothing in the frame loop goes through Vue reactivity.

TypeScript stays on 6.0 until `vue-tsc` is confirmed to work with the native 7.x compiler.
