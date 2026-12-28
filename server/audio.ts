import fs from 'node:fs';

// EBML header ID for Matroska/WebM. Some browser MediaRecorder builds emit a
// first data chunk whose first byte (0x1A) is clipped, producing a file that
// starts with 45 DF A3. Gemini rejects those as "empty, corrupted, or malformed".
const EBML_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);

export function repairAudioBuffer(buf: Buffer, mimeType?: string | null): Buffer {
  if (buf.length < 4) return buf;
  if (buf[0] === EBML_MAGIC[0] && buf[1] === EBML_MAGIC[1] && buf[2] === EBML_MAGIC[2] && buf[3] === EBML_MAGIC[3]) {
    return buf;
  }
  const looksLikeClippedWebm =
    buf[0] === EBML_MAGIC[1] && buf[1] === EBML_MAGIC[2] && buf[2] === EBML_MAGIC[3];
  const isWebm = (mimeType || '').toLowerCase().includes('webm');
  if (looksLikeClippedWebm && (isWebm || buf[3] === 0x9f || buf[3] === 0xa0)) {
    return Buffer.concat([EBML_MAGIC.subarray(0, 1), buf]);
  }
  return buf;
}

export function readAudioFile(filePath: string, mimeType?: string | null): Buffer {
  return repairAudioBuffer(fs.readFileSync(filePath), mimeType);
}

export function repairAudioFileOnDisk(filePath: string, mimeType?: string | null): boolean {
  const buf = fs.readFileSync(filePath);
  const fixed = repairAudioBuffer(buf, mimeType);
  if (fixed.length === buf.length) return false;
  fs.writeFileSync(filePath, fixed);
  return true;
}
