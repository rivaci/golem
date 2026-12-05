import { presetName } from './materials';
import type { Mesh } from './mesher';

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"
const CHUNK_BIN = 0x004e4942; // "BIN\0"
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;
const FLOAT = 5126;
const UNSIGNED_INT = 5125;
const TRIANGLES = 4;

/**
 * Packs a mesh into a binary glTF 2.0 file (.glb): one scene, one node, and one mesh, colored per
 * vertex, with a primitive for each of its materials. The primitives share the vertices; the
 * binary chunk holds the positions, the normals, the colors, then the indices, one material's
 * after the other.
 */
export function exportGlb(mesh: Mesh, name: string): Uint8Array<ArrayBuffer> {
  const vertexCount = mesh.positions.length / 3;
  if (vertexCount === 0 || mesh.indices.length === 0) {
    throw new Error('Nothing to export: the character is empty.');
  }
  const vectorBytes = vertexCount * 3 * 4; // positions, normals and colors alike
  const indexBytes = mesh.indices.length * 4;
  const binLength = 3 * vectorBytes + indexBytes; // each block is a multiple of 4 bytes
  const { min, max } = extent(mesh.positions);

  const json = {
    asset: { version: '2.0', generator: 'Golem' },
    scene: 0,
    scenes: [{ name, nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [
      {
        name,
        primitives: mesh.materials.map((_, m) => ({
          attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 2 },
          indices: 3 + m,
          material: m,
          mode: TRIANGLES,
        })),
      },
    ],
    // White, so that the vertex colors show as they are.
    materials: mesh.materials.map(({ roughness, metalness }) => ({
      name: presetName({ roughness, metalness }) ?? 'Custom',
      pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: metalness, roughnessFactor: roughness },
    })),
    buffers: [{ byteLength: binLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: vectorBytes, target: ARRAY_BUFFER },
      { buffer: 0, byteOffset: vectorBytes, byteLength: vectorBytes, target: ARRAY_BUFFER },
      { buffer: 0, byteOffset: 2 * vectorBytes, byteLength: vectorBytes, target: ARRAY_BUFFER },
      { buffer: 0, byteOffset: 3 * vectorBytes, byteLength: indexBytes, target: ELEMENT_ARRAY_BUFFER },
    ],
    accessors: [
      { bufferView: 0, componentType: FLOAT, count: vertexCount, type: 'VEC3', min, max },
      { bufferView: 1, componentType: FLOAT, count: vertexCount, type: 'VEC3' },
      { bufferView: 2, componentType: FLOAT, count: vertexCount, type: 'VEC3' },
      ...mesh.materials.map(({ start, count }) => ({
        bufferView: 3,
        byteOffset: start * 4,
        componentType: UNSIGNED_INT,
        count,
        type: 'SCALAR',
      })),
    ],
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
  // glTF is little-endian whatever the machine, hence DataView rather than copying the arrays.
  for (const value of mesh.positions) {
    view.setFloat32(offset, value, true);
    offset += 4;
  }
  for (const value of mesh.normals) {
    view.setFloat32(offset, value, true);
    offset += 4;
  }
  for (const value of mesh.colors) {
    view.setFloat32(offset, value, true);
    offset += 4;
  }
  for (const value of mesh.indices) {
    view.setUint32(offset, value, true);
    offset += 4;
  }
  return out;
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
