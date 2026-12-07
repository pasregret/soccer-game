// The screenshot scenes behind ?shot=start|play|end. Each one plays the real match forward from
// a fresh world with no human at the keys — the AI steers both teams, exactly as it steers the
// red team in a real game — so the frame is what a match really looks like, and the same seed
// always gives the same frame: same kickoff, same runs, same scoreline.
import { STEP } from './config.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 0.6;
const PLAY_SECONDS = 34;
const END_LIMIT_SECONDS = 420;

/**
 * Set `world` to the named scene (start, play or end; any other name is start) and return the
 * screen to draw over it. The end scene plays a whole match out — two halves, the side swap and
 * any goal pauses — until the world reaches full time.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'end') {
    for (let index = 0; index < START_SECONDS / STEP; index += 1) world.step(STEP, null);
    return { screen: SCREEN_TITLE, best: 0 };
  }
  if (name === 'play') {
    for (let index = 0; index < PLAY_SECONDS / STEP; index += 1) world.step(STEP, null);
    // Land on live play, not on a goal pause: play on a few seconds if a goal just went in.
    let guard = 0;
    while (world.state.phase !== 'play' && guard < 12 / STEP) {
      world.step(STEP, null);
      guard += 1;
    }
    return { screen: SCREEN_PLAY, best: 0 };
  }
  for (let index = 0; index < END_LIMIT_SECONDS / STEP; index += 1) {
    world.step(STEP, null);
    if (world.state.phase === 'fulltime') break;
  }
  return { screen: SCREEN_OVER, best: 0 };
}
