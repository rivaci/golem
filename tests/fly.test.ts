import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { changeSpeed, FLY_SPEED, flyDirection, savedSpeed, turn } from '../src/core/fly';
import type { Vec3 } from '../src/core/vec3';

function expectVector(actual: Vec3, expected: Vec3): void {
  for (let i = 0; i < 3; i++) expect(actual[i]).toBeCloseTo(expected[i]);
}

const keys = (...codes: string[]) => new Set(codes);

describe('flyDirection', () => {
  it('stays still without keys, or with keys that are not for flying', () => {
    expectVector(flyDirection(keys(), 0, 0), [0, 0, 0]);
    expectVector(flyDirection(keys('KeyX', 'Space'), 0, 0), [0, 0, 0]);
  });

  it('moves forward, back, left, right, down and up, by where the keys sit on the keyboard', () => {
    // The view looks down -Z. W, A, S, D on a QWERTY keyboard are Z, Q, S, D on an AZERTY one.
    expectVector(flyDirection(keys('KeyW'), 0, 0), [0, 0, -1]);
    expectVector(flyDirection(keys('KeyS'), 0, 0), [0, 0, 1]);
    expectVector(flyDirection(keys('KeyA'), 0, 0), [-1, 0, 0]);
    expectVector(flyDirection(keys('KeyD'), 0, 0), [1, 0, 0]);
    expectVector(flyDirection(keys('KeyQ'), 0, 0), [0, -1, 0]);
    expectVector(flyDirection(keys('KeyE'), 0, 0), [0, 1, 0]);
  });

  it('moves forward where the view looks, up or down included', () => {
    expectVector(flyDirection(keys('KeyW'), Math.PI / 2, 0), [-1, 0, 0]);
    expectVector(flyDirection(keys('KeyW'), 0, Math.PI / 4), [0, Math.SQRT1_2, -Math.SQRT1_2]);
  });

  it('keeps sideways moves level, and up and down along the world', () => {
    expectVector(flyDirection(keys('KeyD'), 0, 1), [1, 0, 0]);
    expectVector(flyDirection(keys('KeyE'), 1, 1), [0, 1, 0]);
  });

  it('goes no faster along a diagonal', () => {
    expectVector(flyDirection(keys('KeyW', 'KeyD'), 0, 0), [Math.SQRT1_2, 0, -Math.SQRT1_2]);
  });

  it('stays still while opposite keys are held together', () => {
    expectVector(flyDirection(keys('KeyW', 'KeyS'), 0.3, 0.2), [0, 0, 0]);
  });

  it('turns the view the way Three.js turns a camera with the same angles', () => {
    for (const [yaw, pitch] of [[0.4, -0.3], [2.5, 0.9], [-1.2, 0.2]]) {
      const view = new THREE.Euler(pitch, yaw, 0, 'YXZ');
      expectVector(flyDirection(keys('KeyW'), yaw, pitch), new THREE.Vector3(0, 0, -1).applyEuler(view).toArray());
      expectVector(flyDirection(keys('KeyD'), yaw, pitch), new THREE.Vector3(1, 0, 0).applyEuler(view).toArray());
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
