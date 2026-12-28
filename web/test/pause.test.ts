import { describe, expect, it } from 'vitest';
import type { Pause } from '../src/ui/pause';
import { createPause } from '../src/ui/pause';

function make(phone: boolean, racing = false): { pause: Pause; calls: boolean[] } {
  const calls: boolean[] = [];
  return { pause: createPause({ phone, racing: () => racing, setPaused: (p) => calls.push(p) }), calls };
}

describe('pause', () => {
  it('waits for a tap on a phone', () => {
    const { pause, calls } = make(true);
    pause.hidden(true);
    pause.hidden(false);
    expect([calls, pause.waiting.value]).toEqual([[true], true]);
    pause.resume();
    expect([calls, pause.waiting.value]).toEqual([[true, false], false]);
  });

  it('goes on by itself on a computer, and on a phone during a race', () => {
    for (const { pause, calls } of [make(false), make(true, true)]) {
      pause.hidden(true);
      pause.hidden(false);
      expect([calls, pause.waiting.value]).toEqual([[true, false], false]);
    }
  });
});
