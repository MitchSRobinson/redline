# REDLINE as a speed game: the plan

Inspiration: Trackmania. Short levels, instant restart, a medal ladder, ghosts to chase, and times that the server works out itself.

## What the player gets

- **30 levels in 6 series of 5.** A series shares one idea and one light: FOOTWORK, WALLS, AIR, PARITY, CLOCK, REDLINE. The ten existing levels stay; twenty are new.
- **Every level is a time trial.** Official time in milliseconds. `R` restarts at once. Time never stops: a fall costs the time it takes to stand up again (0.42 s), on top of the lost ground.
- **Four medals:** BRONZE, SILVER, GOLD, REDLINE (what Trackmania calls the author medal).
- **Series run:** the five levels of a series back to back, one clock, one total, its own medals and its own board. Flow carries over from one level to the next, and the server checks that the five tapes fit together. That is not proof that they were run in one go: a level finished with full flow can be followed by any run that started with full flow, so somebody with a changed client could put a fast series together from several attempts. If that ever matters, the server has to follow a series level by level. Loading does not count. `R` twice starts the series over; `F` goes back to the checkpoint.
- **Leaderboards** for each level and each series: top 100, your rank, how many runners.
- **Ghosts.** The red runner keeps to the race clock, also when you fall. Settings > GHOST: AUTO (the nearest faster one, anyone on the board included), MY BEST, ECHO, REDLINE, RECORD, OFF. Any runner on a board can be raced, and any run that somebody has shared: then it is their ghost, whatever GHOST says. `Q` always shows the echo's clean line.
- **A fall takes back the cores** picked up since the last checkpoint, so falling is never a way home.
- **No sign-up.** You get a name like RUNNER 7F3A and may change it. Your best runs are submitted by themselves; Settings > ONLINE turns that off.
- **A series opens** when three levels of the one before are finished. Within an open series all levels are open. Settings > ALL LEVELS still opens everything.

## Medal times

`tools/check --record` writes `src/levels/times.ts`: for each level `echo` (the autopilot's clean run) and `red` (the fastest run we can prove, see below), in ms.

- REDLINE = `red` + a human margin (8 %), never slower than echo
- GOLD = 65 % of the way from `red` to echo, SILVER = echo × 1.12, BRONZE = echo × 1.5. GOLD was echo × 1.06 at first, but `tools/pace` found lines up to a third faster than the echo, which left a gulf between GOLD and REDLINE.
- Series: the sums of its levels, REDLINE × 1.03, GOLD × 1.04, SILVER × 1.05, BRONZE × 1.05, because five in a row is harder
- These have to be tried by people. They are all in `src/levels/medals.ts`.

`red` comes from (a) a second route each new level declares, using its shortcut, and (b) `tools/pace`, a hill climb over the autopilot's route and timing (a level simulates in ~5 ms, so tens of thousands of tries a minute). So each REDLINE time is known to be possible, and each level is known to have something to find.

## A time the server works out itself

The simulation already runs in fixed 1/120 s ticks without a screen. So a run is its *inputs*:

- `Session` quantises what the player does each tick (yaw to 2^-20 of a turn, move to 1/127, jump, slide), uses exactly that, and writes it on a **tape** (`src/sim/tape.ts`): 3 to 15 KB for a run.
- The server plays the tape through the same `src/sim` and works out the time itself. What the client claims is ignored.
- Requirements: (1) no engine-dependent maths in the sim: own sin, cos, atan2, exp, pow, acos from + - * / sqrt, since Safari, Firefox and Node differ in the last bits; a check forbids `Math.sin` and friends in `src/sim` and `src/levels`; (2) nothing is simulated until the first move or jump, so waiting at the start changes nothing and hazards always start in the same phase; (3) death and respawn happen inside the sim, in ticks; (4) a restarted session equals a fresh one, checked field by field.
- Finish time is interpolated within the last tick, at the edge of the exit's doorway: ms resolution instead of 8.3 ms, so fewer ties. Ties go to whoever was first.
- A tape is also a ghost: fetch a runner's tape, simulate, and there is the recording to race.
- What this does not stop: a bot or slowed-down game producing real inputs. Acceptable while validating; the tapes of the top 50 are kept, so suspicious ones can be looked at and removed.

Each level has a `rev`: a hash of its geometry plus `SIM_VERSION`. Boards are keyed by it, so changing a level starts its board afresh instead of mixing incomparable times.

## Server, on free tiers

`src/game/api.ts` is the contract.

- **Vercel Functions (Hobby)**, deployed with the site: one route of Next.js, `app/api/`, which hands every request to `server/handler.ts`. Same origin.
- **Postgres (Neon, free plan) from the Vercel Marketplace**, over HTTP with Neon's own driver. A month has 100 compute hours, about 400 hours awake at the smallest size, and 5 GB of traffic; 1 GB is kept. It sleeps after five minutes without a question, and took 1.8 s to wake when we tried. It was Redis (Upstash) at first, but a free database there may be deleted after 30 quiet days.
- Production and preview share the database, each in a schema of its own. Whoever finds a table or a column missing makes it, in steps that only add, so that servers from before go on working (`steps()` in `server/store.ts`). Each step has a name, because all previews share their tables and two branches may each have a step that the other does not know.
- One transaction judges a submission: refuse a copied tape, compare with the runner's best, update the board, keep the tape if it is in the top 50, drop the one that fell out, answer rank and total. It locks the runner, then the board, so runs on a board are judged one after another, and ties go to whoever was first.
- Boards are read through the edge cache (a minute, stale for five more), so a busy board costs little. But whoever looks at one after a quiet minute wakes the database, which then stays awake for five: the hours awake are what will run out first. `FOR_A_MOMENT` in `server/handler.ts` is where to save some. A runner's own rank comes with their submission.
- Identity: the browser makes a random token; the public id is a hash of it. Nothing else is stored. `POST /api/forget` takes a runner off everything, boards of older versions too, and other tabs notice. ONLINE off sends nothing, not even what was waiting, and asks for no boards.
- **Shared runs** are rows of their own, which need no board: any finished run, played by the server first, under a code of 12 letters and digits. Nine are random. Three follow from them and from a secret that the server has already, the address of its database, so nobody else can make up a code that looks like ours. The same run from the same runner has the same code again. A run that somebody else has sent or shared is refused, here and on the boards. In production they stay until their runner is forgotten, in previews for a week. A runner has 100 of them, and one more ends the one that was shared longest ago: nobody has to tidy up. All of them together have 400 MB (50 in previews), and then nobody can share another until the owner makes room: what has been shared is a promise to somebody, so a flood must not push it out. An address may share 5 MB a day, and for IPv6 that is a whole /48.
- **The page of a shared run** and its picture for chat apps are made by the server when somebody first asks for them, and kept until their runner takes another name or is forgotten. After half a day the next visitor still gets the old one while a new one is made, and after a day nobody does. Making it costs no question, as the run and the list of all shared runs are kept as well. That list is asked for again after six days and never shown once it is older than seven: so eight days is how long a run that `tools/board` has taken away may still be seen if it could not tell the site. While the database is away, what is kept is shown for that long, and other pages say that they cannot be had right now. Codes are looked up in that list, so made-up ones cost the database nothing. Only a code that was made here, by its last letters, is asked for when it is not on that list, which may be older. Links from before a change of the database's password are on the list like any other.
- **The public pages** are made from whole boards, which the server reads once and keeps in the cache of Next.js (`server/kept.ts`): a small beginning with the first hundred, and pieces of 2000 rows that are only read when somebody looks further down, searches, or looks at a runner. With 20,000 runners a piece has about 200 KB, where Vercel takes up to 2 MB, and all of the board 900 KB. A run that is a best, another name and FORGET ME make a new one. Nothing else does, and nothing in an address leads to a question or to an entry of its own, except a run that there is, which never changes and is asked for once: those of the first 50 on a board, and those that are shared. The one exception is `/race/<code>`: Next.js keeps its page for made-up codes as well, which costs room there but no question.
- **Their addresses:** `/boards`, `/boards/<level>`, `/boards/series/<series>` and `/runners/<id>`. A page has a hundred runners, and `?page=` and `?q=` lead to more and to a name. `/boards` and the first page of each board are kept as pages, 37 of them, and so are their pictures for chats. The picture of a runner is kept as well once it has been drawn, which takes the server longer than anything else here. The others are put together for every visit, from the kept boards. A level or series that does not exist, or is written in capitals, gets the one page that says so, before Next.js can keep something for it.
- **Who may be listed:** the game, `/boards` and the 36 boards, which is all that `sitemap.xml` has. Runners, races, searches and later pages say `noindex`, and links to them `nofollow`, which also spares crawlers the way. `robots.txt` shuts nothing out, because only who may read a page learns that it is not to be listed.
- **What crawlers can cost at worst:** every board and the list of shared runs is asked for again after six days. If each of these 37 questions wakes the database by itself, for five minutes, that is 16 hours a month of 400. Runs are asked for once each, when somebody first races them: if every board is full and somebody goes through all 1800 ghosts, each more than five minutes after the last, that is 150 hours, once, and as much again for every 1800 shared runs. Links to them say `nofollow`, so that is not what a search engine does. Every best run can cost five minutes more for each board it is on, if somebody looks at that board's page later than five minutes after it. The shared runs are one list for all runners, as a list for each of a thousand runners, asked for once a week, would come to 360 hours.
- **`tools/board` tells the site** what it has changed, as it works on the database by itself: `POST /api/told`, signed with a key that follows from the address of the database, good for two minutes and for one stage. If the site cannot be reached it says so, and `tools/board tell` has everything made anew later. `tools/board tell --prod` is also needed after the public game has gone back to a version from before the public pages and forward again: that one changes the boards and tells nobody, and what was kept before is still there.
- Limits for sharing: 6 a minute and 5 MB a day for each address. A series of the largest tapes is 1 MB, a usual one 55 KB. The day's count is kept until midnight (UTC), like the others without the address itself.
- Limits: bytes and ticks per tape, boards and versions that exist, submissions per address per minute. Tapes are kept for the top 50. A board, of this version or an older one, expires after 90 days without a run, in previews after 7. It is not shown any more from then on, and is deleted the next time the server judges a run on a new day or after a start.
- When the free tier is used up or there is no database, the game plays on and says that the boards are away.
- What replay does not prove is who, or what, played: a bot can send real inputs, and a tape can be changed a little and sent again. Fine while validating; the tapes of the top 50 are there to be looked at, and `tools/board` can remove a runner.

## Code

- `src/levels/<series>/<level>.ts`, and `<series>/index.ts` with the names and moods. `LEVELS` stays the flat list. Files in `public/ghosts` and `public/light` are named by level id, not number.
- `src/sim/tape.ts`, `src/sim/verify.ts` (tape → official ms), used by client and server.
- `src/game/online.ts` (client), `server/` (handlers, store), `src/game/records.ts` (bests by level id; old saves are carried over).
- `src/levels/medals.ts` replaces `src/ui/ranks.ts`.

## Order of work

1. Foundation: determinism, tape, ids and series, times. 2. In parallel: six series of levels, server, game modes and ghosts, menus and boards, `tools/pace`. 3. Put together, light, record, tune medals. 4. Reviews, fixes. 5. Preview deployment with a real database.
