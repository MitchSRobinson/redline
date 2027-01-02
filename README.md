<img src="public/icon.svg" width="64" height="64" alt="">

# REDLINE

**Don't look down.** A first-person parkour speed game: thirty rooftop levels, medals, ghosts and leaderboards. Red marks the route, and anything black kills you.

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
| Last checkpoint / restart | `F` / `R` | X / Back | RETRY / the round arrow |
| Leaderboard, in the menus | `Tab` | Y | BOARD |
| Pause | `Esc` or `P` | Start | Pause button |

Vaults, wall runs, wires and bars trigger when you run or jump into them. After the exit you can still restart, and `Enter`, A or a tap skips to your result. Every screen has an address of its own, so Back in the browser works, and a bookmark leads to the same level or board again. The first visit starts the first level at once. A series opens when three levels of the one before it are finished, or all together with Settings > All levels. Settings can also calm the camera: turn down Camera motion and turn off Camera roll.

## Racing the clock

- **Every level is a time trial**, to the thousandth. The clock starts with your first step and never stops: a fall costs the 0.42 s it takes to get up, the ground you lost, and the cores since the last checkpoint. `R` starts over at once.
- **Medals:** BRONZE, SILVER, GOLD, and REDLINE for those who find the fast way. Every level has one.
- **Series runs:** the five levels of a series back to back on one clock, with medals and a board of their own. Flow carries over from level to level. `R` twice starts the series over.
- **Leaderboards** for every level and every series. No sign-up needed: you are RUNNER and four characters. Your best runs are sent by themselves; Settings > Online turns that off, and Forget me takes you off every board and ends what you have shared.
- **An account** is for a name that nobody else has, and for the same times, levels and settings on every device. Settings > Sign in with Google: it asks Google who you are and nothing else, no email address, name or picture, and then you choose what to be called. What you have done as a guest comes along. Sign out leaves the browser to the next player, and Delete account removes everything. https://redline-parkour.vercel.app/privacy says what is stored. Where accounts are not switched on, you pick a name in Settings without one.
- **Ghosts:** race the nearest faster one, your best, the echo, the REDLINE run, the record, or anyone in the top 50 by choosing them on the board. Such a race has an address, which leads to the run that they have there by then. The ghost keeps to the clock: if you fall, it does not wait.
- **On the web:** https://redline-parkour.vercel.app/boards has every board from the first runner to the last, with search by name, and a page for each runner with their medals, best runs, ranks and what they share. Any run with a ghost can be raced from there. BOARDS in the menu leads to them. Search engines may list the boards, but not the pages of runners.
- **Share a run:** Share on any result gives you a link to that very run. Whoever opens it sees your time and races your ghost with one press, also if they have never played or not got that far. They can share back. A link lasts until you choose Forget me or Delete account, or have shared a hundred other runs since.
- **The server works out every time itself.** A run is sent as its inputs, and the server plays them through the same simulation. A time cannot just be made up, though a bot could still press the buttons.

## How it works

- **Flow** is the line at the bottom of the screen. Chaining *different* moves fills it; stopping drains it. It raises your top speed from 9.2 to 12.6 m/s and brings in the music layer by layer.
- **Momentum** takes a moment to build and a while to fade. Jump out of a slide early for a burst of speed, and kick from wall to wall without losing any: a kick carries you to the wall across from it even if you keep looking ahead.
- **The world crystallises red** as you approach a surface that is part of the route.
- **The echo** is the autopilot running the level cleanly. Each checkpoint shows how far ahead (red) or behind (black) of your ghost you are.
- **Red cores** unlock the exit in the levels that have them.
- **The line** shows the next few seconds of the echo's run. After four falls in one place it appears by itself.

| Series | Levels | Idea |
|---|---|---|
| 1 FOOTWORK | RUN, HURDLE, UNDER, DROP, FORK | Sprint, vault, slide, roll, and the faster way |
| 2 WALLS | WALLS, CANYON, CORNER, LEDGE, ASCENT | Wall runs, wall kicks, climbs |
| 3 AIR | WIRE, SWING, LAUNCH, SHATTER, FREEFALL | Zip lines, bars, springs, glass, long falls |
| 4 PARITY | PARITY, ODD, SLIP, STUTTER, CHORD | Every jump swaps which pieces are solid |
| 5 CLOCK | CLOCK, PRESS, SWEEP, FERRY, CRUMBLE | Things that move only when you do |
| 6 REDLINE | HUNTED, VERTIGO, BLACKOUT, GAUNTLET, REDLINE | All of it, without stopping |

## Project

Built with [three.js](https://threejs.org) on WebGPU, with WebGL 2 as the fallback, on a page served by [Next.js](https://nextjs.org). Levels, models, light, sounds and music are all made by code. An autopilot plays every level through the real controller, which proves each one can be finished and records the echoes. A second search looks for the fastest line through each level, and the REDLINE medals come from that.

```sh
tools/check     # does everything still work? Three minutes
tools/look      # pictures of the game, in build/look
tools/play      # play the latest code, with a leaderboard of its own
tools/deploy    # publish a preview; --prod for everyone
```

Vercel follows the repository: every pushed branch gets a preview, and what is merged into `main` goes live. It only builds, so run `tools/check` first.

[AGENTS.md](AGENTS.md) is the developer guide, [docs/SPEEDRUN.md](docs/SPEEDRUN.md) the thinking behind medals, runs and boards.

### The leaderboard's database

`redline-scores`, a free Neon Postgres from the Vercel Marketplace in London, next to the server (`regions` in `vercel.json`), connected to production and preview, each with boards of its own. Without a database the game plays the same and simply shows no boards. It was made like this:

```sh
vercel integration accept-terms neon --scope mitchsrobinsons-projects
vercel integration add neon --name redline-scores --billing-plan free_v3 --meta region=lhr1 --meta auth=false --no-connect --scope mitchsrobinsons-projects
vercel integration resource connect redline-scores redline-parkour -e production -e preview --yes --scope mitchsrobinsons-projects
```

The server makes its tables by itself. A free database sleeps when nobody asks it anything and keeps what it has. Once it has used up its 100 compute hours or 5 GB of traffic, the boards are away until the next month.

### Accounts

They are on where the settings `GOOGLE_ID` and `GOOGLE_SECRET` are, of a web client at Google, and the address is one that Google knows: see `server/google.ts`. The pages have to be built with the two settings. Without them guests choose a name as they please. To try it at home, put both into `.env.local`, which git ignores, start `tools/play` and open http://localhost:8060, as Google knows no other address here. The checks have a Google of their own and need neither.

Typeface: Barlow Condensed, SIL Open Font License (`public/fonts/OFL.txt`).

Created in [T3 Code](https://t3.codes).
