import type { components } from './api';
import type { GameSystem } from './game';
import type { TrafficCar } from './traffic';

type Schemas = components['schemas'];
export type RaceClientMessage = Schemas['RaceClientMessage'];
export type RaceServerMessage = Schemas['RaceServerMessage'];
export type RaceLobby = Schemas['RaceLobby'];
export type RaceRoom = Schemas['RaceRoom'];
export type RaceStart = Schemas['RaceStart'];
export type RaceRoute = Schemas['RaceRoute'];
export type RaceGate = Schemas['RaceGate'];
export type RaceCarPosition = Schemas['RaceCarPosition'];
export type RaceResult = Schemas['RaceResult'];
export type RaceState = Schemas['RaceState'];
export type RacePlace = Schemas['RacePlace'];

/** Owned by web/src/race: what a race does to the running game. The connection to the server is not its business. */
export interface RaceApi extends GameSystem {
  /**
   * Takes the player to the grid and holds the car there until the start. The streets are empty and the taxi is off
   * until `end`.
   */
  begin(start: RaceStart, link: RaceLink): void;
  /** The leader comes first. */
  positions(cars: readonly RaceCarPosition[]): void;
  /** The server refused the last place of the car. */
  moveBack(to: RacePlace): void;
  /** The race ends at this time of the server's clock at the latest. */
  closing(at: number): void;
  /** False while the connection is broken: the car waits, because the server would send it back anyway. */
  setConnected(connected: boolean): void;
  /** Gives the city back to the player. Does nothing outside of a race. */
  end(): void;
  /** The other cars in the race, for sound. */
  readonly rivals: readonly TrafficCar[];
}

/** What the race in the game needs from the connection. */
export interface RaceLink {
  /** The player's id among the racers. */
  readonly me: number;
  /** The server's clock, milliseconds. */
  now(): number;
  report(state: Omit<RaceState, 'type'>): void;
}
