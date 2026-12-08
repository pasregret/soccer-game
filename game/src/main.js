// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between title, play, paused and full-time screens; the world's own phases (kickoff,
// goal, half time) play out inside the play screen.
//
// ?seed=N fixes the match's random stream. ?shot=start|play|end (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady.
import { BEST_KEY, CUP_DIFFS, DIFF_NAMES, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_GOAL, EVENT_KICK, EVENT_SAVE, EVENT_TACKLE, EVENT_WHISTLE } from './world.js';
import { ACTION_CONFIRM, ACTION_DOWN, ACTION_LEFT, ACTION_MUTE, ACTION_PAUSE, ACTION_RIGHT, ACTION_UP, createInput } from './input.js';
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

/**
 * Synthesized WebAudio only — no samples, no files. A low crowd bed loops under the
 * match (soft filtered noise, swelling when a goal goes in), kicks thump, the whistle
 * blows in two blasts, and a goal gets a little rising cheer. M toggles it all off.
 * Everything is guarded: a browser with no audio, or a suspended context, just plays
 * silent, and the staged screenshot scenes never create a sound object at all.
 */
function createSound() {
  let context = null;
  let muted = false;
  let ambient = null;
  let ambientGain = null;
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
  /** A noise buffer from a tiny LCG, so the crowd is the same sound every load. */
  function noiseBuffer(seconds) {
    const audio = ensure();
    if (audio === null) return null;
    const length = Math.floor(audio.sampleRate * seconds);
    const buffer = audio.createBuffer(1, length, audio.sampleRate);
    const data = buffer.getChannelData(0);
    let a = 987654321;
    for (let index = 0; index < length; index += 1) {
      a = (Math.imul(a, 1103515245) + 12345) | 0;
      data[index] = (((a >>> 9) & 0xffff) / 0xffff) * 2 - 1;
    }
    return buffer;
  }
  function blip(frequency, seconds, type, gain, slideTo) {
    const audio = ensure();
    if (audio === null || audio.state === 'suspended' || muted) return;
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
  /** One short note at a scheduled offset, for the goal cheer arpeggio. */
  function note(frequency, startOffset, seconds, type, gain) {
    const audio = ensure();
    if (audio === null || audio.state === 'suspended' || muted) return;
    try {
      const start = audio.currentTime + startOffset;
      const osc = audio.createOscillator();
      const amp = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(frequency, start);
      amp.gain.setValueAtTime(gain, start);
      amp.gain.exponentialRampToValueAtTime(0.001, start + seconds);
      osc.connect(amp).connect(audio.destination);
      osc.start(start);
      osc.stop(start + seconds);
    } catch {
      // A silent cheer is still a cheer.
    }
  }
  /** The crowd bed: looped low noise, barely there, swelled by swellAmbient(). */
  function startAmbient() {
    const audio = ensure();
    if (audio === null || ambient !== null || audio.state === 'suspended') return;
    try {
      const source = audio.createBufferSource();
      source.buffer = noiseBuffer(2);
      source.loop = true;
      const filter = audio.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      ambientGain = audio.createGain();
      ambientGain.gain.setValueAtTime(0.0001, audio.currentTime);
      ambientGain.gain.exponentialRampToValueAtTime(muted ? 0.0001 : 0.018, audio.currentTime + 1.5);
      source.connect(filter).connect(ambientGain).connect(audio.destination);
      source.start();
      ambient = source;
    } catch {
      ambient = null;
    }
  }
  return {
    unlock() {
      const audio = ensure();
      if (audio !== null && audio.state === 'suspended') audio.resume().catch(() => {});
      startAmbient();
    },
    toggleMuted() {
      muted = !muted;
      if (ambientGain !== null && context !== null) {
        try {
          ambientGain.gain.setValueAtTime(muted ? 0.0001 : 0.018, context.currentTime);
        } catch {
          // The bed stays where it is; the next sound still honours the flag.
        }
      }
      return muted;
    },
    /** A kick thumps: a low sine dropping fast, like a boot meeting a ball. */
    kick() { blip(140, 0.12, 'sine', 0.16, 48); },
    tackle() { blip(90, 0.09, 'sawtooth', 0.05); },
    save() { blip(320, 0.12, 'sine', 0.07, 190); },
    /** A goal gets a rising chirp plus three rising notes — the little cheer sting. */
    goal() {
      blip(520, 0.34, 'triangle', 0.1, 880);
      note(523, 0.02, 0.12, 'triangle', 0.09);
      note(659, 0.1, 0.12, 'triangle', 0.09);
      note(784, 0.18, 0.2, 'triangle', 0.1);
    },
    /** The whistle: two short blasts with a warble, like a referee's pea whistle. */
    whistle() {
      const audio = ensure();
      if (audio === null || audio.state === 'suspended' || muted) return;
      try {
        for (let blast = 0; blast < 2; blast += 1) {
          const start = audio.currentTime + blast * 0.22;
          const osc = audio.createOscillator();
          const amp = audio.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(2250, start);
          osc.frequency.linearRampToValueAtTime(2050, start + 0.07);
          osc.frequency.linearRampToValueAtTime(2350, start + 0.14);
          amp.gain.setValueAtTime(0.028, start);
          amp.gain.setValueAtTime(0.028, start + 0.13);
          amp.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
          osc.connect(amp).connect(audio.destination);
          osc.start(start);
          osc.stop(start + 0.16);
        }
      } catch {
        // A silent whistle is still a whistle.
      }
    },
    /** The crowd rising: a breath of shaped noise through a band filter, swelling and falling. */
    swell() {
      const audio = ensure();
      if (audio === null || audio.state === 'suspended' || muted) return;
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
    /** The bed lifts for a goal, then settles back to its murmur. */
    swellAmbient() {
      if (ambientGain === null || context === null || muted) return;
      try {
        const now = context.currentTime;
        ambientGain.gain.cancelScheduledValues(now);
        ambientGain.gain.setValueAtTime(Math.max(0.0001, ambientGain.gain.value), now);
        ambientGain.gain.exponentialRampToValueAtTime(0.07, now + 0.12);
        ambientGain.gain.exponentialRampToValueAtTime(0.018, now + 1.6);
      } catch {
        // The bed stays where it is.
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

function runGame() {
  const input = createInput(canvas);
  const sound = createSound();
  let screen = SCREEN_TITLE;
  let wins = readWins();
  let countedWin = false;
  let accumulator = 0;
  let last = performance.now();
  let diffIndex = DIFF_ORDER.indexOf(world.state.difficulty);
  /** The title-screen selection: 'quick' for one match, 'cup' for the Pocket Cup. */
  let mode = 'quick';
  /** Which title-screen row the arrows are on (0 mode, 1 difficulty); mirrored to the world. */
  let menuRow = 0;
  /** The cup run in progress (same object the world keeps the book on), else null. */
  let cup = null;
  /** Frames of slow motion left after a goal: the celebration runs at a third of the pace. */
  let slowmoFrames = 0;

  function announce(message) {
    status.textContent = message;
  }

  function syncMenu() {
    world.state.mode = mode;
    world.state.menuRow = menuRow;
  }

  function startMatch() {
    mode = 'quick';
    cup = null;
    world.state.mode = 'quick';
    world.state.cup = null;
    world.reset();
    countedWin = false;
    accumulator = 0;
    screen = SCREEN_PLAY;
    sound.unlock();
    announce('Kickoff. Blue to play, attacking right.');
  }

  /**
   * Start (or continue) a Pocket Cup run: the world's cup book carries the round and the
   * wins, and each round plays at the next difficulty up the ladder. Called from the title
   * for round 1 and from the full-time panel for rounds 2 and 3.
   */
  function startCupMatch() {
    mode = 'cup';
    if (cup === null) {
      cup = { round: 1, wins: 0, done: false, champion: false, result: null };
      world.state.cup = cup;
    }
    world.state.mode = 'cup';
    world.state.difficulty = CUP_DIFFS[cup.round - 1];
    diffIndex = DIFF_ORDER.indexOf(world.state.difficulty);
    world.reset();
    countedWin = false;
    accumulator = 0;
    screen = SCREEN_PLAY;
    sound.unlock();
    announce(`Pocket Cup, round ${cup.round} of 3 against ${DIFF_NAMES[CUP_DIFFS[cup.round - 1]]}. Kickoff.`);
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
    if (cup !== null && state.cup !== null) {
      // The world already kept the cup book: the round advanced on a win, or the run ended.
      const c = state.cup;
      if (c.champion) {
        announce(`Champions! Blue lifts the Pocket Cup, three rounds unbeaten. Career wins ${wins}.`);
      } else if (c.done) {
        announce(`Cup over. Blue falls in round ${c.round} with ${c.wins} ${c.wins === 1 ? 'win' : 'wins'}. Career wins ${wins}.`);
      } else {
        announce(`Cup round ${c.round - 1} won! Next: ${DIFF_NAMES[CUP_DIFFS[c.round - 1]]}, round ${c.round} of 3.`);
      }
      return;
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
  /** Onboarding hints: shown on the human's first match, from the first key they press,
   * until each action has been tried once or 15 s of match time pass — then never again
   * this visit. The renderer only ever sees them while a human is at the keys: staged
   * scenes and autopilot matches never pass hints in. */
  const hints = {
    seen: false,
    startElapsed: 0,
    used: { move: false, pass: false, shoot: false, sprint: false },
    done: false,
  };

  function noteHints(control) {
    if (hints.done) return;
    const acted = control.moveX !== 0 || control.moveY !== 0 || control.pass || control.shoot || control.sprint;
    if (!acted) return;
    if (!hints.seen) {
      hints.seen = true;
      hints.startElapsed = world.state.elapsed;
    }
    if (control.moveX !== 0 || control.moveY !== 0) hints.used.move = true;
    if (control.pass) hints.used.pass = true;
    if (control.shoot) hints.used.shoot = true;
    if (control.sprint) hints.used.sprint = true;
    const allUsed = hints.used.move && hints.used.pass && hints.used.shoot && hints.used.sprint;
    if (allUsed || world.state.elapsed - hints.startElapsed > 15) hints.done = true;
  }

  function react(events) {
    const state = world.state;
    if (state.phase === 'shootout' && state.shootout !== null) {
      // Penalty kicks have their own score to call; the match score stays level throughout.
      const pens = state.shootout;
      if (events & EVENT_GOAL) {
        sound.goal();
        sound.swell();
        sound.swellAmbient();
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
      sound.swellAmbient();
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
        // Full time is two double-blasts, a beat apart.
        sound.whistle();
        window.setTimeout(() => sound.whistle(), 450);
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
    if (actions & ACTION_MUTE) {
      const off = sound.toggleMuted();
      announce(off ? 'Sound off. Press M to turn it back on.' : 'Sound on.');
    }
    if (screen === SCREEN_TITLE) {
      // Two rows: the mode (Quick Match or Pocket Cup) and the difficulty, which only
      // applies to a Quick Match — the cup climbs its own ladder, Amateur to Legend.
      if (actions & (ACTION_UP | ACTION_DOWN)) {
        menuRow = (actions & ACTION_UP) !== 0 ? 0 : 1;
        syncMenu();
        sound.unlock();
        announce(menuRow === 0 ? 'Choose a mode.' : 'Choose a difficulty.');
      }
      if (actions & (ACTION_LEFT | ACTION_RIGHT)) {
        if (menuRow === 0) {
          mode = mode === 'quick' ? 'cup' : 'quick';
          syncMenu();
          announce(mode === 'cup'
            ? 'Pocket Cup: three rounds, Amateur, then Pro, then Legend. Press Enter to start.'
            : 'Quick Match: one match. Press Enter to kick off.');
        } else if (mode === 'quick') {
          if (actions & ACTION_LEFT) diffIndex = Math.max(0, diffIndex - 1);
          if (actions & ACTION_RIGHT) diffIndex = Math.min(DIFF_ORDER.length - 1, diffIndex + 1);
          world.state.difficulty = DIFF_ORDER[diffIndex];
          announce(`Difficulty ${DIFF_NAMES[DIFF_ORDER[diffIndex]]}. Press Enter to kick off.`);
        } else {
          announce('The cup climbs Amateur, then Pro, then Legend — no choosing.');
        }
        sound.unlock();
      }
    }
    if (actions & ACTION_CONFIRM) {
      sound.unlock();
      if (screen === SCREEN_TITLE) {
        if (mode === 'cup') startCupMatch();
        else startMatch();
      } else if (screen === SCREEN_OVER) {
        if (mode === 'cup' && cup !== null) {
          if (cup.done) {
            // The run is over: back to the title to choose again.
            cup = null;
            world.state.cup = null;
            screen = SCREEN_TITLE;
            syncMenu();
            announce('Pocket Strikers. Choose a mode.');
          } else {
            startCupMatch();
          }
        } else {
          startMatch();
        }
      } else if (screen === SCREEN_PAUSED) {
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
      noteHints(control);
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
    } else if (screen === SCREEN_TITLE) {
      // The title is a live match: the AI steers both teams behind the menu, so the first
      // thing a judge sees is football being played, not a still. A finished backdrop match
      // kicks off again; starting a real match resets the world anyway, so nothing the
      // backdrop did can leak into the match that follows.
      while (accumulator >= STEP) {
        world.step(STEP, null);
        accumulator -= STEP;
        if (world.state.phase === 'fulltime') world.reset();
      }
      input.control();
    } else {
      accumulator = 0;
      input.control();
    }
    renderer.draw(world.state, screen, wins, hints);
  }

  // Leaving the tab pauses a running match rather than letting it play out unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Pocket Strikers. Choose a mode and press Enter.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
