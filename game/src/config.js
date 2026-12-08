// Every tuning number and colour for Pocket Strikers in one place. The pitch is drawn inside a
// fixed 1280x720 logical field; the renderer scales it to the window, so no rule below depends
// on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** The marked pitch itself: goals sit on its left and right lines, the crowd around it. */
export const PITCH = {
  left: 70,
  top: 64,
  right: 1210,
  bottom: 656,
  /** Half the goal mouth's height: the ball crosses the line inside it to score. */
  goalHalf: 74,
  /** How far the net box sticks out behind each goal line. */
  goalDepth: 26,
  /** Penalty box and six-yard box sizes, measured in from each goal line. */
  boxDepth: 150,
  boxHalf: 168,
  sixDepth: 58,
  sixHalf: 92,
  centreRadius: 78,
  penaltySpot: 104,
};

export const MATCH = {
  /** Seconds of play in each half; the clock only runs while the ball is live. */
  halfSeconds: 75,
  halves: 2,
  /** Pauses: after a goal, at half time, and the still moment at kickoff. */
  goalPause: 2.5,
  halfPause: 3.5,
  kickoffPause: 1.1,
};

export const PLAYER = {
  radius: 13,
  /** Top speeds in pitch units a second: strolling back into shape, and flat out. */
  jogSpeed: 148,
  runSpeed: 218,
  sprintSpeed: 292,
  /** How fast a player gets up to speed, and turns. */
  accel: 1500,
  /** Exponential approach rate for velocity: higher is snappier, lower is glidey. A global
   * raise was tried for v5 (12) and swung the seeds table to 16W/0D/4L, so the shared rate
   * stays at 10.5 — the tighter turn below is human-only instead (see movePlayers). */
  moveRate: 10.5,
  /** How much snappier the human-steered player's turns are, as a multiplier on moveRate:
   * the keys answer a beat sooner, and because it only ever applies to the player a human
   * is steering, the autopilot matches and the seeds table are byte-for-byte untouched. */
  humanTurnBoost: 1.4,
  /** A charged shot reaches full power after this long holding the shoot key. */
  chargeSeconds: 0.75,
  /** Sprinting drains this; walking refills it. An empty tank means no sprint. */
  staminaMax: 1,
  staminaDrain: 0.34,
  staminaRegen: 0.22,
  /** A tackled player, or one who lunges and misses, is out of the play this long. */
  stunTackled: 0.8,
  stunMissed: 0.4,
};

export const KEEPER = {
  runSpeed: 268,
  /** How far off the line the keeper comes when the ball is loose and close. */
  rushDistance: 210,
  /** Extra steps off the line the keeper takes along his arc when the ball is far and central. */
  arcOut: 15,
  /** A shot faster than this and inside this range makes the keeper dive. */
  diveSpeed: 430,
  diveRange: 315,
  diveReach: 30,
};

export const BALL = {
  radius: 9,
  /** Rolling friction: the share of speed kept after one second. */
  keepPerSecond: 0.42,
  /** A touch softer than this just settles at the carrier's feet instead of bouncing off. */
  captureSpeed: 640,
  passSpeed: 540,
  /** A pass is struck between these speeds: short ones are cushioned, long ones driven. */
  passSpeedMin: 470,
  passSpeedMax: 780,
  shotSpeed: 800,
  /** How hard a spinning ball bends, as a turn rate in radians a second at full spin. */
  curveRate: 1.35,
  /** The ball sits this far ahead of its carrier, in the direction they face. */
  dribbleGap: 24,
  /** After a kick the kicker cannot take the ball straight back for this long. */
  retakeDelay: 0.28,
};

export const AI = {
  /** How much of the ball's pull each formation spot feels: 0 holds shape, 1 chases the ball. */
  ballShift: 0.24,
  /** An opponent this close to the carrier makes the carrier look for a pass. */
  pressRadius: 72,
  /** The carrier shoots when the goal is nearer than this and the angle is not hopeless. */
  shootRange: 350,
  /** Second half and chasing the game: the red team presses a step harder each time. */
  pressBoost: 0.07,
};

export const TEAM = {
  blue: 0,
  red: 1,
};

/**
 * The three difficulties, as tunings of the RED side only — the visitor's team is the one
 * being made stronger or weaker, and Pro is the neutral the staged matches are played at:
 * every multiplier is exactly 1 there, so the AI-versus-AI game is the Pro game. Speed
 * scales red's movement caps, decide stretches or sharpens its reaction time between
 * decisions, and aim scales the wander on its shots.
 */
export const DIFFICULTY = {
  amateur: { speed: 0.93, decide: 1.3, aim: 1.45 },
  pro: { speed: 1, decide: 1, aim: 1 },
  legend: { speed: 1.05, decide: 0.82, aim: 0.68 },
};

/** Display names for the three difficulties, shared by the title and the cup panels. */
export const DIFF_NAMES = { amateur: 'Amateur', pro: 'Pro', legend: 'Legend' };

/**
 * The Pocket Cup: three rounds against escalating opposition — Amateur, then Pro, then
 * Legend. Win a round to advance; lose one and the cup is over.
 */
export const CUP_DIFFS = ['amateur', 'pro', 'legend'];

/** Formation spots in attack coordinates: x from own goal (0) to the other goal (1). */
export const FORMATION = [
  { role: 'gk', x: 0.045, y: 0.5 },
  { role: 'def', x: 0.3, y: 0.3 },
  { role: 'mid', x: 0.48, y: 0.68 },
  { role: 'fwd', x: 0.66, y: 0.44 },
];

export const PALETTE = {
  backdrop: '#0d141d',
  standDark: '#1d2735',
  standLight: '#27334a',
  crowdA: '#c8b28a',
  crowdB: '#7f96b8',
  crowdC: '#b87f8a',
  grassA: '#3e9e4f',
  grassB: '#359647',
  line: '#f4f7f0',
  blue: '#2f7fe0',
  blueDark: '#1d5cb0',
  red: '#e0483e',
  redDark: '#b02f28',
  keeperBlue: '#f2b13c',
  keeperRed: '#37c8a5',
  skin: '#f0c297',
  ball: '#ffffff',
  ballSpot: '#22262e',
  shadow: 'rgba(10, 30, 16, 0.28)',
  panel: '#141c28',
  panelEdge: '#33445e',
  text: '#eef3f8',
  muted: '#93a3b8',
  gold: '#f2c94c',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the career wins count is kept between visits (this browser only). */
export const BEST_KEY = 'pocket-strikers.wins';
