/** What cloudflared has said so far. */
export interface TunnelNews {
  /** The public address, or null before it is known. */
  readonly url: string | null;
  /** Cloudflare can reach this computer. The address alone does not mean that yet. */
  readonly connected: boolean;
}

/** Reads the log of `cloudflared tunnel --url`. */
export function readTunnelLog(log: string): TunnelNews {
  // The log also names api.trycloudflare.com when the request for a tunnel fails.
  const url = log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0] ?? null;
  return { url, connected: url !== null && log.includes('Registered tunnel connection') };
}

/** The game's port and nothing else. `config` is an empty file, because quick tunnels refuse to start beside a real one. */
export function tunnelArguments(port: number, config: string): string[] {
  return ['tunnel', '--config', config, '--no-autoupdate', '--url', `http://127.0.0.1:${port}`];
}

export function installHint(platform: NodeJS.Platform): string {
  switch (platform) {
    case 'win32':
      return 'winget install --id Cloudflare.cloudflared\n  (keyin yangi terminal oching)';
    case 'darwin':
      return 'brew install cloudflared';
    default:
      return 'https://developers.cloudflare.com/tunnel/get-started/ sahifasidagi paketni o\'rnating';
  }
}
