import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { changeSpeed, FLY_SPEED, flyDirection, savedSpeed, slide, turn } from '../src/core/fly';
import type { FlyAction } from '../src/core/keymap';
import type { Vec3 } from '../src/core/vec3';

function expectVector(actual: Vec3, expected: Vec3): void {
  for (let i = 0; i < 3; i++) expect(actual[i]).toBeCloseTo(expected[i]);
}

const moves = (...actions: FlyAction[]) => actions;

describe('flyDirection', () => {
  it('stays still without a move', () => {
    expectVector(flyDirection(moves(), 0, 0), [0, 0, 0]);
  });

  it('moves forward, back, left, right, down and up', () => {
    // The view looks down -Z.
    expectVector(flyDirection(moves('flyForward'), 0, 0), [0, 0, -1]);
    expectVector(flyDirection(moves('flyBack'), 0, 0), [0, 0, 1]);
    expectVector(flyDirection(moves('flyLeft'), 0, 0), [-1, 0, 0]);
    expectVector(flyDirection(moves('flyRight'), 0, 0), [1, 0, 0]);
    expectVector(flyDirection(moves('flyDown'), 0, 0), [0, -1, 0]);
    expectVector(flyDirection(moves('flyUp'), 0, 0), [0, 1, 0]);
  });

  it('moves forward where the view looks, up or down included', () => {
    expectVector(flyDirection(moves('flyForward'), Math.PI / 2, 0), [-1, 0, 0]);
    expectVector(flyDirection(moves('flyForward'), 0, Math.PI / 4), [0, Math.SQRT1_2, -Math.SQRT1_2]);
  });

  it('keeps sideways moves level, and up and down along the world', () => {
    expectVector(flyDirection(moves('flyRight'), 0, 1), [1, 0, 0]);
    expectVector(flyDirection(moves('flyUp'), 1, 1), [0, 1, 0]);
  });

  it('goes no faster along a diagonal', () => {
    expectVector(flyDirection(moves('flyForward', 'flyRight'), 0, 0), [Math.SQRT1_2, 0, -Math.SQRT1_2]);
  });

  it('counts a move once, even when two of its keys are held', () => {
    expectVector(flyDirection(moves('flyForward', 'flyForward', 'flyRight'), 0, 0), [Math.SQRT1_2, 0, -Math.SQRT1_2]);
  });

  it('stays still while opposite keys are held together', () => {
    expectVector(flyDirection(moves('flyForward', 'flyBack'), 0.3, 0.2), [0, 0, 0]);
  });

  it('turns the view the way Three.js turns a camera with the same angles', () => {
    for (const [yaw, pitch] of [[0.4, -0.3], [2.5, 0.9], [-1.2, 0.2]]) {
      const view = new THREE.Euler(pitch, yaw, 0, 'YXZ');
      expectVector(flyDirection(moves('flyForward'), yaw, pitch), new THREE.Vector3(0, 0, -1).applyEuler(view).toArray());
      expectVector(flyDirection(moves('flyRight'), yaw, pitch), new THREE.Vector3(1, 0, 0).applyEuler(view).toArray());
    }
  });
});

describe('turn', () => {
  it('turns the view right and down as the mouse moves right and down', () => {
    const { yaw, pitch } = turn(0, 0, 10, 10);
    expect(yaw).toBeLessThan(0);
    expect(pitch).toBeLessThan(0);
  });

  it('stops short of looking straight up or down', () => {
    expect(turn(0, 0, 0, -100000).pitch).toBeLessThan(Math.PI / 2);
    expect(turn(0, 0, 0, 100000).pitch).toBeGreaterThan(-Math.PI / 2);
  });
});

describe('slide', () => {
  const unit = (v: Vec3): Vec3 => {
    const length = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / length, v[1] / length, v[2] / length];
  };

  it('follows the mouse: right and up as it moves right and up', () => {
    const [x, y, z] = slide(0, 10, -10, 1);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0);
    expect(z).toBeCloseTo(0);
  });

  it('stays still while the mouse does', () => {
    expectVector(slide(0.7, 0, 0, 3), [0, 0, 0]);
  });

  it('goes sideways and up as the flying keys do, whichever way the view looks', () => {
    for (const [yaw, pitch] of [[0, 0], [Math.PI / 2, 0.5], [-2.1, -0.8]]) {
      expectVector(unit(slide(yaw, 10, 0, 1)), flyDirection(moves('flyRight'), yaw, pitch));
      expectVector(unit(slide(yaw, 0, -10, 1)), flyDirection(moves('flyUp'), yaw, pitch));
    }
  });

  it('goes further the faster the flight', () => {
    const slow = slide(0.3, 5, 7, 1);
    const fast = slide(0.3, 5, 7, 2);
    expectVector(fast, [slow[0] * 2, slow[1] * 2, slow[2] * 2]);
  });
});

describe('changeSpeed', () => {
  it('speeds up as the wheel turns forward, and slows down as it turns back', () => {
    expect(changeSpeed(1, -100)).toBeGreaterThan(1);
    expect(changeSpeed(1, 100)).toBeLessThan(1);
    expect(changeSpeed(changeSpeed(1, -100), 100)).toBeCloseTo(1);
  });

  it('stays within its limits', () => {
    let speed = FLY_SPEED.start;
    for (let i = 0; i < 100; i++) speed = changeSpeed(speed, -1);
    expect(speed).toBe(FLY_SPEED.max);
    for (let i = 0; i < 100; i++) speed = changeSpeed(speed, 1);
    expect(speed).toBe(FLY_SPEED.min);
  });
});

describe('savedSpeed', () => {
  it('reads back a saved speed', () => {
    expect(savedSpeed('2.5')).toBe(2.5);
  });

  it('keeps a saved speed within the limits', () => {
    expect(savedSpeed('50')).toBe(FLY_SPEED.max);
    expect(savedSpeed('0.01')).toBe(FLY_SPEED.min);
  });

  it('starts at the usual speed when nothing usable was saved', () => {
    for (const saved of [null, '', 'fast', '0', '-2', 'Infinity']) expect(savedSpeed(saved)).toBe(FLY_SPEED.start);
  });
});
