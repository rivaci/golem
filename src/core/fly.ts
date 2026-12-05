import type { FlyAction } from './keymap';
import type { Vec3 } from './vec3';

// Flying through the 3D view, as in a game engine's editor: while the right mouse button is held,
// the mouse turns the view and keys move the camera (which keys is up to the keymap). With the left
// button held too, the mouse slides the camera instead.

/** How each move goes, in the camera's frame: x to the right, y up, z forward. */
export const FLY_MOVES: Readonly<Record<FlyAction, Vec3>> = {
  flyForward: [0, 0, 1],
  flyBack: [0, 0, -1],
  flyLeft: [-1, 0, 0],
  flyRight: [1, 0, 0],
  flyDown: [0, -1, 0],
  flyUp: [0, 1, 0],
};

/** Flying speeds, in units per second: the starter character is about 1.9 units tall. */
export const FLY_SPEED = { start: 1, min: 0.1, max: 10 };

/** How far the view turns for each pixel the mouse moves, in radians. */
const TURN_PER_PIXEL = 0.004;
/** How far the camera slides for each pixel the mouse moves, at a speed of 1 unit per second. */
const SLIDE_PER_PIXEL = 0.003;
/** How much faster each notch of the wheel makes the flight. */
const SPEED_STEP = 1.25;
/** The view stops this short of straight up or down, where turning left or right would spin it round. */
const PITCH_LIMIT = Math.PI / 2 - 0.01;

/**
 * Which way the held moves take the camera: a unit vector, or zero when they cancel out. The view
 * looks down -Z when `yaw` and `pitch` are 0; `yaw` turns it left around Y, `pitch` tilts it up.
 * Forward follows the view; right stays level, and up follows the world.
 */
export function flyDirection(moves: Iterable<FlyAction>, yaw: number, pitch: number): Vec3 {
  let [x, y, z] = [0, 0, 0];
  // Two keys held for the same move count once.
  for (const action of new Set(moves)) {
    const move = FLY_MOVES[action];
    x += move[0];
    y += move[1];
    z += move[2];
  }
  const cosPitch = Math.cos(pitch);
  const forward: Vec3 = [-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch];
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const d: Vec3 = [right[0] * x + forward[0] * z, y + forward[1] * z, right[2] * x + forward[2] * z];
  const length = Math.hypot(d[0], d[1], d[2]);
  return length > 0 ? [d[0] / length, d[1] / length, d[2] / length] : [0, 0, 0];
}

/** The view's angles after the mouse moved `dx`, `dy` pixels: right and down turn it right and down. */
export function turn(yaw: number, pitch: number, dx: number, dy: number): { yaw: number; pitch: number } {
  const tilted = pitch - dy * TURN_PER_PIXEL;
  return { yaw: yaw - dx * TURN_PER_PIXEL, pitch: Math.min(Math.max(tilted, -PITCH_LIMIT), PITCH_LIMIT) };
}

/**
 * How far the camera moves when the mouse moves `dx`, `dy` pixels with both buttons held: it follows
 * the mouse without turning, sideways (level, as the flying keys go) and up or down along the world,
 * further the faster the flight.
 */
export function slide(yaw: number, dx: number, dy: number, speed: number): Vec3 {
  const side = dx * speed * SLIDE_PER_PIXEL;
  return [Math.cos(yaw) * side, -dy * speed * SLIDE_PER_PIXEL, -Math.sin(yaw) * side];
}

/** The flying speed after a turn of the wheel: forward (`deltaY` < 0) speeds up, back slows down. */
export function changeSpeed(speed: number, deltaY: number): number {
  return withinLimits(deltaY < 0 ? speed * SPEED_STEP : deltaY > 0 ? speed / SPEED_STEP : speed);
}

/** A flying speed saved as text, kept within limits: the starting speed when nothing usable was saved. */
export function savedSpeed(saved: string | null): number {
  const speed = Number(saved);
  return saved !== null && Number.isFinite(speed) && speed > 0 ? withinLimits(speed) : FLY_SPEED.start;
}

function withinLimits(speed: number): number {
  return Math.min(Math.max(speed, FLY_SPEED.min), FLY_SPEED.max);
}
