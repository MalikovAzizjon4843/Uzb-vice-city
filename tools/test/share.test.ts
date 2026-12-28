import { describe, expect, it } from 'vitest';
import { qrLines } from '../src/share/qr';
import { installHint, readTunnelLog, tunnelArguments } from '../src/share/tunnel';

const ADDRESS = `2026-12-28T08:00:01Z INF |  https://four-random-plain-words.trycloudflare.com       |`;
const CONNECTED = '2026-12-28T08:00:02Z INF Registered tunnel connection connIndex=0 protocol=quic';

describe('tunnel', () => {
  it('is ready only when it is connected', () => {
    expect(readTunnelLog('')).toEqual({ url: null, connected: false });
    const url = 'https://four-random-plain-words.trycloudflare.com';
    expect(readTunnelLog(ADDRESS)).toEqual({ url, connected: false });
    expect(readTunnelLog(`${ADDRESS}\n${CONNECTED}`)).toEqual({ url, connected: true });
  });

  it('does not take the address of the service for the tunnel', () => {
    const failed = 'failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: timeout';
    expect(readTunnelLog(failed).url).toBeNull();
  });

  it('opens one port of this computer', () => {
    const args = tunnelArguments(4321, 'empty.yml');
    expect(args.filter((a) => a.startsWith('http'))).toEqual(['http://127.0.0.1:4321']);
  });

  it('tells how to install cloudflared', () => {
    expect(installHint('win32')).toContain('winget install');
    expect(installHint('darwin')).toContain('brew install');
    expect(installHint('linux')).toContain('https://');
  });
});

it('draws a square code with a light edge', () => {
  const lines = qrLines('https://four-random-plain-words.trycloudflare.com').map((l) => l.replace(/\x1b\[[\d;]*m/g, ''));
  const width = lines[0]!.length;
  expect(lines.every((l) => l.length === width)).toBe(true);
  expect(lines.length).toBe(Math.ceil(width / 2));
  expect(lines[0]!.trim()).toBe('');
  expect(lines.join('')).toMatch(/[█▀▄]/);
});
