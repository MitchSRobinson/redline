import { TAU, clamp, mod } from './math.ts';
import type { Player } from './player.ts';

/**
 * A run as what the player did, tick by tick. Played again through a new Session it gives exactly the same run, so it is
 * the proof of a time, and a ghost to race. A minute takes 5 to 30 KB.
 *
 * It holds only the ticks on which something changed. Each is the number of ticks since the last one, a byte of FLAGS,
 * then the turn and the move if those changed. Numbers are varints: 7 bits a byte, the last one below 128.
 */
const VERSION = 1;

const HELD = 1;
const CROUCH = 2;
/** Jump was pressed on this tick. */
const JUMP = 4;
/** The player gave up just before this tick: back to the checkpoint. */
const GAVE_UP = 8;
const TURNED = 16;
const MOVED = 32;
const END = 128;

/** Steps in a full turn, and from the middle to the edge of the stick. What lies between is lost, also in play. */
const TURN = 2 ** 20;
const MOVE = 127;

/** Longest run there is: 20 minutes. */
export const MAX_TICKS = 120 * 60 * 20;

/** What the player holds, in the steps of a tape. */
interface Held {
	yaw: number;
	x: number;
	y: number;
	flags: number;
}

const put = (p: Player, h: Held) => {
	p.yaw = (h.yaw / TURN) * TAU;
	p.inMove.x = h.x / MOVE;
	p.inMove.y = h.y / MOVE;
	p.inJumpHeld = (h.flags & HELD) !== 0;
	p.inCrouch = (h.flags & CROUCH) !== 0;
	p.inJump = (h.flags & JUMP) !== 0;
};

/** The steps of a turn, always the short way round. */
const wrapped = (steps: number) => mod(steps + TURN / 2, TURN) - TURN / 2;

/**
 * Round what the player does to what a tape can hold. Whatever looks at the input has to look at this: a stick that has
 * barely moved is a stick at rest. (Adding 0 turns -0 into 0, which is what comes back from a tape.)
 */
export function round(p: Player): Held {
	const held = {
		yaw: wrapped(Math.round((p.yaw / TAU) * TURN)),
		x: Math.round(clamp(p.inMove.x, -1, 1) * MOVE) + 0,
		y: Math.round(clamp(p.inMove.y, -1, 1) * MOVE) + 0,
		flags: (p.inJumpHeld ? HELD : 0) | (p.inCrouch ? CROUCH : 0) | (p.inJump ? JUMP : 0),
	};
	put(p, held);
	return held;
}

/** Writes a tape while a run is played. */
export class Tape {
	private readonly out: number[] = [VERSION];
	private readonly was: Held = { yaw: 0, x: 0, y: 0, flags: 0 };
	private idle = 0;
	private gaveUp = false;

	/** Call before each tick that is played. Rounds what the player does to what the tape can hold, then notes it. */
	note(p: Player) {
		const { was } = this;
		const { yaw, x, y, flags } = round(p);
		const held = flags & (HELD | CROUCH);
		const once = (flags & JUMP) | (this.gaveUp ? GAVE_UP : 0);
		const turned = yaw !== was.yaw;
		const moved = x !== was.x || y !== was.y;
		if (!once && !turned && !moved && held === was.flags) {
			this.idle++;
			return;
		}
		this.varint(this.idle);
		this.out.push(held | once | (turned ? TURNED : 0) | (moved ? MOVED : 0));
		if (turned) {
			const by = wrapped(yaw - was.yaw);
			this.varint(by < 0 ? -by * 2 - 1 : by * 2);
		}
		if (moved) this.out.push(x + MOVE, y + MOVE);
		this.idle = 0;
		this.gaveUp = false;
		this.was.yaw = yaw;
		this.was.x = x;
		this.was.y = y;
		this.was.flags = held;
	}

	giveUp() {
		this.gaveUp = true;
	}

	private varint(n: number) {
		for (; n > 127; n = Math.floor(n / 128)) this.out.push((n % 128) + 128);
		this.out.push(n);
	}

	/** What is on it so far, ready to be played. */
	bytes(): Uint8Array<ArrayBuffer> {
		const end: number[] = [];
		let n = this.idle;
		for (; n > 127; n = Math.floor(n / 128)) end.push((n % 128) + 128);
		return Uint8Array.from([...this.out, ...end, n, END]);
	}
}

/** Reads a tape back. It may come from anyone, so it is checked: whatever is wrong with it throws. */
export class TapeReader {
	private readonly data: Uint8Array;
	private at = 1;
	private readonly now: Held = { yaw: 0, x: 0, y: 0, flags: 0 };
	private idle = 0;
	private next = 0;
	/** The give-up before the next tick has been carried out. */
	private given = false;

	constructor(data: Uint8Array) {
		this.data = data;
		if (data[0] !== VERSION) throw new Error('not a tape');
		this.head();
	}

	private byte(): number {
		if (this.at >= this.data.length) throw new Error('the tape ends too early');
		return this.data[this.at++];
	}

	private varint(): number {
		let n = 0;
		for (let by = 1; by < 2 ** 35; by *= 128) {
			const b = this.byte();
			n += (b & 127) * by;
			if (b < 128) return n;
		}
		throw new Error('a number on the tape is too long');
	}

	/** The start of the next change. */
	private head() {
		this.idle = this.varint();
		this.next = this.byte();
		this.given = false;
	}

	/** Everything on it has been played, and there is nothing behind it. */
	get done(): boolean {
		return this.idle === 0 && this.next === END && this.at === this.data.length;
	}

	/** Does the player give up now? True once for each time. */
	givesUp(): boolean {
		if (this.idle > 0 || this.next === END || !(this.next & GAVE_UP) || this.given) return false;
		return (this.given = true);
	}

	/** Do what the player did on this tick. False if the tape has ended. */
	play(p: Player): boolean {
		const { now } = this;
		if (this.idle > 0) {
			this.idle--;
			now.flags &= HELD | CROUCH;
			put(p, now);
			return true;
		}
		const flags = this.next;
		if (flags === END) return false;
		if (flags > 63) throw new Error('unknown marks on the tape');
		if (flags & TURNED) {
			const n = this.varint();
			now.yaw = wrapped(now.yaw + (n % 2 ? -(n + 1) / 2 : n / 2));
		}
		if (flags & MOVED) {
			now.x = this.byte() - MOVE;
			now.y = this.byte() - MOVE;
			if (now.x > MOVE || now.y > MOVE) throw new Error('the stick is off the tape');
		}
		now.flags = flags & (HELD | CROUCH | JUMP);
		put(p, now);
		this.head();
		return true;
	}
}
