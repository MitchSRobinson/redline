import { type EventDispatcher, Group, type Object3D, Vector3 } from 'three/webgpu';
import { Audio } from '../audio/audio.ts';
import { LEVELS } from '../levels/index.ts';
import { MOODS } from '../levels/moods.ts';
import { Bot } from '../sim/bot.ts';
import type { Host } from '../sim/host.ts';
import type { Death } from '../sim/level.ts';
import { UP, along, clamp, ease, lerp, smoothstep, v3 } from '../sim/math.ts';
import { State, TICK } from '../sim/player.ts';
import { Run } from '../sim/run.ts';
import { Session } from '../sim/session.ts';
import type { Check } from '../sim/things.ts';
import { Hud } from '../ui/hud.ts';
import { Menu } from '../ui/menu.ts';
import { rankOf } from '../ui/ranks.ts';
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
import { applyMood, world } from '../view/world.ts';
import type { Actions, Mode, Result } from './actions.ts';
import { Film } from './film.ts';
import { Input } from './input.ts';
import { Quality } from './quality.ts';
import { rumble } from './rumble.ts';
import { best, ghost, keepBest } from './runs.ts';
import { settings, storeSettings } from './settings.ts';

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
/** Seconds between dying and standing at the checkpoint again. */
const DEATH_TIME = 0.42;
/** Seconds of slow motion through the exit. */
const WIN_TIME = 1.05;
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

/** Tell the renderer that these meshes are gone. It remembers each one for as long as the materials it shared live on. */
const forget = (root: Object3D) =>
	root.traverse(o => (o as unknown as EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' }));

/**
 * The game: its modes and the life of a level. The simulation steps in fixed ticks inside a Session; everything seen and
 * heard reacts to it, through Host, Player.did, and one Frame a frame.
 */
export class App implements Actions, Host {
	mode: Mode = 'loading';
	levelIndex = 0;
	session!: Session;
	/** The autopilot runs instead of the player, for pictures and checks. */
	autopilot = false;
	bot: Bot | null = null;
	readonly input: Input;
	readonly audio: Audio;
	readonly hud: Hud;
	readonly menu: Menu;
	readonly quality: Quality;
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
	private scenery!: Scenery;
	view!: RunnerView;
	/** What every level shares is compiled. */
	private shared!: Promise<unknown>;

	/** Par, and the run the echo follows: the player's best, or the recorded one. */
	private par = 0;
	private echoRun = new Run();
	/** Echo time and level time at the last start or respawn. */
	private echoFrom = 0;
	private echoSince = 0;

	private film: Film | null = null;
	/** The film is playing the level: what it breaks makes no sound. */
	private hushed = false;
	/** The loading page is gone. */
	private started = false;
	/** Seconds since dying, or -1. */
	private dead = -1;
	/** Since the last checkpoint. */
	private falls = 0;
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
		if (this.scenery?.index === index) return Promise.resolve(true);
		const ready = this.build(index, () => turn === this.loads).finally(() => {
			if (turn === this.loads) this.coming = null;
		});
		this.coming = { index, ready };
		return ready;
	}

	/** Build a level and everything seen of it, out of sight, and then put it in place of the last one. */
	private async build(index: number, wanted: () => boolean): Promise<boolean> {
		const [light, par] = await Promise.all([Scenery.light(index), ghost(index)]);
		if (!wanted()) return false;
		const session = new Session(LEVELS[index], this);
		const { level } = session;
		// the city is built to fit the sun and the clouds
		applyMood(MOODS[index], level.minY);
		const scenery = new Scenery(index, level, this.kit, light);
		if (this.scenery) applyMood(MOODS[this.levelIndex], this.session.level.minY);
		const view = new RunnerView(level.player, this.kit, this.stage.camera);
		await Promise.all([this.stage.warm(scenery, view.object), this.shared]);
		if (!wanted()) {
			scenery.dispose();
			forget(view.object);
			return false;
		}
		this.stopFilm();
		this.scenery?.dispose();
		if (this.view) forget(this.view.object);
		this.place.clear();
		this.place.add(scenery, view.object);
		this.scenery = scenery;
		this.view = view;
		this.session = this.frame.session = session;
		this.levelIndex = index;
		this.par = par.length;
		this.echoRun = best(index) ?? par;
		applyMood(MOODS[index], level.minY);
		lens.exposure.value = MOODS[index].exposure;
		level.onDied = why => this.died(why);
		level.onWon = () => this.won();
		level.onCheckpoint = c => this.reached(c);
		level.player.did.push((what, amount) => this.did(what, amount));
		this.input.attach(level.player);
		this.clearAir();
		this.stage.rehearse(level.player.pos);
		return true;
	}

	private clearAir() {
		this.shards.clear();
		this.line.clear();
		this.hud.clear();
		this.dead = -1;
		this.stopLeft = 0;
		this.slow = 1;
		this.owed = 0;
		for (const u of [lens.rush, lens.still, lens.dead, lens.punch, lens.dread]) u.value = 0;
	}

	// --- modes -----------------------------------------------------------------------

	private enter(mode: Mode) {
		this.mode = mode;
		this.modeTime = 0;
		this.menu.busy = false;
		// a pad's buttons may not count as leave to make a sound: ask again now and then
		this.audio.resume();
		this.audio.menu = mode === 'menu' || mode === 'result' || (mode === 'settings' && this.settingsFrom === 'menu');
		this.audio.paused = mode === 'pause' || (mode === 'settings' && this.settingsFrom === 'pause');
		this.menu.show(mode, { level: this.levelIndex, result: this.result });
		// you can look around until the slow motion ends
		if (mode !== 'play' && mode !== 'win') this.input.release();
		this.quality.calm();
	}

	/** Get the first level ready, behind the loading page. */
	async open(progress: (k: number) => void) {
		const index = Math.min(settings.unlocked, LEVELS.length) - 1;
		LEVELS.forEach((_, i) => void ghost(i).then(run => (this.menu.echoes[i] = run.length)));
		const { stage } = this;
		this.shared = Promise.all([stage.warm(stage.scene), stage.post.warmPasses()]).then(() => progress(0.4));
		await this.load(index);
		progress(0.8);
		this.startFilm(await ghost(index));
		this.advance(0);
		this.stage.render(this.frame.runner);
		this.enter('menu');
		progress(1);
	}

	async play(index: number) {
		this.started = true;
		this.menu.busy = true;
		if (!this.autopilot) this.input.grab();
		try {
			// false if another level was chosen meanwhile
			if (!(await this.load(index))) return;
		} catch (error) {
			// stay where we are, unless another choice is on its way
			if (!this.coming) {
				this.menu.busy = false;
				this.input.release();
			}
			throw error;
		}
		this.stopFilm();
		this.falls = 0;
		this.session.restart();
		this.clearAir();
		if (!this.autopilot) this.echoRun = best(index) ?? this.echoRun;
		this.bot = this.autopilot ? new Bot(this.session.level) : null;
		this.standAt();
		this.echoFrom = 0;
		this.view.setVisible(true);
		this.hud.fade(1);
		this.enter('play');
	}

	restart() {
		void this.play(this.levelIndex);
	}

	pause() {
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
			// a fall that has already happened counts once
			if (this.dead < 0) this.session.level.deaths++;
			this.back();
		} else if (this.mode === 'play' && this.dead < 0 && this.session.level.time > 0) {
			this.session.level.kill('self');
		}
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
		this.menu.busy = false;
		this.preview(this.levelIndex);
		this.enter('menu');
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

	openSettings() {
		this.settingsFrom = this.mode;
		this.enter('settings');
	}

	closeSettings() {
		storeSettings();
		this.enter(this.settingsFrom);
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
		const offered = this.falls === FALLS_TO_HINT && this.session.level.time - this.echoSince < OFFER_TIME;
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
		this.bot?.died(why);
		if (this.dead >= 0) return;
		this.dead = 0;
		const { player } = this.session.level;
		this.audio.play('death', -3);
		rumble('death', 1);
		const chest = along(player.pos, UP, 1);
		this.shards.burst({
			at: chest,
			extent: v3(0.3, 0.8, 0.3),
			count: 40,
			from: chest,
			push: player.velocity.clone().multiplyScalar(0.3),
			power: 5,
			size: 0.14,
			life: 2,
			look: 'black',
		});
		player.freeze(true);
	}

	/** Stand at the last checkpoint again. */
	private back() {
		this.session.respawn();
		this.standAt();
		this.hud.fade(0.75);
		this.bot?.restart(this.session.level.spawnNode);
		this.falls++;
		if (this.falls === FALLS_TO_HINT || this.falls === FALLS_TO_SHOW)
			this.hud.hint(this.input.label('{line}  SHOWS THE WAY'));
		if (this.falls >= FALLS_TO_SHOW) this.showLine();
	}

	/** At a checkpoint: how far ahead of the echo are you? */
	private reached(c: Check) {
		this.falls = 0;
		const { time } = this.session.level;
		for (let t = 0; t < this.echoRun.length; t += TICK) {
			if (!c.holds(this.echoRun.posAt(t, spot))) continue;
			// recording begins one tick after the clock
			this.hud.split(time - t - TICK);
			return;
		}
	}

	private standAt() {
		const { level } = this.session;
		this.dead = -1;
		lens.dead.value = 0;
		this.view.snap();
		this.hunter.visible = false;
		// the echo rejoins you at the checkpoint
		this.echoSince = level.time;
		this.echoFrom = this.echoRun.timeNearest(level.spawn.pos);
	}

	private won() {
		if (this.film) return;
		const { level, recording, topSpeed } = this.session;
		this.audio.play('win');
		const old = settings.best[this.levelIndex] ?? 0;
		const newBest = old <= 0 || level.time < old;
		this.result = {
			level: this.levelIndex,
			time: level.time,
			best: newBest ? level.time : old,
			newBest,
			deaths: level.deaths,
			topSpeed,
			rank: rankOf(level.time, this.par),
		};
		if (!this.autopilot) {
			if (newBest) {
				settings.best[this.levelIndex] = level.time;
				keepBest(this.levelIndex, recording);
			}
			settings.unlocked = Math.max(settings.unlocked, Math.min(this.levelIndex + 2, LEVELS.length));
			storeSettings();
		}
		this.slow = 0.22;
		this.stopLeft = 0;
		this.enter('win');
	}

	// --- frames --------------------------------------------------------------------------

	/** Call once per screen refresh, with the browser's time in milliseconds. */
	tick(now: number) {
		const raw = (now - this.last) / 1000;
		this.last = now;
		if (this.mode === 'loading' || !this.session) return;
		this.quality.check();
		if (this.mode !== 'pause') this.quality.watch(raw);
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
		this.input.update(dt, this.started ? this.mode : 'loading');
		this.setSlow(dt);
		const filming = this.film !== null && this.mode !== 'play' && this.mode !== 'win';
		if (this.mode === 'play' || this.mode === 'win') this.simulate(dt * this.slow);
		else if (filming) this.shoot(dt);
		this.fillFrame(filming);
		if (!filming && this.mode !== 'pause') this.look(dt);
		if (this.mode === 'pause' || (this.mode === 'settings' && !filming)) f.dt = 0;
		this.scenery.update(f);
		this.shards.update(f);
		this.line.update(f);
		f.dt = dt;
		const { mode, levelIndex, echoRun: run } = this;
		this.hud.update(f, { mode, levelIndex, echoTime: run.length, run });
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
			if (this.modeTime > WIN_TIME) this.showResult();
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
	}

	private simulate(dt: number) {
		this.owed += dt;
		while (this.owed >= TICK) {
			this.owed -= TICK;
			this.bot?.tick(TICK);
			this.session.step();
		}
		if (this.dead < 0) return;
		this.dead += dt;
		lens.dead.value = smoothstep(0, 0.12, this.dead);
		if (this.dead > DEATH_TIME) this.back();
	}

	private shoot(dt: number) {
		this.director.film(dt, this.mode === 'result' ? 0.26 : this.mode === 'menu' ? -0.3 : 0);
		this.hushed = true;
		this.film?.follow(this.director.time, this.director.step);
		this.hushed = false;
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
		this.moveEcho(f.dt);
		f.dt = dt;
	}

	private moveEcho(dt: number) {
		const { level, timeBefore } = this.session;
		const at = this.echoFrom + lerp(timeBefore, level.time, this.frame.alpha) - this.echoSince;
		const shown = settings.echo && this.echoRun.count > 1 && level.time > 0 && !level.over && at < this.echoRun.length;
		this.echo.visible = shown;
		if (!shown) return;
		this.echo.seek(this.echoRun, at, dt);
		// it fades when it is in your face
		const distance = this.echo.chest.distanceTo(this.stage.camera.position);
		this.echo.fade(clamp((distance - 1.4) / 4, 0, 0.85));
		this.echo.visible = distance >= 1.4;
	}
}

const spot = v3();
