// μ-law decoding lookup table — converts G.711 μ-law byte → 16-bit signed PCM sample
// (Built once at module load.)
const MULAW_TO_PCM = new Int16Array(256);
{
  for (let i = 0; i < 256; i++) {
    const muVal = ~i & 0xff;
    const sign = muVal & 0x80;
    const exponent = (muVal >> 4) & 0x07;
    const mantissa = muVal & 0x0f;
    let sample = ((mantissa << 3) + 0x84) << exponent;
    sample -= 0x84;
    MULAW_TO_PCM[i] = sign ? -sample : sample;
  }
}

/** Decode a μ-law byte buffer into 16-bit signed PCM (little endian). */
export function mulawToPcm16(mulaw: Buffer): Buffer {
  const out = Buffer.alloc(mulaw.length * 2);
  for (let i = 0; i < mulaw.length; i++) {
    out.writeInt16LE(MULAW_TO_PCM[mulaw[i]!]!, i * 2);
  }
  return out;
}

/** Build a complete WAV file (header + PCM data) at the given sample rate. */
export function buildWav(pcm16: Buffer, sampleRate = 8000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcm16.length;
  const header = Buffer.alloc(44);
  let p = 0;
  header.write("RIFF", p); p += 4;
  header.writeUInt32LE(36 + dataSize, p); p += 4;
  header.write("WAVE", p); p += 4;
  header.write("fmt ", p); p += 4;
  header.writeUInt32LE(16, p); p += 4;             // fmt chunk size
  header.writeUInt16LE(1, p); p += 2;              // PCM
  header.writeUInt16LE(numChannels, p); p += 2;
  header.writeUInt32LE(sampleRate, p); p += 4;
  header.writeUInt32LE(byteRate, p); p += 4;
  header.writeUInt16LE(blockAlign, p); p += 2;
  header.writeUInt16LE(bitsPerSample, p); p += 2;
  header.write("data", p); p += 4;
  header.writeUInt32LE(dataSize, p);
  return Buffer.concat([header, pcm16]);
}
