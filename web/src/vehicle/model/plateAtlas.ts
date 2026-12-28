import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter } from 'three';
import { GLYPHS, LETTERS, PLATE, SIGNS, SIGN_WIDTH } from './plate';

const COLUMNS = 8;
const ROWS = 5;
const CELL = { w: 32, h: 64 };

/** All signs of number plates, white on black: ten digits, then the letters. */
export function createPlateAtlas(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = COLUMNS * CELL.w;
  canvas.height = ROWS * CELL.h;
  const g = canvas.getContext('2d')!;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = '#fff';
  g.lineCap = 'square';
  const scale = CELL.h / PLATE.height;
  g.lineWidth = SIGNS.stroke * scale;
  const half = (SIGNS.height / 2) * scale;
  [...`0123456789${LETTERS}`].forEach((sign, i) => {
    const left = ((i % COLUMNS) + (1 - SIGN_WIDTH) / 2) * CELL.w;
    const middle = (Math.floor(i / COLUMNS) + 0.5) * CELL.h;
    for (const [x0, y0, x1, y1] of GLYPHS[sign]!) {
      g.beginPath();
      g.moveTo(left + x0 * SIGN_WIDTH * CELL.w, middle + (1 - y0) * half);
      g.lineTo(left + x1 * SIGN_WIDTH * CELL.w, middle + (1 - y1) * half);
      g.stroke();
    }
  });
  const atlas = new CanvasTexture(canvas);
  atlas.minFilter = LinearMipmapLinearFilter;
  atlas.magFilter = LinearFilter;
  atlas.anisotropy = 4;
  return atlas;
}

/** Share of ink at a place on the plate, 0..1 from its lower left corner. `number` as in plateOf. */
export const PLATE_INK = /* glsl */ `
uniform sampler2D uPlateAtlas;
float plateInk( vec2 at, float number ) {
  const int L = ${LETTERS.length};
  float x = ( at.x * ${PLATE.width.toFixed(4)} - ${SIGNS.first.toFixed(4)} ) / ${SIGNS.cell.toFixed(5)};
  int place = int( floor( x ) );
  // The slope of the whole plate: that of a single cell jumps at its edges.
  vec2 size = vec2( ${(1 / COLUMNS).toFixed(4)}, ${(1 / ROWS).toFixed(4)} );
  vec2 dx = dFdx( vec2( x, at.y ) ) * size, dy = dFdy( vec2( x, at.y ) ) * size;
  int n = int( number + 0.5 );
  int digits = ( n / ( L * L ) ) % 1000;
  int sign = place < 2 ? 0
    : place == 2 ? 10 + n / ( L * L * 1000 )
    : place == 3 ? digits / 100
    : place == 4 ? ( digits / 10 ) % 10
    : place == 5 ? digits % 10
    : place == 6 ? 10 + ( n / L ) % L : 10 + n % L;
  vec2 cell = vec2( float( sign % ${COLUMNS} ), float( ${ROWS - 1} - sign / ${COLUMNS} ) );
  float ink = textureGrad( uPlateAtlas, ( cell + vec2( fract( x ), clamp( at.y, 0.0, 1.0 ) ) ) * size, dx, dy ).r;
  return place < 0 || place >= ${SIGNS.count} ? 0.0 : ink;
}`;
