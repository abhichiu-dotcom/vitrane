/** Every number that shapes how the game feels. Units are meters, seconds and radians. */
export const TICK = 60;
export const DT = 1 / TICK;
export const SNAP_EVERY = 3; // 20 snapshots a second

export const MAX_RIDERS = 8;

export const SPEED = { slow: 24, cruise: 36, boost: 58, draft: 9 };
export const ACCEL = 46;
export const DECEL = 30;

/**
 * Steering. A held key moves the handlebar, the handlebar asks for a turning rate, and the bike's
 * rotational inertia takes a moment to give it. The faster you go, the wider the arc:
 * grip / speed is the highest rate the tires can hold, so about 12 m radius at cruise and 30 m at full boost.
 */
export const STEER = { bar: 0.055, build: 9.5, settle: 8, grip: 88, top: 3.1, scrub: 0.13 };
export const turnRate = (speed: number) => Math.min(STEER.top, STEER.grip / Math.max(speed, 1));

/** Hands off the bars next to a wall, the bike straightens itself along it. It never steers against you. */
export const GUIDE = { range: 3.6, angle: 0.36, pull: 7, most: 1.5 };

/** Heat is the one resource. Riding close to glass fills it. Boosting and breaking spend it. */
export const HEAT = { start: 45, max: 100, idle: 3.5, draft: 30, boost: 34, breakCost: 55, kill: 30 };
export const DRAFT_RANGE = 4.6;

/** Break: for a moment your nose is hot enough to punch one hole through a wall. */
export const BREAK_TIME = 0.8;
export const BREAK_HALF_GAP = 3.4;

/** Half the width of what counts as touching. */
export const GIRTH = 0.2;

/** A trail is a curve through points. A new one is laid when the heading has changed this much, or after this far. */
export const LAY = { turn: 0.085, far: 10, drift: 0.22 };

/** How many ticks ahead of the server a player's inputs may be stamped. */
export const MAX_AHEAD = 45;

export const SHRINK = { start: 55, rate: 2.1, min: 34 };

export const COUNTDOWN = 3.2;
export const RESULTS = 14;
