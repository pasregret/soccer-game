// Keyboard and pointer input. Held keys give a movement direction and the sprint; one-shot
// presses (pass, shoot or tackle, start or restart, pause) are queued as bit flags and taken
// once by the loop, so a press between two frames is never lost and never counted twice.

export const ACTION_PASS = 1;
export const ACTION_SHOOT = 2;
export const ACTION_CONFIRM = 4;
export const ACTION_PAUSE = 8;
/** One-shot direction taps, for stepping through menu choices (the title's difficulty). */
export const ACTION_UP = 16;
export const ACTION_DOWN = 32;
export const ACTION_LEFT = 64;
export const ACTION_RIGHT = 128;
/** One-shot mute toggle (M), for the sound on or off. */
export const ACTION_MUTE = 256;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const SPRINT = new Set(['ShiftLeft', 'ShiftRight']);
const PASS = new Set(['KeyJ', 'KeyZ']);
const SHOOT = new Set(['KeyK', 'KeyX', 'Space']);
const CONFIRM = new Set(['Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const MUTE = new Set(['KeyM']);

export function createInput(target) {
  const held = { left: false, right: false, up: false, down: false, sprint: false };
  let actions = 0;
  // The shoot key is also a charge: a tap tackles (or strikes at once), while holding it with
  // the ball winds up a harder shot that fires on release. Times are event timestamps, so a
  // release between frames still reports the true hold length.
  let shootDownAt = null;
  let shootCharge = null;

  window.addEventListener('keydown', (event) => {
    if (LEFT.has(event.code)) {
      held.left = true;
      if (!event.repeat) actions |= ACTION_LEFT;
    } else if (RIGHT.has(event.code)) {
      held.right = true;
      if (!event.repeat) actions |= ACTION_RIGHT;
    } else if (UP.has(event.code)) {
      held.up = true;
      if (!event.repeat) actions |= ACTION_UP;
    } else if (DOWN.has(event.code)) {
      held.down = true;
      if (!event.repeat) actions |= ACTION_DOWN;
    }
    else if (SPRINT.has(event.code)) held.sprint = true;
    else if (PASS.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PASS;
    } else if (SHOOT.has(event.code)) {
      if (!event.repeat) {
        actions |= ACTION_SHOOT;
        if (shootDownAt === null) shootDownAt = event.timeStamp;
      }
    } else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (MUTE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (LEFT.has(event.code)) held.left = false;
    else if (RIGHT.has(event.code)) held.right = false;
    else if (UP.has(event.code)) held.up = false;
    else if (DOWN.has(event.code)) held.down = false;
    else if (SPRINT.has(event.code)) held.sprint = false;
    else if (SHOOT.has(event.code) && shootDownAt !== null) {
      shootCharge = Math.max(0, (event.timeStamp - shootDownAt) / 1000);
      shootDownAt = null;
    }
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    held.left = false;
    held.right = false;
    held.up = false;
    held.down = false;
    held.sprint = false;
    shootDownAt = null;
    shootCharge = null;
  });
  target.addEventListener('pointerdown', () => {
    actions |= ACTION_CONFIRM;
  });

  return {
    /**
     * The held movement as a control object for the world's step: a direction (each axis -1, 0
     * or 1), whether sprint is held, and the one-shot presses taken by this call.
     */
    control() {
      const taken = actions & (ACTION_PASS | ACTION_SHOOT);
      actions &= ~(ACTION_PASS | ACTION_SHOOT);
      const charge = shootCharge;
      shootCharge = null;
      return {
        moveX: (held.right ? 1 : 0) - (held.left ? 1 : 0),
        moveY: (held.down ? 1 : 0) - (held.up ? 1 : 0),
        sprint: held.sprint,
        pass: (taken & ACTION_PASS) !== 0,
        shoot: (taken & ACTION_SHOOT) !== 0,
        /** Seconds the shoot key has been held so far (0 when it is up). */
        shootHeld: shootDownAt === null ? 0 : Math.max(0, (performance.now() - shootDownAt) / 1000),
        /** Seconds the shoot key was held before this frame's release, or null if no release. */
        shootCharge: charge,
      };
    },
    /** The menu presses (confirm, pause, direction taps, mute) since the last call, as flags. */
    takeActions() {
      const mask = ACTION_CONFIRM | ACTION_PAUSE | ACTION_UP | ACTION_DOWN | ACTION_LEFT | ACTION_RIGHT | ACTION_MUTE;
      const taken = actions & mask;
      actions &= ~mask;
      return taken;
    },
  };
}
