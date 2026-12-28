import type { WebGLRenderer } from 'three';
import type { FrameProbe } from '../core/createGame';
import type { QualityName } from '../contracts/quality';
import { BUDGETS } from './budget';
import { FrameStats } from './frameStats';
import { GpuClock } from './gpuClock';
import './debugPanel.css';

const REFRESH_MS = 250;
const MB = 1024 * 1024;

/** Chrome only. Other browsers do not report the JS heap. */
interface PerformanceWithMemory extends Performance {
  readonly memory?: { readonly usedJSHeapSize: number };
}

/** The ?debug=1 panel. Plain DOM, so that measuring costs almost nothing. */
export function createDebugPanel(host: HTMLElement): FrameProbe {
  const root = document.createElement('dl');
  root.className = 'debug-panel';
  host.append(root);

  const cells = new Map<string, HTMLElement>();
  const extra = new Map<string, string | number>();
  const stats = new FrameStats();
  let last: number | null = null;
  let shownAt = -Infinity;
  let clock: GpuClock | null = null, level: QualityName | null = null;

  const set = (label: string, value: string, over = false): void => {
    let cell = cells.get(label);
    if (!cell) {
      const term = document.createElement('dt');
      term.textContent = label;
      cell = document.createElement('dd');
      root.append(term, cell);
      cells.set(label, cell);
    }
    if (cell.textContent !== value) cell.textContent = value;
    cell.classList.toggle('over', over);
  };

  return {
    enabled: true,
    set: (label, value) => void extra.set(label, value),

    measure(renderer: WebGLRenderer, label: string, draw: () => void) {
      clock ??= new GpuClock(renderer);
      clock.measure(label, draw);
    },

    frame(renderer: WebGLRenderer, now: number, cpuMs: number, quality: QualityName) {
      // A hidden tab stops the loop. That gap is not a slow frame.
      if (last !== null && now - last < 1000) stats.add(now - last);
      last = now;
      if (now - shownAt < REFRESH_MS) return;
      const summary = stats.summary();
      if (!summary) return;
      shownAt = now;

      const budget = BUDGETS[quality];
      if (quality !== level) clock?.clear();
      level = quality;
      const { render, memory, programs } = renderer.info;
      const heap = (performance as PerformanceWithMemory).memory?.usedJSHeapSize;
      set('FPS', `${summary.fps.toFixed(0)} (1% low ${summary.low1.toFixed(0)})`);
      set('Frame', `${summary.frameMs.toFixed(1)} ms, CPU ${cpuMs.toFixed(1)} ms`);
      set('Draw calls', `${render.calls} / ${budget.drawCalls}`, render.calls > budget.drawCalls);
      set(
        'Triangles',
        `${render.triangles.toLocaleString('en')} / ${budget.triangles.toLocaleString('en')}`,
        render.triangles > budget.triangles,
      );
      set('JS heap', heap === undefined ? 'n/a' : `${(heap / MB).toFixed(1)} MB`);
      set('GPU objects', `${memory.geometries} geo, ${memory.textures} tex, ${programs?.length ?? 0} prog`);
      // Software renderers show up here, so a cloud number is never mistaken for a real one.
      set('GPU', gpuName(renderer));
      const parts = [...(clock?.read() ?? [])];
      if (parts.length > 0) set('GPU time', parts.map(([label, ms]) => `${label} ${ms.toFixed(2)}`).join(', ') + ' ms');
      for (const [label, value] of extra) set(label, String(value));
    },

    dispose: () => root.remove(),
  };
}

let cachedGpu: string | undefined;
function gpuName(renderer: WebGLRenderer): string {
  if (cachedGpu === undefined) {
    const gl = renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    cachedGpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }
  return cachedGpu;
}
