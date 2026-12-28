import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RaceCarPosition, RaceClientMessage, RaceRoute, RaceServerMessage, RaceStart } from '../src/contracts';
import { countdown, raceTime } from '../src/race/readout';
import { DELAY, Rival } from '../src/race/rival';
import { ServerClock } from '../src/race/serverClock';
import type { RaceSession } from '../src/race/session';
import type { Seat, SeatStore } from '../src/race/seat';
import { browserSeat } from '../src/race/seat';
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
  const game = { begin: vi.fn(), positions: vi.fn(), moveBack: vi.fn(), closing: vi.fn(), setConnected: vi.fn(), end: vi.fn() };
  let kept: Seat | null;
  const store: SeatStore = { load: () => kept, save: (seat) => void (kept = seat) };
  let socket: WebSocket;
  let session: RaceSession;

  const hear = (message: RaceServerMessage): void => socket.onmessage!({ data: JSON.stringify(message) } as MessageEvent);
  const room = (running = false, racing = running): RaceServerMessage => ({
    type: 'room', code: 'ABCDE', you: 1, seat: 'secret', host: 1, raceId: route.id, bots: 1, open: true, running, racing, away: [],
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
    kept = null;
    session = createRaceSession({
      cityId: 'sandbox',
      game,
      store,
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

  const RESUME = { type: 'resume', cityId: 'sandbox', code: 'ABCDE', seat: 'secret' };
  const breaks = (code = 1006): void => socket.onclose!({ code } as CloseEvent);
  const answers = (): void => void socket.onopen!(new Event('open'));
  /** Connected and in a room. */
  const sit = (running = false): void => {
    session.open();
    answers();
    hear(room(running));
    if (running) hear(start);
  };

  it('is lost at once when the player was in no room', () => {
    session.open();
    answers();
    hear(lobby);
    breaks();
    expect(session.status.value).toBe('lost');
    const before = sent.length;
    vi.advanceTimersByTime(60_000);
    expect(sent.length).toBe(before);
  });

  it('gets back to its seat by itself and keeps the room in sight', () => {
    sit();
    breaks();
    expect([session.status.value, session.room.value?.code]).toEqual(['returning', 'ABCDE']);
    sent.length = 0;
    // The first attempt fails as well.
    vi.advanceTimersByTime(600);
    breaks();
    vi.advanceTimersByTime(1100);
    answers();
    expect(sent[0]).toEqual(RESUME);
    hear(room());
    expect(session.status.value).toBe('open');
  });

  it('holds the car while a race is cut off and goes on with the same race', () => {
    sit(true);
    breaks();
    expect(game.setConnected).toHaveBeenLastCalledWith(false);
    expect(game.end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    answers();
    hear(room(true));
    hear(start);
    expect(game.setConnected).toHaveBeenLastCalledWith(true);
    expect(game.begin).toHaveBeenCalledOnce();
    expect(session.racing.value).toBe(true);
  });

  it('gives the city back when the race went on without the player', () => {
    sit(true);
    breaks();
    vi.advanceTimersByTime(600);
    answers();
    hear(room(true, false));
    expect(game.end).toHaveBeenCalledOnce();
    expect([session.racing.value, session.room.value?.code]).toEqual([false, 'ABCDE']);
  });

  it('gives up after three minutes', () => {
    sit(true);
    for (let t = 0; t < 200; t += 5) {
      breaks();
      vi.advanceTimersByTime(5000);
    }
    expect(session.status.value).toBe('lost');
    expect(game.end).toHaveBeenCalledOnce();
    expect(kept).toBeNull();
  });

  it('leaves the seat to another page that has taken it', () => {
    sit();
    breaks(4001);
    expect(session.status.value).toBe('lost');
  });

  it('notices after a sleep that the connection is dead', () => {
    sit();
    const asleep = socket;
    session.wake();
    vi.advanceTimersByTime(3600);
    expect(socket).not.toBe(asleep);
    answers();
    expect(sent.at(-1)).toEqual(RESUME);

    // And leaves one alone that answers.
    hear(room());
    const alive = socket;
    session.wake();
    hear({ type: 'pong', at: 0, now: 0 });
    vi.advanceTimersByTime(3600);
    expect(socket).toBe(alive);
  });

  it('takes its seat again after a reload, also in the middle of a race', () => {
    expect(session.restore()).toBe(false);
    kept = { cityId: 'elsewhere', code: 'ABCDE', secret: 'secret' };
    expect(session.restore()).toBe(false);
    kept = { cityId: 'sandbox', code: 'ABCDE', secret: 'secret' };
    expect(session.restore()).toBe(true);
    answers();
    expect(sent[0]).toEqual(RESUME);
    hear(room(true));
    hear(start);
    expect(game.begin).toHaveBeenCalledOnce();
  });

  it('gives the seat back when the player leaves on purpose', () => {
    sit();
    session.dispose();
    expect(sent.at(-1)).toEqual({ type: 'leave' });
    expect(kept).toBeNull();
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

it('remembers a seat for three minutes', () => {
  vi.useFakeTimers();
  const kept = new Map<string, string>();
  const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  const store = browserSeat(() => storage as unknown as Storage);
  const seat = { cityId: 'sandbox', code: 'ABCDE', secret: 'secret' };
  expect(store.load()).toBeNull();
  store.save(seat);
  vi.advanceTimersByTime(170_000);
  expect(store.load()).toEqual(seat);
  vi.advanceTimersByTime(11_000);
  expect(store.load()).toBeNull();
  const broken = browserSeat(() => { throw new Error('no'); });
  broken.save(seat);
  expect(broken.load()).toBeNull();
  vi.useRealTimers();
});
