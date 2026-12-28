import type { WebGLRenderer } from 'three';

/** Not in the type declarations. */
interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

const KEPT = 60;

/** How long the graphics card works on parts of a frame. Answers come some frames later. Chrome only. */
export class GpuClock {
  readonly #gl: WebGL2RenderingContext;
  readonly #ext: TimerExtension | null;
  readonly #waiting: { readonly label: string; readonly query: WebGLQuery }[] = [];
  readonly #times = new Map<string, number[]>();

  constructor(renderer: WebGLRenderer) {
    this.#gl = renderer.getContext() as WebGL2RenderingContext;
    this.#ext = this.#gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
  }

  /** Calls must not be nested. */
  measure(label: string, draw: () => void): void {
    const ext = this.#ext, gl = this.#gl;
    const query = ext && this.#waiting.length < 200 ? gl.createQuery() : null;
    if (!ext || !query) return draw();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    draw();
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    this.#waiting.push({ label, query });
  }

  /** Mean milliseconds of each part over the last frames. */
  read(): ReadonlyMap<string, number> {
    const gl = this.#gl;
    // When the card changed its speed, none of the open answers is right.
    const broken = this.#ext !== null && Boolean(gl.getParameter(this.#ext.GPU_DISJOINT_EXT));
    while (this.#waiting.length > 0 && (broken || gl.getQueryParameter(this.#waiting[0]!.query, gl.QUERY_RESULT_AVAILABLE))) {
      const { label, query } = this.#waiting.shift()!;
      if (!broken) {
        const times = this.#times.get(label) ?? [];
        times.push((gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6);
        if (times.length > KEPT) times.shift();
        this.#times.set(label, times);
      }
      gl.deleteQuery(query);
    }
    return new Map([...this.#times].map(([label, times]) => [label, times.reduce((a, b) => a + b, 0) / times.length]));
  }

  /** Forgets the parts, for example when another level draws others. */
  clear(): void {
    this.#times.clear();
  }
}
