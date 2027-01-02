# REDLINE: guide for agents

A first-person parkour speed game for the browser: 30 levels in 6 series, medals, ghosts and leaderboards. It is in TypeScript on three.js, a hobby prototype. The tagline is **Don't look down.** The world is white, red marks the route, black kills, and time moves only while you do. The feel of running matters more than anything else. `README.md` has the controls and the idea behind each series, `docs/SPEEDRUN.md` the thinking behind runs, medals and boards.

There is no engine, and the game itself has no UI framework. Next.js serves the page and the boards: `app/` is as thin as it can be, and `src/main.ts` starts the game behind the loading page. The tools are named after what you want to do:

| | |
|---|---|
| `tools/check` | Is everything still right? Formats the code, then an autopilot plays every level, both renderers draw every level, and keys, a mouse, a pretend gamepad and fingers try the controls and menus. Also tries the server, the public pages and signing in, that V8 and JavaScriptCore play every run alike, and that going through the menus never holds up the picture. Three minutes. |
| `tools/check 3` | The same for level 3 only, without the controls. 6 s. |
| `tools/look` | What does it look like? Pictures of the loading page, a level, pause, settings, the menus, boards and results, of links to shared runs, of the public pages and of signing in, in `build/look/`. `--half` for a half-screen window. |
| `tools/look 3 2,5.5` | Pictures of level 3 at 2 and 5.5 seconds. `--webgl` for the fallback renderer, `--phone` for a phone, played with fingers. |
| `tools/look --all` | Every level at 4 seconds, as one sheet for each renderer. |
| `tools/play` | Play it: serves the latest code at http://localhost:8060, with boards that last until you stop it. If that port is taken, the next one. |
| `tools/bake` | Light the levels again, after changing their blocks or props, a sun or the depth of the clouds. |
| `tools/pace 3` | How fast can level 3 be run? Searches for a minute (`--long`: ten) and keeps the fastest line that somebody unsteady can still run in `tools/red/`. |
| `tools/board` | The leaderboards, shared runs and accounts: list them, show or remove a runner, end a shared run. Tells the site what it has changed. |
| `tools/deploy` | Check, and publish a preview, with boards of its own. `--prod` publishes to https://redline-parkour.vercel.app, for everyone. `--build` only builds it here, tries the server and weighs the code. Vercel does the same by itself, without the checks: a preview for every pushed branch, and the public game whenever `main` changes. |

A change is finished when `tools/check` says ALL GOOD and, if it is visible, you have looked at it. When a check fails it says what to do. Mouse look, sound and how the game feels need a person: tell the owner what to try in `tools/play`.

## Where things are

```
app/(game)/       the page around the game: layout.tsx (head, picture, interface), cover.tsx (the loading page), early.ts
                  (runs before anything else is here), start.tsx (starts src/main.ts), once.tsx (what React leaves to the
                  game), [[...where]]/page.tsx (a page for each address), about.ts (what a page tells search engines and
                  chat apps), race/ (the page of a shared run and its picture), [what]/[id]/vs/ (the
                  same for a run on a board)
app/(site)/       the public pages, which come without the game: boards/ (all of them, each board, and some/ for its later pages
                  and searches), runners/, privacy/ (what is stored of whom), frame.tsx and rows.tsx (what they share), words.ts (what they say), site.css,
                  you.tsx (the only script of their own), gone.tsx (404, for the whole site)
app/              common.ts (what every page says about itself), picture/ (draws the pictures for chat apps, with the font and
                  the runner for that), robots.ts, sitemap.ts, global-not-found.tsx, global-error.tsx (for when a page cannot
                  be made: a shared run or a board while the database is away)
app/api/          hands every question to server/
next.config.ts    one copy of three, which addresses lead where, and what Next.js should leave alone
src/main.ts       starts everything behind the loading page
src/dev.ts        window.redline on pages opened with ?dev: fly to a moment, take a picture, measure
src/sim/          the game itself, without pictures or sound: player.ts (movement, tuning constants on top),
                  physics.ts, clock.ts (world time), things.ts (cores, glass, movers, hazards, wires, ...),
                  builder.ts (the language levels are written in), level.ts (rules of play), session.ts (one attempt),
                  bot.ts and autoplay.ts (autopilot), run.ts (recorded runs), tape.ts (a run as its inputs),
                  verify.ts (plays tapes and says how long they took), math.ts (sin and friends, alike everywhere)
src/levels/       index.ts (the list), a folder per series with one file per level and its moods in index.ts, moods.ts (what
                  moods are made of), times.ts (made by tools/check --record), medals.ts (what each medal takes)
src/game/         app.ts (modes, level lifecycle, ghosts, hunter), tour.ts (a series run), records.ts (the player's bests),
                  api.ts (what client and server say to each other), online.ts (the boards, from the client), account.ts (signing in, and what follows
                  an account from one browser to the next), input.ts (keys, mouse, pad, touch), rumble.ts (what
                  the hands feel), film.ts, work.ts (long work in short pieces), runs.ts (ghosts and best runs), quality.ts (adaptive resolution),
                  settings.ts, places.ts (the address and title of every screen), pages.ts (the addresses of the public pages), trail.ts (the browser's history),
                  get.ts (downloads: use it instead of fetch, because it tries three times)
src/view/         what you see. shading.ts is the look every surface shares; world.ts is what all shaders know;
                  stage.ts, post.ts and shadow.ts draw a frame; scenery.ts puts a level together from
                  blocks, things, props, glass, city and air; runner_view.ts (camera, arms, legs), figure.ts (runners
                  seen from outside), replay.ts (films), guide_line.ts (Q), shards.ts, streaks.ts
src/audio/        audio.ts plays what happens, mixer.ts the music
src/ui/           DOM and CSS over the canvas. hud.ts and touch.ts in play. menu.ts moves through the screens, which are
                  levels.ts, board.ts, result.ts, pause.ts, settings_page.ts and name_page.ts. share.ts gives links away. The loading page is cover.html,
                  cover.css and cover.ts. frame.html is what is always there: the logo, the canvas and the box for all this
server/           handler.ts (the questions a client may ask), accounts.ts (those about accounts, and cookies), google.ts (signing in),
                  requests.ts (what each question needs), versions.ts (the boards there are),
                  store.ts (Postgres, at Neon), memory.ts (the same for development),
                  kept.ts (whole boards, runners and ghosts for the public pages, without waking the database), boards.ts
                  (chooses the store, and tells what is kept of changes), names.ts
public/           what is downloaded as it is: ghosts, light, models, audio, fonts
tools/            also make_models.py (Blender) and make_audio.py, which generate public/models and public/audio.
                  lib/ has the parts of tools/check (moves.ts, levels.ts, server.ts, kept.ts, accounts.ts, engines.mjs, drawing.mjs,
                  controls.mjs, pages.mjs, signin.mjs, menus.mjs) and of tools/bake, site.ts, which builds and serves the game for all of them, shared.ts,
                  the runs that each of those servers has from the start, shared and on its boards, crowd.ts, with
                  hundreds more for the public pages, and google.ts, a pretend Google
build/, .next/    output, ignored by git
```

## How it works

- **Two halves:** `src/sim/` runs in fixed steps of 1/120 s and knows nothing of the screen, so Node can play a level in milliseconds. `src/view/` only reads it, once a frame. The simulation reports what happens through `Host` (sounds, debris, words) and `Player.did` (every step, jump and trick); `App`, `RunnerView` and `Audio` react.
- **The page:** React renders `app/(game)/` once, on the server. The loading page, the canvas and `#ui` are boxes it never looks into again (`once.tsx`), so the game may do there what it likes. Everything the page needs before the game is here is in the page itself. Addresses of files and of the API start with `/`, because a page may lie deeper.
- **Addresses:** every screen has one, listed in `places.ts`: `/series/air`, `/series/air/run`, `/play/wire`, `/play/wire/board`, `/settings`, `/name`, `/race/<code>`, `/play/wire/vs/<runner>`, `/series/air/vs/<runner>`. The page that somebody arrives on decides where the game opens: `App.arrive()`. From then on the game goes where it likes and calls `moved()`, and `trail.ts` makes the browser's history agree: one entry for each step of the way from the title (`Menu.way`). Back does what BACK on the screen does. Forward and a reload go to the address again, where a level starts from its beginning. Next.js must not hear of any of this, or it would fetch the page of each address: no `<Link>` and no router inside the game.
- **The server:** `app/api/` gives a request to `server/handler.ts` and its answer back as it is. `DATABASE_URL` names the boards' Postgres. Without it development has boards in memory, and a published game has none. The tools ask for memory with `REDLINE_BOARDS`, whatever the environment says.
- **Shared runs:** `/api/share` keeps any finished run under a code made up for it, apart from the boards, until its runner is forgotten.
- **Public pages** ask `kept` in `server/boards.ts`, never the store: each board and the list of shared runs is read whole, once, and kept in the cache of Next.js, at most seven days. A page made of it is kept for one more at most, so what nobody could tell of is gone after eight. Ask that cache through `keep()` only: by itself Next.js has another key for the same thing in every build. Pages, ranks, searches and runners are cut from that, so no address can wake the database, made up or not. Whatever changes the boards has to say so with `store.changed`, and `tell()` has the cache forget it, now and again after six seconds, as something old may have been on its way into it. `tools/board` is another program and sends the same news to `/api/told`, signed. `tools/lib/kept.ts` counts the questions that reach the database.
- **What the public pages are:** plain HTML, which needs no script but for the word YOU. `/boards` and the first page of each board are kept as pages until they change. Later pages, searches and runners are put together for every visit, as Next.js would keep each address that somebody makes up. So `next.config.ts` turns away boards that do not exist before a page sees them, and says which ones go to `some/`. Links are plain `<a>`: every step between these pages and the game loads the page anew, so the game leaves through `App.leave()`, which first waits for a run that is on its way to the server.
- **Search engines** may list the game, `/boards`, each board and `/privacy`: that is the sitemap. Whatever is about one person says `noindex`, in the page and in its headers, and links to it say `nofollow`. Do not shut it out in `robots.ts`, as then nobody could read that. Of a preview nothing is to be listed.
- **Race pages:** `/race/<code>` is made when it is first asked for and then kept, a day at most. `/play/<level>/vs/<runner>` is the run that somebody has on the board now. It is made for every visit from what is kept, as runners can be made up without end, and a race chosen on a board has this address too. A code is looked up in the kept list of shared runs. One that is not there is only asked for if it ends in the letters that follow from the others and a secret of the store: then it is ours, and the list may be older than it. The whole run is in the page as JSON: the game asks for nothing, also with ONLINE off. A name there is text from a stranger: `escaped()` in HTML, `\u003c` in the JSON, `textContent` in the game. `App.answer()` starts the race, also on a level that is not open. What is run there is kept with `visit`, and does not count as finished. Only the page of a run knows the run, so the game loads the page again when Forward leads to another one. `redline.again()` has the autopilot race.
- **Accounts:** `GOOGLE_ID` and `GOOGLE_SECRET` switch them on, on the addresses in `server/google.ts` and nowhere else; without them everything is as it was before there were any. Keep nothing that Google says but the hash of who it is, and never write it in a log. `src/game/api.ts` says what can be asked. Nothing is in the database before somebody has chosen a name.
- **Accounts in the game** are in `src/game/account.ts`. The page says whether there are any (`data-accounts`, made when it is built), so a guest asks nothing: keep it so, and never ask again and again. `who().account` is `in`, `out` once a session is over, or missing for a guest. `sync()` makes the server and the browser agree when the game opens; later changes wait for something else to be sent, for the page to be left, or a minute. Where a setting belongs is said in `personal()`.
- **One browser, several people:** signing out puts records, tapes and settings aside under `redline.away.<account>.`, and `settings.whose` says whose the ones in use are. Every tab looks at that before it writes. A record may have come from the server without its tape (`ghost` says if the board has it), so ask `needMine()` and expect nothing.
- **To Google and back** leaves the page. `keepTrip()` puts the way and a result that was up into `sessionStorage`, and the loading page then says GO ON. Some browsers keep the whole page for Back instead, and then nothing is put back.
- **`/privacy`** must be true: whoever changes what is stored, here or in `server/`, changes it there, and asks the owner.
- **Who is who:** a token makes a guest, an account is one runner, and a guest who has signed in once is part of it for good. Only the store knows, so `judge()` and `share()` say whose run it was, or `out` if the browser says that there was an account and there is none. Everything that changes somebody takes the locks in the order that `PostgresStore` describes, and merging must give the same whatever comes first. After touching it, try `tools/lib/accounts.ts neon` on a real Postgres too, because the one in the checks does one thing after another.
- **Names** are an account's own where there are accounts. Read `this.called` and never `names`: servers from before accounts still write there.
- **The pretend Google** of the checks is loaded into a server with `node --import tools/lib/google.ts`, and `standIn()` is the same for a browser. `tools/check` makes a second build for it, with accounts. Nothing in `server/` or `app/` may know of it, and no setting switches it on.
- **The database** changes in steps with names, which a server takes when it finds a table or a column missing: `steps()` in `store.ts`. Add one, and never change one that a preview has taken. Servers from before go on using it, so a step only adds. The check also lets the old server work on the new tables.
- **Downloads:** `three` and its parts lead to its source files, which Turbopack trims better than the ready-made ones, and the game comes in one `import()` (`src/game/all.ts`). Both matter: together 40 KB. `tools/deploy --build` has a limit for the code of the game, and one for that of each public page. The game must not get into `app/`'s own files, which pages without it would load too. Nor may a script of those pages import a file that the game has as well: the audio was in there twice after one did.
- **Time:** the world runs on `level.clock` (`world.wtime` in shaders), which advances only while the runner moves. Whatever moves in the world must be a function of it.
- **Ghosts:** each level's recorded run in `public/ghosts/`, and its fastest in `<id>.red.run`. Runs repeat exactly, so the check notices any change to a level or to movement; `tools/check 3 --record` accepts it. It also checks that the film of each run never shows the runner on something that is not there.
- **Tapes:** a run is its inputs, tick by tick (`tape.ts`). The server plays them with the same `src/sim/` and works out the time, so the simulation must give the same bits in every engine: in `src/sim/` and `src/levels/` use `sim/math.ts`, never `Math.sin`, `**` or three's rotations; `tools/check` looks for them. Everything that counts happens inside the ticks.
- **Versions:** each board belongs to a `rev`, a hash of the level and `SIM_VERSION`. Changing a level starts its board, and its series' board, afresh. After changing movement or rules, raise `SIM_VERSION` in `verify.ts`: that empties every board.
- **Medals** come from `times.ts`: `echo`, the autopilot's clean run, and `red`, the fastest we know of. The factors are in `medals.ts`.
- **Light:** the sun's shadow near the runner is live. The rest (sky, bounced light, red glow, far shadows) is baked into `public/light/` by `tools/bake`; the check notices when a level has changed since.
- **Shaders** are written in TSL and run on WebGPU, and on WebGL 2 where that is missing (`?webgl` shows it). Everything opaque goes through `shade()`. Do not name an attribute after a GLSL word (`half`, `sample`, ...), and give an `InstancedBufferGeometry` its `instanceCount` when you make it.
- **Work in pieces:** resting on a level in the menus, or running a series, builds another level while the picture goes on. So whatever builds a level is a generator that yields about once a millisecond, and `work()` in `game/work.ts` runs it for a share of the time after each picture (7 ms of 17 in the menus, 4 in play), or at full speed inside `rush()`, when somebody waits. The newest goes first. In between, the level in view uses `world` and every shared scratch object, so a build keeps its own and takes the sun and the clouds from `weatherOf()`. `node tools/lib/menus.mjs --phases` shows what took how long at each rest, in Chrome.
- **No hitches:** a level is built and its shaders are compiled out of sight, mesh by mesh, then swapped in. The old level goes after the new one has been drawn, so the shaders they share survive. Whatever appears later must be in the scene from the start, hidden, so it is compiled too: `tools/check` fails if a shader is made during play. It also limits what a frame may send to the graphics card (`build/check/drawing.log`), and fails if a level leaves anything in memory: give what you make for one level a `dispose()`, and share materials between levels (`once()` in `kit.ts`).
- **Paused** games draw nothing. To change the picture all the same, set `stage.stale`.
- **Coordinates:** levels count forward as positive `f`; in the world forward is -Z, up is +Y, and units are metres.

## Common jobs

- **Change a level:** edit its file in `src/levels/`; `builder.ts` documents the language. A level also holds the route the autopilot follows (`go`, `jump`, `slide`, ...), so the two change together. Where the way turns, paint it on the floor in good time: `b.text('>>>', ..., true)`. Keep props out of the route; they have no collision, so the runner's eyes would pass through them. Then `tools/check 3 --record`, `tools/pace 3`, `tools/check 3 --record` once more and `tools/bake 3`. A shortcut goes in `if (b.red) { ... } else { ... }`: only the route may differ, never the pieces.
- **Add a level:** a file in its series' folder and a row in the `index.ts` there. Then record, pace and bake it. Its addresses come by themselves. A series run is every level of its series.
- **Add a piece:** a class in `sim/things.ts`, a function in `builder.ts` that places it, and its looks in `view/things.ts`. If play changes it, give it `reset()`, so a fall restores it.
- **Add a move:** in `player.ts` a state, its tick in `runState()`, a test that starts it, and `emit()`. Then the reactions: `RunnerView.react()`, `Figure`, `Audio.onPlayer()`, `TRICKS` in `app.ts`, `FEELS` in `rumble.ts`.
- **Change a public page:** in `app/(site)/`. Nothing that leads to the levels or to three.js may get into a `'use client'` file there. `tools/check` tries the pages on six sizes of window, so a name that is too long is noticed.
- **Add a setting:** a variable in `settings.ts` and a row in `settings_page.ts`.
- **Add a sound:** a `save("name", ...)` line in `tools/make_audio.py`, run it with `uv run`, and call `audio.play('name')`.
- **Change a mood:** the series' `index.ts`. `lights` is the share of city windows that are lit, `rain` turns the dust into rain. Only the direction of the sun and `cloudDepth` need `tools/bake`.
