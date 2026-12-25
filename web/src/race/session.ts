import type { ShallowRef } from 'vue';
import { shallowRef } from 'vue';
import type { components } from '../contracts/api';
import type { RaceApi, RaceClientMessage, RaceLobby, RaceResult, RaceRoom, RaceServerMessage } from '../contracts/race';
import { ServerClock } from './serverClock';

export type RaceProblem = components['schemas']['RaceProblem']['code'];
export type RaceStatus = 'closed' | 'connecting' | 'open' | 'lost';
type Settings = Pick<RaceRoom, 'raceId' | 'bots' | 'open'>;

const PING_EVERY = 5_000;
/** Pings right after connecting, for a good first look at the server's clock. */
const FIRST_PINGS = 5;
const FIRST_PING_GAP = 150;

/** The connection to the race server and what the menu shows of it. */
export interface RaceSession {
  readonly status: Readonly<ShallowRef<RaceStatus>>;
  /** Null while the player is in a room. */
  readonly lobby: Readonly<ShallowRef<RaceLobby | null>>;
  readonly room: Readonly<ShallowRef<RaceRoom | null>>;
  /** Of the last race in this room. */
  readonly results: Readonly<ShallowRef<readonly RaceResult[] | null>>;
  readonly problem: Readonly<ShallowRef<RaceProblem | null>>;
  /** True from the host's click until the results. */
  readonly racing: Readonly<ShallowRef<boolean>>;
  /** Connects unless it is connected already. */
  open(): void;
  /** Disconnects unless the player is in a room. */
  rest(): void;
  /** For another account: guests and accounts are told apart when the connection opens. */
  reopen(): void;
  create(settings: Settings): void;
  /** Can be called before the connection is open. */
  join(code: string): void;
  change(settings: Settings): void;
  leave(): void;
  begin(): void;
  carChanged(): void;
  dispose(): void;
}

export interface RaceSessionOptions {
  readonly cityId: string;
  /** The race in the running game. */
  readonly game: Pick<RaceApi, 'begin' | 'positions' | 'moveBack' | 'closing' | 'end'>;
  readonly connect?: () => WebSocket;
}

export function createRaceSession({ cityId, game, connect = openSocket }: RaceSessionOptions): RaceSession {
  const status = shallowRef<RaceStatus>('closed');
  const lobby = shallowRef<RaceLobby | null>(null);
  const room = shallowRef<RaceRoom | null>(null);
  const results = shallowRef<readonly RaceResult[] | null>(null);
  const problem = shallowRef<RaceProblem | null>(null);
  const racing = shallowRef(false);

  let socket: WebSocket | null = null;
  let clock = new ServerClock();
  let timers: ReturnType<typeof setTimeout>[] = [];
  let wantedRoom: string | null = null;

  const send = (message: RaceClientMessage): void => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const ping = (): void => send({ type: 'ping', at: performance.now() });
  const now = (): number => clock.at(performance.now());

  const endRace = (): void => {
    if (!racing.value) return;
    racing.value = false;
    game.end();
  };

  const receive = (message: RaceServerMessage): void => {
    switch (message.type) {
      case 'positions':
        if (racing.value) game.positions(message.cars);
        return;
      case 'pong':
        clock.sample(message.at, performance.now(), message.now);
        return;
      case 'moved':
        if (racing.value) game.moveBack(message);
        return;
      case 'closing':
        if (racing.value) game.closing(message.at);
        return;
      case 'lobby':
        endRace();
        room.value = null;
        results.value = null;
        lobby.value = message;
        if (wantedRoom !== null) send({ type: 'join', code: wantedRoom });
        wantedRoom = null;
        return;
      case 'room':
        lobby.value = null;
        problem.value = null;
        room.value = message;
        return;
      case 'start':
        if (!room.value) return;
        results.value = null;
        racing.value = true;
        game.begin(message, { me: room.value.you, now, report: (state) => send({ type: 'state', ...state }) });
        return;
      case 'results':
        endRace();
        results.value = message.entries;
        return;
      case 'problem':
        problem.value = message.code;
    }
  };

  const drop = (next: RaceStatus): void => {
    for (const timer of timers) clearInterval(timer);
    timers = [];
    const old = socket;
    socket = null;
    old?.close();
    endRace();
    lobby.value = room.value = results.value = null;
    status.value = next;
  };

  const open = (): void => {
    if (socket) return;
    status.value = 'connecting';
    problem.value = null;
    clock = new ServerClock();
    const opened = connect();
    socket = opened;
    opened.onopen = () => {
      if (socket !== opened) return;
      status.value = 'open';
      send({ type: 'hello', cityId });
      for (let i = 0; i < FIRST_PINGS; i++) timers.push(setTimeout(ping, i * FIRST_PING_GAP));
      timers.push(setInterval(ping, PING_EVERY));
    };
    opened.onmessage = (event: MessageEvent<string>) => {
      if (socket === opened) receive(JSON.parse(event.data) as RaceServerMessage);
    };
    opened.onclose = () => {
      if (socket === opened) drop('lost');
    };
  };

  return {
    status,
    lobby,
    room,
    results,
    problem,
    racing,
    open,
    rest() {
      if (!room.value) drop('closed');
    },
    reopen() {
      if (!socket) return;
      drop('closed');
      open();
    },
    create: (settings) => ask({ type: 'create', ...settings }),
    join(code) {
      if (lobby.value) return ask({ type: 'join', code });
      wantedRoom = code;
      open();
    },
    change: (settings) => ask({ type: 'settings', ...settings }),
    leave: () => ask({ type: 'leave' }),
    begin: () => ask({ type: 'begin' }),
    carChanged: () => send({ type: 'car' }),
    dispose: () => drop('closed'),
  };

  function ask(message: RaceClientMessage): void {
    problem.value = null;
    send(message);
  }
}

function openSocket(): WebSocket {
  return new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/race`);
}
