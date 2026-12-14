import { describe, expect, it } from 'vitest';
import { starterCharacter, updatePart } from '../src/core/character';
import { exportGlb } from '../src/core/gltf';
import { emptyMesh, meshCharacter } from '../src/core/mesher';
import { unwrap } from '../src/core/unwrap';

/** Splits a .glb file into its header, its JSON and its binary chunk. */
function readGlb(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLength = view.getUint32(12, true);
  const binStart = 20 + jsonLength;
  const binLength = view.getUint32(binStart, true);
  return {
    magic: view.getUint32(0, true),
    version: view.getUint32(4, true),
    length: view.getUint32(8, true),
    jsonLength,
    jsonType: view.getUint32(16, true),
    json: JSON.parse(new TextDecoder().decode(bytes.subarray(20, binStart))),
    binLength,
    binType: view.getUint32(binStart + 4, true),
    bin: new DataView(bytes.buffer, bytes.byteOffset + binStart + 8, binLength),
  };
}

describe('exportGlb', () => {
  const mesh = unwrap(meshCharacter(starterCharacter(), 32));
  // Any bytes will do: exportGlb stores the image as it is. Five of them need padding to 4.
  const texture = Uint8Array.from([137, 80, 78, 71, 13]);
  const bytes = exportGlb(mesh, 'Golem', texture);
  const glb = readGlb(bytes);
  const vertexCount = mesh.positions.length / 3;

  it('writes a glTF 2.0 binary header and two aligned chunks', () => {
    expect(glb.magic).toBe(0x46546c67);
    expect(glb.version).toBe(2);
    expect(glb.length).toBe(bytes.length);
    expect(glb.jsonType).toBe(0x4e4f534a);
    expect(glb.binType).toBe(0x004e4942);
    expect(glb.jsonLength % 4).toBe(0);
    expect(glb.binLength % 4).toBe(0);
    expect(20 + glb.jsonLength + 8 + glb.binLength).toBe(bytes.length);
  });

  it('describes the mesh in its JSON', () => {
    const { json } = glb;
    expect(json.asset.version).toBe('2.0');
    expect(json.nodes[0].name).toBe('Golem');
    expect(json.buffers[0].byteLength).toBe(glb.binLength);
    expect(json.accessors.map((a: { count: number }) => a.count)).toEqual([vertexCount, vertexCount, vertexCount, mesh.indices.length]);
    expect(json.meshes[0].primitives[0].attributes).toEqual({ POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 });
    expect(json.accessors[2].type).toBe('VEC2');
  });

  it('gives the exact bounds of the positions', () => {
    const [position] = glb.json.accessors;
    for (let axis = 0; axis < 3; axis++) {
      const values = mesh.positions.filter((_, i) => i % 3 === axis);
      expect(position.min[axis]).toBe(Math.min(...values));
      expect(position.max[axis]).toBe(Math.max(...values));
    }
  });

  it('stores the positions, normals, places in the texture and indices where the buffer views say', () => {
    const [positions, normals, uvs, indices] = glb.json.bufferViews;
    expect(glb.bin.getFloat32(positions.byteOffset + 4, true)).toBe(mesh.positions[1]);
    expect(glb.bin.getFloat32(normals.byteOffset + 8, true)).toBe(mesh.normals[2]);
    expect(glb.bin.getFloat32(uvs.byteOffset + 12, true)).toBe(mesh.uvs[3]);
    const last = mesh.indices.length - 1;
    expect(glb.bin.getUint32(indices.byteOffset + 4 * last, true)).toBe(mesh.indices[last]);
  });

  it('colors the mesh with its texture alone, under a white material', () => {
    const { json, bin } = glb;
    expect(json.materials[0].pbrMetallicRoughness).toMatchObject({ baseColorFactor: [1, 1, 1, 1], baseColorTexture: { index: 0 } });
    expect(json.textures).toEqual([{ source: 0, sampler: 0 }]);
    expect(json.images).toEqual([{ bufferView: 4, mimeType: 'image/png' }]);
    const image = json.bufferViews[4];
    expect(image.byteLength).toBe(texture.length);
    expect(image.target).toBeUndefined();
    expect(new Uint8Array(bin.buffer, bin.byteOffset + image.byteOffset, image.byteLength)).toEqual(texture);
    // Vertex colors would tint the texture.
    expect(json.meshes[0].primitives[0].attributes.COLOR_0).toBeUndefined();
    // No relief, so no normal map, nor tangents for it.
    expect(json.materials[0].normalTexture).toBeUndefined();
    expect(json.meshes[0].primitives[0].attributes.TANGENT).toBeUndefined();
  });

  it('adds the normal map and the tangents it is drawn along, when there is one', () => {
    const normalTexture = Uint8Array.from([137, 80, 78, 71, 13, 10]);
    const { json, bin } = readGlb(exportGlb(mesh, 'Golem', texture, normalTexture));
    expect(json.materials[0].normalTexture).toEqual({ index: 1 });
    expect(json.textures).toEqual([
      { source: 0, sampler: 0 },
      { source: 1, sampler: 0 },
    ]);
    const image = json.bufferViews[json.images[1].bufferView];
    expect(new Uint8Array(bin.buffer, bin.byteOffset + image.byteOffset, image.byteLength)).toEqual(normalTexture);
    const tangent = json.accessors[json.meshes[0].primitives[0].attributes.TANGENT];
    expect(tangent).toMatchObject({ componentType: 5126, count: vertexCount, type: 'VEC4' });
    const tangents = json.bufferViews[tangent.bufferView];
    expect(tangents.byteLength).toBe(vertexCount * 16);
    expect(bin.getFloat32(tangents.byteOffset + 4 * 7, true)).toBe(mesh.tangents[7]);
    // Every block of the binary chunk starts on a multiple of 4 bytes, and fits in it.
    for (const view of json.bufferViews) {
      expect(view.byteOffset % 4).toBe(0);
      expect(view.byteOffset + view.byteLength).toBeLessThanOrEqual(json.buffers[0].byteLength);
    }
  });

  it('writes a primitive for each material, sharing the vertices', () => {
    // The head is metal, the arms a material of their own.
    let golem = updatePart(starterCharacter(), 'part-2', { roughness: 0.3, metalness: 1 });
    golem = updatePart(golem, 'part-3', { roughness: 0.5, metalness: 0.2 });
    const m = unwrap(meshCharacter(golem, 32));
    const { json, bin } = readGlb(exportGlb(m, 'Golem', texture));
    expect(json.materials.map((x: { name: string }) => x.name)).toEqual(['Clay', 'Metal', 'Custom']);
    expect(json.materials[1].pbrMetallicRoughness).toMatchObject({ metallicFactor: 1, roughnessFactor: 0.3 });
    const primitives = json.meshes[0].primitives;
    expect(primitives).toHaveLength(3);
    m.materials.forEach(({ start, count }, i) => {
      expect(primitives[i]).toMatchObject({ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, material: i });
      expect(json.materials[i].pbrMetallicRoughness.baseColorTexture).toEqual({ index: 0 });
      const accessor = json.accessors[primitives[i].indices];
      expect(accessor).toMatchObject({ bufferView: 3, byteOffset: 4 * start, count });
      const at = json.bufferViews[3].byteOffset + accessor.byteOffset;
      expect(bin.getUint32(at, true)).toBe(m.indices[start]);
      expect(bin.getUint32(at + 4 * (count - 1), true)).toBe(m.indices[start + count - 1]);
    });
  });

  it('refuses to export an empty mesh', () => {
    expect(() => exportGlb(unwrap(emptyMesh()), 'Nothing', texture)).toThrow(/Nothing to export/);
  });
});
