/** The only place that holds the game's name and logo. index.html gets the title from here at build time. */
export const brand = {
  name: 'Uzb Vice City',
  tagline: "O'zbekiston shaharlarida haydash o'yini",
  /** Inline SVG so that the logo needs no request. */
  logoSvg:
    '<svg viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="10" fill="#0f766e"/><path d="M8 38 20 10h8l12 28h-8L24 18 16 38z" fill="#fff"/><path d="M23 24h2v4h-2zm0 7h2v5h-2z" fill="#facc15"/></svg>',
} as const;
