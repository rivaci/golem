import { isHexColor, shade } from './color';
import { DEFAULT_MATERIAL } from './materials';
import { PATTERN_KINDS, type PatternKind } from './patterns';
import { isVec3, type Axis, type Vec3 } from './vec3';

/** A capsule points anywhere through its two ends; the other shapes are placed by their center, aligned with the axes. */
export type Shape =
  | { kind: 'sphere'; center: Vec3; radius: number }
  /** `radius` is its radius at end a, `radiusB` at end b: a capsule can taper from one end to the other. */
  | { kind: 'capsule'; a: Vec3; b: Vec3; radius: number; radiusB: number }
  /** `radii` are its half-widths along X, Y and Z. */
  | { kind: 'ellipsoid'; center: Vec3; radii: Vec3 }
  /** `size` is its width, height and depth; `rounding` the radius of its rounded edges. */
  | { kind: 'box'; center: Vec3; size: Vec3; rounding: number }
  /** A ring whose hole runs along `axis`: `radius` reaches the middle of its tube, `tube` is the tube's radius. */
  | { kind: 'torus'; center: Vec3; axis: Axis; radius: number; tube: number };

export type ShapeKind = Shape['kind'];

export interface Part {
  id: string;
  name: string;
  shape: Shape;
  /** Width of the band over which this part melts into the parts listed before it (0 = sharp crease). */
  blend: number;
  /** Carved out of the parts listed before it, instead of added to them: its blend then rounds the rim. */
  carve: boolean;
  /** Also adds a copy reflected across the X = 0 plane, for left/right symmetry. */
  mirror: boolean;
  /** Left out of the surface: neither shown nor exported. */
  hidden: boolean;
  /** Cannot be clicked or dragged in the 3D view, only edited from the panel. */
  locked: boolean;
  /** Its color, as `#rrggbb`: it mixes with the colors of the parts it melts into, across the blend. */
  color: string;
  /** How rough its surface is, from 0 (a mirror) to 1 (fully matte). */
  roughness: number;
  /** How metallic it is, from 0 to 1 (see Material). */
  metalness: number;
  /** A pattern made by code that mixes a second color into its own, or none. */
  pattern: Pattern | null;
}

/**
 * Where the pattern's value (see patterns.ts) is 1, the part takes the pattern's color; where it is
 * 0, its own. The pattern moves with the part, and `scale` sets the size of its features, in units.
 */
export interface Pattern {
  kind: PatternKind;
  color: string;
  scale: number;
  /**
   * How deep the pattern's color sinks into the surface, from 0 (flat) to 1 (a quarter of the
   * pattern's size), which the 3D view shows by shading the surface as if it did.
   */
  relief: number;
}

/** How large a new pattern's features are, in units: a fist is about 0.1. */
export const DEFAULT_PATTERN_SCALE = 0.15;
/** How deep a new pattern sinks, and one read from a file saved before patterns had relief. */
export const DEFAULT_RELIEF = 0.5;
/** How deep a pattern of relief 1 sinks its color, as a share of the size of its features. */
const RELIEF_DEPTH = 0.25;

/** How deep a pattern sinks its color into the surface where its value is 1, in units. */
export function reliefDepth(pattern: Pattern): number {
  return pattern.relief * RELIEF_DEPTH * pattern.scale;
}

/**
 * The pattern a part gets when `kind` is picked for it: its own changed to that kind, or a new one
 * in a darker shade of its color. Null for no pattern.
 */
export function choosePattern(part: Part, kind: PatternKind | null): Pattern | null {
  if (kind === null) return null;
  if (part.pattern) return { ...part.pattern, kind };
  return { kind, color: shade(part.color, 0.6), scale: DEFAULT_PATTERN_SCALE, relief: DEFAULT_RELIEF };
}

/** The color of a new part: clay. */
export const DEFAULT_COLOR = '#b59f86';

/** The fields of a part that an edit can change. */
export type PartPatch = Partial<Omit<Part, 'id'>>;

/** A character is an ordered list of parts. Characters are never mutated: every edit returns a new one. */
export interface Character {
  format: 'golem';
  version: 1;
  name: string;
  parts: Part[];
}

export function createCharacter(name = 'Untitled'): Character {
  return { format: 'golem', version: 1, name, parts: [] };
}

/** The character shown on first launch: a stocky golem, about 1.9 units tall, standing on y = 0. */
export function starterCharacter(): Character {
  const parts: Part[] = [
    part('part-1', 'Torso', { kind: 'capsule', a: [0, 0.95, 0], b: [0, 1.35, 0], radius: 0.28, radiusB: 0.28 }, 0, false),
    part('part-2', 'Head', { kind: 'sphere', center: [0, 1.72, 0.02], radius: 0.2 }, 0.1, false),
    part('part-3', 'Arm', { kind: 'capsule', a: [0.3, 1.42, 0], b: [0.6, 0.98, 0.06], radius: 0.09, radiusB: 0.09 }, 0.12, true),
    part('part-4', 'Leg', { kind: 'capsule', a: [0.14, 0.85, 0], b: [0.16, 0.14, 0], radius: 0.12, radiusB: 0.12 }, 0.12, true),
    part('part-5', 'Foot', { kind: 'capsule', a: [0.16, 0.07, -0.02], b: [0.17, 0.07, 0.14], radius: 0.08, radiusB: 0.08 }, 0.06, true),
  ];
  return { format: 'golem', version: 1, name: 'Golem', parts };
}

function part(id: string, name: string, shape: Shape, blend: number, mirror: boolean): Part {
  return { id, name, shape, blend, carve: false, mirror, hidden: false, locked: false, color: DEFAULT_COLOR, ...DEFAULT_MATERIAL, pattern: null };
}

const NEW_SHAPES: Record<ShapeKind, Shape> = {
  sphere: { kind: 'sphere', center: [0, 1.2, 0.35], radius: 0.15 },
  capsule: { kind: 'capsule', a: [0, 1.0, 0.35], b: [0, 1.3, 0.35], radius: 0.08, radiusB: 0.08 },
  ellipsoid: { kind: 'ellipsoid', center: [0, 1.2, 0.35], radii: [0.18, 0.12, 0.1] },
  box: { kind: 'box', center: [0, 1.2, 0.35], size: [0.3, 0.2, 0.16], rounding: 0.03 },
  torus: { kind: 'torus', center: [0, 1.2, 0.35], axis: 'z', radius: 0.12, tube: 0.04 },
};

const KIND_LABELS: Record<ShapeKind, string> = {
  sphere: 'Sphere',
  capsule: 'Capsule',
  ellipsoid: 'Ellipsoid',
  box: 'Box',
  torus: 'Torus',
};

/** Adds a part of the given kind, with default dimensions, in front of the body. */
export function addPart(character: Character, kind: ShapeKind): { character: Character; id: string } {
  const id = nextId(character);
  const label = KIND_LABELS[kind];
  const number = nextNumber(character.parts.map((p) => p.name), new RegExp(`^${label} (\\d+)$`));
  const added = part(id, `${label} ${number}`, structuredClone(NEW_SHAPES[kind]), 0.08, false);
  return { character: { ...character, parts: [...character.parts, added] }, id };
}

/**
 * How far a copy is moved from its original. Left on top of it, the copy would not show,
 * and would only make the original swell by blend / 4 (see smoothMin).
 */
const DUPLICATE_OFFSET: Vec3 = [0.1, 0, 0];

/** Adds a copy of a part right after it in the list, a little to the side. */
export function duplicatePart(character: Character, id: string): { character: Character; id: string } {
  const index = character.parts.findIndex((p) => p.id === id);
  if (index < 0) throw new Error(`Unknown part: ${id}`);
  const original = character.parts[index];
  const copy: Part = {
    ...original,
    id: nextId(character),
    name: `${original.name} copy`,
    shape: moveShape(original.shape, DUPLICATE_OFFSET),
  };
  const parts = [...character.parts.slice(0, index + 1), copy, ...character.parts.slice(index + 1)];
  return { character: { ...character, parts }, id: copy.id };
}

function moveShape(shape: Shape, by: Vec3): Shape {
  const move = (p: Vec3): Vec3 => [p[0] + by[0], p[1] + by[1], p[2] + by[2]];
  return shape.kind === 'capsule'
    ? { ...shape, a: move(shape.a), b: move(shape.b) }
    : { ...shape, center: move(shape.center) };
}

export function updatePart(character: Character, id: string, patch: PartPatch): Character {
  if (!character.parts.some((p) => p.id === id)) throw new Error(`Unknown part: ${id}`);
  return { ...character, parts: character.parts.map((p) => (p.id === id ? { ...p, ...patch } : p)) };
}

export function removePart(character: Character, id: string): Character {
  return { ...character, parts: character.parts.filter((p) => p.id !== id) };
}

/**
 * Moves a part `by` places along the list (negative: towards the start), which changes how
 * the blends stack up. Stops at either end: a part that cannot move leaves the character as it is.
 */
export function movePart(character: Character, id: string, by: number): Character {
  const from = character.parts.findIndex((p) => p.id === id);
  if (from < 0) throw new Error(`Unknown part: ${id}`);
  const to = Math.min(Math.max(from + by, 0), character.parts.length - 1);
  if (to === from) return character;
  const parts = character.parts.filter((p) => p.id !== id);
  parts.splice(to, 0, character.parts[from]);
  return { ...character, parts };
}

function nextId(character: Character): string {
  return `part-${nextNumber(character.parts.map((p) => p.id), /^part-(\d+)$/)}`;
}

/** One more than the highest number captured by `pattern` among `labels`. */
function nextNumber(labels: string[], pattern: RegExp): number {
  let max = 0;
  for (const label of labels) {
    const match = pattern.exec(label);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return max + 1;
}

export function serializeCharacter(character: Character): string {
  return JSON.stringify(character, null, 2);
}

/** Reads a character from JSON, checking every field. Throws an Error that says what is wrong. */
export function parseCharacter(json: string): Character {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('This is not a valid JSON file.');
  }
  if (!isObject(data) || data.format !== 'golem') throw new Error('This is not a Golem character file.');
  if (data.version !== 1) throw new Error(`Unsupported file version: ${String(data.version)}.`);
  if (typeof data.name !== 'string') throw new Error('The character has no name.');
  if (!Array.isArray(data.parts)) throw new Error('The character has no list of parts.');
  const ids = new Set<string>();
  const parts = data.parts.map((p: unknown, i: number) => parsePart(p, `Part ${i + 1}`, ids));
  return { format: 'golem', version: 1, name: data.name, parts };
}

function parsePart(p: unknown, where: string, ids: Set<string>): Part {
  if (!isObject(p)) throw new Error(`${where} is not an object.`);
  if (typeof p.id !== 'string' || p.id === '') throw new Error(`${where} has no id.`);
  if (ids.has(p.id)) throw new Error(`${where} reuses the id "${p.id}".`);
  ids.add(p.id);
  if (typeof p.name !== 'string') throw new Error(`${where} has no name.`);
  if (!isFiniteNumber(p.blend) || p.blend < 0) throw new Error(`${where}: blend must be a number ≥ 0.`);
  if (typeof p.mirror !== 'boolean') throw new Error(`${where}: mirror must be true or false.`);
  // Files saved before parts could carve, be hidden or locked, or have a color or a material, have none of these.
  const { carve = false, hidden = false, locked = false, color = DEFAULT_COLOR } = p;
  const { roughness = DEFAULT_MATERIAL.roughness, metalness = DEFAULT_MATERIAL.metalness } = p;
  if (typeof carve !== 'boolean') throw new Error(`${where}: carve must be true or false.`);
  if (typeof hidden !== 'boolean') throw new Error(`${where}: hidden must be true or false.`);
  if (typeof locked !== 'boolean') throw new Error(`${where}: locked must be true or false.`);
  if (!isHexColor(color)) throw new Error(`${where}: color must be written #rrggbb.`);
  const fraction = (key: string, value: unknown): number => {
    if (!isFiniteNumber(value) || value < 0 || value > 1) throw new Error(`${where}: ${key} must be a number from 0 to 1.`);
    return value;
  };
  const shape = parseShape(p.shape, where);
  return {
    ...part(p.id, p.name, shape, p.blend, p.mirror),
    carve,
    hidden,
    locked,
    color: color.toLowerCase(),
    roughness: fraction('roughness', roughness),
    metalness: fraction('metalness', metalness),
    // Files saved before parts could have a pattern have none.
    pattern: p.pattern === undefined || p.pattern === null ? null : parsePattern(p.pattern, where),
  };
}

function parsePattern(p: unknown, where: string): Pattern {
  if (!isObject(p)) throw new Error(`${where}: pattern must be an object, or null.`);
  if (!PATTERN_KINDS.includes(p.kind as PatternKind)) {
    throw new Error(`${where}: pattern kind must be ${PATTERN_KINDS.map((k) => `"${k}"`).join(', ')}.`);
  }
  if (!isHexColor(p.color)) throw new Error(`${where}: pattern color must be written #rrggbb.`);
  if (!isFiniteNumber(p.scale) || p.scale <= 0) throw new Error(`${where}: pattern scale must be a number > 0.`);
  const relief = p.relief ?? DEFAULT_RELIEF;
  if (!isFiniteNumber(relief) || relief < 0 || relief > 1) throw new Error(`${where}: pattern relief must be a number from 0 to 1.`);
  return { kind: p.kind as PatternKind, color: p.color.toLowerCase(), scale: p.scale, relief };
}

function parseShape(s: unknown, where: string): Shape {
  if (!isObject(s)) throw new Error(`${where} has no shape.`);
  const positive = (key: string): number => {
    const n = s[key];
    if (!isFiniteNumber(n) || n <= 0) throw new Error(`${where}: ${key} must be a number > 0.`);
    return n;
  };
  const center = (): Vec3 => {
    if (!isVec3(s.center)) throw new Error(`${where}: center must be [x, y, z].`);
    return [...s.center];
  };
  const sizes = (key: string): Vec3 => {
    const v = s[key];
    if (!isVec3(v) || v.some((n) => n <= 0)) throw new Error(`${where}: ${key} must be three numbers > 0.`);
    return [...v];
  };
  switch (s.kind) {
    case 'sphere':
      return { kind: 'sphere', center: center(), radius: positive('radius') };
    case 'capsule': {
      const radius = positive('radius');
      if (!isVec3(s.a) || !isVec3(s.b)) throw new Error(`${where}: a and b must be [x, y, z].`);
      // Files saved before capsules could taper have one radius for both ends.
      const radiusB = s.radiusB === undefined ? radius : positive('radiusB');
      return { kind: 'capsule', a: [...s.a], b: [...s.b], radius, radiusB };
    }
    case 'ellipsoid':
      return { kind: 'ellipsoid', center: center(), radii: sizes('radii') };
    case 'box':
      if (!isFiniteNumber(s.rounding) || s.rounding < 0) throw new Error(`${where}: rounding must be a number ≥ 0.`);
      return { kind: 'box', center: center(), size: sizes('size'), rounding: s.rounding };
    case 'torus':
      if (s.axis !== 'x' && s.axis !== 'y' && s.axis !== 'z') throw new Error(`${where}: axis must be "x", "y" or "z".`);
      return { kind: 'torus', center: center(), axis: s.axis, radius: positive('radius'), tube: positive('tube') };
    default:
      throw new Error(`${where}: unknown shape "${String(s.kind)}".`);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}
