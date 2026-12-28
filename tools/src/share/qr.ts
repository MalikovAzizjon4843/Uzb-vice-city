import { encode } from 'uqr';

// Black on white in any colour scheme of the terminal: many phones do not read a light code on a dark ground.
const COLOURS = '\x1b[38;2;0;0;0m\x1b[48;2;255;255;255m';
const RESET = '\x1b[0m';

/** A QR code for the terminal. One character holds two dots, one above the other. */
export function qrLines(text: string): string[] {
  const { data } = encode(text, { border: 3 });
  const lines: string[] = [];
  for (let y = 0; y < data.length; y += 2) {
    const line = data[y]!.map((top, x) => {
      const bottom = data[y + 1]?.[x] ?? false;
      return top ? (bottom ? '█' : '▀') : bottom ? '▄' : ' ';
    });
    lines.push(COLOURS + line.join('') + RESET);
  }
  return lines;
}
