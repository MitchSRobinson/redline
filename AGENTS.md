# REDLINE: guide for agents

A first-person parkour puzzle game for the browser, in TypeScript on three.js, a hobby prototype. The tagline is **Don't look down.** The world is white, red marks the route, black kills, and time moves only while you do. The feel of running matters more than anything else. `README.md` has the controls and the idea behind each level.

There is no engine and no UI framework: `index.html` is the loading page, and `src/main.ts` starts the game behind it. The tools are named after what you want to do:

| | |
|---|---|
| `tools/check` | Is everything still right? Formats the code, then an autopilot plays every level, both renderers draw every level, and keys, a mouse, a pretend gamepad and fingers try the controls and menus. 25 s. |
| `tools/check 3` | The same for level 3 only, without the controls. 6 s. |
| `tools/look` | What does it look like? Pictures of the loading page, a level, pause, settings and the menu, in `build/look/`. 10 s. |
| `tools/look 3 2,5.5` | Pictures of level 3 at 2 and 5.5 seconds. `--webgl` for the fallback renderer, `--phone` for a phone, played with fingers. |
| `tools/look --all` | Every level at 4 seconds, as one sheet for each renderer. |
| `tools/play` | Play it: serves the latest code at http://localhost:8060. |
| `tools/bake` | Light the levels again, after changing their blocks or props, a sun or the depth of the clouds. |
| `tools/deploy` | Publish it to https://redline-parkour.vercel.app, for everyone. |

A change is finished when `tools/check` says ALL GOOD and, if it is visible, you have looked at it. When a check fails it says what to do. Mouse look, sound and how the game feels need a person: tell the owner what to try in `tools/play`.

## Where things are

```
src/main.ts       starts everything behind the loading page
src/dev.ts        window.redline on pages opened with ?dev: fly to a moment, take a picture, measure
src/sim/          the game itself, without pictures or sound: player.ts (movement, tuning constants on top),
                  physics.ts, clock.ts (world time), things.ts (cores, glass, movers, hazards, wires, ...),
                  builder.ts (the language levels are written in), level.ts (rules of play), session.ts (one attempt),
                  bot.ts and autoplay.ts (autopilot), run.ts (recorded runs)
src/levels/       index.ts (the list), one file per level, moods.ts (light and air of each level)
src/game/         app.ts (modes, level lifecycle, echo, hunter), input.ts (keys, mouse, pad, touch), rumble.ts (what
                  the hands feel), film.ts, runs.ts (ghosts and best runs), quality.ts (adaptive resolution),
                  settings.ts, get.ts (downloads: use it instead of fetch, because it tries three times)
src/view/         what you see. shading.ts is the look every surface shares; world.ts is what all shaders know;
                  stage.ts, post.ts and shadow.ts draw a frame; scenery.ts puts a level together from
                  blocks, things, props, glass, city and air; runner_view.ts (camera, arms, legs), figure.ts (runners
                  seen from outside), replay.ts (films), guide_line.ts (Q), shards.ts, streaks.ts
src/audio/        audio.ts plays what happens, mixer.ts the music
src/ui/           hud.ts, menu.ts, touch.ts: DOM and CSS over the canvas. cover.ts is the loading page
public/           what is downloaded as it is: ghosts, light, models, audio, fonts
tools/            also make_models.py (Blender) and make_audio.py, which generate public/models and public/audio.
                  lib/ has the parts of tools/check (moves.ts, levels.ts, drawing.mjs, controls.mjs) and of tools/bake
build/            output, ignored by git
```

## How it works

- **Two halves:** `src/sim/` runs in fixed steps of 1/120 s and knows nothing of the screen, so Node can play a level in milliseconds. `src/view/` only reads it, once a frame. The simulation reports what happens through `Host` (sounds, debris, words) and `Player.did` (every step, jump and trick); `App`, `RunnerView` and `Audio` react.
- **Time:** the world runs on `level.clock` (`world.wtime` in shaders), which advances only while the runner moves. Whatever moves in the world must be a function of it.
- **Ghosts:** each level's recorded run in `public/ghosts/`. Runs repeat exactly, so the check notices any change to a level or to movement; `tools/check 3 --record` accepts it. It also checks that the film of each run never shows the runner on something that is not there.
- **Light:** the sun's shadow near the runner is live. The rest (sky, bounced light, red glow, far shadows) is baked into `public/light/` by `tools/bake`; the check notices when a level has changed since.
- **Shaders** are written in TSL and run on WebGPU, and on WebGL 2 where that is missing (`?webgl` shows it). Everything opaque goes through `shade()`. Do not name an attribute after a GLSL word (`half`, `sample`, ...), and give an `InstancedBufferGeometry` its `instanceCount` when you make it.
- **No hitches:** a level is built and its shaders are compiled out of sight, then swapped in. Whatever appears later must be in the scene from the start, hidden, so it is compiled too: `tools/check` fails if a shader is made during play. It also limits what a frame may send to the graphics card (`build/check/drawing.log`), and fails if a level leaves anything in memory: give what you make for one level a `dispose()`, and share materials between levels (`once()` in `kit.ts`).
- **Paused** games draw nothing. To change the picture all the same, set `stage.stale`.
- **Coordinates:** levels count forward as positive `f`; in the world forward is -Z, up is +Y, and units are metres.

## Common jobs

- **Change a level:** edit its file in `src/levels/`; `builder.ts` documents the language. A level also holds the route the autopilot follows (`go`, `jump`, `slide`, ...), so the two change together. Where the way turns, paint it on the floor in good time: `b.text('>>>', ..., true)`. Keep props out of the route; they have no collision, so the runner's eyes would pass through them. Then `tools/check 3 --record` and `tools/bake 3`.
- **Add a level:** a file, a row at the end of `LEVELS` and one of `MOODS`. Then record and bake it.
- **Add a piece:** a class in `sim/things.ts`, a function in `builder.ts` that places it, and its looks in `view/things.ts`. If play changes it, give it `reset()`, so a fall restores it.
- **Add a move:** in `player.ts` a state, its tick in `runState()`, a test that starts it, and `emit()`. Then the reactions: `RunnerView.react()`, `Figure`, `Audio.onPlayer()`, `TRICKS` in `app.ts`, `FEELS` in `rumble.ts`.
- **Add a setting:** a variable in `settings.ts` and a row in `Menu`.
- **Add a sound:** a `save("name", ...)` line in `tools/make_audio.py`, run it with `uv run`, and call `audio.play('name')`.
- **Change a mood:** `moods.ts`. `lights` is the share of city windows that are lit, `rain` turns the dust into rain. Only the direction of the sun and `cloudDepth` need `tools/bake`.
