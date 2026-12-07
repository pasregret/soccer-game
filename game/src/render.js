// Drawing only: the match state and the current screen in, pixels out. The 1280x720 field is
// scaled to fit the window and centred, the margin filled with the backdrop colour. The pitch is
// striped grass with the halfway line, centre circle, penalty boxes and a net at each end, ringed
// by a simple crowd. Flat colours and canvas text; a frame allocates nothing but label strings
// that change.
import { FIELD, FONT, MATCH, PALETTE, PITCH, PLAYER } from './config.js';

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
  CROWD.push({ x, y, color: [PALETTE.crowdA, PALETTE.crowdB, PALETTE.crowdC][index % 3], r: 2.4 + (index % 3) });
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
    // The crowd stirs when a goal goes in: the dots jump for as long as the shake lasts.
    const jump = state.shake > 2 ? 2.2 : 0;
    for (const dot of CROWD) {
      context.fillStyle = dot.color;
      context.beginPath();
      context.arc(dot.x, dot.y - (jump > 0 && dot.r > 3 ? jump : 0), dot.r, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawPitch() {
    const stripeW = (PITCH.right - PITCH.left) / STRIPES;
    for (let index = 0; index < STRIPES; index += 1) {
      context.fillStyle = index % 2 === 0 ? PALETTE.grassA : PALETTE.grassB;
      context.fillRect(PITCH.left + index * stripeW, PITCH.top, stripeW + 1, PITCH.bottom - PITCH.top);
    }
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
      // The net: a pale box behind the line, its mouth open to the pitch.
      context.fillStyle = 'rgba(240, 246, 250, 0.35)';
      context.fillRect(
        Math.min(lineX, lineX - side * PITCH.goalDepth), CENTRE_Y - PITCH.goalHalf,
        PITCH.goalDepth, PITCH.goalHalf * 2,
      );
      context.strokeStyle = PALETTE.line;
      context.strokeRect(
        Math.min(lineX, lineX - side * PITCH.goalDepth), CENTRE_Y - PITCH.goalHalf,
        PITCH.goalDepth, PITCH.goalHalf * 2,
      );
    }
  }

  function drawBall(state) {
    const ball = state.ball;
    // The trail: older touches fade out behind a ball that is really travelling.
    const speed = Math.hypot(ball.vx, ball.vy);
    if (ball.owner === null && speed > 240) {
      for (let index = 0; index < state.trail.length; index += 1) {
        const point = state.trail[(state.trailHead - index + state.trail.length * 2) % state.trail.length];
        const fade = 1 - index / state.trail.length;
        context.fillStyle = `rgba(255, 255, 255, ${0.16 * fade})`;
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
    context.fillStyle = PALETTE.ballSpot;
    context.beginPath();
    context.arc(ball.x + 3, ball.y - 2, 3, 0, Math.PI * 2);
    context.arc(ball.x - 4, ball.y + 3, 2.2, 0, Math.PI * 2);
    context.fill();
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
      context.fillStyle = PALETTE.shadow;
      context.beginPath();
      context.ellipse(player.x, player.y + 11, 13, 5, 0, 0, Math.PI * 2);
      context.fill();
      // A little boot-to-ball direction tick ahead of the player.
      context.strokeStyle = colors.dark;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(player.x + player.faceX * 8, player.y + player.faceY * 8);
      context.lineTo(player.x + player.faceX * 17, player.y + player.faceY * 17);
      context.stroke();
      context.fillStyle = colors.shirt;
      context.beginPath();
      context.arc(player.x, player.y, PLAYER.radius, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = colors.dark;
      context.beginPath();
      context.arc(player.x, player.y, PLAYER.radius - 5, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = PALETTE.skin;
      context.beginPath();
      context.arc(player.x, player.y, 4.6, 0, Math.PI * 2);
      context.fill();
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
      }
    }
  }

  function drawParticles(state) {
    for (const particle of state.particles) {
      if (!particle.active) continue;
      context.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      context.fillStyle = particle.color;
      context.fillRect(particle.x - particle.size / 2, particle.y - particle.size / 2, particle.size, particle.size);
    }
    context.globalAlpha = 1;
  }

  function drawScoreboard(state) {
    // Five fixed columns — team, clock, score, half, team — wide enough that none overruns
    // the next (the first version squeezed the clock into the BLUE label).
    const width = 470;
    const x = (FIELD.width - width) / 2;
    context.fillStyle = 'rgba(13, 20, 29, 0.88)';
    context.fillRect(x, 8, width, 46);
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 2;
    context.strokeRect(x, 8, width, 46);
    context.textBaseline = 'middle';
    text('BLUE', x + 16, 32, 22, '#7db4f0', 'left');
    text(clockLabel(state.clock), x + 98, 32, 20, PALETTE.gold, 'left');
    text(`${state.score[0]} - ${state.score[1]}`, CENTRE_X, 32, 26, PALETTE.text, 'center');
    text(state.half === 1 ? '1ST HALF' : '2ND HALF', x + width - 98, 32, 15, PALETTE.muted, 'right');
    text('RED', x + width - 16, 32, 22, '#f0938a', 'right');
  }

  function drawTicker(state) {
    if (state.commentaryTimer <= 0 && state.phase === 'play') return;
    context.fillStyle = 'rgba(13, 20, 29, 0.82)';
    context.fillRect(0, FIELD.height - 40, FIELD.width, 40);
    context.textBaseline = 'middle';
    text(state.commentary, CENTRE_X, FIELD.height - 19, 21, PALETTE.text, 'center');
  }

  function drawBanner(state) {
    context.textBaseline = 'middle';
    if (state.phase === 'goal') {
      text('GOAL!', CENTRE_X, 150, 84, PALETTE.gold, 'center');
      text(state.lastScorer === 0 ? 'Blue scores!' : 'Red scores!', CENTRE_X, 208, 30, PALETTE.text, 'center');
    } else if (state.phase === 'halftime') {
      text('HALF TIME', CENTRE_X, 150, 56, PALETTE.text, 'center');
      text(`Blue ${state.score[0]} - ${state.score[1]} Red`, CENTRE_X, 202, 28, PALETTE.gold, 'center');
    } else if (state.phase === 'kickoff' && state.clock === 0) {
      text(state.half === 1 ? 'KICKOFF' : 'SECOND HALF', CENTRE_X, 150, 40, 'rgba(238, 243, 248, 0.85)', 'center');
    }
  }

  function drawPanel(title, lines, prompt, titleSize) {
    const width = 640;
    const height = 150 + lines.length * 36 + 74;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = 'rgba(16, 24, 36, 0.94)';
    context.fillRect(x, y, width, height);
    context.strokeStyle = PALETTE.panelEdge;
    context.lineWidth = 3;
    context.strokeRect(x, y, width, height);
    context.textBaseline = 'alphabetic';
    text(title, CENTRE_X, y + 88, titleSize, PALETTE.gold, 'center');
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], CENTRE_X, y + 138 + index * 36, 21, PALETTE.text, 'center');
    }
    text(prompt, CENTRE_X, y + height - 34, 22, PALETTE.muted, 'center');
  }

  const TITLE_LINES = [
    'Top-down 4v4 arcade soccer. Two halves of 75 seconds.',
    'Move: WASD or arrow keys · Sprint: Shift',
    'Pass: J or Z · Shoot / tackle: K, X or Space',
    'You steer the ringed player — it follows the ball.',
  ];
  const PAUSED_LINES = ['The match waits for you.'];

  function resultLine(state) {
    if (state.score[0] > state.score[1]) return 'Blue wins the match!';
    if (state.score[1] > state.score[0]) return 'Red takes it this time.';
    return 'Honours even — a draw.';
  }

  /** Paint one frame: crowd and pitch, the match, then the HUD or a panel for the screen. */
  function draw(state, screen, best) {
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
    drawPitch();
    drawBall(state);
    drawPlayers(state, screen === SCREEN_PLAY);
    drawParticles(state);
    if (screen === SCREEN_TITLE) {
      drawPanel('POCKET STRIKERS', [...TITLE_LINES, `Career wins: ${best}`], 'Press Enter to kick off', 52);
      return;
    }
    drawScoreboard(state);
    drawBanner(state);
    drawTicker(state);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', PAUSED_LINES, 'Press P or Enter to resume', 44);
    } else if (screen === SCREEN_OVER) {
      drawPanel('FULL TIME', [
        `Blue ${state.score[0]} - ${state.score[1]} Red`,
        resultLine(state),
        `Career wins: ${best}`,
      ], 'Press Enter for a rematch', 48);
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
