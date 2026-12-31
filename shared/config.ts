/** Every number that shapes how the game feels. Units are meters and seconds. */
export const TICK = 60;
export const DT = 1 / TICK;
export const SNAP_EVERY = 3; // 20 snapshots a second

export const MAX_RIDERS = 8;

export const SPEED = { slow: 27, cruise: 36, boost: 58, draft: 9 };
export const ACCEL = 62;
export const DECEL = 34;

/** Heat is the one resource. Riding close to glass fills it. Boosting and breaking spend it. */
export const HEAT = { start: 45, max: 100, idle: 3.5, draft: 30, boost: 34, breakCost: 55, kill: 30 };
export const DRAFT_RANGE = 4.2;

/** Break: for a moment your nose is hot enough to punch one hole through a wall. */
export const BREAK_TIME = 0.8;
export const BREAK_HALF_GAP = 3.4;

export const TURN_GAP = 0.075; // shortest time between two turns
/** How far back the server lets a turn count, to be fair to people with slower connections. */
export const TURN_REWIND = 0.22;
export const CRASH_GRACE = 0.14;

export const SHRINK = { start: 55, rate: 2.1, min: 34 };

export const COUNTDOWN = 3.2;
export const RESULTS = 14;

export const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
export type Dir = 0 | 1 | 2 | 3;
/** side: -1 is left, 1 is right, seen from the saddle. */
export const turned = (d: Dir, side: -1 | 1) => ((d + (side < 0 ? 1 : 3)) % 4) as Dir;
