import { get } from '../game/get.ts';
import { BANK, RUN_ON, STEMS } from './bank.ts';

export type SoundName = keyof typeof BANK;
export type StemName = keyof typeof STEMS;

const fetchSound = async (ctx: BaseAudioContext, url: string) => ctx.decodeAudioData(await get(url, 'low'));

/** Every effect and movement loop, decoded from one file. */
export class Bank {
	readonly buffer: AudioBuffer;
	/** Where the click is that starts the file. Some browsers leave the encoder's silence before it, others cut it. */
	private readonly click: number;

	private constructor(buffer: AudioBuffer) {
		this.buffer = buffer;
		const start = buffer.getChannelData(0).subarray(0, Math.floor(buffer.sampleRate * 0.15));
		let loudest = 0;
		for (let i = 1; i < start.length; i++) if (Math.abs(start[i]) > Math.abs(start[loudest])) loudest = i;
		this.click = loudest / buffer.sampleRate;
	}

	static async load(ctx: BaseAudioContext, folder: string): Promise<Bank> {
		return new Bank(await fetchSound(ctx, folder + 'sounds.m4a'));
	}

	has(name: string): name is SoundName {
		return name in BANK;
	}

	/** Seconds into the buffer. */
	start(name: SoundName): number {
		return this.click + BANK[name][0];
	}

	length(name: SoundName): number {
		return BANK[name][1];
	}

	/** One sound in a buffer of its own. A loop comes out with its ends joined. */
	cut(ctx: BaseAudioContext, name: SoundName, loop = false): AudioBuffer {
		const { sampleRate, numberOfChannels } = this.buffer;
		const from = Math.round(this.start(name) * sampleRate);
		const out = ctx.createBuffer(numberOfChannels, Math.round(this.length(name) * sampleRate), sampleRate);
		if (loop) joinEnds(this.buffer, from, out.length);
		for (let c = 0; c < numberOfChannels; c++) {
			out.copyToChannel(this.buffer.getChannelData(c).subarray(from, from + out.length), c);
		}
		return out;
	}
}

/** A music stem and where in it the loop lies, in seconds. */
export interface Stem {
	buffer: AudioBuffer;
	from: number;
	to: number;
}

export async function loadStem(ctx: BaseAudioContext, folder: string, name: StemName): Promise<Stem> {
	const buffer = await fetchSound(ctx, `${folder}music_${name}.m4a`);
	// the stems share an encoder, so whatever silence the browser leaves before them is the same for all
	const from = Math.round(RUN_ON * buffer.sampleRate);
	const length = Math.round(STEMS[name] * buffer.sampleRate);
	joinEnds(buffer, from, length);
	return { buffer, from: from / buffer.sampleRate, to: (from + length) / buffer.sampleRate };
}

/**
 * Make a loop seamless. The file runs on before and after the loop, but the encoder does not write the same moment
 * twice in quite the same way, so fade the last 20 ms into what comes just before the first sample.
 */
function joinEnds(buffer: AudioBuffer, from: number, length: number) {
	const n = Math.round(buffer.sampleRate * 0.02);
	for (let c = 0; c < buffer.numberOfChannels; c++) {
		const x = buffer.getChannelData(c);
		for (let i = 0; i < n; i++) {
			const end = from + length - n + i;
			x[end] += (x[from - n + i] - x[end]) * ((i + 1) / n);
		}
	}
}
