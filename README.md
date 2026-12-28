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

`npm run share` shows the game on a phone: it prints a temporary https address and its QR code. It needs
[cloudflared](https://developers.cloudflare.com/tunnel/get-started/) and a JDK 21 or later, which it finds by itself, and on
Windows it brings its own database if there is none (`data/postgres`). It says at once what is missing, and works until Ctrl+C. Whoever knows the address can play.

The server needs a JDK 21 and PostgreSQL: `npm run check:server`. Maven is downloaded by itself. For the database run
`docker compose up -d`, or in a PostgreSQL of your own `CREATE ROLE game LOGIN PASSWORD 'game';` and
`CREATE DATABASE game OWNER game;`.

- [docs/spec.md](docs/spec.md): how the parts fit together
- [docs/progress.md](docs/progress.md): what is done
- [docs/assets.md](docs/assets.md): data sources and licences

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
