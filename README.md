# Uzb Vice City

A 3D driving game in the browser, on the real maps of cities in Uzbekistan.

Needs Node.js 24 or newer.

```sh
npm install
npm run dev          # http://localhost:5173
```

| Address | What it opens |
| --- | --- |
| `/` | the default city |
| `/?city=sandbox` | a small made-up city for development |
| `/?debug=1` | FPS, draw calls, triangles and memory |

| Control | Keys |
| --- | --- |
| Drive, brake and reverse, steer | W S A D or the arrows |
| Handbrake | Space |
| Back to the road | R |
| Sound on or off | M, or the button in the top right corner |
| Next camera | C; in the orbit view drag to turn, wheel to zoom |

Touch screens show their own buttons.

The server needs Java 21, Maven and PostgreSQL (`docker compose up -d`): `npm run check:server`.

- [docs/spec.md](docs/spec.md): how the parts fit together
- [docs/progress.md](docs/progress.md): what is done
- [docs/assets.md](docs/assets.md): data sources and licences

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
