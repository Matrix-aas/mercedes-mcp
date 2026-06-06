// packages/cbf-core/src/bit-utility.ts
// Port of reference/CaesarSuite/Caesar/BitUtility.cs (Caesar-specific bit ops only).

/** Expand bytes into an array of 0/1 bits. Little-endian = LSB first within each byte. */
export function byteArrayToBitArray(input: Uint8Array, littleEndian = true): Uint8Array {
  const out = new Uint8Array(input.length * 8);
  let idx = 0;
  for (const byte of input) {
    if (littleEndian) {
      for (let i = 0; i < 8; i++) out[idx++] = (byte & (1 << i)) !== 0 ? 1 : 0;
    } else {
      for (let i = 7; i >= 0; i--) out[idx++] = (byte & (1 << i)) !== 0 ? 1 : 0;
    }
  }
  return out;
}

/** Pack a 0/1 bit array back into bytes. Bits must be byte-aligned. */
export function bitArrayToByteArray(bits: Uint8Array, littleEndian = true): Uint8Array {
  if (bits.length % 8 !== 0) throw new Error("Bits must be byte-aligned");
  const out = new Uint8Array(bits.length / 8);
  let working = 0;
  let arrayIndex = 0;
  for (let i = 0; i < bits.length; i++) {
    if (littleEndian) {
      working >>= 1;
      working |= bits[i] ? 0x80 : 0;
    } else {
      working <<= 1;
      working |= bits[i] ? 1 : 0;
    }
    if (i % 8 === 7) {
      out[arrayIndex++] = working & 0xff;
      working = 0;
    }
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array, spaced = false): string {
  const parts = Array.from(bytes, (b) => b.toString(16).padStart(2, "0").toUpperCase());
  return parts.join(spaced ? " " : "");
}

export function bytesFromHex(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, "");
  if (clean.length % 2 !== 0) throw new Error("Hex string must have an even number of digits");
  // Validate explicitly: parseInt would silently turn non-hex into NaN -> 0, masking bad input.
  if (!/^[0-9a-fA-F]*$/.test(clean)) throw new Error("Hex string contains non-hex characters");
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}
