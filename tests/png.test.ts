import { describe, expect, it } from 'vitest';
import { crc32, encodePng, type RgbImage } from '../src/core/png';

/** Reads back an 8-bit RGB PNG, checking each chunk's checksum on the way. */
async function decodePng(bytes: Uint8Array) {
  expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: { type: string; data: Uint8Array }[] = [];
  for (let offset = 8; offset < bytes.length; ) {
    const length = view.getUint32(offset);
    const type = new TextDecoder().decode(bytes.subarray(offset + 4, offset + 8));
    expect(view.getUint32(offset + 8 + length)).toBe(crc32(bytes.subarray(offset + 4, offset + 8 + length)));
    chunks.push({ type, data: bytes.subarray(offset + 8, offset + 8 + length) });
    offset += 12 + length;
  }
  expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'IDAT', 'IEND']);
  const header = new DataView(chunks[0].data.buffer, chunks[0].data.byteOffset, 13);
  const [width, height] = [header.getUint32(0), header.getUint32(4)];
  expect([...chunks[0].data.subarray(8)]).toEqual([8, 2, 0, 0, 0]);
  const stream = new Blob([chunks[1].data.slice()]).stream().pipeThrough(new DecompressionStream('deflate'));
  const rows = new Uint8Array(await new Response(stream).arrayBuffer());
  const stride = width * 3;
  expect(rows.length).toBe((stride + 1) * height);
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    expect(rows[y * (stride + 1)]).toBe(1); // "Sub"
    for (let i = 0; i < stride; i++) {
      pixels[y * stride + i] = rows[y * (stride + 1) + 1 + i] + (i >= 3 ? pixels[y * stride + i - 3] : 0);
    }
  }
  return { width, height, pixels };
}

describe('encodePng', () => {
  it('checks chunks as PNG does', () => {
    // The checksum every PNG ends with, that of the empty IEND chunk.
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
  });

  it('writes an image that reads back the same', async () => {
    const image: RgbImage = { width: 5, height: 3, pixels: Uint8Array.from({ length: 45 }, (_, i) => (i * 97) % 256) };
    expect(await decodePng(await encodePng(image))).toEqual(image);
  });

  it('compresses a plain image to almost nothing', async () => {
    const image: RgbImage = { width: 256, height: 256, pixels: new Uint8Array(256 * 256 * 3).fill(200) };
    expect((await encodePng(image)).length).toBeLessThan(1000);
  });
});
