import type { FlatPoints } from '../contracts/geo';
import type { BlockPayload } from './build/payload';
import type { WorkerReply, WorkerRequest } from './blockWorker';

export interface BlockLoader {
  load(url: string): Promise<BlockPayload>;
  dispose(): void;
}

interface Waiting {
  resolve(payload: BlockPayload): void;
  reject(error: Error): void;
}

/** Fetches, decodes and builds blocks in a Web Worker. Buildings inside of `replaced` are left out. */
export function createBlockLoader(replaced: readonly FlatPoints[]): BlockLoader {
  const worker = new Worker(new URL('./blockWorker.ts', import.meta.url), { type: 'module' });
  const waiting = new Map<number, Waiting>();
  let nextId = 0;
  let broken: Error | null = null;

  const failAll = (error: Error): void => {
    broken = error;
    for (const w of waiting.values()) w.reject(error);
    waiting.clear();
  };
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerReply>) => {
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if ('error' in data) w?.reject(new Error(data.error));
    else w?.resolve(data.payload);
  });
  worker.addEventListener('error', (e) => failAll(new Error(`Block worker failed: ${e.message}`)));

  return {
    load: (url) =>
      new Promise((resolve, reject) => {
        if (broken) return reject(broken);
        const id = nextId++;
        waiting.set(id, { resolve, reject });
        worker.postMessage({ id, url: new URL(url, document.baseURI).href, replaced } satisfies WorkerRequest);
      }),
    dispose() {
      worker.terminate();
      failAll(new Error('The world was disposed'));
    },
  };
}
