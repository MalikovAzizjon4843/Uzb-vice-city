import type { PaintId } from '../vehicle/paints';
import { isPaintId } from '../vehicle/paints';

const STORAGE_KEY = 'paints';

/** Car id to colour, only for cars whose colour was changed. */
export type Paints = Readonly<Record<string, PaintId>>;

/** The colours a guest chose, kept in this browser. */
export function createLocalPaints(storage: () => Pick<Storage, 'getItem' | 'setItem'> = () => localStorage) {
  return {
    read(): Paints {
      try {
        const json: unknown = JSON.parse(storage().getItem(STORAGE_KEY) ?? 'null');
        if (typeof json !== 'object' || json === null) return {};
        return Object.fromEntries(Object.entries(json).filter((e): e is [string, PaintId] => isPaintId(e[1])));
      } catch {
        return {};
      }
    },
    write(paints: Paints): void {
      try {
        storage().setItem(STORAGE_KEY, JSON.stringify(paints));
      } catch {
        // The browser blocks storage. The colours then last until the page is closed.
      }
    },
  };
}
