/** Shared constants. All lengths are metres, angles radians, time seconds unless a name says otherwise. */

/** Physics and gameplay step. Never step the simulation with a variable delta. */
export const FIXED_DT = 1 / 60;

/** Side of a square map block. */
export const BLOCK_SIZE = 512;

/** Block coordinates are stored as Int16 in units of 1/COORD_SCALE metre (3.125 cm). */
export const COORD_SCALE = 32;

export const GRAVITY = -9.81;

/** Height assumed for one floor when only `building:levels` is known. */
export const LEVEL_HEIGHT = 3.2;
