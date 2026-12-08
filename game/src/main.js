// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between title, play, paused and full-time screens; the world's own phases (kickoff,
// goal, half time) play out inside the play screen.
//
// ?seed=N fixes the match's random stream. ?shot=start|play|end (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_GOAL, EVENT_KICK, EVENT_SAVE, EVENT_TACKLE, EVENT_WHISTLE } from './world.js';
import { ACTION_CONFIRM, ACTION_DOWN, ACTION_LEFT, ACTION_PAUSE, ACTION_RIGHT, ACTION_UP, createInput } from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

function readWins() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveWins(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the wins then last this visit only.
  }
}

/** Tiny WebAudio bleeps — a boot thump for a kick, a rising chirp for a goal, the whistle. */
function createSound() {
  let context = null;
  function ensure() {
    if (context !== null) return context;
    try {
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (AudioCtor === undefined) return null;
      context = new AudioCtor();
    } catch {
      context = null;
    }
    return context;
  }
  function blip(frequency, seconds, type, gain, slideTo) {
    const audio = ensure();
    if (audio === null || audio.state === 'suspended') return;
    try {
      const osc = audio.createOscillator();
      const amp = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, audio.currentTime);
      if (slideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(slideTo, audio.currentTime + seconds);
      amp.gain.setValueAtTime(gain, audio.currentTime);
      amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + seconds);
      osc.connect(amp).connect(audio.destination);
      osc.start();
      osc.stop(audio.currentTime + seconds);
    } catch {
      // Sound is a garnish: a silent game is still a game.
    }
  }
  return {
    unlock() {
      const audio = ensure();
      if (audio !== null && audio.state === 'suspended') audio.resume().catch(() => {});
    },
    kick() { blip(140, 0.07, 'square', 0.05); },
    tackle() { blip(90, 0.09, 'sawtooth', 0.05); },
    save() { blip(320, 0.12, 'sine', 0.07, 190); },
    goal() { blip(520, 0.34, 'triangle', 0.1, 880); },
    whistle() { blip(2200, 0.16, 'square', 0.03); },
    /** The crowd rising: a breath of shaped noise through a band filter, swelling and falling. */
    swell() {
      const audio = ensure();
      if (audio === null || audio.state === 'suspended') return;
      try {
        const length = Math.floor(audio.sampleRate * 0.8);
        const buffer = audio.createBuffer(1, length, audio.sampleRate);
        const data = buffer.getChannelData(0);
        for (let index = 0; index < length; index += 1) {
          data[index] = (Math.random() * 2 - 1) * (1 - index / length);
        }
        const source = audio.createBufferSource();
        source.buffer = buffer;
        const filter = audio.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 850;
        filter.Q.value = 0.5;
        const amp = audio.createGain();
        amp.gain.setValueAtTime(0.0001, audio.currentTime);
        amp.gain.exponentialRampToValueAtTime(0.13, audio.currentTime + 0.12);
        amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.8);
        source.connect(filter).connect(amp).connect(audio.destination);
        source.start();
      } catch {
        // A silent crowd is still a crowd.
      }
    },
  };
}

function runShot(name) {
  const scene = stageShot(name, world);
  // A fixed number of paints: panel entrance animations count frames, so a staged frame is
  // captured fully settled, and the same scene paints identically on every load.
  const PAINTS = 40;
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < PAINTS) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

const DIFF_ORDER = ['amateur', 'pro', 'legend'];
const DIFF_NAMES = { amateur: 'Amateur', pro: 'Pro', legend: 'Legend' };

function runGame() {
  const input = createInput(canvas);
  const sound = createSound();
  let screen = SCREEN_TITLE;
  let wins = readWins();
  let countedWin = false;
  let accumulator = 0;
  let last = performance.now();
  let diffIndex = DIFF_ORDER.indexOf(world.state.difficulty);
  /** Frames of slow motion left after a goal: the celebration runs at a third of the pace. */
  let slowmoFrames = 0;

  function announce(message) {
    status.textContent = message;
  }

  function startMatch() {
    world.reset();
    countedWin = false;
    accumulator = 0;
    screen = SCREEN_PLAY;
    sound.unlock();
    announce('Kickoff. Blue to play, attacking right.');
  }

  function finishMatch() {
    screen = SCREEN_OVER;
    const state = world.state;
    const blueWon = state.score[0] > state.score[1]
      || (state.shootout !== null && state.shootout.winner === 0);
    if (blueWon && !countedWin) {
      wins += 1;
      countedWin = true;
      saveWins(wins);
    }
    if (state.shootout !== null) {
      const pens = state.shootout;
      announce(`Full time, level at ${state.score[0]}-${state.score[1]}. Blue ${pens.winner === 0 ? 'wins' : 'loses'} the shootout ${pens.score[0]} to ${pens.score[1]}. Career wins ${wins}.`);
    } else {
      announce(`Full time. Blue ${state.score[0]}, Red ${state.score[1]}. Career wins ${wins}.`);
    }
  }

  let lastPhase = world.state.phase;
  let lastHalf = world.state.half;

  function react(events) {
    const state = world.state;
    if (state.phase === 'shootout' && state.shootout !== null) {
      // Penalty kicks have their own score to call; the match score stays level throughout.
      const pens = state.shootout;
      if (events & EVENT_GOAL) {
        sound.goal();
        sound.swell();
        announce(`Penalty scored! Penalties Blue ${pens.score[0]}, Red ${pens.score[1]}.`);
      } else if (events & EVENT_SAVE) {
        sound.save();
        announce(`Penalty saved! Penalties Blue ${pens.score[0]}, Red ${pens.score[1]}.`);
      }
      if (events & EVENT_WHISTLE) sound.whistle();
      return;
    }
    if (events & EVENT_GOAL) {
      sound.goal();
      sound.swell();
      slowmoFrames = 50;
      announce(state.lastScorer === 0
        ? `Goal for Blue! Blue ${state.score[0]}, Red ${state.score[1]}.`
        : `Goal for Red! Blue ${state.score[0]}, Red ${state.score[1]}.`);
    } else if (events & EVENT_SAVE) {
      sound.save();
      announce('Saved!');
    } else if (events & EVENT_TACKLE) {
      sound.tackle();
    } else if (events & EVENT_KICK) {
      sound.kick();
    }
    if (events & EVENT_WHISTLE) {
      // The whistle marks every turn: kickoffs, the break, the shootout's start, and a
      // three-blast full time.
      if (state.phase === 'play' || state.phase === 'halftime' || state.phase === 'shootout') {
        sound.whistle();
      } else if (state.phase === 'fulltime') {
        sound.whistle();
        window.setTimeout(() => sound.whistle(), 190);
        window.setTimeout(() => sound.whistle(), 400);
      }
    }
    // The turns of the match are announced too, as the world's phase moves under the play.
    if (state.phase !== lastPhase || state.half !== lastHalf) {
      if (state.phase === 'halftime') announce(`Half time. Blue ${state.score[0]}, Red ${state.score[1]}.`);
      else if (state.phase === 'play' && state.half === 2 && lastHalf === 1) announce('Second half under way. Blue attacks left.');
      lastPhase = state.phase;
      lastHalf = state.half;
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (screen === SCREEN_TITLE && (actions & (ACTION_UP | ACTION_DOWN | ACTION_LEFT | ACTION_RIGHT))) {
      // Step the difficulty choice; the world carries it into the next match (red's tuning).
      if (actions & (ACTION_UP | ACTION_LEFT)) diffIndex = Math.max(0, diffIndex - 1);
      if (actions & (ACTION_DOWN | ACTION_RIGHT)) diffIndex = Math.min(DIFF_ORDER.length - 1, diffIndex + 1);
      world.state.difficulty = DIFF_ORDER[diffIndex];
      sound.unlock();
      announce(`Difficulty ${DIFF_NAMES[DIFF_ORDER[diffIndex]]}. Press Enter to kick off.`);
    }
    if (actions & ACTION_CONFIRM) {
      sound.unlock();
      if (screen === SCREEN_TITLE || screen === SCREEN_OVER) startMatch();
      else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    // Slow motion after a goal: for a count of frames the clock that feeds the fixed-step
    // loop runs at a third of its pace, so the celebration hangs in the air while the sim
    // itself still advances in the same fixed steps — replays and staged scenes agree.
    let frameSeconds = Math.min((now - last) / 1000, MAX_FRAME);
    if (slowmoFrames > 0) {
      frameSeconds *= 0.35;
      slowmoFrames -= 1;
    }
    accumulator += frameSeconds;
    last = now;
    handleActions();
    if (screen === SCREEN_PLAY) {
      const control = input.control();
      while (accumulator >= STEP && screen === SCREEN_PLAY) {
        const events = world.step(STEP, control);
        react(events);
        accumulator -= STEP;
        if (world.state.phase === 'fulltime') finishMatch();
        // Pass and shoot are one-shot presses: only the first step of the frame may use them.
        control.pass = false;
        control.shoot = false;
        control.shootCharge = null;
      }
    } else {
      accumulator = 0;
      input.control();
    }
    renderer.draw(world.state, screen, wins);
  }

  // Leaving the tab pauses a running match rather than letting it play out unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Pocket Strikers. Press Enter to kick off.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
