import type { PerspectiveCamera } from 'three/webgpu';
import type { Vector3 } from '../sim/math.ts';
import type { Session } from '../sim/session.ts';

/** One drawn frame. The game fills in a single Frame and hands it to every view; views never keep it. */
export interface Frame {
	/** Real seconds since the last frame, at most 0.05. For cameras, springs and anything on the runner's side. */
	dt: number;
	/** Real time, seconds. */
	time: number;
	/** World time at this frame, and how much of it passed since the last. Everything in the world moves by this. */
	wtime: number;
	wdt: number;
	/** 0..1, how far this frame lies between the last two simulation ticks. */
	alpha: number;
	/** The runner's feet, between ticks. */
	runner: Vector3;
	session: Session;
	camera: PerspectiveCamera;
}
