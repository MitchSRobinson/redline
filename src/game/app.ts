import { Group, type Texture, Vector3 } from 'three/webgpu';
import { Audio } from '../audio/audio.ts';
import { LEVELS, SERIES, firstOf, placeOf } from '../levels/index.ts';
import { goalsOf, goalsOfSeries, medalFor } from '../levels/medals.ts';
import { Bot } from '../sim/bot.ts';
import type { Host } from '../sim/host.ts';
import type { Death } from '../sim/level.ts';
import { UP, along, clamp, ease, lerp, smoothstep, v3 } from '../sim/math.ts';
import { State, TICK } from '../sim/player.ts';
import { Run } from '../sim/run.ts';
import { Session } from '../sim/session.ts';
import type { Check } from '../sim/things.ts';
import { playSeries } from '../sim/verify.ts';
import { Hud } from '../ui/hud.ts';
import { Menu } from '../ui/menu.ts';
import { SIGN_IN } from '../ui/settings_page.ts';
import { Figure } from '../view/figure.ts';
import type { Frame } from '../view/frame.ts';
import { GuideLine } from '../view/guide_line.ts';
import type { Kit } from '../view/kit.ts';
import { lens } from '../view/post.ts';
import { ReplayDirector } from '../view/replay.ts';
import { RunnerView } from '../view/runner_view.ts';
import { Scenery } from '../view/scenery.ts';
import { Shards, dust } from '../view/shards.ts';
import type { Stage } from '../view/stage.ts';
import { Streaks } from '../view/streaks.ts';
import { applyMood, weatherOf, world } from '../view/world.ts';
import {
	type Trip,
	askFirst,
	backFrom,
	changed,
	hasRoom,
	keepTrip,
	news,
	open as openAccount,
	signOut,
	takeTrip,
} from './account.ts';
import type { Actions, Mode, Result } from './actions.ts';
import type { Row } from './api.ts';
import { Film } from './film.ts';
import { Input } from './input.ts';
import { type Place, pathOf, runOf } from './places.ts';
import { accounts, send, sendAll, settled } from './online.ts';
import { Quality } from './quality.ts';
import { rumble } from './rumble.ts';
import { isOpen, keep, loadRecords, record, revOfBoard, seriesBoard } from './records.ts';
import {
	type Challenge,
	type Rival,
	behind,
	bestOfSeries,
	challenge,
	echoOf,
	ghost,
	invite,
	rivalOn,
	seriesRivals,
} from './runs.ts';
import { save, settings, storeSettings, unite } from './settings.ts';
import { type Leg, Tour } from './tour.ts';
import { Trail } from './trail.ts';
import { type Work, breather, isWorking, rush, setPlaying, work } from './work.ts';

/** Moves that get their name shown above the flow line. */
const TRICKS: Partial<Record<string, string>> = {
	wallrun: 'WALL RUN',
	walljump: 'WALL KICK',
	vault: 'VAULT',
	slide: 'SLIDE',
	slidejump: 'SLIDE JUMP',
	roll: 'ROLL',
	mantle: 'CLIMB',
	zip: 'WIRE',
	swing: 'SWING',
	spring: 'LAUNCH',
	glass: 'SHATTER',
};
/** Seconds of slow motion through the exit. */
const WIN_TIME = 1.05;
/** The same between two levels of a series: only as long as it takes to see the time. */
const HOP_TIME = 0.5;
/** A series run asks before it starts over, unless its first level has only just begun: seconds. */
const SURE_TIME = 1.5;
const BARELY = 3;
/** Falls since the last checkpoint before it says how to see the way, and before it shows it unasked. */
const FALLS_TO_HINT = 2;
const FALLS_TO_SHOW = 4;
/** Seconds of running for which that stays readable, whatever sign you pass. */
const OFFER_TIME = 2.5;
/** Seconds after which nothing in the picture of a paused game changes any more. */
const SETTLED = 0.3;

/** Do something when there is time for it, within a second or two. Not every browser knows when that is. */
const whenIdle = (act: () => void) => {
	if ('requestIdleCallback' in window) requestIdleCallback(act, { timeout: 1500 });
	else setTimeout(act, 300);
};

/** A level with everything seen of it, ready to be shown. */
interface Built {
	index: number;
	session: Session;
	scenery: Scenery;
	view: RunnerView;
	/** Its clean run. */
	echo: Run;
}

/** A level that is being built while another is run. */
interface Ahead {
	index: number;
	built: Built | null;
	/** When it is built, or has failed, or nobody wants it any more: what it was fetching may still be on its way then. */
	ready: Promise<void>;
	settle: () => void;
	/** The runner is through the exit, and there is nowhere to go yet. */
	awaited: boolean;
}

/** Who runs instead of the player: the autopilot, or in the checks a tape. */
export interface Pilot {
	/** Call before each step of the session. */
	tick(dt: number): void;
	died?(why: Death): void;
	restart?(node: number): void;
}

/**
 * The game: its modes and the life of a level. The simulation steps in fixed ticks inside a Session; everything seen and
 * heard reacts to it, through Host, Player.did, and one Frame a frame.
 */
export class App implements Actions, Host {
	mode: Mode = 'loading';
	levelIndex = 0;
	session!: Session;
	/** The autopilot runs instead of the player, for pictures and checks. What it does is not kept. */
	autopilot = false;
	/** For the checks: gets someone else to run each level, whose times do count. */
	hire: ((session: Session) => Pilot) | null = null;
	private bot: Pilot | null = null;
	readonly input: Input;
	readonly audio: Audio;
	readonly hud: Hud;
	readonly menu: Menu;
	readonly quality: Quality;
	private readonly trail: Trail;
	readonly stage: Stage;
	private readonly kit: Kit;
	private readonly shards: Shards;
	private readonly streaks = new Streaks();
	private readonly echo: Figure;
	private readonly hunter: Figure;
	private readonly director: ReplayDirector;
	private readonly line = new GuideLine();
	/** Everything that belongs to the level being shown. */
	private readonly place = new Group();
	private now!: Built;
	/** The next level of a series run, being built while this one is run. */
	private ahead: Ahead | null = null;
	/** Whom to race when a series run is started over, if that has changed since it began. */
	private next: { series: number; rivals: Rival[] | null } | null = null;
	/** How often that has been looked for. */
	private asked = 0;
	/** The first level of a series run, kept for starting over. */
	private home: Built | null = null;
	/** What every level shares is compiled. */
	private shared!: Promise<unknown>;

	/** The clean run of this level: the line on Q, and the order of the cores. */
	private echoRun = new Run();
	/** Whom the runner is racing, and what they are up against if they chose someone on a board. */
	private rival: Rival = echoOf(0, this.echoRun);
	private guest: readonly Rival[] | null = null;
	/** The run that the page was opened for, if it was, or that was chosen on a board since. And whether it is raced now. */
	private challenge: Challenge | null | undefined;
	private racing = false;
	/** Another page is about to be loaded: see leave(). */
	private leaving = false;
	/** How it went at Google, for somebody who is just back, and what they had left. */
	private readonly returnedFrom = backFrom();
	private trip: Trip | null = null;
	/** The series run, while there is one. */
	tour: Tour | null = null;
	/** Until when R starts a series run over, real seconds. */
	private sureUntil = -1;
	/** Pause as soon as the next level of the series is there. */
	private pauseNext = false;

	private film: Film | null = null;
	/** The film is playing the level: what it breaks makes no sound. */
	private hushed = false;
	/** The loading page is gone. */
	private started = false;
	/** Seconds since dying, or -1. */
	private dead = -1;
	/** Since the last checkpoint, and the level's time at the last of them. */
	private falls = 0;
	private fellAt = 0;
	/** The runner in the film is down. */
	private filmedDown = false;
	/** 1 is normal; less in a hit-stop and in the slow motion of a win. */
	private slow = 1;
	/** Real seconds of hit-stop left. */
	private stopLeft = 0;
	private modeTime = 0;
	private settingsFrom: Mode = 'menu';
	private result: Result | undefined;
	/** Real time not yet simulated. */
	private owed = 0;
	private last = 0;
	private loads = 0;
	/** Goes up with each run that is chosen, and when none is wanted any more: then those before it do not begin. */
	private choice = 0;
	/** The level being built. */
	private coming: { index: number; ready: Promise<boolean> } | null = null;
	readonly frame: Frame;

	constructor(stage: Stage, kit: Kit, audio: Audio, ui: HTMLElement) {
		this.stage = stage;
		this.kit = kit;
		this.audio = audio;
		this.quality = new Quality(stage);
		this.hud = new Hud(ui);
		this.menu = new Menu(ui, this);
		this.trail = new Trail(this);
		this.input = new Input(stage.renderer.domElement as HTMLCanvasElement, this);
		this.input.onMenu = what => this.menu.key(what);
		this.input.onLost = () => this.pause();
		this.input.onHint = text => this.hud.hint(text);
		this.shards = new Shards(kit);
		this.echo = new Figure(kit, 'echo');
		this.hunter = new Figure(kit, 'hunter');
		this.director = new ReplayDirector(kit, stage.camera);
		stage.scene.add(
			this.place,
			this.shards.object,
			this.streaks.object,
			this.echo.object,
			this.hunter.object,
			this.director.object,
			this.line.object,
		);
		this.hud.onBeat = last => {
			this.audio.play('hit', last ? -6 : -9, last ? 0.86 : 1, 0);
			this.shake(last ? 0.5 : 0.3);
		};
		document.addEventListener('visibilitychange', () => {
			if (document.hidden) {
				this.pause();
				this.audio.suspend();
			} else {
				this.audio.resume();
				// the browser may have dropped the picture
				this.stage.stale = true;
			}
		});
		this.frame = {
			dt: 0,
			time: 0,
			wtime: 0,
			wdt: 0,
			alpha: 1,
			runner: new Vector3(),
			session: this.session,
			camera: stage.camera,
		};
	}

	// --- levels --------------------------------------------------------------------

	/** Go to a level, unless it is the one shown. False if another was asked for meanwhile. */
	private load(index: number): Promise<boolean> {
		if (this.coming?.index === index) return this.coming.ready;
		const turn = ++this.loads;
		this.coming = null;
		if (this.now?.index === index) return Promise.resolve(true);
		if (this.home?.index === index) {
			this.show(this.home);
			return Promise.resolve(true);
		}
		const ready = this.build(index, () => turn === this.loads)
			.then(built => {
				if (built) this.show(built);
				return built !== null;
			})
			.finally(() => {
				if (turn === this.loads) this.coming = null;
			});
		this.coming = { index, ready };
		return ready;
	}

	/** Build a level and everything seen of it, out of sight. Null if it is not wanted any more. */
	private async build(index: number, wanted: () => boolean): Promise<Built | null> {
		const [light, echo] = await Promise.all([Scenery.light(index), ghost(index)]);
		if (!wanted()) return null;
		const built = await work(this.assemble(index, light, echo), wanted);
		if (!built) return null;
		await Promise.all([this.stage.warm([built.scenery, built.view.object], wanted), this.shared]);
		// to show it takes a few milliseconds more
		await breather();
		if (wanted()) return built;
		built.scenery.dispose();
		return null;
	}

	private *assemble(index: number, light: Texture, echo: Run): Work<Built> {
		const { mood } = LEVELS[index];
		const session = new Session(LEVELS[index], this);
		const { level } = session;
		yield;
		const scenery = yield* Scenery.build(index, level, weatherOf(mood, level.minY), this.kit, light);
		yield;
		const view = new RunnerView(level.player, this.kit, this.stage.camera);
		level.onDied = why => this.died(why);
		level.onBack = () => this.back();
		level.onCheckpoint = c => this.reached(c);
		level.player.did.push((what, amount) => this.did(what, amount));
		yield 2;
		this.stage.upload(light);
		return { index, session, scenery, view, echo };
	}

	/** Put a level in place of the last one. */
	private show(built: Built) {
		const old = this.now as Built | undefined;
		const { index, session, scenery, view } = built;
		const { level } = session;
		this.stopFilm();
		this.now = built;
		this.place.clear();
		this.place.add(scenery, view.object);
		this.session = this.frame.session = session;
		this.levelIndex = index;
		this.echoRun = built.echo;
		applyMood(LEVELS[index].mood, level.minY);
		lens.exposure.value = LEVELS[index].mood.exposure;
		this.input.attach(level.player);
		this.clearAir();
		this.stage.rehearse(level.player.pos);
		// not before: shaders that only the last level used would be thrown away, and then made once more for this one. The
		// body seen in its view stays, as every level uses the same.
		if (old && old !== this.home) void breather().then(() => old.scenery.dispose());
	}

	/** What the runner sees of themselves. */
	get view(): RunnerView {
		return this.now.view;
	}

	private clearAir() {
		this.shards.clear();
		this.line.clear();
		// what the last exit of a series run said is still worth reading
		this.hud.clear(!this.tour?.at);
		this.dead = -1;
		this.stopLeft = 0;
		this.slow = 1;
		this.owed = 0;
		for (const u of [lens.rush, lens.still, lens.dead, lens.punch, lens.dread]) u.value = 0;
	}

	// --- modes -----------------------------------------------------------------------

	private enter(mode: Mode, again?: Place) {
		this.mode = mode;
		setPlaying(mode === 'play' || mode === 'win');
		this.modeTime = 0;
		this.menu.busy = false;
		// a pad's buttons may not count as leave to make a sound: ask again now and then
		this.audio.resume();
		this.audio.menu = mode === 'menu' || mode === 'result' || (mode === 'settings' && this.settingsFrom !== 'pause');
		this.audio.paused = mode === 'pause' || (mode === 'settings' && this.settingsFrom === 'pause');
		const { levelIndex: level, result, tour } = this;
		const race = this.racing ? this.challenge!.place : undefined;
		this.menu.show(mode, { level, result, leg: tour ? tour.at + 1 : 0, race, again });
		// you can look around until the slow motion ends
		if (mode !== 'play' && mode !== 'win') this.input.release();
		this.quality.calm();
	}

	/** Get a level ready, behind the loading page. */
	open(progress: (k: number) => void): Promise<void> {
		return rush(this.prepare(progress));
	}

	private async prepare(progress: (k: number) => void) {
		loadRecords();
		const { returnedFrom: back } = this;
		this.trip = takeTrip(back) ?? (back ? { way: [{ at: 'title' }] } : null);
		changed.push(() => this.renewed());
		// whoever has signed in hears soon what they have
		if (back) void openAccount(back);
		this.challenge = challenge();
		// the one that the address is about, or the first not finished yet
		const { series, level, row = 0 } = this.challenge?.place ?? this.trail.place;
		const { result } = this.trip ?? {};
		const index = result
			? result.level
			: series !== undefined && (this.challenge || isOpen(series))
				? (level ?? firstOf(series) + clamp(row, 0, SERIES[series].levels.length - 1))
				: Math.max(
						0,
						LEVELS.findIndex(l => !settings.finished.includes(l.id)),
					);
		const { stage } = this;
		this.shared = Promise.all([stage.warm([stage.scene]), stage.post.warmPasses()]).then(() => progress(0.4));
		await this.load(index);
		progress(0.8);
		this.startFilm(await ghost(index));
		this.advance(0);
		this.stage.render(this.frame.runner);
		this.enter('menu');
		progress(1);
		// what could not be sent last time
		if (!back) whenIdle(() => void openAccount(''));
	}

	/** Back from Google, or by Back from the way there. */
	get returned(): boolean {
		return this.trip !== null;
	}

	/** The loading page is gone: go where the address says. Whoever has never played starts running at once. */
	arrive() {
		if (this.trip) {
			this.comeBack(this.trip);
			if (this.returnedFrom === '#signin=new') this.menu.askName();
			return this.trail.start();
		}
		// on the page of a race the button says what it starts, also if Back has changed the address since
		let place = this.challenge?.place ?? this.trail.place;
		if (place.at === 'race') {
			// a link to nothing leads to the game
			if (this.challenge === null) place = { at: 'title' };
			else if (!this.canRace(place)) return;
		}
		if (place.at === 'race') void this.answer();
		else if (place.at === 'name') {
			this.toMenu();
			void this.askName();
		} else if (place.at === 'title' && !settings.finished.length && !settings.allOpen) void this.play(0);
		else {
			this.toMenu();
			this.menu.goTo(place);
		}
		this.trail.start();
	}

	/** Everything is as it was before the game was left for a moment. What was being run is not. */
	private comeBack({ way, result }: Trip) {
		if (result) this.showAgain(result, way);
		else {
			this.toMenu();
			this.menu.goTo(way.findLast(p => p.at === 'series' || p.at === 'title')!);
		}
		if (way.some(p => p.at === 'settings')) this.openSettings(accounts ? [SIGN_IN, 'NAME'] : []);
	}

	private showAgain(result: Result, way: readonly Place[]) {
		const { level, series, tapes } = result;
		let again = way.findLast(p => p.at === 'play' || p.at === 'race')!;
		const { challenge } = this;
		if (challenge && pathOf(challenge.place) === pathOf(again)) {
			this.racing = true;
			this.guest = challenge.rivals;
		} else again = { at: 'play', series: placeOf(level).series, ...(!series && { level }) };
		this.started = true;
		this.tour = series && new Tour(series.index, null);
		this.result = result;
		const run = playSeries(series ? SERIES[series.index].levels : [LEVELS[level]], tapes)?.runs.at(-1);
		if (run) this.startFilm(new Run(run.recording));
		this.enter('result', again);
		const { state } = result.standing;
		if (state === 'sending' || state === 'waiting') void this.submit(result);
	}

	/** The screen for a name has an address, but it only makes sense between Google and the name. */
	private async askName() {
		if (accounts && settings.online && (await askFirst()) === 'name' && this.mode === 'menu') this.menu.askName();
	}

	/** Something has come from another browser, or somebody else plays here now. */
	private renewed() {
		this.audio.setVolumes(settings.music, settings.sound);
		this.stage.stale = true;
		this.menu.renewed();
	}

	/** Only the page of a race knows what is in it. At the address of another one, that page is opened first. */
	private canRace(place: Place): boolean {
		if (this.challenge && pathOf(this.challenge.place) === pathOf(place)) return true;
		location.reload();
		// until then nothing may be chosen, and the history has to stay where it is: another step would end the loading
		this.menu.busy = true;
		return false;
	}

	/** Race this run, or else run what it was run on. That need not be open. */
	private answer(): Promise<void> {
		const { place, rivals } = this.challenge!;
		const { series, level } = place;
		const run = rivals
			? this.against(place, rivals)
			: level === undefined
				? this.playSeries(series!)
				: this.play(level);
		// not before: to each of these it is a run like any other
		this.racing = true;
		return run;
	}

	play(index: number): Promise<void> {
		this.guest = null;
		this.racing = false;
		return this.go(index, null, this.autopilot ? null : invite(index));
	}

	async playSeries(series: number): Promise<void> {
		this.guest = null;
		this.racing = false;
		if (this.autopilot) return this.go(firstOf(series), new Tour(series, null));
		this.next = null;
		// the browser hands over the mouse only right after a click
		this.menu.busy = true;
		this.input.grab();
		const choice = ++this.choice;
		const rivals = await seriesRivals(series);
		if (choice === this.choice) return this.go(firstOf(series), new Tour(series, rivals));
	}

	async race(board: string, row: Row) {
		// the browser hands over the mouse only right after a click
		this.menu.busy = true;
		this.input.grab();
		const choice = ++this.choice;
		const rivals = await behind(board, row);
		if (choice !== this.choice) return;
		const on = runOf(board)!;
		if (rivals) {
			// with an address of its own, a reload and Back lead to the same race
			this.challenge = { place: { ...on, at: 'race', runner: row.id, name: row.name }, rivals };
			return this.answer();
		}
		await this.against(on, null);
		if (this.mode === 'play') this.hud.hint('THIS RUN CANNOT BE HAD RIGHT NOW');
	}

	/** Run a level or a series against somebody, whatever the settings say, until something else is chosen. */
	private against({ series, level }: Place, rivals: Rival[] | null): Promise<void> {
		this.guest = rivals;
		this.racing = false;
		if (level !== undefined) return this.go(level, null);
		return this.go(firstOf(series!), new Tour(series!, rivals ?? bestOfSeries(series!)));
	}

	/** Whom to race when this series run is started over. */
	private async findNext(series: number) {
		const asked = ++this.asked;
		const rivals = await seriesRivals(series);
		// until then it is whoever it was. And unless this has been asked again meanwhile
		if (asked === this.asked) this.next = { series, rivals };
	}

	/** Go to a level and run it: by itself, or as the first of a series run. `rival` is still on the way. */
	private async go(index: number, tour: Tour | null, rival: Promise<void> | null = null) {
		this.started = true;
		if (tour?.series !== this.tour?.series) this.leaveTour();
		this.tour = tour;
		this.pauseNext = false;
		this.menu.busy = true;
		if (!this.autopilot) this.input.grab();
		const choice = ++this.choice;
		try {
			// false if another level was chosen meanwhile
			if (!(await rush(Promise.all([this.load(index), rival])))[0] || choice !== this.choice) return;
		} catch (error) {
			// stay where we are, unless another choice is on its way
			if (!this.coming && choice === this.choice) {
				this.menu.busy = false;
				this.input.release();
				this.leaveTour();
				this.moved();
			}
			throw error;
		}
		if (tour) this.home = this.now;
		this.begin();
		if (tour) this.lookAhead();
	}

	/** Stand at the start of the level that is shown, ready to run. */
	private begin() {
		const { session, tour, levelIndex, echoRun } = this;
		this.stopFilm();
		this.falls = 0;
		news.of = '';
		session.flow = tour?.flow ?? 0;
		session.restart();
		this.clearAir();
		this.bot = this.autopilot ? new Bot(session) : (this.hire?.(session) ?? null);
		if (this.autopilot) this.rival = echoOf(levelIndex, echoRun);
		else if (tour) this.rival = tour.rivals?.[tour.at] ?? echoOf(levelIndex, echoRun);
		else this.rival = this.guest?.[0] ?? rivalOn(levelIndex, echoRun);
		this.standAt();
		this.view.setVisible(true);
		this.hud.fade(1);
		this.enter('play');
	}

	// --- a series run ----------------------------------------------------------------

	/**
	 * Build the next level of a series while this one is run, so that nobody waits for it. A little is done after each
	 * picture, starting with the white and the moment before the first step if everything it needs has been fetched by then:
	 * see packFor().
	 */
	private lookAhead() {
		this.forgetAhead();
		const { tour } = this;
		if (!tour || tour.last) return;
		let settle = () => {};
		const ready = new Promise<void>(done => (settle = done));
		const ahead: Ahead = { index: tour.index + 1, built: null, ready, settle, awaited: false };
		this.ahead = ahead;
		const wanted = () => this.ahead === ahead;
		this.build(ahead.index, wanted)
			.then(
				built => void (ahead.built = built),
				error => {
					console.error(error);
					if (wanted()) this.ahead = null;
				},
			)
			.finally(settle);
	}

	/** In the slow motion behind an exit: fetch what the level after the next one is made of. */
	private packFor(index: number) {
		// used just now, the light of the first level is not the one that makes room
		void Scenery.light(firstOf(this.tour!.series));
		void Scenery.light(index);
		void ghost(index);
	}

	private forgetAhead() {
		this.ahead?.built?.scenery.dispose();
		this.ahead?.settle();
		this.ahead = null;
	}

	/** Straight on into the next level of the series, as soon as it is ready. */
	private hop(tour: Tour) {
		// it could not be built, and there is nothing to go on to
		if (!this.ahead) return this.toMenu();
		const { built, ready, awaited } = this.ahead;
		if (!built) {
			this.ahead.awaited = true;
			if (!awaited) void rush(ready);
			return;
		}
		this.ahead = null;
		tour.at++;
		this.show(built);
		this.begin();
		this.lookAhead();
		if (this.pauseNext || document.hidden) this.pause();
		this.pauseNext = false;
		if (this.sureUntil > 0) this.askAgain();
	}

	private leaveTour() {
		this.forgetAhead();
		if (this.home && this.home !== this.now) this.home.scenery.dispose();
		this.home = this.tour = null;
		this.pauseNext = false;
	}

	/** Starting a series run over takes back a minute or two, so it is asked twice. */
	private sure(tour: Tour): boolean {
		if (this.mode !== 'play' && (this.mode !== 'win' || tour.done)) return true;
		if (tour.at === 0 && this.mode === 'play' && this.session.level.time < BARELY) return true;
		const { time } = this.frame;
		if (time < this.sureUntil) return true;
		this.sureUntil = time + SURE_TIME;
		this.askAgain();
		return false;
	}

	private askAgain() {
		this.hud.hint(this.input.label('{restart}  AGAIN TO START THE SERIES OVER'));
	}

	restart() {
		const { tour } = this;
		if (!tour) return void this.go(this.levelIndex, null);
		if (!this.sure(tour)) return;
		this.sureUntil = -1;
		const { next } = this;
		const { ghost } = settings;
		// there is no waiting here: whoever has to be fetched is the one from before, until the next one has come
		const fetched = next?.series === tour.series ? next.rivals : tour.rivals;
		const rivals = ghost === 'echo' ? null : ghost === 'best' ? bestOfSeries(tour.series) : fetched;
		void this.go(firstOf(tour.series), new Tour(tour.series, this.guest ?? rivals));
	}

	pause() {
		// between two levels of a series: when the next one is there
		if (this.mode === 'win' && this.tour && !this.tour.done) this.pauseNext = true;
		if (this.mode !== 'play' || this.autopilot) return;
		this.slow = 1;
		this.stopLeft = 0;
		this.enter('pause');
	}

	resume() {
		if (this.mode !== 'pause') return;
		this.enter('play');
		this.input.grab();
	}

	respawn() {
		if (this.mode === 'pause') {
			this.resume();
			this.session.giveUp();
		} else if (this.mode === 'play') this.session.giveUp();
	}

	showLine() {
		if (this.mode !== 'play') return;
		const { level } = this.session;
		// the run may pass here again after its last core, on the way out
		const cores = level.cores.filter(c => !c.taken).map(c => this.echoRun.timeNearest(c.pos));
		if (this.line.lay(this.echoRun, level.player.pos, Math.min(...cores))) this.audio.play('checkpoint', -12, 1.3);
	}

	toMenu() {
		this.started = true;
		this.choice++;
		this.menu.busy = false;
		this.leaveTour();
		this.guest = null;
		this.racing = false;
		this.preview(this.levelIndex);
		this.enter('menu');
	}

	// --- where the player is ---------------------------------------------------------

	get way(): Place[] {
		return this.menu.way;
	}

	get busy(): boolean {
		return this.menu.busy;
	}

	moved() {
		this.trail.follow();
	}

	/** Back, in the browser. It leaves a run as MENU does, but whoever is just through the exit gets to see the result. */
	up() {
		const { mode, tour } = this;
		if (mode === 'win' && (!tour || tour.done)) this.showResult();
		else if (mode === 'play' || mode === 'win' || mode === 'pause') this.toMenu();
		else this.menu.up();
	}

	goTo(place: Place) {
		const { mode } = this;
		if (place.at === 'name') return void this.askName();
		const settings = place.at === 'settings';
		// these are opened over what is there
		const over = settings ? mode === 'pause' || mode === 'result' : place.at === 'board' && mode === 'result';
		if (settings && mode === 'play') this.pause();
		else if (mode !== 'menu' && !over) this.toMenu();
		if (place.at !== 'race') this.menu.goTo(place);
		else if (this.canRace(place)) void this.answer();
	}

	/** Film the recorded run of a level behind the title. */
	preview(index: number) {
		if (this.menu.busy) return;
		void Promise.all([this.load(index), ghost(index)]).then(([mine, run]) => {
			// a level may have been chosen meanwhile
			if (!mine || this.menu.busy || this.mode === 'play') return;
			this.startFilm(run);
			this.hud.fade(0.7);
		});
	}

	/** Another page is loaded, so nothing may be on its way from this one: a run that has just been finished, or a name. */
	async leave(page: string) {
		this.menu.busy = this.leaving = true;
		const choice = ++this.choice;
		await settled();
		if (choice === this.choice) location.assign(page);
	}

	/** Nothing that was chosen comes any more. Whoever was only about to leave is still where they were. */
	drop() {
		if (!this.leaving) return this.toMenu();
		this.leaving = this.menu.busy = false;
		this.choice++;
	}

	/** From here to Google: by another page, so what there is of this one is kept for when they are back. */
	async signIn(): Promise<string> {
		if (!settings.online) return 'Turn ONLINE on first.';
		if (!hasRoom()) return 'This browser has no room left to remember you.';
		this.menu.busy = this.leaving = true;
		const choice = ++this.choice;
		const how = await askFirst();
		if (choice !== this.choice) return '';
		if (how === 'go') {
			await settled();
			if (choice !== this.choice) return '';
			const { way, mode } = this;
			const over = mode === 'settings' ? this.settingsFrom : mode;
			keepTrip({ way, ...(over === 'result' && { result: this.result }) });
			const at = way.find(p => p.at === 'race') ?? way.findLast(p => p.at !== 'name')!;
			location.assign(`/api/signin?back=${encodeURIComponent(pathOf(at) + location.search)}`);
			return '';
		}
		this.leaving = this.menu.busy = false;
		if (how === 'name') this.menu.askName();
		// it heard of that while it was busy
		if (how === 'in') this.menu.renewed();
		return how === 'away' ? 'No connection. Try again.' : how === 'busy' ? 'Too many tries. Try again later.' : '';
	}

	async signOut(): Promise<string> {
		this.menu.busy = true;
		const how = await signOut();
		this.menu.busy = false;
		if (how === 'away') return 'No connection. You are still signed in.';
		// what was run here is not theirs who play next
		this.result = undefined;
		this.toMenu();
		this.menu.goTo({ at: 'title' });
		this.openSettings([SIGN_IN]);
		if (how === 'deleted') return 'Your account has been deleted, and ONLINE is off.';
		if (how === 'full') return 'You are signed out, but your times are still here: there is no room to put them away.';
		if (how === 'guest') return 'You are signed out. Your times never got to the account, so they stay here.';
		return 'You are signed out. Your times wait here until you are back.';
	}

	/** With the first row selected that has one of these names. */
	openSettings(row: string | readonly string[] = []) {
		this.settingsFrom = this.mode;
		this.enter('settings');
		for (const name of [row].flat()) this.menu.pick(name);
	}

	closeSettings() {
		storeSettings();
		// the board has refused the name that went with this run, and it may be another one now
		const { standing } = this.result ?? {};
		const refused = this.settingsFrom === 'result' && standing?.state === 'refused' && standing.error === 'name';
		const again = refused ? this.submit(this.result!) : Promise.resolve();
		this.enter(this.settingsFrom);
		// another ghost may have been chosen, and the boards turned on
		const { levelIndex, settingsFrom } = this;
		const choose = () => {
			if (settingsFrom !== 'pause' || this.levelIndex !== levelIndex || this.tour || this.guest || this.autopilot)
				return;
			this.rival = rivalOn(levelIndex, this.echoRun);
		};
		choose();
		void invite(levelIndex).then(choose);
		if (this.tour) void this.findNext(this.tour.series);
		void again.then(sendAll);
	}

	settingsChanged() {
		storeSettings();
		this.audio.setVolumes(settings.music, settings.sound);
		this.quality.fit();
	}

	toggleFullscreen() {
		if (this.isFullscreen()) void document.exitFullscreen();
		else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
	}

	isFullscreen(): boolean {
		return document.fullscreenElement !== null;
	}

	private startFilm(run: Run) {
		this.clearAir();
		this.view.setVisible(false);
		this.echo.visible = this.hunter.visible = false;
		this.film = new Film(this.session, run);
		this.filmedDown = false;
		this.director.start(run, this.session.level);
	}

	private stopFilm() {
		this.film = null;
		this.director.stop();
	}

	// --- what the simulation reports ----------------------------------------------------

	sound(name: string, db = 0, rate = 1, jitter = 0.05, at?: Vector3) {
		if (this.hushed) return;
		this.audio.play(name, db, rate, jitter, at);
	}

	burst(b: Parameters<Host['burst']>[0]) {
		this.shards.burst(b);
	}

	flash(words: readonly string[]) {
		if (!this.film) this.hud.flash(words);
	}

	hint(text: string) {
		// not over the offer of help after a fall
		const offered = this.falls === FALLS_TO_HINT && this.session.level.time - this.fellAt < OFFER_TIME;
		if (!this.film && !offered) this.hud.hint(this.input.label(text));
	}

	trick(text: string) {
		if (!this.film) this.hud.trick(text);
	}

	corePop() {
		if (this.film) return;
		this.hud.corePop();
		rumble('core', 1);
	}

	hitstop(scale: number, seconds: number) {
		if (this.mode !== 'play' || this.autopilot) return;
		this.slow = scale;
		this.stopLeft = seconds;
	}

	shake(amount: number) {
		if (this.mode === 'play') this.view.shake(amount);
	}

	private did(what: string, amount: number) {
		if (this.film) return;
		this.audio.onPlayer(what, amount);
		rumble(what, amount);
		dust(this.shards, this.session.level.player, what, amount);
		const name = TRICKS[what];
		if (name) this.hud.trick(what === 'vault' && amount > 0.5 ? 'PERFECT VAULT' : name);
	}

	private died(why: Death) {
		this.bot?.died?.(why);
		if (this.dead >= 0) return;
		this.dead = 0;
		const { player } = this.session.level;
		this.audio.play('death', -3);
		rumble('death', 1);
		this.shatter(player.pos, player.velocity);
	}

	/** What is left of a runner who has fallen. */
	private shatter(feet: Vector3, velocity: Vector3) {
		const chest = along(feet, UP, 1);
		this.shards.burst({
			at: chest,
			extent: v3(0.3, 0.8, 0.3),
			count: 40,
			from: chest,
			push: velocity.clone().multiplyScalar(0.3),
			power: 5,
			size: 0.14,
			life: 2,
			look: 'black',
		});
	}

	/** The runner stands at the last checkpoint again. */
	private back() {
		this.standAt();
		this.hud.fade(0.75);
		this.bot?.restart?.(this.session.level.spawnNode);
		this.falls++;
		if (this.falls === FALLS_TO_HINT || this.falls === FALLS_TO_SHOW)
			this.hud.hint(this.input.label('{line}  SHOWS THE WAY'));
		if (this.falls >= FALLS_TO_SHOW) this.showLine();
	}

	/** At a checkpoint: how far ahead are you? */
	private reached(c: Check) {
		this.falls = 0;
		const { level } = this.session;
		const i = level.things.filter(t => t.kind === 'check').indexOf(c);
		// they may have found a way around it
		const theirs = this.rival.checks[i] ?? -1;
		if (theirs >= 0) this.compare(level.reachedAt[i], theirs);
	}

	/** Say how far ahead of the others you are on this level, or in all of a series run so far. */
	private compare(mine: number, theirs: number) {
		const { tour } = this;
		const before = tour ? tour.ms - tour.theirs(tour.legs.length) : 0;
		this.hud.split(before + mine - theirs, this.rival.name);
	}

	private standAt() {
		const { level } = this.session;
		this.dead = -1;
		lens.dead.value = 0;
		this.view.snap();
		this.hunter.visible = false;
		this.fellAt = level.time;
	}

	/** Through the exit, on this very tick: a moment later the slow motion would have changed the flow. */
	private won() {
		const { session, tour, levelIndex } = this;
		const { level } = session;
		const leg: Leg = {
			ms: level.ms,
			tape: session.tape.bytes(),
			flow: session.flowLeft,
			deaths: level.deaths,
			topSpeed: session.topSpeed,
		};
		const { id } = LEVELS[levelIndex];
		this.audio.play('win');
		if (this.rival.ms) this.compare(leg.ms, this.rival.ms);
		tour?.legs.push(leg);
		if (!this.autopilot) {
			// through somebody's link it may be a level that is not open. Having been there does not open its series
			const open = isOpen(placeOf(levelIndex).series);
			if (open) unite({ finished: [id] });
			storeSettings();
		}
		if (!tour) this.judge(id, [leg]);
		else {
			// the first level starts without flow, so it is a run like any other
			if (tour.at === 0 && !this.autopilot && keep(id, leg.ms, [leg.tape])) void send(id);
			if (tour.done) this.judge(seriesBoard(tour.series), tour.legs, tour);
			else if (tour.at + 2 < tour.levels.length) this.packFor(tour.index + 2);
		}
		this.slow = 0.22;
		this.stopLeft = 0;
		this.enter('win');
	}

	/** A run is complete: what is it worth? */
	private judge(board: string, legs: readonly Leg[], tour: Tour | null = null) {
		const ms = legs.reduce((n, l) => n + l.ms, 0);
		const old = record(board)?.ms ?? 0;
		const newBest = old === 0 || ms < old;
		const goals = tour ? goalsOfSeries(SERIES[tour.series]) : goalsOf(LEVELS[this.levelIndex]);
		const result: Result = {
			board,
			level: this.levelIndex,
			series: tour && { index: tour.series, splits: tour.splits },
			ms,
			old,
			newBest,
			deaths: legs.reduce((n, l) => n + l.deaths, 0),
			topSpeed: Math.max(...legs.map(l => l.topSpeed)),
			medal: medalFor(ms, goals),
			rival: this.guest && { name: this.guest[0].name, ms: this.guest.reduce((n, r) => n + r.ms, 0) },
			rev: revOfBoard(board),
			tapes: legs.map(l => l.tape),
			standing: { state: 'off' },
		};
		this.result = result;
		if (this.autopilot) return;
		const splits = tour ? legs.map(l => l.ms) : undefined;
		keep(board, ms, result.tapes, splits);
		void this.submit(result);
	}

	/** Send a run to the boards, and tell the result what they say. The game does not wait for it. */
	private async submit(result: Result) {
		// also after a slower run, if the best one is still waiting to be sent
		const waiting = record(result.board)?.sent !== true;
		if (settings.online && save.enabled) result.standing = { state: waiting ? 'sending' : 'slower' };
		result.standing = await send(result.board);
		// the next attempt may have someone else to race by now
		if (result.series) void this.findNext(result.series.index);
		else void invite(result.level);
		if (this.result !== result || (this.mode !== 'win' && this.mode !== 'result')) return;
		(this.menu as Menu & { standingChanged?(): void }).standingChanged?.();
	}

	// --- frames --------------------------------------------------------------------------

	/** Call once per screen refresh, with the browser's time in milliseconds. */
	tick(now: number) {
		const raw = (now - this.last) / 1000;
		this.last = now;
		if (this.mode === 'loading' || !this.session) return;
		this.quality.check();
		// while it works on another level, the pixels are not to blame for a late picture
		if (this.mode !== 'pause' && !isWorking()) this.quality.watch(raw);
		this.advance(clamp(raw, 0, 0.05));
		// a paused world stands still, so its last picture will do
		if (this.mode === 'pause' && this.modeTime > SETTLED && !this.stage.stale) return;
		this.stage.render(this.frame.runner);
	}

	/** Move everything on by `dt` real seconds. */
	advance(dt: number) {
		const f = this.frame;
		f.dt = dt;
		f.time += dt;
		this.modeTime += dt;
		if (this.sureUntil > 0 && f.time >= this.sureUntil) {
			this.sureUntil = -1;
			this.hud.hint('');
		}
		this.input.update(dt, this.started ? this.mode : 'loading');
		this.setSlow(dt);
		const filming = this.film !== null && this.mode !== 'play' && this.mode !== 'win';
		if (this.mode === 'play' || this.mode === 'win') this.simulate(dt * this.slow);
		else if (filming) this.shoot(dt);
		this.fillFrame(filming);
		if (!filming && this.mode !== 'pause') this.look(dt);
		if (this.mode === 'pause' || (this.mode === 'settings' && !filming)) f.dt = 0;
		this.now.scenery.update(f);
		this.shards.update(f);
		this.line.update(f);
		f.dt = dt;
		const { mode, levelIndex, echoRun: run, tour } = this;
		this.hud.update(f, { mode, levelIndex, run, tour });
		this.menu.update(dt);
		this.audio.update({
			dt,
			player: this.mode === 'play' ? this.session.level.player : null,
			worldSpeed: this.session.level.clock.speed,
			hunt: this.session.hunt,
			slow: this.slow,
			camera: this.stage.camera,
		});
	}

	private setSlow(dt: number) {
		if (this.mode === 'win') {
			this.slow = lerp(this.slow, 0.06, ease(3, dt));
			const { tour } = this;
			if (tour && !tour.done) {
				if (this.modeTime > HOP_TIME) this.hop(tour);
			} else if (this.modeTime > WIN_TIME) this.showResult();
		} else if (this.stopLeft > 0) {
			this.stopLeft -= dt;
			if (this.stopLeft <= 0) this.slow = 1;
		}
	}

	private showResult() {
		this.slow = 1;
		const { recording, recordedWorld } = this.session;
		this.startFilm(new Run(recording.slice(), recordedWorld.slice()));
		this.hud.fade(0.8);
		this.enter('result');
		// unpacking the light of the next level takes a moment, which nobody feels here
		const next = this.levelIndex + 1;
		if (next < LEVELS.length) whenIdle(() => void Scenery.light(next));
		// and so does playing back a new best run, which the next attempt will want to race
		const { tour, levelIndex, echoRun } = this;
		whenIdle(() => void (tour ? this.findNext(tour.series) : rivalOn(levelIndex, echoRun)));
	}

	private simulate(dt: number) {
		this.owed += dt;
		while (this.owed >= TICK) {
			this.owed -= TICK;
			this.bot?.tick(TICK);
			this.session.step();
			if (this.session.level.over && this.mode === 'play') this.won();
		}
		if (this.dead < 0) return;
		this.dead += dt;
		lens.dead.value = smoothstep(0, 0.12, this.dead);
	}

	private shoot(dt: number) {
		this.director.film(dt, this.mode === 'result' ? 0.26 : this.mode === 'menu' ? -0.3 : 0);
		this.hushed = true;
		this.film?.follow(this.director.time, this.director.step);
		this.hushed = false;
		const down = this.film !== null && this.director.down;
		if (down && !this.filmedDown) this.shatter(this.director.position, v3());
		this.filmedDown = down;
	}

	private fillFrame(filming: boolean) {
		const f = this.frame;
		const { level, before } = this.session;
		f.alpha = filming ? 1 : clamp(this.owed / TICK, 0, 1);
		const t = level.clock.at(f.alpha);
		f.wdt = Math.max(0, t - f.wtime);
		f.wtime = t;
		if (filming) f.runner.copy(this.director.position);
		else f.runner.lerpVectors(before, level.player.pos, f.alpha);
		world.runner.value.copy(f.runner);
		world.wtime.value = t;
		world.time.value = f.time;
	}

	/** Everything seen through the runner's eyes. */
	private look(dt: number) {
		const f = this.frame;
		const { level, hunt, hunterAt, hunterBefore, hunter } = this.session;
		f.dt = dt * this.slow;
		this.view.update(f);
		this.streaks.update(f, this.view.rush);
		lens.rush.value = this.view.rush * 0.9;
		lens.punch.value = this.view.punch;
		lens.dread.value = lerp(lens.dread.value, hunt, ease(6, dt));
		const still = this.mode === 'play' && level.time > 0 ? 1 - smoothstep(0.05, 0.5, level.clock.speed) : 0;
		lens.still.value = lerp(lens.still.value, still, ease(7, dt));
		this.hunter.visible = hunterAt >= 0 && level.player.state !== State.FROZEN;
		// both run between ticks, as the runner does, or they stutter on a fast display
		if (this.hunter.visible)
			this.hunter.seek(hunter, hunterBefore < 0 ? hunterAt : lerp(hunterBefore, hunterAt, f.alpha), f.dt);
		this.moveGhost(f.dt);
		f.dt = dt;
	}

	/** The ghost keeps to the clock of the race, whatever happens to you. */
	private moveGhost(dt: number) {
		const { level, timeBefore } = this.session;
		const { run } = this.rival;
		// in a series run it is as far ahead or behind as the levels so far have made it
		const { tour } = this;
		const lead = tour ? (tour.ms - tour.theirs(tour.at)) / 1000 : 0;
		// recording begins one tick after the clock
		const at = lerp(timeBefore, level.time, this.frame.alpha) - TICK + lead;
		const shown =
			(settings.ghost !== 'off' || this.guest !== null) &&
			run.count > 1 &&
			level.time > 0 &&
			!level.over &&
			at >= 0 &&
			at < run.length &&
			!run.downAt(at);
		this.echo.visible = shown;
		if (!shown) return;
		this.echo.seek(run, at, dt);
		// it fades when it is in your face
		const distance = this.echo.chest.distanceTo(this.stage.camera.position);
		this.echo.fade(clamp((distance - 1.4) / 4, 0, 0.85));
		this.echo.visible = distance >= 1.4;
	}
}
