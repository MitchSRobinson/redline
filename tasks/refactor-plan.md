# REDLINE on Next.js: race links, public pages and accounts

Move the game from Vite to Next.js, then add what that makes easier: links to a run that anyone can race, public boards and profiles, and accounts.

Read `AGENTS.md` first. It explains how the game works and what "finished" means here. Phases 1 to 3 and the smoother menus are built and tried on preview deployments, and wait for the owner's play test.

## Goals

- A player can share a link to a run. Whoever opens it sees whose time it is and can race it.
- Links to runs, boards and runners show a useful title and picture in chat apps.
- Boards are public pages with search, and every runner on a board has a profile.
- A player can sign in with Google, choose a username, and find their progress on another device.
- Browser URLs and the Back button work inside the game.

## Not in scope

- React Three Fiber, another 3D or physics engine, or a rewrite of the rendering code.
- Rewriting the in-game menus and HUD in React. They stay as they are and run inside a client-only page.
- Changes to movement, levels, medals or rules.
- Passwords, sign-in links by email, and providers other than Google. The game sends no email.

## Decisions already made

| Question | Decision |
|---|---|
| How do people sign in? | With Google, and nothing else. After the first time they choose a username. |
| What do we ask Google for? | Only who it is (`openid`), which needs no review by Google. No email address, name or picture: what we are not told we cannot lose. |
| Is an account needed to play? | No. Guests play, appear on boards and share runs as they do today. |
| Are names unique? | Yes. Only account holders choose a name, and it is their username. Guests appear as RUNNER and a code. A guest who already picked a name keeps showing it until an account takes that name. |
| Who gets a profile? | Everyone on a board, guests included. |
| Can search engines list profiles? | No, neither those of guests nor those of account holders. |
| Which runs can be shared? | Any finished run, not only a personal best. |
| Can a link open a locked level? | Yes, for that race only. It does not unlock the series. |
| What if the level has changed since? | Show the old time, say that the level has changed, and offer the level as it is now. |

## Must not break

- **Existing boards and times.** Level versions and the simulation must stay exactly as they are, or the boards empty themselves.
- **Saved progress.** It lives in the browser under the current address, so the address and what is stored there must carry over.
- **Pages that are already open.** They go on calling the current API during a release, so keep its paths and answers compatible.
- **The server decides the time.** Any run that is stored or shared is played back by the server first. Never trust a time from the client.
- **Identical results in every browser.** The rules about maths in `src/sim/` and `src/levels/` still hold.
- **Privacy choices.** ONLINE off sends nothing. FORGET ME removes everything about a runner, including whatever this plan adds.
- **No hitches in play.** The checks for this stay in force.

## Phases

Make each phase its own pull request. Each should be releasable without the next one.

### Phase 1: the port

**State:** built on the branch `nextjs`. The checks pass, the pictures match and all level versions are unchanged. It works on a preview deployment with its database, and the owner has accepted the longer loading time. Still to do: the owner's play test.

Next.js replaces the Vite page, the development server and the hand-made Vercel build. Players should notice nothing, but see below for the loading time.

- The game runs as a client-only page. The loading page still appears at once, before any of the game has loaded.
- The existing API keeps working behind Next.js, and development and the checks still have boards in memory.
- The tools in `tools/` keep their names and purposes, and work with the new build.
- Link previews, icons, the web manifest, caching and the server region stay as they are today.
- `README.md`, `AGENTS.md` and `docs/SPEEDRUN.md` describe the new setup.

**Done when:** `tools/check` says ALL GOOD, `tools/look` shows the same pictures as before, all level versions are unchanged, and a preview deployment works with its database. The owner has also played it and found no difference in feel.

### Phase 2: race links

**State:** built on the branch `race-links`, which comes after `menu-feel`. The checks cover all of it, the cases below included, in Chrome and with the boards in memory and on a Postgres of their own. On a preview deployment a run was shared, and its page and picture followed at once when the runner took another name and was forgotten. Still to do, by a person:

- Paste a link into real chat apps. Vercel protects previews with its own sign-in, so they cannot see the page there: this can be tried once it is published, or with the protection off.
- Open one on a real phone: sound with the first press, the share sheet, Back.
- Back was tried in Chrome only, and that fullscreen and the mouse survive it needs a person.

Opening `/play/<level>` or `/series/<series>/run`, also by a reload or with Forward, runs it from its start. Only the title is offered to search engines: the other pages look the same to them.

Different from what was planned, or worth knowing:

- The page of a run that is gone says so with status 200 and not 404. For a 404 Next.js sends a page of its own without the game in it. It is kept out of search engines all the same.
- A time run through a link on a level that is not open is kept and sent like any other, with its medal. It does not count as finished, so it opens nothing.
- The page cannot tell who asks without being made anew for each of them, so there is no limit for each address. A list of all shared runs that the server keeps, and codes that only it can make up, keep made-up links from waking the database.
- The picture of a race is drawn with its own small copy of the font as TTF, and a small cut of the runner, since Next.js reads no WOFF2. It has about 220 KB.
- The code has grown to 538 KB, or 534 as it is counted since phase 3, and stays below the limit of 545.

- After a run, the player can share it. Use the device's share sheet where there is one, and copy the link otherwise.
- The link leads to a page that names the runner, the level and the time, and starts the race with one press. This must work for somebody who has never played.
- The link has a title and a picture of its own in chat apps.
- Afterwards, the result says who won and by how much, and offers to share back.
- A shared run stays available when its runner improves or drops down the board. Today a run's ghost is only kept while it is a personal best in the top 50.
- Series runs can be shared too.
- Screens in the game have URLs, Back moves through them, and a reload returns to the same place.

**Done when:** a link pasted into a real chat app shows the right preview, and opens the right race on a desktop and a phone. Cover the cases of a changed level, a deleted run and a locked level.

### Phase 3: public pages

**State:** built on the branch `public-pages`, which comes after `race-links`. The checks cover the pages and count what reaches the database, with boards of 20,000 runners. On a preview deployment a new best, another name and FORGET ME were on every page at the next visit, within half a second. Still to do:

- Once published: that `tools/board` can tell the site, which Vercel's sign-in keeps it from on a preview, and that Neon falls asleep while the pages are visited.
- Once published: a link to a board and to a runner in real chat apps, and the sitemap in Google's Search Console, if the boards are to be found soon.
- By a person, on a real phone: how the pages read, and Back from one of them into the game.

The database: only a change or six days make the server ask again. 36 boards and the list of shared runs, each by itself, keep Neon awake for 16 hours a month of 400. Every ghost and shared run is asked for once as well, when somebody first wants to race it: at most 150 hours for all 1800 ghosts of full boards, once, if somebody goes through them one by one. Play comes on top, as before, and with it at most five minutes for each board that has changed when somebody looks at its page.

Different from what was planned, or worth knowing:

- All shared runs are kept as one list, and not one for each runner: see `docs/SPEEDRUN.md` for the hours.
- The game's own boards still come from `/api/board`, which asks the database after a quiet minute. They could be made from what is kept as well.
- The public pages load 138 KB of code although they need next to none. It is Next.js itself, which cannot be left out. Without scripts everything works but the word YOU.
- A page that only finds out on the way that it has nothing to show, for an unknown runner or a page after the last, is answered with 404 as well, but Next.js writes its words with a script. Unknown boards are caught before, and need none.
- The code of the game is counted by itself now: 535 KB, and its limit is still 545. The public pages have a limit of their own.
- Going back to a version from before the public pages needs `tools/board tell --prod` once the newer one is public again: the older one changes the boards and tells nobody.
- Addresses in capitals are turned away by a pattern with `(?-i:` in it, which Next.js takes here. Vercel matches such patterns by itself, and on a preview it does the same.
- RUN IT on the board of a level that is not open leads to the title, which says what opens it, as any address of such a level does. RACE works for everybody.

- A page for each board, showing all runners and not only the first 100, with search by name.
- A page for each runner, with their name, medals, best times, ranks and shared runs.
- From either one, a visitor can start a race against any run that has a ghost.
- Previews in chat apps for both.
- Search engines may list the boards. Keep profiles out of their results and out of any sitemap, and race links too, since those are also about one person.
- The pages look like the game: same type, colours and tone. They load without loading the game.

**Done when:** the pages work on a phone and without the game's code, a new best time appears on them within a few minutes, search engines are told not to list profiles, and repeated visits or crawlers do not keep the database awake.

### Phase 4: accounts

**State:** built on the branch `accounts`, which comes after `public-pages`: the server, the game's side and the privacy page. The checks try it in memory and on a Postgres, and in Chrome, with a pretend Google. Without the two settings in Vercel there are no accounts at all, and everything is as it was. On its preview, where nobody can sign in, a guest's run was sent, shared, renamed and forgotten, with the new tables at Neon. Not tried yet: the real Google, an account at Neon, and any real phone or gamepad.

What the owner has to do, in this order:

1. **Read the privacy page** and say whether it may be published. `tools/look` has all of it in `build/look/sign-in-9-all-of-it.jpg`. It names nobody to write to, as nobody has said what should stand there.
2. **At Google,** on https://console.cloud.google.com:
   1. Make a project, for example `redline`.
   2. Under Google Auth Platform (APIs & Services > OAuth consent screen), press Get started. The app is called REDLINE, the audience is External. It wants an email address for support, which people who sign in can see, and one for news from Google.
   3. Under Branding, the home page is `https://redline-parkour.vercel.app/` and the privacy policy is `https://redline-parkour.vercel.app/privacy`. Authorised domains are `redline-parkour.vercel.app` and `redline-parkour-git-preview-mitchsrobinsons-projects.vercel.app`, if Google has not put them there itself. Leave out the logo.
   4. Under Data access, the only scope needed is `openid`.
   5. Under Audience, press Publish app. While it is in testing only the people on its list can sign in.
   6. Under Clients, make one of the type Web application. It needs no JavaScript origins. Its authorised redirect addresses are these three, letter by letter:
      - `http://localhost:8060/api/google`
      - `https://redline-parkour.vercel.app/api/google`
      - `https://redline-parkour-git-preview-mitchsrobinsons-projects.vercel.app/api/google`
   7. Copy the client ID and the client secret. The secret may be shown only once.
3. **Try it at home:** put `GOOGLE_ID=...` and `GOOGLE_SECRET=...` into `.env.local`, which git ignores, run `tools/play` and open http://localhost:8060. It has to be this address, and not 127.0.0.1 or another port.
4. **At Vercel,** in the project under Settings > Environment Variables: add `GOOGLE_ID` and `GOOGLE_SECRET`, both for Production and for Preview, the secret as a sensitive one.
5. **Try it on the preview:** push what is on this branch to one that is called `preview`, and open https://redline-parkour-git-preview-mitchsrobinsons-projects.vercel.app. Previews of other branches have no sign-in, as Google does not know their addresses. If Vercel protects previews with its own login, that one comes first. Sign in with two browsers and a phone.
6. **Merge.** Settings only count for what is built after they were made, so if they come later, deploy again. To switch accounts off, remove the two settings and deploy again. Whoever is signed in keeps everything, as their browser's token still counts. Whoever has signed out reaches neither the times that were put aside there nor the account until there are accounts again. And the accounts stay in the database, while `/privacy` no longer speaks of them: so either it has to go on doing that, or they are deleted first, with `tools/board remove`.
7. Later, if the consent screen is to show the game's name and logo, ask for Google's brand verification. For that the owner shows in Google's Search Console that the address is theirs, and the home page has to link to the privacy page: now only the settings, the screen for the name and the public pages do.

If Google shows an error about the scope, see `openid` below.

Different from what was planned, or worth knowing:

- A small flow of our own on `oauth4webapi`, and not Better Auth. That wants an email address for everyone, and makes an account before there is a name.
- Google is asked for `openid` alone. Its pages only promise `openid email`: if it refuses, `SCOPE` in `server/google.ts` is all there is to change.
- Names that several guests have all stay until an account takes one. Then those guests are RUNNER and their code again.
- A guest who has become part of an account has no page of their own any more. Whoever signs up with a guest's runs keeps the page.
- The page says whether there are accounts, when it is built. So no guest has to ask, and the two settings need a new build.
- The game also sends its token along when it opens signed in, as `known`. That was added to the server for the game's side: otherwise it could not tell that the account was deleted elsewhere, or would have been counted as bringing a guest along each time.
- A run that is in progress is lost if somebody pauses it, opens the settings and signs in there. Finished ones are not.
- After an account has been deleted, the times that were run in a browser stay there. Those that came from other devices go, as they have no run with them and could not be sent again.
- The row in the settings only says SIGN IN WITH GOOGLE. Google has rules for how buttons with its name look. The owner has to decide whether that matters here.
- The preview people can sign in on is that of a branch called `preview`.
- If a server from before accounts comes back for a while, its FORGET ME leaves the account, without runs if it comes from the browser that the runner is from, and with all of them if not. `docs/SPEEDRUN.md` has the rest.

- Sign in with Google. The first time, the player chooses a unique username before the account is used anywhere. Never fill in or show their Google name, picture or email address.
- Signing in leaves the game for Google and comes back. The player returns to where they were, and a run that was just finished is not lost.
- Somebody who gives up halfway, at Google or at the username, is still a guest with everything they had.
- Signing in attaches the runs already made in this browser to the account.
- If an account and a browser each have a runner, they become one. The better time on each board wins.
- Times, unlocked levels and settings follow the player to other devices. Ghosts are not synced: they are kept for the top 50 and for shared runs, as storage is limited.
- The rules for names stay, including the reserved and refused ones. Decide with the owner what happens to names that are already used twice.
- An account can be deleted from within the game, which also removes its runs, shared links and profile.
- A privacy page says what is stored and why. Until now the game has stored no email addresses. Keep as little of what Google sends as possible, and never log it.
- Attempts to sign in and to choose a name are limited, so that names cannot be taken in bulk.

**Done when:** a guest with progress can sign up, sign in on a second device and find the same runner, times and unlocks there. Merging, deleting, giving up halfway, too many attempts and names already taken are covered by tests, which do not need the real Google.

### Any time: menu feel

**State:** built on the branch `menu-feel`, which comes after `nextjs`. Independent of the phases, and Next.js does not help with it.

Resting on another series or level in the menu froze the picture for 50 to 160 ms, mostly while the city of the previewed level was put together. A level is now built a few milliseconds at a time, in between pictures (`src/game/work.ts`), and the longest wait for a picture is about 20 ms. In return its film starts some 100 ms later than it did. `tools/check` goes through the menus and fails when a rest holds up the picture every time.

Still to do: the owner's word on how it feels, above all on a phone and on a fast screen.

## What the port showed

Phase 1 uses Next.js 16.5 with its default bundler, Turbopack.

- The simulation, the levels and the request handler needed no changes.
- three.js resolves to a single copy, the WebGPU build. `next.config.ts` arranges it, and `tools/deploy --build` checks it, and that the code stays below 545 KB.
- Files and API calls have absolute addresses now, so the game also loads from a nested URL such as a race link.
- The loading page is a component, `app/(game)/cover.tsx`, which a page renders. A race link can render one that says more. It is only there on the page that was opened first: going to another from inside the game brings no second one, and the canvas and the interface stay. Tried with a second page, `router.push` and Back.
- Everything else around the game is in the layout of `app/(game)/`. By the trial port, moving between pages that share it keeps the game running, and going to a page with another root layout is a full page load, which suits the public pages.
- A chunk that several pages could share is not free: three.js is trimmed less well when more than one `import()` leads to it. The game therefore comes as one.
- **Downloads have grown**, all of it JavaScript and the page itself. Gzipped, until the game is ready:

  | | Vite | Trial port | Now |
  |---|---|---|---|
  | JavaScript | 383 KB | 565 KB | 525 KB |
  | CSS | 8 KB | 8 KB | 8 KB |
  | The page | 5 KB | | 10 KB |

  About 136 KB is the framework, which cannot be trimmed. The game's own part is 6 KB more than it was. The page is larger because React sends its contents twice.
- **The game is ready a little later than before.** Side by side with the Vite version, from an empty cache, medians of 5 to 14 visits each on a busy machine:

  | | Vite | Now |
  |---|---|---|
  | 10 Mbit, 40 ms away | 1.5 to 1.7 s | 1.7 to 2.0 s |
  | 1.6 Mbit, 150 ms away | 6.9 to 7.0 s | 7.6 to 7.7 s |
  | The same, on a processor four times slower | 8.2 to 8.3 s | 9.2 to 9.9 s |

  The loading page appears as soon as before. What is added is the framework: more to download, and the game's first file waits for it, so the models are asked for later. Asking for them in the page did not clearly help. This is the one thing in phase 1 that a player could notice. The owner has accepted it.
- Next.js answers a few things by itself, before the game's server sees them: an unknown page got its plain 404 page until phase 3 brought one, a method HTTP does not know gets its error, without JSON, and so does an API address that cannot be decoded, such as `/api/%ff`: 500 instead of 404. Nothing in the game sends these.
- Next.js adds a `Vary` header of its own to what the API answers. Boards are still served from the edge cache all the same.
- From the trial port: Next.js can make the preview pictures, but it does not read the font format in the repo (WOFF2), and limits the size of what goes into a picture.

## Risks

- **Database hours.** The free Neon plan covers about 400 hours awake a month, and any uncached request keeps it awake for five minutes. Public pages attract crawlers, and from phase 4 running out would also stop sign-in. Cache pages until their contents change, and tell the owner if a paid plan looks necessary.
- **Storage.** The free plan has 1 GB. Keeping the ghost of every best run would take about 670 KB for each player who finishes everything. Keep an eye on what shared runs add, and limit how many can be made.
- **Changes to a live database.** Settled: steps with names that only add, taken under a lock by whoever finds something missing (`steps()` in `server/store.ts`). Older servers go on using the same tables, so nothing may be renamed or removed.
- **Merging runners** is the easiest place to lose somebody's times. Test it more than anything else in phase 4.
- **Abuse.** Shared links and usernames are text from strangers on public pages. Keep the name rules, rate limits and the owner's ability to remove a runner, and extend them to shared runs.

## Needed from the owner

- **For phase 4:** a Google Cloud project with a consent screen and a web client, and its ID and secret as settings in Vercel: the steps are under phase 4. Never put the secret in the repo. Review by Google is not needed, but until its lighter brand verification is done, the consent screen does not show the game's name and logo.
- **For phase 4:** approval of the privacy page. Nobody has given it yet.
- **In every phase:** a play test. Mouse look, sound and feel cannot be checked by a tool.

## Working agreement

- Use a branch for each phase, and do not push to `main`: whatever lands there goes live.
- Run `tools/check` before every hand-over, and look at anything visible with `tools/look`.
- Test on a preview deployment before asking for a merge. Previews have boards of their own.
- Google only returns players to addresses registered beforehand, without wildcards. Register local development, the public game and one fixed preview address, and test sign-in there: it will not work on the address each branch gets.
- Google has to know these addresses, each with `/api/google` behind it: `http://localhost:8060`, the public game, and that of the branch `preview`. They are in `server/google.ts`. The settings are `GOOGLE_ID` and `GOOGLE_SECRET`.
- If something here turns out to be wrong, update this file in the same pull request.
