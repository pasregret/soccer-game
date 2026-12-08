// Drawing only: the match state and the current screen in, pixels out. The 1280x720 field is
// scaled to fit the window and centred, the margin filled with the backdrop colour. The pitch is
// striped grass with the halfway line, centre circle, penalty boxes and a net at each end, ringed
// by a simple crowd. Flat colours and canvas text; a frame allocates nothing but label strings
// that change.
import { CUP_DIFFS, DIFF_NAMES, FIELD, FONT, MATCH, PALETTE, PITCH, PLAYER } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const CENTRE_X = (PITCH.left + PITCH.right) / 2;
const CENTRE_Y = (PITCH.top + PITCH.bottom) / 2;
const STRIPES = 14;
/** Crowd dots are laid out once from a fixed pattern, so every frame (and screenshot) agrees. */
const CROWD = [];
for (let index = 0; index < 340; index += 1) {
  const side = index % 4;
  const along = ((index * 37) % 100) / 100;
  const depth = ((index * 53) % 100) / 100;
  let x;
  let y;
  if (side === 0) { x = 16 + along * (FIELD.width - 32); y = 8 + depth * (PITCH.top - 26); }
  else if (side === 1) { x = 16 + along * (FIELD.width - 32); y = PITCH.bottom + 18 + depth * (FIELD.height - PITCH.bottom - 26); }
  else if (side === 2) { x = 8 + depth * (PITCH.left - 26); y = PITCH.top + along * (PITCH.bottom - PITCH.top); }
  else { x = PITCH.right + 18 + depth * (FIELD.width - PITCH.right - 26); y = PITCH.top + along * (PITCH.bottom - PITCH.top); }
  CROWD.push({ x, y, color: [PALETTE.crowdA, PALETTE.crowdB, PALETTE.crowdC][index % 3], r: 2.4 + (index % 3), phase: ((index * 29) % 628) / 100 });
}

/**
 * A tile of grass speckle, drawn once from a fixed arithmetic pattern (never Math.random, so
 * every frame and screenshot agrees) and laid over the mowing stripes as a faint texture.
 */
function makeGrassTile() {
  const tile = document.createElement('canvas');
  tile.width = 128;
  tile.height = 128;
  const g = tile.getContext('2d');
  let a = 1234567;
  const rnd = () => {
    a = (Math.imul(a, 1103515245) + 12345) | 0;
    return ((a >>> 9) & 0xffff) / 0xffff;
  };
  for (let index = 0; index < 900; index += 1) {
    const shade = rnd();
    g.fillStyle = shade > 0.5 ? 'rgba(255, 255, 240, 0.05)' : 'rgba(6, 40, 14, 0.06)';
    g.fillRect(rnd() * 128, rnd() * 128, 1.6, 2.6 + rnd() * 2);
  }
  return tile;
}

function clockLabel(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const mm = Math.floor(whole / 60);
  const ss = whole % 60;
  return `${mm}:${ss < 10 ? '0' : ''}${ss}`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let grassPattern = null;
  let vignette = null;
  let pitchLight = null;
  let stripeShade = null;

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align) {
    if (!fonts.has(size)) fonts.set(size, `bold ${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function drawCrowd(state) {
    context.fillStyle = PALETTE.standDark;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.standLight;
    context.fillRect(10, 10, FIELD.width - 20, PITCH.top - 28);
    context.fillRect(10, PITCH.bottom + 18, FIELD.width - 20, FIELD.height - PITCH.bottom - 28);
    // The crowd is alive: every dot sways on its own phase, and when a goal goes in the
    // whole stand bounces for as long as the shake lasts.
    const excited = state.shake > 0.5;
    for (const dot of CROWD) {
      const sway = Math.sin(state.elapsed * 2.1 + dot.phase) * 1.1;
      const bounce = excited ? Math.abs(Math.sin(state.elapsed * 11 + dot.phase)) * state.shake * 0.55 : 0;
      context.fillStyle = dot.color;
      context.beginPath();
      context.arc(dot.x, dot.y + sway - bounce, dot.r, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawPitch(state) {
    const stripeW = (PITCH.right - PITCH.left) / STRIPES;
    for (let index = 0; index < STRIPES; index += 1) {
      context.fillStyle = index % 2 === 0 ? PALETTE.grassA : PALETTE.grassB;
      context.fillRect(PITCH.left + index * stripeW, PITCH.top, stripeW + 1, PITCH.bottom - PITCH.top);
    }
    // A whisper of speckle over the stripes, then the light falls off toward the corners.
    if (grassPattern === null) grassPattern = context.createPattern(makeGrassTile(), 'repeat');
    if (grassPattern !== null) {
      context.fillStyle = grassPattern;
      context.fillRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    }
    // A soft radial light over the middle of the pitch, and the mow stripes deepening
    // toward the far touchline — both faint, both fixed, so every frame agrees.
    if (pitchLight === null) {
      pitchLight = context.createRadialGradient(CENTRE_X, CENTRE_Y, 60, CENTRE_X, CENTRE_Y, 720);
      pitchLight.addColorStop(0, 'rgba(255, 255, 240, 0.07)');
      pitchLight.addColorStop(1, 'rgba(255, 255, 240, 0)');
    }
    context.fillStyle = pitchLight;
    context.fillRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    if (stripeShade === null) {
      stripeShade = context.createLinearGradient(0, PITCH.top, 0, PITCH.bottom);
      stripeShade.addColorStop(0, 'rgba(255, 255, 255, 0.03)');
      stripeShade.addColorStop(1, 'rgba(0, 0, 0, 0.05)');
    }
    context.fillStyle = stripeShade;
    context.fillRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    if (vignette === null) {
      vignette = context.createRadialGradient(CENTRE_X, CENTRE_Y, 320, CENTRE_X, CENTRE_Y, 780);
      vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vignette.addColorStop(1, 'rgba(4, 18, 8, 0.26)');
    }
    context.fillStyle = vignette;
    context.fillRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    context.strokeStyle = PALETTE.line;
    context.lineWidth = 3;
    context.strokeRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    context.beginPath();
    context.moveTo(CENTRE_X, PITCH.top);
    context.lineTo(CENTRE_X, PITCH.bottom);
    context.stroke();
    context.beginPath();
    context.arc(CENTRE_X, CENTRE_Y, PITCH.centreRadius, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = PALETTE.line;
    context.beginPath();
    context.arc(CENTRE_X, CENTRE_Y, 4, 0, Math.PI * 2);
    context.fill();
    for (const side of [-1, 1]) {
      const lineX = side < 0 ? PITCH.left : PITCH.right;
      const inward = -side;
      context.strokeRect(
        Math.min(lineX, lineX + inward * PITCH.boxDepth), CENTRE_Y - PITCH.boxHalf,
        PITCH.boxDepth, PITCH.boxHalf * 2,
      );
      context.strokeRect(
        Math.min(lineX, lineX + inward * PITCH.sixDepth), CENTRE_Y - PITCH.sixHalf,
        PITCH.sixDepth, PITCH.sixHalf * 2,
      );
      context.beginPath();
      context.arc(lineX + inward * PITCH.penaltySpot, CENTRE_Y, 4, 0, Math.PI * 2);
      context.fill();
      // The penalty arc: only the part of the circle that falls outside the box, as marked.
      const spotX = lineX + inward * PITCH.penaltySpot;
      const arcReach = Math.acos(Math.min(1, (PITCH.boxDepth - PITCH.penaltySpot) / 62));
      context.beginPath();
      if (side < 0) context.arc(spotX, CENTRE_Y, 62, -arcReach, arcReach);
      else context.arc(spotX, CENTRE_Y, 62, Math.PI - arcReach, Math.PI + arcReach);
      context.stroke();
      // The net: a meshed box behind the line, its mouth open to the pitch, with a post at
      // each end of the mouth standing proud of the line. For a breath after a goal the
      // struck net still trembles from the ball that hit it.
      const tremble = state && state.netHit > 0 && state.netSide === side
        ? Math.sin(state.elapsed * 46) * 2.6 * state.netHit
        : 0;
      const netX = Math.min(lineX, lineX - side * PITCH.goalDepth) + tremble;
      context.fillStyle = 'rgba(240, 246, 250, 0.20)';
      context.fillRect(netX, CENTRE_Y - PITCH.goalHalf, PITCH.goalDepth, PITCH.goalHalf * 2);
      context.strokeStyle = 'rgba(240, 246, 250, 0.5)';
      context.lineWidth = 1;
      for (let mx = netX + 6; mx < netX + PITCH.goalDepth; mx += 6) {
        context.beginPath();
        context.moveTo(mx, CENTRE_Y - PITCH.goalHalf);
        context.lineTo(mx, CENTRE_Y + PITCH.goalHalf);
        context.stroke();
      }
      for (let my = CENTRE_Y - PITCH.goalHalf + 8; my < CENTRE_Y + PITCH.goalHalf; my += 8) {
        context.beginPath();
        context.moveTo(netX, my);
        context.lineTo(netX + PITCH.goalDepth, my);
        context.stroke();
      }
      context.strokeStyle = PALETTE.line;
      context.lineWidth = 3;
      context.strokeRect(netX, CENTRE_Y - PITCH.goalHalf, PITCH.goalDepth, PITCH.goalHalf * 2);
      for (const postY of [CENTRE_Y - PITCH.goalHalf, CENTRE_Y + PITCH.goalHalf]) {
        context.fillStyle = '#ffffff';
        context.beginPath();
        context.arc(lineX, postY, 4.4, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = 'rgba(20, 28, 38, 0.65)';
        context.lineWidth = 1.4;
        context.stroke();
      }
      // The goal mouth itself carries a highlight: faint in open play, flaring while the
      // net still trembles from the ball that just hit it.
      const mouthGlow = 0.3 + (state && state.netHit > 0 && state.netSide === side ? state.netHit * 0.55 : 0);
      context.strokeStyle = `rgba(255, 246, 220, ${mouthGlow})`;
      context.lineWidth = 2.5;
      context.beginPath();
      context.moveTo(lineX, CENTRE_Y - PITCH.goalHalf);
      context.lineTo(lineX, CENTRE_Y + PITCH.goalHalf);
      context.stroke();
      context.strokeStyle = PALETTE.line;
      context.lineWidth = 3;
    }
  }

  function drawBall(state) {
    const ball = state.ball;
    // The trail: older touches fade out behind a ball that is really travelling, and a
    // struck shot — the ball with an owner in shotBy — drags a brighter wake than a pass.
    const speed = Math.hypot(ball.vx, ball.vy);
    if (ball.owner === null && ball.shotBy !== -1 && speed > 500) {
      // A fast shot glows warm as it flies: a gold halo under the white wake, so a struck
      // ball reads at a glance even at the far end of the pitch.
      for (let index = 0; index < state.trail.length; index += 1) {
        const point = state.trail[(state.trailHead - index + state.trail.length * 2) % state.trail.length];
        const fade = 1 - index / state.trail.length;
        context.fillStyle = `rgba(255, 214, 110, ${0.16 * fade})`;
        context.beginPath();
        context.arc(point.x, point.y, 12 * fade + 3, 0, Math.PI * 2);
        context.fill();
      }
    }
    if (ball.owner === null && speed > 240) {
      const wake = ball.shotBy !== -1 ? 0.22 : 0.14;
      for (let index = 0; index < state.trail.length; index += 1) {
        const point = state.trail[(state.trailHead - index + state.trail.length * 2) % state.trail.length];
        const fade = 1 - index / state.trail.length;
        context.fillStyle = `rgba(255, 255, 255, ${wake * fade})`;
        context.beginPath();
        context.arc(point.x, point.y, 8 * fade + 2, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.fillStyle = PALETTE.shadow;
    context.beginPath();
    context.ellipse(ball.x, ball.y + 7, 10, 4, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.ball;
    context.beginPath();
    context.arc(ball.x, ball.y, 9, 0, Math.PI * 2);
    context.fill();
    // The pattern rolls with the ball: its spots turn by the ball's own rotation, so a struck
    // ball visibly spins and a carried one points the way its owner faces.
    context.save();
    context.translate(ball.x, ball.y);
    context.rotate(ball.rot);
    context.fillStyle = PALETTE.ballSpot;
    context.beginPath();
    context.arc(3, -2, 3, 0, Math.PI * 2);
    context.arc(-4, 3, 2.2, 0, Math.PI * 2);
    context.arc(-1, -5, 1.8, 0, Math.PI * 2);
    context.fill();
    context.restore();
  }

  function kitColors(player) {
    if (player.role === 'gk') {
      return player.team === 0
        ? { shirt: PALETTE.keeperBlue, dark: '#c78d22' }
        : { shirt: PALETTE.keeperRed, dark: '#25a07e' };
    }
    return player.team === 0
      ? { shirt: PALETTE.blue, dark: PALETTE.blueDark }
      : { shirt: PALETTE.red, dark: PALETTE.redDark };
  }

  function drawPlayers(state, showMarker) {
    for (const player of state.players) {
      const colors = kitColors(player);
      // The shadow is planted firmly under the player now — a darker, wider ellipse, so
      // the kits sit on the grass instead of floating over it.
      context.fillStyle = 'rgba(8, 24, 12, 0.45)';
      context.beginPath();
      context.ellipse(player.x, player.y + 11, 15, 6, 0, 0, Math.PI * 2);
      context.fill();
      // The kit, drawn facing the way the player faces: boots ahead, shirt with a chest band
      // and sleeve caps, shorts behind, head with hair on top. A diving keeper stretches out
      // sideways toward the ball instead.
      context.save();
      context.translate(player.x, player.y);
      if (player.dive > 0) {
        context.rotate(player.diveDirY >= 0 ? Math.PI / 2 : -Math.PI / 2);
        context.scale(1.5, 0.82);
      } else {
        context.rotate(Math.atan2(player.faceY, player.faceX));
      }
      context.fillStyle = '#20242c';
      context.fillRect(9, -8, 5, 4.6);
      context.fillRect(9, 3.4, 5, 4.6);
      context.fillStyle = colors.shirt;
      context.beginPath();
      context.arc(0, 0, PLAYER.radius, 0, Math.PI * 2);
      context.fill();
      context.save();
      context.beginPath();
      context.arc(0, 0, PLAYER.radius, 0, Math.PI * 2);
      context.clip();
      context.fillStyle = 'rgba(255, 255, 255, 0.85)';
      context.fillRect(-2.5, -PLAYER.radius, 5, PLAYER.radius * 2);
      context.fillStyle = colors.dark;
      context.fillRect(-PLAYER.radius, 5.5, PLAYER.radius * 2, PLAYER.radius);
      context.restore();
      context.fillStyle = colors.dark;
      context.beginPath();
      context.arc(0, -PLAYER.radius + 3.4, 4.6, 0, Math.PI * 2);
      context.arc(0, PLAYER.radius - 3.4, 4.6, 0, Math.PI * 2);
      context.fill();
      // The shirt number, on the back of the kit: it turns with the player, as a real
      // number does, and sits clear of the chest band and the head.
      context.textBaseline = 'middle';
      text(String(player.number), -6.5, 0, 10, 'rgba(255, 255, 255, 0.92)', 'center');
      context.fillStyle = PALETTE.skin;
      context.beginPath();
      context.arc(1.5, 0, 4.8, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = '#3a2a1c';
      context.beginPath();
      context.arc(0.4, 0, 4.1, Math.PI * 0.65, Math.PI * 1.75);
      context.fill();
      context.restore();
      if (player.stun > 0) {
        text('✦', player.x, player.y - 20, 13, PALETTE.gold, 'center');
      }
    }
    if (showMarker) {
      const active = state.players[state.active];
      if (active !== undefined && active.team === 0) {
        const bob = Math.sin(state.elapsed * 6) * 2.5;
        context.strokeStyle = PALETTE.gold;
        context.lineWidth = 2.5;
        context.beginPath();
        context.arc(active.x, active.y, PLAYER.radius + 6, 0, Math.PI * 2);
        context.stroke();
        context.fillStyle = PALETTE.gold;
        context.beginPath();
        context.moveTo(active.x - 7, active.y - 30 + bob);
        context.lineTo(active.x + 7, active.y - 30 + bob);
        context.lineTo(active.x, active.y - 21 + bob);
        context.closePath();
        context.fill();
        // The active player's legs: a slim stamina bar under the marker ring.
        context.fillStyle = 'rgba(10, 16, 24, 0.55)';
        context.fillRect(active.x - 14, active.y + 21, 28, 4);
        context.fillStyle = active.stamina > 0.3 ? '#7dd069' : '#e0483e';
        context.fillRect(active.x - 14, active.y + 21, 28 * active.stamina, 4);
        // A shot being wound up: an arc around the ring fills with the charge, green to red.
        // At full charge the ring pulses — the shot is ready, and the game says so.
        if (active.charge > 0.02) {
          const full = active.charge >= 0.995;
          const pulse = full ? Math.sin(state.elapsed * 10) * 0.5 + 0.5 : 0;
          context.save();
          if (full) context.globalAlpha = 0.6 + pulse * 0.4;
          context.strokeStyle = active.charge < 0.6 ? '#7dd069' : active.charge < 0.95 ? PALETTE.gold : '#e0483e';
          context.lineWidth = full ? 4.2 : 3.4;
          context.beginPath();
          context.arc(active.x, active.y, PLAYER.radius + 11 + (full ? pulse * 2.5 : 0),
            -Math.PI / 2, -Math.PI / 2 + active.charge * Math.PI * 2);
          context.stroke();
          context.restore();
        }
      }
    }
  }

  function drawParticles(state) {
    for (let index = 0; index < state.particles.length; index += 1) {
      const particle = state.particles[index];
      if (!particle.active) continue;
      context.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      context.fillStyle = particle.color;
      // Confetti tumbles: each fleck turns on its own phase as it falls.
      context.save();
      context.translate(particle.x, particle.y);
      context.rotate(particle.life * 6 + index * 1.7);
      context.fillRect(-particle.size / 2, -particle.size / 4, particle.size, particle.size / 2);
      context.restore();
    }
    context.globalAlpha = 1;
  }

  function drawScoreboard(state) {
    // Five fixed columns — team, clock, score, half, team — wide enough that none overruns
    // the next (the first version squeezed the clock into the BLUE label). Under the board a
    // slim bar splits by possession, blue from the left, red from the right.
    const width = 470;
    const x = (FIELD.width - width) / 2;
    context.fillStyle = 'rgba(13, 20, 29, 0.9)';
    context.beginPath();
    context.roundRect(x, 8, width, 46, 8);
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.stroke();
    context.fillStyle = PALETTE.blue;
    context.fillRect(x + 14, 24, 10, 16);
    context.fillStyle = PALETTE.red;
    context.fillRect(x + width - 24, 24, 10, 16);
    context.textBaseline = 'middle';
    text('BLUE', x + 32, 32, 22, '#7db4f0', 'left');
    text(clockLabel(state.clock), x + 112, 32, 20, PALETTE.gold, 'left');
    text(`${state.score[0]} - ${state.score[1]}`, CENTRE_X, 32, 26, PALETTE.text, 'center');
    text(state.half === 1 ? '1ST HALF' : '2ND HALF', x + width - 112, 32, 15, PALETTE.muted, 'right');
    text('RED', x + width - 32, 32, 22, '#f0938a', 'right');
    const poss = state.stats.possession;
    const total = poss[0] + poss[1];
    if (total > 0) {
      const share = poss[0] / total;
      context.fillStyle = 'rgba(13, 20, 29, 0.75)';
      context.fillRect(x, 58, width, 5);
      context.fillStyle = PALETTE.blue;
      context.fillRect(x, 58, width * share, 5);
      context.fillStyle = PALETTE.red;
      context.fillRect(x + width * share, 58, width * (1 - share), 5);
    }
  }

  function drawTicker(state) {
    if (state.commentaryTimer <= 0 && state.phase === 'play') return;
    context.fillStyle = 'rgba(13, 20, 29, 0.82)';
    context.fillRect(0, FIELD.height - 40, FIELD.width, 40);
    context.textBaseline = 'middle';
    text(state.commentary, CENTRE_X, FIELD.height - 19, 21, PALETTE.text, 'center');
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function possessionPct(state) {
    const poss = state.stats.possession;
    const total = poss[0] + poss[1];
    if (total === 0) return [50, 50];
    const blue = Math.round((100 * poss[0]) / total);
    return [blue, 100 - blue];
  }

  function statsLine(state) {
    return `Shots ${state.stats.shots[0]}-${state.stats.shots[1]} · On target ${state.stats.onTarget[0]}-${state.stats.onTarget[1]}`;
  }

  function possLine(state) {
    const pct = possessionPct(state);
    return `Possession ${pct[0]}% - ${pct[1]}%`;
  }

  /** Scorer names in match order, chunked so no line outgrows its panel. */
  function scorerLines(state, perLine) {
    const parts = state.scorers.map(
      (goal) => `${goal.team === 0 ? 'Blue' : 'Red'} No.${goal.number} ${goal.label}`,
    );
    const lines = [];
    for (let index = 0; index < parts.length; index += perLine) {
      lines.push(parts.slice(index, index + perLine).join('   ·   '));
    }
    return lines;
  }

  function drawBanner(state) {
    context.textBaseline = 'middle';
    if (state.phase === 'goal') {
      // The word bursts in with an overshoot ease while a gold flash washes the pitch.
      const progress = 1 - state.phaseTimer / MATCH.goalPause;
      context.fillStyle = `rgba(242, 201, 76, ${Math.max(0, 0.14 * (1 - progress * 2.2))})`;
      context.fillRect(0, 0, FIELD.width, FIELD.height);
      const scale = easeOutBack(Math.min(1, progress * 3.2));
      context.save();
      context.translate(CENTRE_X, 152);
      context.scale(scale, scale);
      text('GOAL!', 0, 0, 84, PALETTE.gold, 'center');
      context.restore();
      text(state.lastScorer === 0 ? 'Blue scores!' : 'Red scores!', CENTRE_X, 208, 30, PALETTE.text, 'center');
    } else if (state.phase === 'halftime') {
      // The break gets a proper card: the score, the story so far in numbers, the scorers.
      const goals = scorerLines(state, 3);
      const width = 560;
      const height = 142 + goals.length * 26;
      const x = (FIELD.width - width) / 2;
      const y = 92;
      context.fillStyle = 'rgba(16, 24, 36, 0.93)';
      context.beginPath();
      context.roundRect(x, y, width, height, 10);
      context.fill();
      context.strokeStyle = PALETTE.gold;
      context.lineWidth = 2;
      context.stroke();
      text('HALF TIME', CENTRE_X, y + 38, 40, PALETTE.text, 'center');
      text(`Blue ${state.score[0]} - ${state.score[1]} Red`, CENTRE_X, y + 78, 26, PALETTE.gold, 'center');
      text(`${statsLine(state)} · ${possLine(state)}`, CENTRE_X, y + 110, 16, PALETTE.muted, 'center');
      for (let index = 0; index < goals.length; index += 1) {
        text(goals[index], CENTRE_X, y + 138 + index * 26, 16, PALETTE.muted, 'center');
      }
    } else if (state.phase === 'kickoff' && state.clock === 0) {
      text(state.half === 1 ? 'KICKOFF' : 'SECOND HALF', CENTRE_X, 150, 40, 'rgba(238, 243, 248, 0.85)', 'center');
    }
  }

  // Panels ease in: the renderer counts its own draws since the screen last changed, so the
  // animation is a function of frames painted, never of wall-clock time — a staged screenshot
  // that paints a fixed number of frames lands on the settled panel every time.
  let animScreen = null;
  let animDraws = 0;

  function drawPanel(title, lines, prompt, titleSize) {
    const width = 640;
    const height = 150 + lines.length * 36 + 74;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    const t = easeOutCubic(Math.min(1, animDraws / 16));
    context.save();
    context.globalAlpha = t;
    context.translate(CENTRE_X, FIELD.height / 2);
    context.scale(0.93 + 0.07 * t, 0.93 + 0.07 * t);
    context.translate(-CENTRE_X, -FIELD.height / 2);
    context.fillStyle = 'rgba(16, 24, 36, 0.95)';
    context.beginPath();
    context.roundRect(x, y, width, height, 12);
    context.fill();
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 3;
    context.stroke();
    context.fillStyle = PALETTE.gold;
    context.fillRect(x + 24, y, width - 48, 4);
    context.textBaseline = 'alphabetic';
    text(title, CENTRE_X, y + 88, titleSize, PALETTE.gold, 'center');
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], CENTRE_X, y + 138 + index * 36, 21, PALETTE.text, 'center');
    }
    text(prompt, CENTRE_X, y + height - 34, 22, PALETTE.muted, 'center');
    context.restore();
  }

  const TITLE_LINES = [
    'How to play: WASD move · J pass · hold K to shoot · Shift sprint — steer the ringed player.',
    'Top-down 4v4 arcade soccer. Two halves of 75 seconds.',
    'Pocket Cup: three rounds — Amateur, Pro, Legend. Win them all to lift the cup.',
    'Move: WASD or arrow keys · Sprint: Shift',
    'Pass: J or Z · Hold K, X or Space to charge a shot, release to strike',
    'Tap shoot without the ball to tackle. You steer the ringed player.',
    'Sound: M toggles the crowd and effects on or off.',
  ];
  const PAUSED_LINES = ['The match waits for you.'];

  function resultLine(state) {
    const pens = state.shootout;
    if (pens && pens.winner !== null) {
      return pens.winner === 0
        ? `Blue wins ${pens.score[0]}-${pens.score[1]} on penalties!`
        : `Red wins ${pens.score[0]}-${pens.score[1]} on penalties.`;
    }
    if (state.score[0] > state.score[1]) return 'Blue wins the match!';
    if (state.score[1] > state.score[0]) return 'Red takes it this time.';
    return 'Honours even — a draw.';
  }

  /**
   * The shootout strip: the running penalty score under the scoreboard, a row of dots per
   * side (gold for scored, dim red for saved or missed, hollow for still to come), and the
   * markers only a human at the keys needs — the aim ring on the goal mouth when Blue is
   * taking, the keeper's chosen lane when Blue is facing one.
   */
  function drawShootout(state) {
    const pens = state.shootout;
    const width = 560;
    const x = (FIELD.width - width) / 2;
    context.fillStyle = 'rgba(13, 20, 29, 0.88)';
    context.beginPath();
    context.roundRect(x, 70, width, 40, 8);
    context.fill();
    context.strokeStyle = PALETTE.gold;
    context.lineWidth = 1.6;
    context.stroke();
    context.textBaseline = 'middle';
    text('PENALTIES', x + 16, 91, 17, PALETTE.gold, 'left');
    text(`${pens.score[0]} - ${pens.score[1]}`, CENTRE_X, 91, 22, PALETTE.text, 'center');
    for (let team = 0; team < 2; team += 1) {
      const total = Math.max(5, pens.taken[team] + (pens.turn === team && pens.sub !== 'pause' ? 1 : 0));
      for (let index = 0; index < total; index += 1) {
        const kick = pens.kicks.filter((entry) => entry.team === team)[index];
        const cx = team === 0 ? x + 150 + index * 16 : x + width - 150 - (total - 1 - index) * 16;
        context.beginPath();
        context.arc(cx, 91, 6, 0, Math.PI * 2);
        if (kick === undefined) {
          context.strokeStyle = PALETTE.muted;
          context.lineWidth = 1.4;
          context.stroke();
        } else {
          context.fillStyle = kick.result === 'goal' ? PALETTE.gold : '#8a4a44';
          context.fill();
        }
      }
    }
    if (pens.sub === 'aim' && pens.humanAiming) {
      const aimY = CENTRE_Y + pens.aimOff;
      context.strokeStyle = PALETTE.gold;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(PITCH.right - 3, aimY, 13, 0, Math.PI * 2);
      context.stroke();
      context.beginPath();
      context.moveTo(PITCH.right - 3, aimY - 19);
      context.lineTo(PITCH.right - 3, aimY + 19);
      context.moveTo(PITCH.right - 16, aimY);
      context.lineTo(PITCH.right + 10, aimY);
      context.stroke();
      text('↑ ↓ aim · shoot to strike', PITCH.right - 130, PITCH.top + 26, 16, PALETTE.gold, 'center');
    }
    if (pens.sub === 'aim' && pens.humanKeeping) {
      const diveY = CENTRE_Y + pens.keeperOff;
      context.fillStyle = PALETTE.gold;
      context.beginPath();
      context.moveTo(PITCH.right - 30, diveY - 9);
      context.lineTo(PITCH.right - 30, diveY + 9);
      context.lineTo(PITCH.right - 16, diveY);
      context.closePath();
      context.fill();
      text('↑ ↓ pick your dive', PITCH.right - 130, PITCH.top + 26, 16, PALETTE.gold, 'center');
    }
  }

  /**
   * The champion's confetti: flecks in the cup's colours, falling on a fixed pattern as
   * the panel sits there — driven by the renderer's own draw count, so it moves even
   * though the world has stopped stepping at full time.
   */
  function drawCupConfetti() {
    const colors = [PALETTE.gold, PALETTE.blue, PALETTE.red, PALETTE.text];
    const t = animDraws / 60;
    for (let index = 0; index < 90; index += 1) {
      const seedX = (index * 137) % FIELD.width;
      const speed = 26 + (index % 5) * 13;
      const y = ((t * speed + index * 61) % (FIELD.height + 40)) - 20;
      const x = seedX + Math.sin(t * 1.6 + index * 1.3) * 18;
      context.save();
      context.translate(x, y);
      context.rotate(t * 2 + index);
      context.fillStyle = colors[index % colors.length];
      context.globalAlpha = 0.9;
      context.fillRect(-4, -2, 8, 4);
      context.restore();
    }
    context.globalAlpha = 1;
  }

  function drawHints(state, hints) {
    // The first-15-seconds coach: only the actions the human has not tried yet, as small
    // pills above the ticker, fading out over the last three seconds of the window.
    if (hints === undefined || !hints.seen || hints.done) return;
    const age = state.elapsed - hints.startElapsed;
    if (age > 15) return;
    const items = [];
    if (!hints.used.move) items.push('WASD/方向键 移动');
    if (!hints.used.pass) items.push('J 传球');
    if (!hints.used.shoot) items.push('K 射门 / 铲断');
    if (!hints.used.sprint) items.push('Shift 冲刺');
    if (items.length === 0) return;
    const alpha = age > 12 ? Math.max(0, (15 - age) / 3) : 1;
    context.save();
    context.globalAlpha = alpha;
    context.font = 'bold 16px ' + FONT;
    const gap = 10;
    const widths = items.map((item) => context.measureText(item).width + 24);
    const total = widths.reduce((sum, width) => sum + width, 0) + gap * (items.length - 1);
    let x = (FIELD.width - total) / 2;
    const y = FIELD.height - 66;
    context.textBaseline = 'middle';
    for (let index = 0; index < items.length; index += 1) {
      context.fillStyle = 'rgba(13, 20, 29, 0.82)';
      context.beginPath();
      context.roundRect(x, y, widths[index], 26, 13);
      context.fill();
      context.strokeStyle = 'rgba(242, 201, 76, 0.55)';
      context.lineWidth = 1.4;
      context.stroke();
      context.fillStyle = PALETTE.text;
      context.textAlign = 'center';
      context.fillText(items[index], x + widths[index] / 2, y + 14);
      x += widths[index] + gap;
    }
    context.restore();
  }

  /** Paint one frame: crowd and pitch, the match, then the HUD or a panel for the screen. */
  function draw(state, screen, best, hints) {
    if (screen !== animScreen) {
      animScreen = screen;
      animDraws = 0;
    }
    animDraws += 1;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    let shakeX = 0;
    let shakeY = 0;
    if (state.shake > 0) {
      shakeX = Math.sin(state.elapsed * 91) * state.shake;
      shakeY = Math.cos(state.elapsed * 113) * state.shake * 0.7;
    }
    context.setTransform(view.scale, 0, 0, view.scale, view.x + shakeX * view.scale, view.y + shakeY * view.scale);
    drawCrowd(state);
    drawPitch(state);
    drawBall(state);
    drawPlayers(state, screen === SCREEN_PLAY);
    drawParticles(state);
    if (screen === SCREEN_TITLE) {
      // The live match plays on behind the menu, dimmed so the panel reads first: the
      // pitch still shows at about two fifths of its brightness around the panel's edges.
      context.fillStyle = 'rgba(13, 20, 29, 0.58)';
      context.fillRect(0, 0, FIELD.width, FIELD.height);
      // Two rows, and the ▸ marks the one the arrows are on: the mode (Quick Match or
      // Pocket Cup) and the difficulty, which a cup run ignores — it climbs its own ladder.
      const modeLine = (state.menuRow === 0 ? '▸ ' : '   ') + 'Mode: '
        + (state.mode === 'quick' ? '‹ QUICK MATCH ›' : 'QUICK MATCH')
        + '    '
        + (state.mode === 'cup' ? '‹ POCKET CUP ›' : 'POCKET CUP');
      const diffLine = (state.menuRow === 1 ? '▸ ' : '   ') + 'Difficulty: '
        + (state.mode === 'cup'
          ? 'Amateur → Pro → Legend'
          : [['amateur', 'Amateur'], ['pro', 'Pro'], ['legend', 'Legend']]
            .map(([key, label]) => (state.difficulty === key ? `‹ ${label.toUpperCase()} ›` : label))
            .join('    '));
      drawPanel('POCKET STRIKERS', [...TITLE_LINES, modeLine, diffLine, `Career wins: ${best}`],
        '↑↓ choose a row · ←→ change it · Enter to play', 52);
      return;
    }
    drawScoreboard(state);
    if (state.phase === 'shootout' && state.shootout) drawShootout(state);
    drawBanner(state);
    drawTicker(state);
    if (screen === SCREEN_PLAY) drawHints(state, hints);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', PAUSED_LINES, 'Press P or Enter to resume', 44);
    } else if (screen === SCREEN_OVER) {
      const cup = state.cup;
      if (cup !== null && cup.champion) {
        const lines = [
          'Blue lifts the Pocket Cup!',
          'Three rounds, three wins — Amateur, Pro and Legend beaten.',
          `Blue ${state.score[0]} - ${state.score[1]} Red`,
          statsLine(state), possLine(state), `Career wins: ${best}`,
        ];
        drawCupConfetti();
        drawPanel('CHAMPIONS!', lines, 'Press Enter for the title screen', 48);
      } else if (cup !== null && cup.done) {
        const lines = [
          `Blue ${state.score[0]} - ${state.score[1]} Red`,
          resultLine(state),
          `Knocked out in round ${cup.round} — ${cup.wins} ${cup.wins === 1 ? 'win' : 'wins'} in the cup.`,
          statsLine(state), possLine(state), `Career wins: ${best}`,
        ];
        drawPanel('CUP OVER', lines, 'Press Enter for the title screen', 48);
      } else if (cup !== null) {
        const lines = [
          `Blue ${state.score[0]} - ${state.score[1]} Red`,
          resultLine(state),
        ];
        if (state.shootout) lines.push(`Penalties ${state.shootout.score[0]} - ${state.shootout.score[1]}`);
        lines.push(
          `Next: ${DIFF_NAMES[CUP_DIFFS[cup.round - 1]]} — round ${cup.round} of 3.`,
          `Cup wins so far: ${cup.wins}`,
          statsLine(state), possLine(state),
        );
        drawPanel(`CUP — ROUND ${cup.round - 1} WON`, lines, 'Press Enter for the next match', 44);
      } else {
        const lines = [
          `Blue ${state.score[0]} - ${state.score[1]} Red`,
          resultLine(state),
        ];
        if (state.shootout) lines.push(`Penalties ${state.shootout.score[0]} - ${state.shootout.score[1]}`);
        lines.push(statsLine(state), possLine(state), ...scorerLines(state, 2), `Career wins: ${best}`);
        drawPanel('FULL TIME', lines, 'Press Enter for a rematch', 48);
      }
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
