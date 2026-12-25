import type { WalkerLook } from '../traffic/walkers';

const man = (top: number, bottom: number, height = 1.01): WalkerLook => ({ shape: 0, height, top, bottom });
const woman = (top: number, bottom: number, height = 0.95): WalkerLook => ({ shape: 1, height, top, bottom });

/** Who may order a taxi, and how they look while they wait. */
export const PASSENGERS: ReadonlyMap<string, WalkerLook> = new Map([
  ['Dilnoza', woman(0xe9e6df, 0x7d3b56)],
  ['Jasur', man(0x35506e, 0x23272e)],
  ['Malika', woman(0xa65f7a, 0x2f5f6e)],
  ['Sardor', man(0xe9e6df, 0x3a4354, 1.05)],
  ['Nigora', woman(0xb98a3c, 0x4c4a78)],
  ['Bekzod', man(0x7a2f33, 0x1c1c1f)],
  ['Zilola', woman(0x8c93a0, 0xb23a48, 0.98)],
  ['Otabek', man(0x5e7a5a, 0x5a5348)],
  ['Shahnoza', woman(0xe9e6df, 0x3f6b4a)],
  ["Ulug'bek", man(0x2f3438, 0x3a4354, 0.98)],
  ['Gulnora', woman(0x7a2f33, 0xa8642f, 0.92)],
  ['Sherzod', man(0xb98a3c, 0x23272e, 1.04)],
  ['Kamola', woman(0x35506e, 0x7d3b56)],
  ['Javohir', man(0x8c93a0, 0x1c1c1f)],
  ['Feruza', woman(0x5e7a5a, 0x2f5f6e, 0.93)],
  ['Rustam', man(0xe9e6df, 0x5a5348, 0.99)],
  ['Madina', woman(0xa65f7a, 0x4c4a78)],
  ['Akmal', man(0x35506e, 0x3a4354)],
]);
