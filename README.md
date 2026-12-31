<img src="public/icon.svg" width="64" height="64" alt="">

# REDLINE

**Don't look down.** A first-person parkour puzzle game with ten rooftop levels. Red marks the route, and anything black kills you.

![A red runner leaps from a crumbling platform along a white tower, high above the clouds](public/poster.jpg)

## Play

- **Online:** https://redline-parkour.vercel.app, in any current browser. With a keyboard and mouse, a gamepad, or thumbs on a phone.
- **The latest code:** `tools/play`, then open http://localhost:8060. Needs Node 24 and pnpm.

| | Keyboard and mouse | Gamepad | Touch |
|---|---|---|---|
| Run / look | `W A S D` / mouse | Sticks | Left thumb / right thumb |
| Jump, wall kick, climb, let go | `Space` (hold to jump further) | A / LB | JUMP |
| Slide, roll on landing, drop off a wire | `Shift` or `C` | B / RB | SLIDE |
| Show the line | `Q` or `E` | Y | LINE |
| Last checkpoint / restart | `F` / `R` | X / Back | RETRY / pause menu |
| Pause | `Esc` or `P` | Start | Pause button |

Vaults, wall runs, wires and bars trigger when you run or jump into them. After the exit you can still restart, and `Enter`, A or a tap skips to your result. The first visit starts the first level at once; the others open one at a time, or all together with Settings > All levels. Settings can also calm the camera: turn down Camera motion and turn off Camera roll.

## How it works

- **Flow** is the line at the bottom of the screen. Chaining *different* moves fills it; stopping drains it. It raises your top speed from 9.2 to 12.6 m/s and brings in the music layer by layer.
- **Momentum** takes a moment to build and a while to fade. Jump out of a slide early for a burst of speed, and kick from wall to wall without losing any: a kick carries you to the wall across from it even if you keep looking ahead.
- **The world crystallises red** as you approach a surface that is part of the route.
- **The echo** is a red ghost running the level at par, or your own best run once you have one. Each checkpoint shows how far ahead (red) or behind (black) you are. You are ranked S, A, B or C against par.
- **Red cores** unlock the exit in the levels that have them.
- **The line** shows the next few seconds of the echo's run. After four falls in one place it appears by itself.

| # | Level | Idea |
|---|---|---|
| 1 | RUN | Sprint, jump, vault, climb, roll |
| 2 | UNDER | Slides, slopes, and glass that only breaks at speed |
| 3 | WALLS | Wall runs and wall kicks |
| 4 | SHATTER | Break everything, then get back out |
| 5 | WIRE | Zip lines, and when to let go |
| 6 | PARITY | Every jump swaps which platforms are solid |
| 7 | CLOCK | Hazards move only when you do |
| 8 | ASCENT | Once around a tower, then off the top |
| 9 | HUNTED | Something repeats your run, a couple of seconds behind |
| 10 | REDLINE | All of it, without stopping |

## Project

Built with [three.js](https://threejs.org) on WebGPU, with WebGL 2 as the fallback. Levels, models, light, sounds and music are all made by code. An autopilot plays every level through the real controller, which proves each one can be finished and records the echoes.

```sh
tools/check     # does everything still work? About 25 seconds
tools/look      # pictures of the game, in build/look
tools/play      # play the latest code
```

[AGENTS.md](AGENTS.md) is the developer guide.

Typeface: Barlow Condensed, SIL Open Font License (`public/fonts/OFL.txt`).

Created in [T3 Code](https://t3.codes).
