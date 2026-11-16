import { describe, expect, it } from 'vitest';
import { truncateWav, wavDurationMs } from '../../src/modules/speech/providers/mock-speech.provider.js';

/** WAV PCM 16 kHz mono 16-bit, `seconds` giây im lặng */
function wav(seconds: number): Buffer {
  const rate = 16000;
  const data = Buffer.alloc(Math.round(seconds * rate) * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

describe('Đợt 1 (S194) – cắt WAV theo thời gian nói khi không có ffmpeg', () => {
  it('cắt còn maxMs đầu, cập nhật kích thước RIFF/data; ngắn hơn hoặc không phải WAV → giữ nguyên', () => {
    const long = wav(10);
    const cut = truncateWav(long, 4_000);
    expect(wavDurationMs(cut)).toBe(4_000);
    expect(cut.readUInt32LE(4)).toBe(cut.length - 8);
    expect(cut.readUInt32LE(40)).toBe(cut.length - 44);
    expect(cut.length % 2).toBe(0);
    const short = wav(2);
    expect(truncateWav(short, 4_000)).toBe(short);
    const notWav = Buffer.from('OggS not a wav file');
    expect(truncateWav(notWav, 1_000)).toBe(notWav);
  });
});
