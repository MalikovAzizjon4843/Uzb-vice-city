/// <reference lib="webworker" />
import type { FlatPoints } from '../contracts/geo';
import { decodeBlock } from '../contracts/blockCodec';
import { buildBlock } from './build/buildBlock';
import type { BlockPayload } from './build/payload';
import { transferables } from './build/payload';

export interface WorkerRequest {
  readonly id: number;
  /** Absolute: a relative one would start at the worker's own file. */
  readonly url: string;
  /** Where landmarks stand, see buildBlock. */
  readonly replaced: readonly FlatPoints[];
}

export type WorkerReply =
  | { readonly id: number; readonly payload: BlockPayload }
  | { readonly id: number; readonly error: string };

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const { id, url, replaced } = event.data;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = buildBlock(decodeBlock(await response.arrayBuffer()), replaced);
    self.postMessage({ id, payload } satisfies WorkerReply, { transfer: transferables(payload) });
  } catch (error) {
    self.postMessage({ id, error: `${url}: ${String(error)}` } satisfies WorkerReply);
  }
});
