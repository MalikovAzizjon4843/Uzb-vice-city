import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RaceCarPosition, RaceClientMessage, RaceRoute, RaceServerMessage, RaceStart } from '../src/contracts';
import { countdown, raceTime } from '../src/race/readout';
import { DELAY, Rival } from '../src/race/rival';
import { ServerClock } from '../src/race/serverClock';
import type { RaceSession } from '../src/race/session';
import { createRaceSession } from '../src/race/session';
import { Track } from '../src/race/track';

const route = (JSON.parse(readFileSync(new URL('../../cities/routes/sandbox.json', import.meta.url), 'utf8')) as { races: RaceRoute[] }).races[0]!;

describe('ServerClock', () => {
  it('trusts the quickest answer', () => {
    const clock = new ServerClock();
    clock.sample(1000, 1400, 50_390);
    expect(clock.at(1400)).toBe(50_590);
    clock.sample(2000, 2020, 51_210);
    clock.sample(3000, 3900, 52_900);
    expect(clock.at(4000)).toBe(53_200);
  });
});

describe('Rival', () => {
  const news = (at: number, z: number, more: Partial<RaceCarPosition> = {}): RaceCarPosition => ({
    id: 2, at, x: 0, z, heading: 0, speed: 20, steer: 0, passed: 0, finished: false, ...more,
  });

  it('moves evenly between two places and ignores old news', () => {
    const rival = new Rival();
    rival.add(news(1000, 0));
    rival.add(news(1100, -2));
    rival.add(news(1050, 99));
    for (const [at, z] of [[1000, 0], [1025, -0.5], [1100, -2]] as const) {
      rival.show(at + DELAY);
      expect(rival.z).toBeCloseTo(z, 6);
    }
  });

  it('drives on without news, but not for ever', () => {
    const rival = new Rival();
    rival.add(news(1000, 0));
    rival.show(1100 + DELAY);
    expect(rival.z).toBeCloseTo(-2, 6);
    rival.show(9000 + DELAY);
    expect(rival.z).toBeCloseTo(-7, 6);
  });

  it('turns the short way through north', () => {
    const rival = new Rival();
    rival.add(news(1000, 0, { heading: 6.2 }));
    rival.add(news(1100, 0, { heading: 0.1 }));
    rival.show(1050 + DELAY);
    expect(Math.cos(rival.heading)).toBeGreaterThan(0.99);
  });
});

describe('Track', () => {
  it('knows the direction of the race everywhere on the line', () => {
    const track = new Track(route);
    for (let i = 0; i < track.count; i++) {
      const { heading, distance } = track.nearest(track.x(i), track.z(i));
      expect(distance).toBeLessThan(0.01);
      const dx = track.x(i + 1) - track.x(i), dz = track.z(i + 1) - track.z(i);
      expect(Math.sin(heading) * dx - Math.cos(heading) * dz).toBeGreaterThan(0);
    }
    // Far from the last place.
    const half = track.count >> 1;
    expect(track.nearest(track.x(half), track.z(half)).distance).toBeLessThan(0.01);
  });

  it('counts laps', () => {
    const track = new Track(route);
    const { laps, gates } = route;
    expect(track.gates).toBe(laps * gates.length);
    expect(track.lapAfter(0)).toBe(1);
    expect(track.lapAfter(gates.length)).toBe(2);
    expect(track.lapAfter(track.gates)).toBe(laps);
  });
});

it('writes times and counts down', () => {
  expect(raceTime(83_450)).toBe('1:23,4');
  expect(raceTime(600_000)).toBe('10:00,0');
  expect(raceTime(-50)).toBe('0:00,0');
  expect(countdown(5000, false)).not.toBe(countdown(5000, true));
  expect(['3', '1']).toEqual([countdown(2999, true), countdown(1, true)]);
  expect(countdown(-3000, true)).toBe('');
});

describe('race session', () => {
  const sent: RaceClientMessage[] = [];
  const game = { begin: vi.fn(), positions: vi.fn(), moveBack: vi.fn(), closing: vi.fn(), end: vi.fn() };
  let socket: WebSocket;
  let session: RaceSession;

  const hear = (message: RaceServerMessage): void => socket.onmessage!({ data: JSON.stringify(message) } as MessageEvent);
  const room = (running = false): RaceServerMessage => ({
    type: 'room', code: 'ABCDE', you: 1, host: 1, raceId: route.id, bots: 1, open: true, running,
    racers: [{ id: 1, name: 'Men', carId: 'lochin', bot: false }],
  });
  const lobby: RaceServerMessage = { type: 'lobby', cityId: 'sandbox', name: 'Men', races: [], rooms: [] };
  const start: RaceStart = {
    type: 'start', route, startsAt: 0, weather: 'rain', hour: 12, racers: [{ id: 1, name: 'Men', carId: 'lochin', bot: false }],
    grid: [{ x: 0, z: 0, heading: 0 }],
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    sent.length = 0;
    session = createRaceSession({
      cityId: 'sandbox',
      game,
      connect: () => {
        socket = { readyState: WebSocket.OPEN, send: (text: string) => sent.push(JSON.parse(text)), close: vi.fn() } as unknown as WebSocket;
        return socket;
      },
    });
  });

  it('joins the room of an invitation as soon as it can', () => {
    session.join('ABCDE');
    socket.onopen!(new Event('open'));
    expect(sent[0]).toEqual({ type: 'hello', cityId: 'sandbox' });
    hear(lobby);
    expect(sent.at(-1)).toEqual({ type: 'join', code: 'ABCDE' });
    hear(room());
    expect(session.room.value?.code).toBe('ABCDE');
    expect(session.lobby.value).toBeNull();
  });

  it('starts and ends the race in the game', () => {
    session.open();
    socket.onopen!(new Event('open'));
    hear(lobby);
    hear(room(true));
    hear(start);
    expect(game.begin).toHaveBeenCalledOnce();
    expect(session.racing.value).toBe(true);
    game.begin.mock.calls[0]![1].report({ at: 1, x: 2, z: 3, heading: 0, speed: 0, steer: 0 });
    expect(sent.at(-1)).toEqual({ type: 'state', at: 1, x: 2, z: 3, heading: 0, speed: 0, steer: 0 });
    hear({ type: 'results', entries: [] });
    expect(game.end).toHaveBeenCalledOnce();
    expect(session.results.value).toEqual([]);
    // Late news of the race that is over.
    hear({ type: 'positions', cars: [] });
    expect(game.positions).not.toHaveBeenCalled();
  });

  it('gives the city back when the connection breaks, and stops pinging', () => {
    session.open();
    socket.onopen!(new Event('open'));
    hear(room(true));
    hear(start);
    socket.onclose!({} as CloseEvent);
    expect(game.end).toHaveBeenCalledOnce();
    expect(session.status.value).toBe('lost');
    const before = sent.length;
    vi.advanceTimersByTime(60_000);
    expect(sent.length).toBe(before);
  });

  it('stays connected in a room when the menu closes, and only then', () => {
    session.open();
    socket.onopen!(new Event('open'));
    hear(room());
    session.rest();
    expect(session.status.value).toBe('open');
    hear(lobby);
    session.rest();
    expect(session.status.value).toBe('closed');
  });
});
