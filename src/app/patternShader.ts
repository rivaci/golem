import * as THREE from 'three';
import { linearRgb } from '../core/color';
import { patternAnchor, PIXEL_PATTERNS, type Mesh } from '../core/mesher';
import { PATTERN_KINDS } from '../core/patterns';

/** How deep a pattern of relief 1 sinks its color into the surface, as a share of its size (see Pattern.relief). */
const RELIEF_DEPTH = 0.25;

/**
 * Draws the patterns that the mesh's vertex colors leave out (see Mesh.patterned) at each pixel,
 * in the surface's materials: each pixel works out each pattern at its point, mixes in its color by
 * the part's weight there, blended from the vertices, and shades the surface as if the pattern's
 * color sank into it. The shader repeats patterns.ts in GLSL, to the bit, so that the 3D view shows
 * what the export bakes.
 */
export class PixelPatterns {
  /** Each pattern's settings, one array element per part of Mesh.patterned. */
  private readonly uniforms = {
    patternKind: { value: new Int32Array(PIXEL_PATTERNS) },
    patternAnchor: { value: Array.from({ length: PIXEL_PATTERNS }, () => new THREE.Vector3()) },
    patternInverseScale: { value: new Float32Array(PIXEL_PATTERNS) },
    patternMirror: { value: new Float32Array(PIXEL_PATTERNS) },
    /** The pattern's color less the part's, in linear light: what the pattern adds where it is 1. */
    patternColor: { value: Array.from({ length: PIXEL_PATTERNS }, () => new THREE.Vector3()) },
    /** How deep the pattern's color sinks, in units. */
    patternDepth: { value: new Float32Array(PIXEL_PATTERNS) },
  };
  /** How many vec4 attributes carry the weights: one for each 4 patterns. */
  private groups = 0;

  /** Takes the mesh's patterns, and gives its geometry their weights. */
  update(mesh: Mesh, geometry: THREE.BufferGeometry): void {
    const count = mesh.patterned.length;
    const vertexCount = mesh.positions.length / 3;
    this.groups = Math.ceil(count / 4);
    for (let group = 0; group < this.groups; group++) {
      const weights = new Float32Array(vertexCount * 4);
      for (let v = 0; v < vertexCount; v++) {
        for (let c = 0; c < 4 && 4 * group + c < count; c++) weights[4 * v + c] = mesh.patternWeights[v * count + 4 * group + c];
      }
      geometry.setAttribute(`patternWeights${group}`, new THREE.BufferAttribute(weights, 4));
    }
    const u = this.uniforms;
    mesh.patterned.forEach((part, k) => {
      const pattern = part.pattern!;
      const own = linearRgb(part.color);
      const second = linearRgb(pattern.color);
      u.patternKind.value[k] = PATTERN_KINDS.indexOf(pattern.kind);
      u.patternAnchor.value[k].fromArray(patternAnchor(part));
      u.patternInverseScale.value[k] = 1 / pattern.scale;
      u.patternMirror.value[k] = part.mirror ? 1 : 0;
      u.patternColor.value[k].set(second[0] - own[0], second[1] - own[1], second[2] - own[2]);
      u.patternDepth.value[k] = pattern.relief * RELIEF_DEPTH * pattern.scale;
    });
  }

  /** Makes a material draw the patterns of the last mesh given to update, if it has any. */
  apply(material: THREE.MeshStandardMaterial): void {
    if (this.groups === 0) return;
    material.defines = { ...material.defines, PATTERN_GROUPS: this.groups };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_DECLARATIONS}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${FRAGMENT_DECLARATIONS}`)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT_COLOR}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAGMENT_RELIEF}`);
    };
  }
}

// Up to 4 vec4 attributes and varyings, one for each 4 patterns, to stay within what every GPU allows.
const groupLines = (line: (group: number) => string) =>
  [0, 1, 2, 3].map((group) => (group === 0 ? line(group) : `#if PATTERN_GROUPS > ${group}\n${line(group)}\n#endif`)).join('\n');

const VERTEX_DECLARATIONS = `
varying vec3 vPatternPoint;
${groupLines((g) => `attribute vec4 patternWeights${g};\nvarying vec4 vPatternWeights${g};`)}
`;

const VERTEX_MAIN = `
vPatternPoint = position;
${groupLines((g) => `vPatternWeights${g} = patternWeights${g};`)}
`;

const FRAGMENT_DECLARATIONS = `
varying vec3 vPatternPoint;
${groupLines((g) => `varying vec4 vPatternWeights${g};`)}
uniform int patternKind[${PIXEL_PATTERNS}];
uniform vec3 patternAnchor[${PIXEL_PATTERNS}];
uniform float patternInverseScale[${PIXEL_PATTERNS}];
uniform float patternMirror[${PIXEL_PATTERNS}];
uniform vec3 patternColor[${PIXEL_PATTERNS}];
uniform float patternDepth[${PIXEL_PATTERNS}];

// patterns.ts, in GLSL: the same hash, gradients, octaves and constants, so as to draw the same.
const vec3 PATTERN_GRADIENTS[12] = vec3[12](
  vec3(1, 1, 0), vec3(-1, 1, 0), vec3(1, -1, 0), vec3(-1, -1, 0),
  vec3(1, 0, 1), vec3(-1, 0, 1), vec3(1, 0, -1), vec3(-1, 0, -1),
  vec3(0, 1, 1), vec3(0, -1, 1), vec3(0, 1, -1), vec3(0, -1, -1)
);

// Unsigned arithmetic wraps round as Math.imul does, so the bits come out the same.
uint patternHash(ivec3 c) {
  uvec3 u = uvec3(c);
  uint h = (u.x * 0x27d4eb2du) ^ (u.y * 0x165667b1u) ^ (u.z * 0x9e3779b1u);
  h = (h ^ (h >> 15u)) * 0x85ebca6bu;
  h = (h ^ (h >> 13u)) * 0xc2b2ae35u;
  return h ^ (h >> 16u);
}

float patternNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  ivec3 c = ivec3(i);
  float sum = 0.0;
  for (int n = 0; n < 8; n++) {
    ivec3 d = ivec3(n & 1, (n >> 1) & 1, (n >> 2) & 1);
    vec3 g = PATTERN_GRADIENTS[int(patternHash(c + d) % 12u)];
    vec3 corner = vec3(d);
    vec3 s = mix(1.0 - u, u, corner);
    sum += s.x * s.y * s.z * dot(g, f - corner);
  }
  return sum;
}

float patternFractal(vec3 p) {
  float sum = 0.0;
  float total = 0.0;
  float amplitude = 1.0;
  float frequency = 1.0;
  for (int octave = 0; octave < 4; octave++) {
    sum += amplitude * patternNoise(p * frequency + float(octave) * 17.31);
    total += amplitude;
    amplitude /= 2.0;
    frequency *= 2.0;
  }
  return sum / total;
}

float patternWorley(vec3 p) {
  ivec3 c = ivec3(floor(p));
  float nearest = 1e9;
  for (int dx = -1; dx <= 1; dx++) {
    for (int dy = -1; dy <= 1; dy++) {
      for (int dz = -1; dz <= 1; dz++) {
        ivec3 cell = c + ivec3(dx, dy, dz);
        uint h = patternHash(cell);
        vec3 offset = vec3(float(h & 1023u), float((h >> 10u) & 1023u), float((h >> 20u) & 1023u)) / 1023.0;
        vec3 d = vec3(cell) + offset - p;
        nearest = min(nearest, dot(d, d));
      }
    }
  }
  return sqrt(nearest);
}

float patternValue(int kind, vec3 p) {
  if (kind == ${PATTERN_KINDS.indexOf('noise')}) return clamp(0.5 + 1.5 * patternFractal(p), 0.0, 1.0);
  if (kind == ${PATTERN_KINDS.indexOf('cells')}) return clamp(patternWorley(p), 0.0, 1.0);
  return 0.5 + 0.5 * sin(6.283185307179586 * (p.y + 0.6 * patternFractal(p)));
}
`;

// After the vertex colors: each pattern's color mixed in, and the height of the surface it makes.
const FRAGMENT_COLOR = `
float patternHeight = 0.0;
{
  vec4 patternWeights[4];
${groupLines((g) => `  patternWeights[${g}] = vPatternWeights${g};`)}
  for (int k = 0; k < PATTERN_GROUPS * 4; k++) {
    float w = patternWeights[k / 4][k % 4];
    if (w <= 0.0) continue;
    // As paintOf: in the part's frame, mirrored on the far side of a mirrored part.
    vec3 p = vPatternPoint;
    vec3 anchor = patternAnchor[k];
    if (patternMirror[k] > 0.5 && (anchor.x < 0.0 ? p.x > 0.0 : p.x < 0.0)) p.x = -p.x;
    float t = patternValue(patternKind[k], (p - anchor) * patternInverseScale[k]);
    diffuseColor.rgb += w * t * patternColor[k];
    patternHeight -= w * t * patternDepth[k];
  }
}
`;

// The normal tilted by how fast the height changes across the screen, as bump maps do (Mikkelsen,
// "Bump Mapping Unparametrized Surfaces on the GPU", 2010), with the height worked out above.
const FRAGMENT_RELIEF = `
{
  vec3 dpx = dFdx(-vViewPosition);
  vec3 dpy = dFdy(-vViewPosition);
  vec2 dh = vec2(dFdx(patternHeight), dFdy(patternHeight));
  vec3 r1 = cross(dpy, normal);
  vec3 r2 = cross(normal, dpx);
  float det = dot(dpx, r1) * faceDirection;
  vec3 tilt = sign(det) * (dh.x * r1 + dh.y * r2);
  if (det != 0.0) normal = normalize(abs(det) * normal - tilt);
}
`;
