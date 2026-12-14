import { presetName } from './materials';
import type { UnwrappedMesh } from './unwrap';

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126;
const UNSIGNED_INT = 5125;
const TRIANGLES = 4;
const LINEAR = 9729;
const LINEAR_MIPMAP_LINEAR = 9987;
const CLAMP_TO_EDGE = 33071;

/**
 * Packs an unwrapped mesh and its textures, PNG images (see bakeTextures), into a binary glTF 2.0
 * file (.glb): one scene, one node, and one mesh, with a primitive for each of its materials, all
 * colored by the texture, and shaded by the normal map when there is one. The primitives share the
 * vertices; the binary chunk holds the positions, the normals, the places in the texture, the
 * indices, one material's after the other, the image, then the tangents and the normal map.
 */
export function exportGlb(
  mesh: UnwrappedMesh,
  name: string,
  texture: Uint8Array,
  normalTexture: Uint8Array | null = null,
): Uint8Array<ArrayBuffer> {
  const vertexCount = mesh.positions.length / 3;
  if (vertexCount === 0 || mesh.indices.length === 0) {
    throw new Error('Nothing to export: the character is empty.');
  }
  // The binary chunk, block after block, each padded to a multiple of 4 bytes.
  const blocks: Uint8Array[] = [];
  const bufferViews: { buffer: 0; byteOffset: number; byteLength: number; target?: number }[] = [];
  const addView = (bytes: Uint8Array, target?: number) => {
    const byteOffset = blocks.reduce((sum, block) => sum + block.length, 0);
    bufferViews.push({ buffer: 0, byteOffset, byteLength: bytes.length, ...(target && { target }) });
    blocks.push(padTo4(bytes, 0));
    return bufferViews.length - 1;
  };
  addView(littleEndian(mesh.positions), ARRAY_BUFFER);
  addView(littleEndian(mesh.normals), ARRAY_BUFFER);
  addView(littleEndian(mesh.uvs), ARRAY_BUFFER);
  const indexView = addView(littleEndian(mesh.indices), ELEMENT_ARRAY_BUFFER);
  const images = [{ bufferView: addView(texture), mimeType: 'image/png' }];
  const accessors: object[] = [
    { bufferView: 0, componentType: FLOAT, count: vertexCount, type: 'VEC3', ...extent(mesh.positions) },
    { bufferView: 1, componentType: FLOAT, count: vertexCount, type: 'VEC3' },
    { bufferView: 2, componentType: FLOAT, count: vertexCount, type: 'VEC2' },
    ...mesh.materials.map(({ start, count }) => ({
      bufferView: indexView,
      byteOffset: start * 4,
      componentType: UNSIGNED_INT,
      count,
      type: 'SCALAR',
    })),
  ];
  const attributes: Record<string, number> = { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 };
  if (normalTexture) {
    // The normal map is drawn in the directions of the tangents, which a viewer could not guess.
    attributes.TANGENT = accessors.length;
    accessors.push({ bufferView: addView(littleEndian(mesh.tangents), ARRAY_BUFFER), componentType: FLOAT, count: vertexCount, type: 'VEC4' });
    images.push({ bufferView: addView(normalTexture), mimeType: 'image/png' });
  }
  const binLength = blocks.reduce((sum, block) => sum + block.length, 0);

  const json = {
    asset: { version: '2.0', generator: 'Golem' },
    scene: 0,
    scenes: [{ name, nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [
      {
        name,
        primitives: mesh.materials.map((_, m) => ({ attributes, indices: 3 + m, material: m, mode: TRIANGLES })),
      },
    ],
    // White, so that the texture shows as it is.
    materials: mesh.materials.map(({ roughness, metalness }) => ({
      name: presetName({ roughness, metalness }) ?? 'Custom',
      pbrMetallicRoughness: {
        baseColorFactor: [1, 1, 1, 1],
        baseColorTexture: { index: 0 },
        metallicFactor: metalness,
        roughnessFactor: roughness,
      },
      ...(normalTexture && { normalTexture: { index: 1 } }),
    })),
    textures: images.map((_, i) => ({ source: i, sampler: 0 })),
    // Blended between texels and shrunk smoothly; the charts' gutters keep their neighbors out.
    samplers: [{ magFilter: LINEAR, minFilter: LINEAR_MIPMAP_LINEAR, wrapS: CLAMP_TO_EDGE, wrapT: CLAMP_TO_EDGE }],
    images,
    buffers: [{ byteLength: binLength }],
    bufferViews,
    accessors,
  };
  const jsonChunk = padTo4(new TextEncoder().encode(JSON.stringify(json)), 0x20);

  const total = 12 + 8 + jsonChunk.length + 8 + binLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonChunk.length, true);
  view.setUint32(16, CHUNK_JSON, true);
  out.set(jsonChunk, 20);
  let offset = 20 + jsonChunk.length;
  view.setUint32(offset, binLength, true);
  view.setUint32(offset + 4, CHUNK_BIN, true);
  offset += 8;
  for (const block of blocks) {
    out.set(block, offset);
    offset += block.length;
  }
  return out;
}

/** The values' bytes, little-endian as glTF wants whatever the machine, hence DataView rather than the arrays' own bytes. */
function littleEndian(values: Float32Array | Uint32Array): Uint8Array {
  const bytes = new Uint8Array(values.length * 4);
  const view = new DataView(bytes.buffer);
  const isFloat = values instanceof Float32Array;
  values.forEach((value, i) => (isFloat ? view.setFloat32(4 * i, value, true) : view.setUint32(4 * i, value, true)));
  return bytes;
}

function extent(positions: Float32Array): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    min[axis] = Math.min(min[axis], positions[i]);
    max[axis] = Math.max(max[axis], positions[i]);
  }
  return { min, max };
}

function padTo4(bytes: Uint8Array, fill: number): Uint8Array {
  const padded = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill);
  padded.set(bytes);
  return padded;
}
