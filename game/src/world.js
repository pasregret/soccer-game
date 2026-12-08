// The match itself, with no drawing and no browser in it: two teams of four (a keeper and three
// outfielders each), the ball, dribbling, passes, shots, tackles, goals, two halves with a side
// swap, and the pauses between them. step() advances one fixed step and returns what happened
// as bit flags, so the caller can react (sound, announcements) without the world knowing about
// screens. The blue team is steered by the `human` control object when one is passed; with no
// human (the screenshot scenes) the same AI steers both teams, so a staged match is a real one.
import { AI, BALL, DIFFICULTY, FORMATION, KEEPER, MATCH, PALETTE, PITCH, PLAYER } from './config.js';

export const EVENT_GOAL = 1;
export const EVENT_SAVE = 2;
export const EVENT_KICK = 4;
export const EVENT_TACKLE = 8;
export const EVENT_WHISTLE = 16;
export const EVENT_WIDE = 32;

const CENTRE_X = (PITCH.left + PITCH.right) / 2;
const CENTRE_Y = (PITCH.top + PITCH.bottom) / 2;
const PITCH_W = PITCH.right - PITCH.left;
const PITCH_H = PITCH.bottom - PITCH.top;
const PARTICLE_COUNT = 120;
const TRAIL_COUNT = 14;

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function distance(ax, ay, bx, by) {
  return Math.hypot(bx - ax, by - ay);
}

/** Shirt numbers by formation spot: keeper, defender, midfielder, forward. */
const NUMBERS = [1, 4, 8, 9];

export function createWorld(random) {
  const players = [];
  for (let team = 0; team < 2; team += 1) {
    for (let spot = 0; spot < FORMATION.length; spot += 1) {
      players.push({
        team,
        role: FORMATION[spot].role,
        spot,
        number: NUMBERS[spot],
        x: 0, y: 0, vx: 0, vy: 0,
        faceX: team === 0 ? 1 : -1, faceY: 0,
        homeX: 0, homeY: 0,
        stun: 0, stamina: 1, decide: 0, tackleCd: 0, hold: 0, dive: 0,
        diveDirY: 0, charge: 0,
      });
    }
  }
  const ball = {
    x: CENTRE_X, y: CENTRE_Y, vx: 0, vy: 0,
    owner: null, lastKicker: null, retake: 0, receiver: null, shotBy: -1,
    /** Sideways bend on a struck ball (-1..1) and the pattern's visual rotation. */
    spin: 0, rot: 0,
  };
  const particles = [];
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: PALETTE.gold, size: 3 });
  }
  const trail = [];
  for (let index = 0; index < TRAIL_COUNT; index += 1) trail.push({ x: CENTRE_X, y: CENTRE_Y });
  /** The squad backwards: play alternates which side moves first, step by step (see playStep). */
  const playersRev = [...players].reverse();

  const state = {
    players, ball, particles, trail,
    trailHead: 0,
    phase: 'kickoff',
    phaseTimer: MATCH.kickoffPause,
    half: 1,
    clock: 0,
    elapsed: 0,
    score: [0, 0],
    kickoffTeam: 0,
    firstKickoff: 0,
    lastScorer: -1,
    active: 5,
    commentary: 'Kickoff!',
    commentaryTimer: 3,
    shake: 0,
    /** Steps played this match: its parity deals the first move to each side in turn. */
    tick: 0,
    /** The shootout state while a drawn match is settled from the spot, else null. */
    shootout: null,
    /** The chosen difficulty ('amateur' | 'pro' | 'legend'); tunes the red side only. */
    difficulty: 'pro',
    /** The title-screen selection: 'quick' for one match, 'cup' for the Pocket Cup. */
    mode: 'quick',
    /** Which title-screen row the arrows are on (0 mode, 1 difficulty). */
    menuRow: 0,
    /**
     * The cup run in progress, else null: { round, wins, done, champion, result, lastScore,
     * lastPens }. The caller sets it before the first round; the world keeps the book after
     * each match — a win advances the round (or lifts the cup on round 3), a loss ends it.
     * A Quick Match leaves it null, so a plain match's simulation is untouched by the cup.
     */
    cup: null,
    /** The net ripple after a goal: 1 the moment the ball hits it, fading to 0. */
    netHit: 0,
    netSide: 0,
    /** Match facts for the panels: shots, shots on target and owned steps per team. */
    stats: { shots: [0, 0], onTarget: [0, 0], possession: [0, 0] },
    /** One entry per goal: { team, number, label } with the match-clock time it went in. */
    scorers: [],
  };

  /** The way a team attacks this half: 1 toward the right goal, -1 toward the left. */
  function attackDir(team) {
    return state.half === 1 ? (team === 0 ? 1 : -1) : (team === 0 ? -1 : 1);
  }

  function ownGoalX(team) {
    return attackDir(team) > 0 ? PITCH.left : PITCH.right;
  }

  function targetGoalX(team) {
    return attackDir(team) > 0 ? PITCH.right : PITCH.left;
  }

  function formationHome(player) {
    const spot = FORMATION[player.spot];
    const dir = attackDir(player.team);
    const x = dir > 0 ? PITCH.left + spot.x * PITCH_W : PITCH.right - spot.x * PITCH_W;
    return { x, y: PITCH.top + spot.y * PITCH_H };
  }

  function say(text, seconds) {
    state.commentary = text;
    state.commentaryTimer = seconds;
  }

  /** Pick one line from a table with the match's own random stream, so replays agree. */
  function pick(lines) {
    return lines[Math.floor(random() * lines.length)];
  }

  const SAVE_LINES = ['Saved! The keeper holds it.', 'What a stop from the keeper!', 'The keeper reads it all the way!', 'Strong hands — held at the second attempt.'];
  const TIP_LINES = ['Saved! Tipped away!', 'The keeper gets fingertips to it!', 'Pushed away at full stretch!', 'Turned behind by the keeper!'];
  const BLOCK_LINES = ['Blocked! Bodies on the line.', 'A brave block in the box!', 'Charged down at the last moment!', 'It cannons off a defender!'];
  const WIDE_LINES = ['Wide! Past the post.', 'Just past the upright!', 'It flashes across the face of goal!', 'Off target — a let-off for the defence.'];
  const NEAR_LINES = ['So close! Inches wide of the post!', 'Ooh! That had the keeper beaten!', 'A whisker away from the corner!'];
  const TACKLE_LINES = ['wins it back!', 'crunches in and takes it!', 'nicks it away!', 'steps in — ball won!'];

  /** Put both teams in formation and the ball on the centre spot with the kickoff side's mid. */
  function setupKickoff(team) {
    state.kickoffTeam = team;
    for (const player of players) {
      const home = formationHome(player);
      player.x = home.x;
      player.y = home.y;
      player.vx = 0;
      player.vy = 0;
      player.stun = 0;
      player.stamina = 1;
      player.dive = 0;
      player.charge = 0;
      player.hold = 0;
      player.faceX = attackDir(player.team);
      player.faceY = 0;
      player.homeX = home.x;
      player.homeY = home.y;
      if (player.team !== team) {
        // The side without the ball waits in its own half, as at a real kickoff.
        if (attackDir(player.team) > 0) player.x = Math.min(player.x, CENTRE_X - 34);
        else player.x = Math.max(player.x, CENTRE_X + 34);
      }
    }
    const mid = players[team * 4 + 2];
    mid.x = CENTRE_X;
    mid.y = CENTRE_Y;
    const fwd = players[team * 4 + 3];
    fwd.x = CENTRE_X - attackDir(team) * 52;
    fwd.y = CENTRE_Y + 44;
    ball.x = CENTRE_X;
    ball.y = CENTRE_Y;
    ball.vx = 0;
    ball.vy = 0;
    ball.owner = mid;
    ball.lastKicker = null;
    ball.retake = 0;
    ball.receiver = null;
    ball.shotBy = -1;
    for (const point of trail) {
      point.x = CENTRE_X;
      point.y = CENTRE_Y;
    }
  }

  function reset() {
    // A fresh match clears the last match's cup result (the book for the round about to
    // be played); the round, the wins and the done/champion flags carry over the run.
    if (state.cup !== null) state.cup.result = null;
    state.score = [0, 0];
    state.half = 1;
    state.clock = 0;
    state.elapsed = 0;
    state.firstKickoff = 0;
    state.lastScorer = -1;
    state.active = 2;
    state.shake = 0;
    state.tick = 1;
    state.shootout = null;
    state.netHit = 0;
    state.phase = 'kickoff';
    state.phaseTimer = MATCH.kickoffPause;
    state.stats = { shots: [0, 0], onTarget: [0, 0], possession: [0, 0] };
    state.scorers = [];
    ball.spin = 0;
    ball.rot = 0;
    for (const particle of particles) particle.active = false;
    setupKickoff(0);
    say('Kickoff!', 2.5);
  }

  function burst(x, y, team) {
    const colors = [team === 0 ? PALETTE.blue : PALETTE.red, PALETTE.gold, PALETTE.text];
    let made = 0;
    for (const particle of particles) {
      if (made >= 70) break;
      if (particle.active) continue;
      particle.active = true;
      particle.x = x;
      particle.y = y;
      const angle = random() * Math.PI * 2;
      const speed = 90 + random() * 330;
      particle.vx = Math.cos(angle) * speed;
      particle.vy = Math.sin(angle) * speed - 60;
      particle.maxLife = 0.7 + random() * 0.9;
      particle.life = particle.maxLife;
      particle.color = colors[Math.floor(random() * colors.length)];
      particle.size = 2 + random() * 3.5;
      made += 1;
    }
  }

  function kickBall(player, targetX, targetY, speed, isShot, spin) {
    const dx = targetX - ball.x;
    const dy = targetY - ball.y;
    const length = Math.hypot(dx, dy) || 1;
    ball.owner = null;
    ball.vx = (dx / length) * speed;
    ball.vy = (dy / length) * speed;
    ball.lastKicker = player;
    ball.retake = BALL.retakeDelay;
    ball.shotBy = isShot ? player.team : -1;
    ball.spin = spin === undefined ? 0 : spin;
    player.faceX = dx / length;
    player.faceY = dy / length;
    return EVENT_KICK;
  }

  /** The teammate a pass should go to: the most advanced one with a clear-ish lane. */
  function bestPassTarget(player) {
    const dir = attackDir(player.team);
    let best = null;
    let bestScore = -Infinity;
    for (const mate of players) {
      if (mate.team !== player.team || mate === player || mate.role === 'gk') continue;
      const forward = (mate.x - player.x) * dir;
      let nearestFoe = Infinity;
      for (const foe of players) {
        if (foe.team === player.team) continue;
        nearestFoe = Math.min(nearestFoe, distance(mate.x, mate.y, foe.x, foe.y));
      }
      const score = forward * 1.4 + nearestFoe * 0.9 - distance(player.x, player.y, mate.x, mate.y) * 0.25;
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  function doPass(player, humanPass) {
    const target = bestPassTarget(player);
    if (target === null) return 0;
    // Lead the receiver properly: aim where they will be when the ball arrives, and strike
    // the pass as hard as its length asks — a five-yard layoff is cushioned, a switch is driven.
    // A human's pass leaves the foot a touch quicker (6% more pace); the AI's is unchanged,
    // so the autopilot matches and the seeds table are byte-for-byte the v4 ones.
    const dist = distance(player.x, player.y, target.x, target.y);
    const speed = clamp(430 + dist * 0.62, BALL.passSpeedMin, BALL.passSpeedMax) * (humanPass ? 1.06 : 1);
    const flight = dist / speed;
    ball.receiver = target;
    return kickBall(player, target.x + target.vx * flight * 0.9, target.y + target.vy * flight * 0.9, speed, false);
  }

  /**
   * Strike at goal. `power` is 1 for the AI; the human's charged shot scales it from a placed
   * effort (about 0.55) to a full-blooded one (about 1.2). Shots bend: the spin follows how
   * far across goal the aim sits, so corners curl away from the keeper.
   */
  function doShoot(player, aimY, power) {
    const goalX = targetGoalX(player.team);
    let targetY = aimY === null ? CENTRE_Y + (random() * 2 - 1) * PITCH.goalHalf * 0.62 : aimY;
    ball.receiver = null;
    const dist = distance(player.x, player.y, goalX, CENTRE_Y);
    if (aimY === null) {
      // A struck ball is not a laser: the longer the shot, the wider its aim can wander, so
      // some efforts flash past the post instead of testing the keeper every time.
      targetY += (random() * 2 - 1) * clamp(dist / 7, 0, 72) * aiTune(player.team).aim;
    }
    const strike = power === undefined ? 1 : power;
    const speed = clamp(BALL.shotSpeed * (0.72 + dist / 900) * strike, 430, BALL.shotSpeed * 1.18);
    const spin = clamp((targetY - CENTRE_Y) / PITCH.goalHalf, -1, 1) * (0.45 + random() * 0.35);
    state.stats.shots[player.team] += 1;
    return kickBall(player, goalX, targetY, speed, true, spin);
  }

  function nearestMate(team, x, y, roles) {
    let best = null;
    let bestDist = Infinity;
    for (const player of players) {
      if (player.team !== team) continue;
      if (roles !== null && !roles.includes(player.role)) continue;
      const d = distance(x, y, player.x, player.y);
      if (d < bestDist) {
        bestDist = d;
        best = player;
      }
    }
    return best;
  }

  /** A lunge at the carrier: win the ball loose and stun them, or miss and be stunned instead. */
  function tryTackle(player, dt) {
    const carrier = ball.owner;
    if (carrier === null || carrier.team === player.team || player.tackleCd > 0) return 0;
    if (distance(player.x, player.y, carrier.x, carrier.y) > 52) return 0;
    player.tackleCd = 0.9;
    if (random() < 0.62) {
      ball.owner = null;
      ball.receiver = null;
      ball.shotBy = -1;
      ball.lastKicker = carrier;
      ball.retake = BALL.retakeDelay;
      const away = Math.atan2(ball.y - carrier.y, ball.x - carrier.x);
      ball.vx = Math.cos(away) * 150;
      ball.vy = Math.sin(away) * 150;
      carrier.stun = PLAYER.stunTackled;
      say(`${player.team === 0 ? 'Blue' : 'Red'} ${pick(TACKLE_LINES)}`, 1.6);
      return EVENT_TACKLE;
    }
    player.stun = PLAYER.stunMissed;
    return 0;
  }

  /**
   * How hard a side works: both step up after the break, and whichever side is chasing the
   * game presses a step harder. It used to be red alone who got this lift — with the step
   * order biased the other way the two wrongs roughly cancelled, but once the order was
   * dealt fairly the lift showed for what it was: a handicap. Now it is every side's.
   */
  const NEUTRAL_TUNE = { speed: 1, decide: 1, aim: 1 };

  /** The difficulty tuning for a side: red carries the chosen level, blue is always neutral. */
  function aiTune(team) {
    if (team !== 1) return NEUTRAL_TUNE;
    return DIFFICULTY[state.difficulty] ?? NEUTRAL_TUNE;
  }

  function teamEffort(team) {
    let effort = 1;
    if (state.half === 2) effort += AI.pressBoost;
    const deficit = state.score[1 - team] - state.score[team];
    if (deficit > 0) effort += AI.pressBoost;
    // A side three down is not beaten yet, it is angry: the chase doubles, which keeps
    // runaway scorelines the exception rather than a habit of the sim.
    if (deficit >= 3) effort += AI.pressBoost;
    return effort;
  }

  /** Steer one player toward a point at a capped speed; returns nothing, sets a wish velocity. */
  function wishMove(player, tx, ty, cap) {
    const dx = tx - player.x;
    const dy = ty - player.y;
    const d = Math.hypot(dx, dy);
    if (d < 4) {
      player.wishX = 0;
      player.wishY = 0;
      return;
    }
    const speed = Math.min(cap, d * 4);
    player.wishX = (dx / d) * speed;
    player.wishY = (dy / d) * speed;
  }

  function keeperControl(player, dt) {
    const foe = 1 - player.team;
    const kSpeed = aiTune(player.team).speed;
    const goalX = ownGoalX(player.team);
    const intoPitch = attackDir(player.team);
    const homeX = goalX + intoPitch * 22;
    const distBallGoal = Math.abs(ball.x - goalX);

    if (ball.owner === player) {
      // The keeper holds, then launches it long toward the forward: no dithering at the back.
      player.hold += dt;
      player.wishX = 0;
      player.wishY = 0;
      if (player.hold > 0.6) {
        player.hold = 0;
        const fwd = players[player.team * 4 + 3];
        return kickBall(player, fwd.x + attackDir(player.team) * 130, fwd.y, 640, false);
      }
      return 0;
    }

    // A shot coming in: dive toward where the ball will cross the line. On Legend the red
    // keeper reads it a touch sooner — a lower speed bar for the dive, so he commits on
    // strikes the Pro keeper would still be watching. (Pro, and the staged matches, are
    // untouched: the bar only moves when the difficulty is legend and the keeper is red.)
    const diveSpeed = KEEPER.diveSpeed
      * (state.difficulty === 'legend' && player.team === 1 ? 0.9 : 1);
    if (ball.owner === null && ball.shotBy === foe && distBallGoal < KEEPER.diveRange
        && Math.sign(ball.vx) === -intoPitch && Math.abs(ball.vx) > diveSpeed) {
      const time = distBallGoal / Math.abs(ball.vx);
      const crossY = clamp(ball.y + ball.vy * time, PITCH.top + 12, PITCH.bottom - 12);
      player.dive = 0.5;
      player.diveDirY = crossY >= player.y ? 1 : -1;
      wishMove(player, homeX, crossY, KEEPER.runSpeed * 1.55 * kSpeed);
      return 0;
    }

    // A loose ball close to goal with no foe nearer: rush out and claim it.
    if (ball.owner === null && ball.shotBy === -1) {
      const dMe = distance(player.x, player.y, ball.x, ball.y);
      const nearestFoe = nearestMate(foe, ball.x, ball.y, null);
      const dFoe = nearestFoe === null ? Infinity : distance(nearestFoe.x, nearestFoe.y, ball.x, ball.y);
      if (dMe < KEEPER.rushDistance && dMe < dFoe) {
        wishMove(player, ball.x, ball.y, KEEPER.runSpeed * kSpeed);
        return 0;
      }
    }

    // Otherwise patrol an arc in front of the goal: out and across toward the ball's side
    // while it is far away, dropping back to the line and squaring up as it closes in.
    const shade = distBallGoal > 430 ? 0.55 : 0.92;
    const targetY = clamp(CENTRE_Y + (ball.y - CENTRE_Y) * shade, CENTRE_Y - PITCH.goalHalf - 16, CENTRE_Y + PITCH.goalHalf + 16);
    const arcOut = clamp((distBallGoal - 150) / 700, 0, 1) * KEEPER.arcOut
      + clamp((430 - distBallGoal) * 0.05, 0, 14);
    const targetX = homeX + intoPitch * arcOut;
    wishMove(player, targetX, targetY, KEEPER.runSpeed * kSpeed);
    return 0;
  }

  /** AI for one outfielder; fills wish velocity and may kick or tackle. Returns event flags. */
  function outfieldAI(player, dt) {
    const team = player.team;
    const foe = 1 - team;
    const dir = attackDir(team);
    const effort = teamEffort(team);
    const tune = aiTune(team);
    const carrier = ball.owner;
    player.decide -= dt;

    if (carrier === player) {
      const goalX = targetGoalX(team);
      const distGoal = distance(player.x, player.y, goalX, CENTRE_Y);
      const presser = nearestMate(foe, player.x, player.y, null);
      const pressDist = presser === null ? Infinity : distance(presser.x, presser.y, player.x, player.y);
      if (player.decide <= 0) {
        player.decide = (0.26 + random() * 0.22) * tune.decide;
        if (distGoal < AI.shootRange && Math.abs(player.y - CENTRE_Y) < 265) {
          return doShoot(player, null);
        }
        if (pressDist < AI.pressRadius * effort || random() < 0.22) {
          return doPass(player);
        }
      }
      // Dribble at the goal, bending away from the nearest challenger.
      let tx = goalX;
      let ty = CENTRE_Y + (player.y - CENTRE_Y) * 0.35;
      if (presser !== null && pressDist < 92) {
        ty = player.y + (player.y >= presser.y ? 66 : -66);
        tx = player.x + dir * 120;
      }
      wishMove(player, tx, ty, PLAYER.runSpeed * 0.94 * effort * tune.speed);
      return 0;
    }

    if (carrier !== null && carrier.team === team) {
      // A teammate has it: offer a run worth passing to, blended with the formation spot so
      // the shape stays varied. The forward leans toward a lane beyond the carrier, on the
      // far side from where the carrier runs; the midfielder slides into the carrier's lane
      // a step behind the play; the defender steps up to keep the side compact.
      const shiftX = (ball.x - CENTRE_X) * AI.ballShift;
      const shiftY = (ball.y - CENTRE_Y) * AI.ballShift;
      let tx = player.homeX + shiftX + dir * (player.role === 'fwd' ? 52 : 22);
      let ty = player.homeY + shiftY;
      let cap = PLAYER.jogSpeed + 40;
      if (player.role === 'fwd') {
        const lane = carrier.y <= CENTRE_Y ? 1 : -1;
        const runX = carrier.x + dir * 112;
        const runY = clamp(carrier.y + lane * 96, PITCH.top + 44, PITCH.bottom - 44);
        tx = (tx + runX) / 2;
        ty = (ty + runY) / 2;
        cap = PLAYER.runSpeed * 0.82;
      } else if (player.role === 'mid') {
        tx = (tx + (carrier.x - dir * 30)) / 2;
        ty = (ty + carrier.y) / 2;
        cap = PLAYER.runSpeed * 0.7;
      }
      if (ball.receiver === player) {
        tx = ball.x + ball.vx * 0.22;
        ty = ball.y + ball.vy * 0.22;
        cap = PLAYER.runSpeed;
      }
      wishMove(player, tx, ty, cap);
      return 0;
    }

    if (carrier !== null) {
      // Defending: the nearest presses the carrier, the next sits goal-side, the rest hold shape.
      const mates = players.filter((p) => p.team === team && p.role !== 'gk')
        .sort((a, b) => distance(a.x, a.y, carrier.x, carrier.y) - distance(b.x, b.y, carrier.x, carrier.y));
      if (mates[0] === player) {
        wishMove(player, carrier.x + carrier.vx * 0.16, carrier.y + carrier.vy * 0.16, PLAYER.runSpeed * effort * tune.speed);
        return tryTackle(player, dt);
      }
      if (mates[1] === player) {
        const gx = ownGoalX(team);
        wishMove(player, carrier.x + (gx - carrier.x) * 0.34, carrier.y + (CENTRE_Y - carrier.y) * 0.2, PLAYER.runSpeed * 0.92);
        return tryTackle(player, dt);
      }
      // The third man shades toward the opponents' most advanced player on his side of the
      // pitch — halfway between his spot and a goal-side mark, so he narrows the through
      // ball without abandoning his zone to chase it.
      const gxForSort = ownGoalX(team);
      const threat = players
        .filter((p) => p.team === foe && p.role !== 'gk')
        .sort((a, b) => Math.abs(a.x - gxForSort) - Math.abs(b.x - gxForSort))[0];
      if (threat !== undefined && Math.sign(threat.y - CENTRE_Y) === Math.sign(player.homeY - CENTRE_Y)) {
        const gx = ownGoalX(team);
        const markX = threat.x + (gx - threat.x) * 0.16;
        const markY = threat.y + (CENTRE_Y - threat.y) * 0.12;
        const shiftX2 = (ball.x - CENTRE_X) * AI.ballShift;
        const shiftY2 = (ball.y - CENTRE_Y) * AI.ballShift;
        wishMove(player,
          (player.homeX + shiftX2 + markX) / 2, (player.homeY + shiftY2 + markY) / 2,
          PLAYER.jogSpeed + 50);
        return 0;
      }
      const shiftX = (ball.x - CENTRE_X) * AI.ballShift;
      const shiftY = (ball.y - CENTRE_Y) * AI.ballShift;
      wishMove(player, player.homeX + shiftX, player.homeY + shiftY, PLAYER.jogSpeed + 30);
      return 0;
    }

    // Loose ball: the nearest outfielder of the side goes for it, the rest keep shape.
    if (ball.receiver === player) {
      wishMove(player, ball.x + ball.vx * 0.2, ball.y + ball.vy * 0.2, PLAYER.runSpeed);
      return 0;
    }
    // A long pass bound for an opponent: the nearest defender to the lane steps across its
    // middle and may cut it out. Short passes are too quick to read, and he steps to the lane
    // rather than chasing the ball itself — an interception is a chance, not a certainty.
    if (ball.receiver !== null && ball.receiver.team === foe && ball.shotBy === -1) {
      const laneX = (ball.x + ball.receiver.x) / 2;
      const laneY = (ball.y + ball.receiver.y) / 2;
      const laneLength = distance(ball.x, ball.y, ball.receiver.x, ball.receiver.y);
      if (laneLength > 250 && distance(player.x, player.y, laneX, laneY) < 190) {
        const interceptor = nearestMate(team, laneX, laneY, ['def', 'mid', 'fwd']);
        if (interceptor === player) {
          wishMove(player, laneX, laneY, PLAYER.runSpeed * 0.85 * effort * tune.speed);
          return 0;
        }
      }
    }
    const chaser = nearestMate(team, ball.x, ball.y, ['def', 'mid', 'fwd']);
    if (chaser === player) {
      wishMove(player, ball.x + ball.vx * 0.18, ball.y + ball.vy * 0.18, PLAYER.runSpeed * effort * tune.speed);
      return 0;
    }
    // A loose ball right in front of your own goal is everybody's business: the next nearest
    // closes in too. Any further out he holds his spot — when this reached a third of the pitch
    // the whole defence converged and no attack ever grew into a shot.
    const second = players
      .filter((p) => p.team === team && p.role !== 'gk' && p !== chaser)
      .sort((a, b) => distance(a.x, a.y, ball.x, ball.y) - distance(b.x, b.y, ball.x, ball.y))[0];
    if (second === player && Math.abs(ball.x - ownGoalX(team)) < PITCH_W * 0.2) {
      wishMove(player, ball.x + ball.vx * 0.1, ball.y + ball.vy * 0.1, PLAYER.runSpeed * 0.85);
      return 0;
    }
    const shiftX = (ball.x - CENTRE_X) * AI.ballShift;
    const shiftY = (ball.y - CENTRE_Y) * AI.ballShift;
    wishMove(player, player.homeX + shiftX, player.homeY + shiftY, PLAYER.jogSpeed);
    return 0;
  }

  /** The human's player: movement from the keys, and pass / shoot / tackle from the presses. */
  function humanControl(player, human, dt) {
    const carrier = ball.owner;
    if (human.pass && carrier === player) return doPass(player, true);
    if (carrier === player) {
      // Holding the shoot key winds the shot up; letting go strikes it. A quick tap is a
      // placed shot, a full hold a driven one — and the ring fills while you hold.
      player.charge = Math.min(1, (human.shootHeld || 0) / PLAYER.chargeSeconds);
      if (human.shootCharge !== null && human.shootCharge !== undefined) {
        const aimY = CENTRE_Y + human.moveY * PITCH.goalHalf * 0.85;
        const power = 0.55 + Math.min(1, human.shootCharge / PLAYER.chargeSeconds) * 0.65;
        player.charge = 0;
        return doShoot(player, aimY, power);
      }
    } else {
      player.charge = 0;
      if (human.shoot) return tryTackle(player, dt);
    }
    const length = Math.hypot(human.moveX, human.moveY);
    if (length === 0) {
      player.wishX = 0;
      player.wishY = 0;
      return 0;
    }
    const wantSprint = human.sprint && player.stamina > 0.04;
    const cap = (wantSprint ? PLAYER.sprintSpeed : PLAYER.runSpeed) * (carrier === player ? 0.96 : 1);
    player.wishX = (human.moveX / length) * cap;
    player.wishY = (human.moveY / length) * cap;
    player.sprinting = wantSprint;
    return 0;
  }

  function movePlayers(dt, boostIndex) {
    for (let index = 0; index < players.length; index += 1) {
      const player = players[index];
      if (player.stun > 0) {
        player.stun -= dt;
        player.wishX = 0;
        player.wishY = 0;
      }
      if (player.tackleCd > 0) player.tackleCd -= dt;
      if (player.dive > 0) player.dive -= dt;
      const sprinting = player.sprinting === true && (player.wishX !== 0 || player.wishY !== 0);
      if (sprinting) player.stamina = Math.max(0, player.stamina - PLAYER.staminaDrain * dt);
      else player.stamina = Math.min(PLAYER.staminaMax, player.stamina + PLAYER.staminaRegen * dt);
      player.sprinting = false;

      // Exponential approach: a player spins up and settles smoothly instead of sliding at a
      // fixed lerp, and a hard change of wish turns through the body, not around it. The one
      // player a human is steering turns on a quicker rate (humanTurnBoost) — the keys answer
      // a beat sooner — and every other player, and every autopilot match, keeps the v4 rate.
      const rate = index === boostIndex ? PLAYER.moveRate * PLAYER.humanTurnBoost : PLAYER.moveRate;
      const blend = 1 - Math.exp(-rate * dt);
      player.vx += (player.wishX - player.vx) * blend;
      player.vy += (player.wishY - player.vy) * blend;
      player.x += player.vx * dt;
      player.y += player.vy * dt;
      if (Math.abs(player.vx) + Math.abs(player.vy) > 12) {
        const length = Math.hypot(player.vx, player.vy);
        player.faceX = player.vx / length;
        player.faceY = player.vy / length;
      }
      player.x = clamp(player.x, PITCH.left + 6, PITCH.right - 6);
      player.y = clamp(player.y, PITCH.top + 10, PITCH.bottom - 10);
    }
    // Soft shoulders: nobody stands inside anybody else.
    for (let a = 0; a < players.length; a += 1) {
      for (let b = a + 1; b < players.length; b += 1) {
        const pa = players[a];
        const pb = players[b];
        const dx = pb.x - pa.x;
        const dy = pb.y - pa.y;
        const d = Math.hypot(dx, dy);
        const min = PLAYER.radius * 2 - 2;
        if (d > 0.01 && d < min) {
          const push = ((min - d) / 2) * 0.6;
          pa.x -= (dx / d) * push;
          pa.y -= (dy / d) * push;
          pb.x += (dx / d) * push;
          pb.y += (dy / d) * push;
        }
      }
    }
  }

  function goalScored(scorer) {
    state.score[scorer] += 1;
    state.lastScorer = scorer;
    state.phase = 'goal';
    state.phaseTimer = MATCH.goalPause;
    state.shake = 9;
    // A goal is a shot on target by definition; a dribbled-in one counts as a shot too, so
    // the stats panel never shows more on target than attempted.
    if (ball.shotBy === scorer) {
      state.stats.onTarget[scorer] += 1;
    } else if (ball.shotBy === -1) {
      state.stats.shots[scorer] += 1;
      state.stats.onTarget[scorer] += 1;
    }
    const scorerPlayer = ball.lastKicker !== null && ball.lastKicker.team === scorer
      ? ball.lastKicker
      : nearestMate(scorer, ball.x, ball.y, ['def', 'mid', 'fwd']);
    const totalSeconds = (state.half - 1) * MATCH.halfSeconds + state.clock;
    const mm = Math.floor(totalSeconds / 60);
    const ss = Math.floor(totalSeconds % 60);
    state.scorers.push({
      team: scorer,
      number: scorerPlayer === null ? 0 : scorerPlayer.number,
      label: `${mm}:${ss < 10 ? '0' : ''}${ss}`,
    });
    const goalX = scorer === 0 ? targetGoalX(0) : targetGoalX(1);
    burst(goalX, ball.y, scorer);
    state.netHit = 1;
    state.netSide = goalX === PITCH.left ? -1 : 1;
    ball.owner = null;
    ball.shotBy = -1;
    ball.spin = 0;
    // The call names the moment: an opener, a leveller, a lead, or a consolation.
    const name = scorer === 0 ? 'Blue' : 'Red';
    const mine = state.score[scorer];
    const theirs = state.score[1 - scorer];
    const scoreline = `${state.score[0]}-${state.score[1]}`;
    let call;
    if (mine === theirs) call = `GOAL! ${name} levels it at ${scoreline}!`;
    else if (mine === theirs + 1 && mine + theirs > 1) call = `GOAL! ${name} takes the lead, ${scoreline}!`;
    else if (mine > theirs) call = `GOAL! ${name} again — ${scoreline}!`;
    else if (theirs - mine === 1) call = `GOAL! ${name} pulls one back, ${scoreline}!`;
    else call = `GOAL! ${name} finds the net, ${scoreline}!`;
    say(call, MATCH.goalPause);
    return EVENT_GOAL | EVENT_WHISTLE;
  }

  function moveBall(dt) {
    let events = 0;
    if (ball.retake > 0) ball.retake -= dt;

    if (ball.owner !== null) {
      const owner = ball.owner;
      if (owner.stun > 0) {
        ball.owner = null;
      } else {
        ball.x = owner.x + owner.faceX * BALL.dribbleGap;
        ball.y = owner.y + owner.faceY * BALL.dribbleGap;
        ball.vx = owner.vx;
        ball.vy = owner.vy;
        ball.rot = Math.atan2(owner.faceY, owner.faceX);
      }
    }

    if (ball.owner === null) {
      // Spin bends a struck ball: rotate its flight a little each step, the bend fading as
      // the pace drops, and roll the pattern by the distance travelled. The turn is signed
      // by the direction of travel: screen y runs downward, so one fixed rotation bends a
      // rightward shot toward its corner and a leftward shot back toward the keeper — the
      // same strike was worth more at one end than the other until the sign was dealt in.
      const flightSpeed = Math.hypot(ball.vx, ball.vy);
      if (ball.spin !== 0 && flightSpeed > 60) {
        const bend = ball.spin * BALL.curveRate * dt * Math.min(1, flightSpeed / BALL.shotSpeed) * Math.sign(ball.vx);
        const cos = Math.cos(bend);
        const sin = Math.sin(bend);
        const nvx = ball.vx * cos - ball.vy * sin;
        ball.vy = ball.vx * sin + ball.vy * cos;
        ball.vx = nvx;
        ball.spin *= Math.pow(0.55, dt);
      }
      ball.rot += (flightSpeed * dt) / BALL.radius;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      const keep = Math.pow(BALL.keepPerSecond, dt);
      ball.vx *= keep;
      ball.vy *= keep;
      if (Math.hypot(ball.vx, ball.vy) < 7) {
        ball.vx = 0;
        ball.vy = 0;
        ball.spin = 0;
      }
      // The goal lines: inside the mouth it is a goal, outside it the ball stays in play.
      if (ball.x - BALL.radius < PITCH.left) {
        if (Math.abs(ball.y - CENTRE_Y) < PITCH.goalHalf) return events | goalScored(attackDir(0) < 0 ? 0 : 1);
        ball.x = PITCH.left + BALL.radius;
        ball.vx = Math.abs(ball.vx) * 0.62;
        if (ball.shotBy !== -1) {
          say(Math.abs(ball.y - CENTRE_Y) < PITCH.goalHalf + 30 ? pick(NEAR_LINES) : pick(WIDE_LINES), 1.8);
          ball.shotBy = -1;
          ball.spin = 0;
          events |= EVENT_WIDE;
        }
      } else if (ball.x + BALL.radius > PITCH.right) {
        if (Math.abs(ball.y - CENTRE_Y) < PITCH.goalHalf) return events | goalScored(attackDir(0) > 0 ? 0 : 1);
        ball.x = PITCH.right - BALL.radius;
        ball.vx = -Math.abs(ball.vx) * 0.62;
        if (ball.shotBy !== -1) {
          say(Math.abs(ball.y - CENTRE_Y) < PITCH.goalHalf + 30 ? pick(NEAR_LINES) : pick(WIDE_LINES), 1.8);
          ball.shotBy = -1;
          ball.spin = 0;
          events |= EVENT_WIDE;
        }
      }
      if (ball.y - BALL.radius < PITCH.top) {
        ball.y = PITCH.top + BALL.radius;
        ball.vy = Math.abs(ball.vy) * 0.62;
      } else if (ball.y + BALL.radius > PITCH.bottom) {
        ball.y = PITCH.bottom - BALL.radius;
        ball.vy = -Math.abs(ball.vy) * 0.62;
      }

      // A touch: a slow ball is gathered, a fast one is blocked away — keepers get a bigger reach.
      // The touch is offered in the opposite order to the one playStep just used: the side
      // that decided second this step reaches the ball first, so the step's two advantages
      // are split between the teams instead of stacking on one.
      const speed = Math.hypot(ball.vx, ball.vy);
      const touchOrder = state.tick % 2 === 0 ? playersRev : players;
      for (const player of touchOrder) {
        if (player.stun > 0) continue;
        if (player === ball.lastKicker && ball.retake > 0) continue;
        const reach = PLAYER.radius + BALL.radius + (player.dive > 0 ? KEEPER.diveReach : 0);
        if (distance(player.x, player.y, ball.x, ball.y) > reach) continue;
        const captureLimit = ball.receiver === player ? BALL.captureSpeed * 1.2 : BALL.captureSpeed;
        if (speed < captureLimit || player.role === 'gk' && speed < BALL.captureSpeed * 1.25) {
          ball.owner = player;
          ball.receiver = null;
          if (ball.shotBy !== -1 && ball.shotBy !== player.team) {
            if (player.role === 'gk') state.stats.onTarget[ball.shotBy] += 1;
            say(player.role === 'gk' ? pick(SAVE_LINES) : pick(BLOCK_LINES), 1.8);
            events |= EVENT_SAVE;
          }
          ball.shotBy = -1;
          ball.spin = 0;
          ball.vx = 0;
          ball.vy = 0;
          break;
        }
        // Too hot to hold: knock it away from the touch.
        const nx = (ball.x - player.x) / (distance(player.x, player.y, ball.x, ball.y) || 1);
        const ny = (ball.y - player.y) / (distance(player.x, player.y, ball.x, ball.y) || 1);
        const dot = ball.vx * nx + ball.vy * ny;
        ball.vx = (ball.vx - 2 * dot * nx) * 0.55;
        ball.vy = (ball.vy - 2 * dot * ny) * 0.55;
        ball.x = player.x + nx * (reach + 1);
        ball.y = player.y + ny * (reach + 1);
        if (ball.shotBy !== -1 && ball.shotBy !== player.team) {
          if (player.role === 'gk') state.stats.onTarget[ball.shotBy] += 1;
          say(player.role === 'gk' ? pick(TIP_LINES) : pick(BLOCK_LINES), 1.8);
          events |= EVENT_SAVE;
          ball.shotBy = -1;
          ball.spin = 0;
        }
        ball.receiver = null;
        break;
      }
    }

    // A carried ball can still be walked over the line into the net.
    if (ball.owner !== null) {
      if (ball.x - BALL.radius < PITCH.left && Math.abs(ball.y - CENTRE_Y) < PITCH.goalHalf) {
        return events | goalScored(attackDir(0) < 0 ? 0 : 1);
      }
      if (ball.x + BALL.radius > PITCH.right && Math.abs(ball.y - CENTRE_Y) < PITCH.goalHalf) {
        return events | goalScored(attackDir(0) > 0 ? 0 : 1);
      }
      ball.x = clamp(ball.x, PITCH.left - 14, PITCH.right + 14);
      ball.y = clamp(ball.y, PITCH.top + BALL.radius, PITCH.bottom - BALL.radius);
    }

    // The trail the renderer fades behind a moving ball.
    state.trailHead = (state.trailHead + 1) % TRAIL_COUNT;
    trail[state.trailHead].x = ball.x;
    trail[state.trailHead].y = ball.y;
    return events;
  }

  /** The blue outfielder the human steers: the carrier, else the one nearest the ball. */
  function pickActive() {
    if (ball.owner !== null && ball.owner.team === 0 && ball.owner.role !== 'gk') {
      state.active = players.indexOf(ball.owner);
      return;
    }
    let best = null;
    let bestDist = Infinity;
    for (const player of players) {
      if (player.team !== 0 || player.role === 'gk') continue;
      const d = distance(player.x, player.y, ball.x, ball.y);
      if (d < bestDist) {
        bestDist = d;
        best = player;
      }
    }
    if (best !== null) state.active = players.indexOf(best);
  }

  function playStep(dt, human) {
    let events = 0;
    state.clock += dt;
    if (ball.owner !== null) state.stats.possession[ball.owner.team] += 1;
    if (state.clock >= MATCH.halfSeconds) {
      if (state.half === 1) {
        state.phase = 'halftime';
        state.phaseTimer = MATCH.halfPause;
        say('Half time.', MATCH.halfPause);
        return EVENT_WHISTLE;
      }
      if (state.score[0] === state.score[1]) return startShootout(human);
      state.phase = 'fulltime';
      say('Full time!', 4);
      return EVENT_WHISTLE;
    }

    pickActive();
    // Whoever is processed first in a step decides before the other side can tackle him, so
    // a fixed order quietly hands one team the ball all match long (measured: the side moving
    // second was tackled twice as often and barely shot). The order alternates with the step
    // count instead — each side moves first on its own steps, and neither is favoured.
    state.tick += 1;
    const order = state.tick % 2 === 0 ? players : playersRev;
    for (const player of order) {
      player.wishX = 0;
      player.wishY = 0;
      player.sprinting = false;
      if (player.stun > 0) continue;
      if (player.role === 'gk') {
        events |= keeperControl(player, dt);
      } else if (human !== null && player.team === 0 && players.indexOf(player) === state.active) {
        events |= humanControl(player, human, dt);
      } else {
        events |= outfieldAI(player, dt);
        // AI players sprint when chasing a loose ball or pressing, if they have the legs.
        const wishing = Math.hypot(player.wishX, player.wishY);
        if (wishing > PLAYER.runSpeed * 0.9 && player.stamina > 0.3) player.sprinting = true;
      }
      // A kick changes the ball at once; the rest of the step must see the new carrier state.
      if (ball.owner !== null && ball.owner.stun > 0) ball.owner = null;
    }
    // The human's player turns on the quicker rate; with no human at the keys, nobody does.
    movePlayers(dt, human !== null ? state.active : -1);
    events |= moveBall(dt);
    return events;
  }

  function idleStep(dt) {
    // Between phases the players drift back toward their spots and the ball rests.
    for (const player of players) {
      player.wishX = 0;
      player.wishY = 0;
      player.sprinting = false;
      if (state.phase === 'kickoff' || state.phase === 'halftime') {
        wishMove(player, player.homeX, player.homeY, PLAYER.jogSpeed * 0.6);
      }
    }
    movePlayers(dt, -1);
    if (ball.owner !== null) {
      ball.x = ball.owner.x + ball.owner.faceX * BALL.dribbleGap;
      ball.y = ball.owner.y + ball.owner.faceY * BALL.dribbleGap;
    }
  }

  /**
   * One fixed step. `human` is the blue control object ({moveX, moveY, sprint, pass, shoot}) or
   * null, in which case the AI steers blue too and the match plays itself.
   */
  function step(dt, human) {
    let events = 0;
    state.elapsed += dt;
    if (state.commentaryTimer > 0) state.commentaryTimer -= dt;
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 16);
    if (state.netHit > 0) state.netHit = Math.max(0, state.netHit - dt * 1.1);
    for (const particle of particles) {
      if (!particle.active) continue;
      particle.life -= dt;
      if (particle.life <= 0) {
        particle.active = false;
        continue;
      }
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 260 * dt;
      particle.vx *= Math.pow(0.5, dt);
    }

    if (state.phase === 'kickoff') {
      state.phaseTimer -= dt;
      idleStep(dt);
      if (state.phaseTimer <= 0) {
        state.phase = 'play';
        say(state.half === 1 && state.clock === 0 ? 'Kickoff!' : 'Back under way!', 2);
        events |= EVENT_WHISTLE;
      }
    } else if (state.phase === 'play') {
      events |= playStep(dt, human);
    } else if (state.phase === 'goal') {
      state.phaseTimer -= dt;
      idleStep(dt);
      if (state.phaseTimer <= 0) {
        setupKickoff(1 - state.lastScorer);
        state.phase = 'kickoff';
        state.phaseTimer = MATCH.kickoffPause;
      }
    } else if (state.phase === 'halftime') {
      state.phaseTimer -= dt;
      // Walk to the spots of the new half: the formations mirror as the sides swap.
      for (const player of players) {
        const home = formationHomeFor(player, 2);
        player.homeX = home.x;
        player.homeY = home.y;
      }
      idleStep(dt);
      if (state.phaseTimer <= 0) {
        state.half = 2;
        state.clock = 0;
        setupKickoff(1 - state.firstKickoff);
        state.phase = 'kickoff';
        state.phaseTimer = MATCH.kickoffPause;
        say('Second half!', 2);
        events |= EVENT_WHISTLE;
      }
    } else if (state.phase === 'shootout') {
      events |= shootoutStep(dt, human);
    }
    // 'fulltime': nothing moves but the particles and the clock of the day.
    // A cup match's book is kept the moment it ends, once: a win advances the round (or
    // lifts the cup on round 3), a loss ends the run. The caller reads state.cup to decide
    // what panel to show; a Quick Match has no cup, so nothing here can change its sim.
    if (state.phase === 'fulltime' && state.cup !== null && state.cup.result === null) {
      const blueWon = state.score[0] > state.score[1]
        || (state.shootout !== null && state.shootout.winner === 0);
      state.cup.result = blueWon ? 'win' : 'loss';
      state.cup.lastScore = [state.score[0], state.score[1]];
      state.cup.lastPens = state.shootout !== null
        ? [state.shootout.score[0], state.shootout.score[1]] : null;
      if (blueWon) {
        state.cup.wins += 1;
        if (state.cup.round >= 3) {
          state.cup.champion = true;
          state.cup.done = true;
        } else {
          state.cup.round += 1;
        }
      } else {
        state.cup.done = true;
      }
    }
    return events;
  }

  function formationHomeFor(player, half) {
    const spot = FORMATION[player.spot];
    const dir = half === 1 ? (player.team === 0 ? 1 : -1) : (player.team === 0 ? -1 : 1);
    const x = dir > 0 ? PITCH.left + spot.x * PITCH_W : PITCH.right - spot.x * PITCH_W;
    return { x, y: PITCH.top + spot.y * PITCH_H };
  }

  // ---- The penalty shootout ------------------------------------------------
  // A drawn match is settled from the spot: five kicks each, then sudden death, all of them
  // at the right-hand goal. Shooter and keeper each pick a lane of the mouth — top, middle
  // or bottom — and the kick's fate is settled the moment it is struck, then played out in
  // the open (the flight, the dive, the deflection), so what is drawn is what was decided.
  // The human, when there is one, aims Blue's kicks and dives for Blue's keeper with the
  // arrow keys; with no human the seeded stream picks both sides, so a staged shootout in
  // the screenshot scenes plays itself out unaided.
  const SO_LANES = [-52, 0, 52];
  const SO_TAKERS = [3, 2, 1];

  function startShootout(human) {
    state.shootout = {
      score: [0, 0],
      kicks: [],
      turn: 0,
      taken: [0, 0],
      sub: 'aim',
      timer: 0,
      taker: null,
      keeper: null,
      aimOff: 0,
      keeperOff: 0,
      outcome: null,
      settled: false,
      winner: null,
      humanAiming: false,
      humanKeeping: false,
    };
    state.phase = 'shootout';
    say('All square — the match goes to penalties!', 2.6);
    soSetupKick(human);
    return EVENT_WHISTLE;
  }

  function soSetupKick(human) {
    const so = state.shootout;
    const team = so.turn;
    const spot = SO_TAKERS[so.taken[team] % SO_TAKERS.length];
    so.taker = players[team * 4 + spot];
    so.keeper = players[(1 - team) * 4];
    ball.owner = null;
    ball.lastKicker = null;
    ball.receiver = null;
    ball.shotBy = -1;
    ball.spin = 0;
    ball.vx = 0;
    ball.vy = 0;
    ball.x = PITCH.right - PITCH.penaltySpot;
    ball.y = CENTRE_Y;
    so.taker.x = ball.x - 30;
    so.taker.y = CENTRE_Y + 6;
    so.taker.vx = 0;
    so.taker.vy = 0;
    so.taker.faceX = 1;
    so.taker.faceY = 0;
    so.taker.stun = 0;
    so.taker.dive = 0;
    so.taker.charge = 0;
    so.keeper.x = PITCH.right - 8;
    so.keeper.y = CENTRE_Y;
    so.keeper.vx = 0;
    so.keeper.vy = 0;
    so.keeper.faceX = -1;
    so.keeper.faceY = 0;
    so.keeper.stun = 0;
    so.keeper.dive = 0;
    so.keeper.hold = 0;
    // Everyone else waits around the centre circle, as the laws ask.
    let ring = 0;
    for (const player of players) {
      if (player === so.taker || player === so.keeper) continue;
      const angle = (ring / 6) * Math.PI * 2 + 0.4;
      player.x = CENTRE_X + Math.cos(angle) * 96;
      player.y = CENTRE_Y + Math.sin(angle) * 60;
      player.vx = 0;
      player.vy = 0;
      player.stun = 0;
      player.dive = 0;
      ring += 1;
    }
    state.active = players.indexOf(so.taker);
    so.aimOff = 0;
    so.keeperOff = 0;
    so.outcome = null;
    so.settled = false;
    so.sub = 'aim';
    so.timer = 0;
    so.humanAiming = human !== null && so.taker.team === 0;
    so.humanKeeping = human !== null && so.keeper.team === 0;
  }

  function soLaneFromInput(moveY) {
    return moveY < -0.3 ? SO_LANES[0] : moveY > 0.3 ? SO_LANES[2] : SO_LANES[1];
  }

  /** Corners are the scoring lanes: the stream favours them, at the price of the odd miss. */
  function soPickLane() {
    const roll = random();
    if (roll < 0.38) return SO_LANES[0];
    if (roll < 0.62) return SO_LANES[1];
    return SO_LANES[2];
  }

  function soStrike(human) {
    const so = state.shootout;
    const humanShooter = human !== null && so.taker.team === 0;
    const humanKeeper = human !== null && so.keeper.team === 0;
    const lane = humanShooter ? so.aimOff : soPickLane();
    const shotOff = lane + (random() * 2 - 1) * (humanShooter ? 6 : 14);
    if (!humanKeeper) {
      // The keeper reads the shooter's lane two times in five; otherwise he guesses one of
      // the other two, and even a read is placed with a little slop.
      let keeperLane;
      if (random() < 0.42) keeperLane = lane;
      else {
        const others = SO_LANES.filter((value) => value !== lane);
        keeperLane = others[Math.floor(random() * others.length)];
      }
      so.keeperOff = keeperLane + (random() * 2 - 1) * 8;
    }
    so.aimOff = shotOff;
    let outcome;
    if (Math.abs(shotOff) > PITCH.goalHalf - 8) {
      outcome = 'miss';
    } else {
      const gap = Math.abs(shotOff - so.keeperOff);
      const saveChance = gap < 30 ? 0.82 : gap < 55 ? 0.3 : 0.04;
      outcome = random() < saveChance ? 'saved' : 'goal';
    }
    so.outcome = outcome;
    // Struck: the ball reaches the line in about a third of a second, the keeper launches
    // himself at the lane he chose, and the taker follows through toward the spot.
    const flightTime = 0.3;
    ball.vx = (PITCH.right + 16 - ball.x) / flightTime;
    ball.vy = (CENTRE_Y + shotOff - ball.y) / flightTime;
    ball.lastKicker = so.taker;
    so.taker.faceX = 1;
    so.taker.faceY = shotOff / 220;
    so.keeper.dive = 0.55;
    so.keeper.diveDirY = so.keeperOff > 4 ? 1 : so.keeperOff < -4 ? -1 : (shotOff >= 0 ? 1 : -1);
    so.sub = 'flight';
    so.timer = flightTime + 0.25;
    return EVENT_KICK;
  }

  function soResolve() {
    const so = state.shootout;
    const team = so.turn;
    const name = team === 0 ? 'Blue' : 'Red';
    so.kicks.push({ team, result: so.outcome });
    so.taken[team] += 1;
    let events = 0;
    if (so.outcome === 'goal') {
      so.score[team] += 1;
      say(`${name} scores! Penalties ${so.score[0]}-${so.score[1]}.`, 1.6);
      events |= EVENT_GOAL;
    } else if (so.outcome === 'saved') {
      say(`Saved! Penalties ${so.score[0]}-${so.score[1]}.`, 1.6);
      events |= EVENT_SAVE;
    } else {
      say(`Wide of the post! Penalties ${so.score[0]}-${so.score[1]}.`, 1.6);
      events |= EVENT_WIDE;
    }
    so.sub = 'pause';
    so.timer = 1.15;
    return events;
  }

  /** The winner once the kicks left cannot change it, else null: regulation, then sudden death. */
  function soWinner() {
    const so = state.shootout;
    const [a, b] = so.score;
    const [ta, tb] = so.taken;
    if (ta <= 5 && tb <= 5) {
      if (a > b + (5 - tb)) return 0;
      if (b > a + (5 - ta)) return 1;
      if (ta === 5 && tb === 5 && a !== b) return a > b ? 0 : 1;
      return null;
    }
    if (ta === tb && a !== b) return a > b ? 0 : 1;
    return null;
  }

  function shootoutStep(dt, human) {
    const so = state.shootout;
    let events = 0;
    for (const player of players) {
      player.wishX = 0;
      player.wishY = 0;
      player.sprinting = false;
    }
    if (so.sub === 'aim') {
      so.timer += dt;
      const humanShooter = human !== null && so.taker.team === 0;
      const humanKeeper = human !== null && so.keeper.team === 0;
      so.humanAiming = humanShooter;
      so.humanKeeping = humanKeeper;
      if (humanShooter) so.aimOff = soLaneFromInput(human.moveY);
      if (humanKeeper) so.keeperOff = soLaneFromInput(human.moveY);
      const ready = humanShooter
        ? human.shoot || human.pass || so.timer > 5
        : so.timer > (humanKeeper ? 1.0 : 0.7);
      if (ready) events |= soStrike(human);
    } else if (so.sub === 'flight') {
      so.timer -= dt;
      wishMove(so.keeper, PITCH.right - 8, CENTRE_Y + so.keeperOff, KEEPER.runSpeed * 1.7);
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.rot += (Math.hypot(ball.vx, ball.vy) * dt) / BALL.radius;
      if (so.outcome === 'saved' && !so.settled && ball.x > so.keeper.x - 30) {
        ball.vx = -170;
        ball.vy = so.aimOff >= so.keeperOff ? 250 : -250;
        so.settled = true;
      }
      if (so.outcome === 'goal' && !so.settled && ball.x > PITCH.right - 4) {
        burst(PITCH.right, ball.y, so.turn);
        state.netHit = 1;
        state.netSide = 1;
        state.shake = 5;
        so.settled = true;
      }
      ball.x = Math.min(ball.x, PITCH.right + PITCH.goalDepth - 4);
      if (so.timer <= 0) events |= soResolve();
    } else {
      // The pause between kicks: a scored ball settles in the net, a saved one rolls away.
      so.timer -= dt;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.vx *= Math.pow(0.2, dt);
      ball.vy *= Math.pow(0.2, dt);
      ball.x = Math.min(ball.x, PITCH.right + PITCH.goalDepth - 4);
      if (so.timer <= 0) {
        const winner = soWinner();
        if (winner !== null) {
          so.winner = winner;
          state.phase = 'fulltime';
          say(`${winner === 0 ? 'Blue' : 'Red'} wins the shootout ${so.score[0]}-${so.score[1]}!`, 4.5);
          events |= EVENT_WHISTLE;
        } else {
          so.turn = 1 - so.turn;
          soSetupKick(human);
        }
      }
    }
    movePlayers(dt, -1);
    return events;
  }

  reset();
  return { state, reset, step };
}
