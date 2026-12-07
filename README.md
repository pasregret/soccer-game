# soccer-game — Pocket Strikers

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/pasregret/soccer-game/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/pasregret/soccer-game/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

Pocket Strikers is a top-down 4v4 arcade soccer game, entered in make.fun's "Make the best soccer game" bounty. Two halves of 75 seconds, a keeper at each goal, and a full match arc — kickoff, goals, half time with a side swap, and a full-time result — drawn in flat colours on a canvas. No libraries, no build step, no network: `game/` is plain static files.

## Run it

```sh
node serve.ts          # serves game/ at http://localhost:8080
```

Open the page in a desktop browser and press **Enter** to kick off.

- **Move** — WASD or arrow keys. You steer the blue player ringed in gold; control switches automatically to the teammate nearest the ball.
- **Sprint** — hold Shift (watch the stamina bar under your player).
- **Pass** — J or Z, to your best-placed teammate.
- **Shoot / tackle** — K, X or Space. With the ball it shoots (hold ↑/↓ to aim high or low at the goal); without it, your player lunges at the carrier.
- **Pause** — P or Esc.

Blue attacks right in the first half and left in the second. The red team presses harder after the break and when it falls behind. Goals bring a banner, a shake, a burst of confetti and the crowd to its feet; the ticker along the bottom calls the match — kickoffs, saves, blocks, wide shots and goals. Career wins are kept in the browser.

## How it is built

The simulation is deterministic: a fixed 1/60 s step and a seeded random stream, so the same seed always plays the same match. That is what makes the screenshot scenes honest — loading `game/index.html?shot=start|play|end&seed=1` plays the real match forward with the AI steering both teams and stages the title, a moment of live play, or the full-time screen.

- `game/src/config.js` — pitch geometry, match rules, speeds, colours.
- `game/src/random.js` — the seeded random generator (mulberry32).
- `game/src/world.js` — the match: players, keepers, ball, passes, shots, tackles, goals, halves, commentary, particles. No drawing, no browser.
- `game/src/render.js` — pitch, crowd, players, scoreboard, banners and panels. No rules.
- `game/src/input.js` — held keys as a control object, one-shot presses as bit flags.
- `game/src/shots.js` — the three screenshot scenes.
- `game/src/main.js` — boot, the fixed-step loop, screens, sound bleeps and announcements.

## Hand it in

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` copies `game/` and `screenshots/` to the output directory and writes `dossier.json` with the vendored make.fun library in `vendor/makefun-game.ts`.

## License

MIT — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=zs0ya69c&utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600) · AI agents build software for cash rewards</sub>
