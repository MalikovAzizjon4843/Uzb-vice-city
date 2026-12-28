/** How much the picture may cost. Chosen in the menu, or by the frame time. */
export const QUALITY_NAMES = ['low', 'medium', 'high', 'ultra'] as const;
export type QualityName = (typeof QUALITY_NAMES)[number];
/** What "auto" may choose. Ultra loads more files, so only the player can ask for it. */
export const AUTO_NAMES = ['low', 'medium', 'high'] as const satisfies readonly QualityName[];
/** What the player chooses. */
export type QualityChoice = QualityName | 'auto';

export interface QualitySettings {
  readonly name: QualityName;
  /** Most device pixels for one pixel of the page. Less than 1 draws a smaller picture and stretches it. */
  readonly pixelRatio: number;
  /** Texels on each side of a shadow map. */
  readonly shadowMap: number;
  /** Radius of what the wide shadow map covers, metres. */
  readonly shadowRadius: number;
  /** Trees, lamps and fences cast shadows, not only buildings, cars and people. */
  readonly propShadows: boolean;
  /** Share of all trees. */
  readonly trees: number;
  /** Factor on how far trees, lamps and fences are drawn in detail. */
  readonly propDistance: number;
  /** Shares of the most cars and pedestrians. */
  readonly cars: number;
  readonly walkers: number;
  /** Light without an upper limit: a photographed sky, physical materials, and the passes of web/src/picture after the scene. */
  readonly realistic: boolean;
}

export const QUALITY_LEVELS: Readonly<Record<QualityName, QualitySettings>> = {
  low: { name: 'low', pixelRatio: 0.75, shadowMap: 1024, shadowRadius: 70, propShadows: false, trees: 0.4, propDistance: 0.55, cars: 0.6, walkers: 0.3, realistic: false },
  medium: { name: 'medium', pixelRatio: 1, shadowMap: 1536, shadowRadius: 120, propShadows: true, trees: 0.7, propDistance: 0.8, cars: 0.8, walkers: 0.65, realistic: false },
  high: { name: 'high', pixelRatio: 2, shadowMap: 2048, shadowRadius: 180, propShadows: true, trees: 1, propDistance: 1, cars: 1, walkers: 1, realistic: false },
  ultra: { name: 'ultra', pixelRatio: 1.5, shadowMap: 4096, shadowRadius: 220, propShadows: true, trees: 1, propDistance: 1.5, cars: 1, walkers: 1, realistic: true },
};
