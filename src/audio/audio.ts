import type { Object3D } from 'three/webgpu';
import { type Vector3, clamp, ease, lerp, moveToward, rand, smoothstep } from '../sim/math.ts';
import { type Player, State } from '../sim/player.ts';
import { STEMS } from './bank.ts';
import { Bank, type SoundName, type StemName, loadStem } from './files.ts';
import { Knob, Mixer, gain } from './mixer.ts';

/** What the ears need to know, every frame. */
export interface Heard {
	/** Real seconds. */
	dt: number;
	/** Null outside play. */
	player: Player | null;
	/** How fast the world is moving, 0..1. */
	worldSpeed: number;
	/** How near the hunter is, 0..1. */
	hunt: number;
	/** 1 is normal, less in a hit-stop and in the slow motion after the exit. */
	slow: number;
	/** Whose ears they are. */
	camera?: Object3D;
}

/** The order the music builds up in, and how loud each stem is at its fullest, dB. */
const FULL: Record<StemName, number> = { pad: -3, bass: -3.5, drums: -4, arp: -4.5 };
const STEM_NAMES = Object.keys(STEMS) as StemName[];
const LOOPS = ['wind_loop', 'slide_loop', 'zip_loop', 'void_loop'] as const;
/** The music steps back for these. */
const HEAVY = /^(hit|death|win|slam|shatter_.)$/;

/** Something that sounds without end, louder or softer. */
class Loop {
	readonly source: AudioBufferSourceNode;
	level = 0;
	rate = 1;
	private readonly volume: Knob;
	private readonly speed: Knob;

	constructor(ctx: AudioContext, buffer: AudioBuffer, out: AudioNode) {
		const volume = new GainNode(ctx);
		this.source = new AudioBufferSourceNode(ctx, { buffer, loop: true });
		this.source.connect(volume).connect(out);
		this.volume = new Knob(ctx, volume.gain, 0);
		this.speed = new Knob(ctx, this.source.playbackRate, 1);
	}

	/** Head for a loudness at `k` per second, and for a speed. */
	drive(level: number, rate: number, dt: number, k: number) {
		this.level = lerp(this.level, level, ease(k, dt));
		this.rate = lerp(this.rate, rate, ease(6, dt));
		this.volume.set(this.level);
		this.speed.set(this.rate);
	}
}

/** One stem of the music. */
class Voice {
	readonly name: StemName;
	level = 0;
	private readonly volume: Knob;

	constructor(ctx: AudioContext, name: StemName, volume: GainNode) {
		this.name = name;
		this.volume = new Knob(ctx, volume.gain, 0);
	}

	drive(level: number, dt: number) {
		this.level = lerp(this.level, level, ease(3.2, dt));
		this.volume.set(this.level * gain(FULL[this.name]));
	}
}

/**
 * All sound: effects by name, loops for moving fast, and music in four stems that builds with flow and muffles and
 * sags when the world stops. Without a sound device, or before anything has loaded, every call does nothing.
 */
export class Audio {
	menu = true;
	paused = false;
	/** Null if this browser has no sound. */
	private readonly mixer: Mixer | null = openMixer();
	private bank: Bank | null = null;
	private readonly loops = {} as Record<(typeof LOOPS)[number], Loop>;
	private readonly score: Voice[] = [];
	/** The speed of all stems at once, as an offset from 1. One node drives them, so they cannot drift apart. */
	private tape: Knob | null = null;
	private tapeRate = 1;
	private cutoff = 20000;
	/** 0..1, how much of the music plays. Follows flow. */
	private energy = 0;
	private hunt = 0;
	private breath = 0;
	private lungs = 0;
	/** Sources to start with the first click: a browser allows none before it. */
	private waiting: ((at: number) => void)[] = [];
	private unlocked = false;
	/** Sounds may start until this time although the context is still waking up, performance.now(). */
	private wakingUntil = 0;
	private player: Player | null = null;
	private ears: ArrayLike<number> | null = null;
	/** The last variant used, so that none comes twice in a row. */
	private readonly last = { step_: 0, wall_: 0 };
	/** Which foot: -1 or 1. */
	private foot = 1;

	/** Fetch and decode everything in `folder`. Effects come first and play as soon as they are in. Do not wait. */
	async load(folder: string, progress: (k: number) => void = () => {}): Promise<void> {
		const { mixer } = this;
		if (!mixer) return progress(1);
		const { ctx } = mixer;
		let done = 0;
		const count = <T>(x: T) => {
			progress(++done / (1 + STEM_NAMES.length));
			return x;
		};
		try {
			const bank = count(await Bank.load(ctx, folder));
			mixer.setRoom(bank.cut(ctx, 'room'));
			for (const name of LOOPS) {
				const loop = new Loop(ctx, bank.cut(ctx, name, true), mixer.effects);
				this.loops[name] = loop;
				this.whenUnlocked(at => loop.source.start(at));
			}
			this.bank = bank;
			const stems = await Promise.all(STEM_NAMES.map(name => loadStem(ctx, folder, name).then(count)));
			const tape = new ConstantSourceNode(ctx, { offset: 0 });
			this.tape = new Knob(ctx, tape.offset, 0);
			const sources = stems.map(({ buffer, from, to }, i) => {
				const source = new AudioBufferSourceNode(ctx, { buffer, loop: true, loopStart: from, loopEnd: to });
				const volume = new GainNode(ctx);
				tape.connect(source.playbackRate);
				source.connect(volume).connect(mixer.music);
				this.score.push(new Voice(ctx, STEM_NAMES[i], volume));
				return { source, from };
			});
			this.whenUnlocked(at => {
				tape.start(at);
				for (const { source, from } of sources) source.start(at, from);
			});
		} catch (error) {
			console.warn('playing without some of the sound:', error);
		}
	}

	private whenUnlocked(start: (at: number) => void) {
		this.waiting.push(start);
		if (this.unlocked) this.startWaiting();
	}

	private startWaiting() {
		const at = this.mixer!.ctx.currentTime + 0.05;
		for (const start of this.waiting) start(at);
		this.waiting = [];
	}

	/** Call from a click or a key: browsers stay silent until then. */
	async unlock(): Promise<void> {
		if (!this.mixer) return;
		if (!this.unlocked) {
			this.unlocked = true;
			this.startWaiting();
			// a phone call silences the page until it is touched again
			for (const touch of ['pointerup', 'keydown']) addEventListener(touch, () => this.resume());
		}
		this.resume();
	}

	suspend() {
		this.wakingUntil = 0;
		this.mixer?.ctx.suspend().catch(() => {});
	}

	resume() {
		if (document.hidden || !this.mixer || !this.unlocked || this.mixer.ctx.state === 'running') return;
		this.wakingUntil = performance.now() + 500;
		this.mixer.ctx.resume().catch(() => {});
	}

	setVolumes(music: number, sound: number) {
		this.mixer?.musicVolume.set(music * 0.62);
		this.mixer?.effectsVolume.set(sound);
	}

	/**
	 * Play a sound: gain in dB, speed, random variation of the speed. With a place in the world it is heard from there,
	 * and beyond 12 m it gets softer.
	 */
	play(name: string, db = 0, rate = 1, jitter = 0.05, at?: Vector3) {
		if (!at || !this.ears) return this.sound(name, db, rate, jitter, 0);
		const e = this.ears;
		const x = at.x - e[12];
		const y = at.y - e[13];
		const z = at.z - e[14];
		const far = Math.hypot(x, y, z);
		const side = (x * e[0] + y * e[1] + z * e[2]) / Math.max(far, 2);
		this.sound(name, db - 20 * Math.log10(Math.max(far / 12, 1)), rate * this.tapeRate, jitter, side * 0.8);
	}

	/** `pan` is -1 left .. 1 right. */
	private sound(name: string, db: number, rate: number, jitter: number, pan: number) {
		const { mixer, bank } = this;
		if (!mixer || !bank?.has(name)) return;
		const { ctx } = mixer;
		if (ctx.state !== 'running' && performance.now() > this.wakingUntil) return;
		const source = new AudioBufferSourceNode(ctx, {
			buffer: bank.buffer,
			playbackRate: Math.max(rate * rand(1 - jitter, 1 + jitter), 0.05),
		});
		const volume = new GainNode(ctx, { gain: gain(db) });
		source.connect(volume);
		if (pan) volume.connect(new StereoPannerNode(ctx, { pan })).connect(mixer.effects);
		else volume.connect(mixer.effects);
		source.start(0, bank.start(name), bank.length(name));
		if (db > -8 && HEAVY.test(name)) mixer.duck();
	}

	/** One of `count` variants, never the same twice in a row. */
	private oneOf(kind: 'step_' | 'wall_', count: number): SoundName {
		const next = (this.last[kind] + 1 + Math.floor(Math.random() * (count - 1))) % count;
		this.last[kind] = next;
		return `${kind}${next}` as SoundName;
	}

	/** Everything the runner does: Player.did. */
	onPlayer(what: string, amount: number) {
		const p = this.player;
		/** Where the wall is that the runner is touching. */
		const wall = p?.state === State.WALL ? p.wallSide() * 0.35 : 0;
		switch (what) {
			case 'step':
				this.foot = -this.foot;
				return this.sound(
					this.oneOf('step_', 8),
					lerp(-15, -7, clamp(amount / 11, 0, 1)) + rand(-0.8, 0.8),
					1 + amount * 0.008,
					0.07,
					this.foot * 0.12,
				);
			case 'wallstep':
				return this.sound(this.oneOf('wall_', 6), -7, 1, 0.08, wall);
			case 'jump':
				return this.play('jump', -7);
			case 'walljump':
				return this.play('walljump', -4);
			case 'land':
				return this.play('land', lerp(-13, -2, clamp(amount / 15, 0, 1)), 1.08 - amount * 0.012);
			case 'land_hard':
				return this.play('land_hard', 0);
			case 'roll':
				return this.play('roll', -2);
			case 'slide':
				return this.play('vault', -10, 0.8);
			case 'slidejump':
				return this.play('vault', -5, 1.25);
			case 'vault':
				this.play('vault', -4, 1 + amount * 0.12);
				if (amount > 0.5) this.play('flip_0', -18, 1.5);
				return;
			case 'mantle':
				return this.play('mantle', -4);
			case 'wallrun':
				return this.sound('wall_0', -4, 0.85, 0.05, wall);
			case 'climb':
				return this.play('wall_1', -4, 0.8);
			case 'zip':
				return this.play('vault', -4, 1.4);
			case 'zip_off':
				return this.play('jump', -5, 1.2);
			case 'swing':
				return this.play('vault', -4, 1.2);
			case 'spring':
				return this.play('spring', -2);
			case 'bump':
				return this.play('land', -4, 0.8);
		}
	}

	update(f: Heard) {
		const { mixer } = this;
		this.player = f.player;
		this.ears = f.camera?.matrixWorld.elements ?? null;
		if (!mixer || !this.unlocked) return;
		// slow motion slows the mix down too
		const dt = f.dt * f.slow;
		const p = f.player;
		const on = p !== null && p.state !== State.FROZEN && !this.paused;
		const v = on ? p.velocity.length() : 0;
		const flow = on ? p.flow : 0;
		const world = clamp(on ? f.worldSpeed : 1, 0, 1);
		this.hunt = Math.max(f.hunt, this.hunt - dt * 2);

		// a tape that sags by a semitone when the world stops, and by three in slow motion
		const tape = lerp(0.94, 1, Math.sqrt(world)) * lerp(0.8, 1, Math.sqrt(f.slow));
		this.tapeRate = lerp(this.tapeRate, tape, ease(7, f.dt));
		this.tape?.set(this.tapeRate - 1);
		let cutoff = lerp(520, 20000, (world * f.slow) ** 1.6);
		if (this.paused) cutoff = 420;
		this.cutoff = lerp(this.cutoff, cutoff, ease(7, f.dt));
		mixer.cutoff.set(this.cutoff);

		if (this.bank) {
			const { wind_loop: wind, slide_loop: slide, zip_loop: zip, void_loop: dread } = this.loops;
			const { hunt } = this;
			wind.drive(clamp((v - 3) / 14, 0, 1) ** 1.5 * 0.75, (0.75 + v * 0.032) * tape, dt, 5);
			slide.drive(on && p.state === State.SLIDE ? 0.42 : 0, 0.7 + v * 0.03, dt, 18);
			zip.drive(on && p.state === State.ZIP ? 0.3 : 0, (0.45 + v * 0.045) * tape, dt, 18);
			dread.drive(on ? hunt * hunt * 0.9 : 0, (0.8 + hunt * 0.5) * tape, dt, 6);
		}

		const energy = clamp(flow * 1.15 + (v > 6 ? 0.12 : 0), 0, 1);
		this.energy = moveToward(this.energy, energy, dt * (flow > this.energy ? 0.55 : 0.22));
		for (const voice of this.score) voice.drive(this.share(voice.name), dt);

		if (!on || v <= 5) return;
		this.breath += dt * (0.8 + v * 0.085);
		if (this.breath <= 1) return;
		this.breath = 0;
		this.play(`breath_${this.lungs}`, lerp(-34, -23, clamp(v / 13, 0, 1)), 1, 0.08);
		this.lungs = 1 - this.lungs;
	}

	/** How much of a stem to hear, 0..1. The menu has the pad and a hint of melody. */
	private share(name: StemName): number {
		const { energy, menu } = this;
		if (name === 'pad') return 1;
		if (name === 'arp') return menu ? 0.42 : smoothstep(0.48, 0.8, energy);
		if (menu) return 0;
		return name === 'bass' ? smoothstep(0.02, 0.22, energy) : smoothstep(0.22, 0.46, energy);
	}
}

function openMixer(): Mixer | null {
	try {
		return new Mixer();
	} catch {
		return null;
	}
}
