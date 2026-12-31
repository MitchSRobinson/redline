/** Decibels to a plain factor. */
export const gain = (db: number) => 10 ** (db / 20);

/** A gain, rate or frequency that follows what it is told every frame without clicking. */
export class Knob {
	private readonly param: AudioParam;
	private readonly ctx: BaseAudioContext;
	private at: number;

	constructor(ctx: BaseAudioContext, param: AudioParam, at: number) {
		this.ctx = ctx;
		this.param = param;
		this.at = at;
		param.value = at;
	}

	set(to: number) {
		if (Math.abs(to - this.at) < 1e-4 * Math.max(Math.abs(to), 1)) return;
		this.at = to;
		this.param.setTargetAtTime(to, this.ctx.currentTime, 0.012);
	}
}

/** Loudest sample that ever leaves the game: -1.2 dB. */
const CEILING = gain(-1.2);

/**
 * The mixing desk. Music and effects have a volume each, then share an equaliser and a limiter that adds no delay:
 *
 *     music -> low-pass -> duck -> volume --+
 *     effects -> a little echo -> volume ---+-> equaliser -> limiter -> out
 */
export class Mixer {
	readonly ctx = new AudioContext({ latencyHint: 'interactive' });
	/** Connect music here, */
	readonly music: AudioNode;
	/** and effects here. */
	readonly effects: AudioNode;
	readonly musicVolume: Knob;
	readonly effectsVolume: Knob;
	/** Above this many Hz the music is muffled. */
	readonly cutoff: Knob;
	private readonly room = new ConvolverNode(this.ctx);
	private readonly ducking = new GainNode(this.ctx);

	constructor() {
		const { ctx } = this;
		const musicVolume = new GainNode(ctx);
		const effectsVolume = new GainNode(ctx);
		this.musicVolume = new Knob(ctx, musicVolume.gain, 0.5);
		this.effectsVolume = new Knob(ctx, effectsVolume.gain, 1);

		const lowPass = new BiquadFilterNode(ctx, { type: 'lowpass', Q: -10.5 });
		this.cutoff = new Knob(ctx, lowPass.frequency, 20000);
		this.music = lowPass;
		lowPass.connect(this.ducking).connect(musicVolume);

		this.effects = new GainNode(ctx);
		this.effects.connect(effectsVolume);
		this.effects
			.connect(this.room)
			.connect(new GainNode(ctx, { gain: 0.34 }))
			.connect(effectsVolume);

		// less sub, so that it reads on laptop speakers too
		const sub = new BiquadFilterNode(ctx, { type: 'lowshelf', frequency: 78, gain: -6.1 });
		const boom = new BiquadFilterNode(ctx, { type: 'peaking', frequency: 152, gain: -3, Q: 1.4 });
		musicVolume.connect(sub);
		effectsVolume.connect(sub);

		const edge = new WaveShaperNode(ctx, { curve: softEdge(1.13, CEILING * 0.86, CEILING) });
		sub.connect(boom).connect(edge).connect(ctx.destination);
	}

	/** The echo that every effect gets a little of. */
	setRoom(echo: AudioBuffer) {
		this.room.buffer = echo;
	}

	/** Step the music back for a moment, to make room for a hit. */
	duck() {
		const { gain } = this.ducking;
		const now = this.ctx.currentTime;
		gain.cancelScheduledValues(now);
		gain.setTargetAtTime(0.6, now, 0.006);
		gain.setTargetAtTime(1, now + 0.09, 0.16);
	}
}

/**
 * Loudness in to loudness out: everything `lift` times as loud, straight up to `from`, then bending to end at `to`.
 * Only the first moment of the heaviest hits gets that far.
 */
function softEdge(lift: number, from: number, to: number): Float32Array<ArrayBuffer> {
	const curve = new Float32Array(4097);
	const room = to - from;
	for (let i = 0; i < curve.length; i++) {
		const x = ((i / (curve.length - 1)) * 2 - 1) * lift;
		const over = Math.max(Math.abs(x) - from, 0);
		curve[i] = Math.sign(x) * (Math.min(Math.abs(x), from) + room * Math.tanh(over / room));
	}
	return curve;
}
