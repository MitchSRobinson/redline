import type { LevelInfo } from '../levels/index.ts';
import { Bot } from './bot.ts';
import { silent } from './host.ts';
import { TICK } from './player.ts';
import { Session } from './session.ts';

export interface Outcome {
	won: boolean;
	/** Seconds. */
	time: number;
	/** The official time, milliseconds, if it won. */
	ms: number;
	/** What the autopilot did, as a player's run would be sent in. */
	tape: Uint8Array;
	/** Deaths that were not on purpose. */
	fails: number;
	/** When each checkpoint was reached, milliseconds. */
	checks: number[];
	recording: Float32Array;
	log: readonly string[];
}

/** Let the autopilot play a level to its end, as fast as the machine can. */
export function autoplay(info: LevelInfo, falling = false, session = new Session(info, silent)): Outcome {
	const { level } = session;
	const bot = new Bot(session, falling);
	let won = false;
	level.onWon = () => (won = true);
	level.onDied = why => {
		bot.died(why);
	};
	level.onBack = () => bot.restart(level.spawnNode);
	for (let ticks = 0; !won && !bot.gaveUp && ticks < 120 / TICK; ticks++) {
		bot.tick(TICK);
		session.step();
	}
	return {
		won,
		time: level.time,
		ms: level.ms,
		tape: session.tape.bytes(),
		fails: bot.fails,
		checks: [...level.reachedAt],
		recording: new Float32Array(session.recording),
		log: bot.log,
	};
}
