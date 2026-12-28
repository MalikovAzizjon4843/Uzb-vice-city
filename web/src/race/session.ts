import type { ShallowRef } from 'vue';
import { shallowRef } from 'vue';
import type { components } from '../contracts/api';
import type { RaceApi, RaceClientMessage, RaceLobby, RaceResult, RaceRoom, RaceServerMessage } from '../contracts/race';
import type { Seat, SeatStore } from './seat';
import { browserSeat } from './seat';
import { ServerClock } from './serverClock';

export type RaceProblem = components['schemas']['RaceProblem']['code'];
/** `returning`: the connection broke, the seat in the room is kept, and the game tries to get back to it. */
export type RaceStatus = 'closed' | 'connecting' | 'open' | 'returning' | 'lost';
type Settings = Pick<RaceRoom, 'raceId' | 'bots' | 'open'>;

const PING_EVERY = 5_000;
/** Pings right after connecting, for a good first look at the server's clock. */
const FIRST_PINGS = 5;
const FIRST_PING_GAP = 150;
/** A ping without any answer for this long means that the connection is dead, though the browser has not noticed. */
const SILENCE = 12_000;
/** The same right after the page came back into view, when it is likely. */
const WAKE_SILENCE = 3_000;
/** Pauses between attempts to get back: this, then twice as long each time up to the longest. */
const FIRST_PAUSE = 500;
const LONGEST_PAUSE = 5_000;
const CONNECT_LIMIT = 10_000;
/** The server keeps the seat this long. */
const SEAT_KEPT = 180_000;
/** The server's word for "this seat is used by another page now". */
const TAKEN_OVER = 4001;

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
  /** After a reload: takes the seat that this tab had a moment ago. False when there was none. */
  restore(): boolean;
  /** The page is in view again. Phones cut connections in the background without telling. */
  wake(): void;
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
  readonly game: Pick<RaceApi, 'begin' | 'positions' | 'moveBack' | 'closing' | 'setConnected' | 'end'>;
  readonly connect?: () => WebSocket;
  readonly store?: SeatStore;
}

export function createRaceSession({ cityId, game, connect = openSocket, store = browserSeat() }: RaceSessionOptions): RaceSession {
  const status = shallowRef<RaceStatus>('closed');
  const lobby = shallowRef<RaceLobby | null>(null);
  const room = shallowRef<RaceRoom | null>(null);
  const results = shallowRef<readonly RaceResult[] | null>(null);
  const problem = shallowRef<RaceProblem | null>(null);
  const racing = shallowRef(false);

  let socket: WebSocket | null = null;
  const clock = new ServerClock();
  let timers: ReturnType<typeof setTimeout>[] = [];
  let wantedRoom: string | null = null;
  let seat: Seat | null = null;
  /** When the connection broke, by Date, which goes on while a phone sleeps. Null when all is well. */
  let brokenAt: number | null = null;
  let attempts = 0;
  /** When the first ping that nobody has answered yet was sent. */
  let unanswered: number | null = null;
  /** Messages received so far. */
  let heard = 0;

  const send = (message: RaceClientMessage): void => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const ping = (): void => {
    unanswered ??= performance.now();
    if (seat) store.save(seat);
    send({ type: 'ping', at: performance.now() });
  };
  const forgetSeat = (): void => {
    seat = null;
    store.save(null);
  };
  const now = (): number => clock.at(performance.now());

  const endRace = (): void => {
    if (!racing.value) return;
    racing.value = false;
    game.end();
  };

  const receive = (message: RaceServerMessage): void => {
    unanswered = null;
    heard++;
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
        forgetSeat();
        arrived();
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
        seat = { cityId, code: message.code, secret: message.seat };
        store.save(seat);
        arrived();
        // The race went on without the player, or is over.
        if (!message.racing) endRace();
        else if (racing.value) game.setConnected(true);
        return;
      case 'start':
        // It comes again after a broken connection. Only a page that was loaded again needs it then.
        if (!room.value || racing.value) return;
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

  const arrived = (): void => {
    status.value = 'open';
    brokenAt = null;
    attempts = 0;
  };

  const hangUp = (): void => {
    for (const timer of timers) clearInterval(timer);
    timers = [];
    unanswered = null;
    const old = socket;
    socket = null;
    old?.close();
  };

  const drop = (next: RaceStatus): void => {
    hangUp();
    forgetSeat();
    brokenAt = null;
    attempts = 0;
    endRace();
    lobby.value = room.value = results.value = null;
    status.value = next;
  };

  /** The connection broke. With a seat in a room the player gets back by itself. */
  const broken = (): void => {
    if (!seat) return drop('lost');
    hangUp();
    brokenAt ??= Date.now();
    if (Date.now() - brokenAt > SEAT_KEPT) return drop('lost');
    status.value = 'returning';
    if (racing.value) game.setConnected(false);
    timers.push(setTimeout(dial, Math.min(LONGEST_PAUSE, FIRST_PAUSE * 2 ** attempts++)));
  };

  const open = (): void => {
    if (socket || seat) return;
    status.value = 'connecting';
    problem.value = null;
    dial();
  };

  const dial = (): void => {
    hangUp();
    clock.startAgain();
    const opened = connect();
    socket = opened;
    timers.push(
      setTimeout(() => {
        if (opened.readyState === WebSocket.CONNECTING) broken();
      }, CONNECT_LIMIT),
    );
    opened.onopen = () => {
      if (socket !== opened) return;
      if (seat) send({ type: 'resume', cityId, code: seat.code, seat: seat.secret });
      else {
        status.value = 'open';
        send({ type: 'hello', cityId });
      }
      for (let i = 0; i < FIRST_PINGS; i++) timers.push(setTimeout(ping, i * FIRST_PING_GAP));
      timers.push(
        setInterval(() => {
          if (unanswered !== null && performance.now() - unanswered > SILENCE) broken();
          else ping();
        }, PING_EVERY),
      );
    };
    opened.onmessage = (event: MessageEvent<string>) => {
      if (socket === opened) receive(JSON.parse(event.data) as RaceServerMessage);
    };
    opened.onclose = ({ code }) => {
      if (socket !== opened) return;
      if (code === TAKEN_OVER) drop('lost');
      else broken();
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
    restore() {
      seat = store.load();
      if (seat?.cityId !== cityId) seat = null;
      if (!seat) return false;
      status.value = 'returning';
      brokenAt = Date.now();
      dial();
      return true;
    },
    wake() {
      if (status.value === 'returning') {
        attempts = 0;
        return dial();
      }
      if (!socket) return;
      const asked = socket;
      const before = heard;
      unanswered = null;
      ping();
      timers.push(
        setTimeout(() => {
          if (socket === asked && heard === before) broken();
        }, WAKE_SILENCE),
      );
    },
    rest() {
      if (!room.value && !seat) drop('closed');
    },
    reopen() {
      if (!socket && !seat) return;
      hangUpForGood();
      open();
    },
    create: (settings) => ask({ type: 'create', ...settings }),
    join(code) {
      if (lobby.value) return ask({ type: 'join', code });
      wantedRoom = code;
      open();
    },
    change: (settings) => ask({ type: 'settings', ...settings }),
    leave() {
      if (status.value === 'open') return ask({ type: 'leave' });
      hangUpForGood();
      open();
    },
    begin: () => ask({ type: 'begin' }),
    carChanged: () => send({ type: 'car' }),
    dispose: hangUpForGood,
  };

  /** The server must not keep the seat for a player who does not want it. */
  function hangUpForGood(): void {
    if (seat) send({ type: 'leave' });
    drop('closed');
  }

  function ask(message: RaceClientMessage): void {
    problem.value = null;
    send(message);
  }
}

function openSocket(): WebSocket {
  return new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/race`);
}
