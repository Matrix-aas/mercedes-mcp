// packages/cbf-core/src/binary-reader.ts
// Port of reference/CaesarSuite/Caesar/CaesarReader.cs

const textDecoder = new TextDecoder("utf-8");

/** Error thrown when parsing a CBF fails, annotated with file name and the failing cursor position. */
export class CbfParseError extends Error {
  constructor(message: string, readonly fileName?: string, readonly position?: number, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CbfParseError";
  }
}

/** LSB-first bitflag register. Mirrors C#'s `ref ulong bitflags` + CheckAndAdvanceBitflag. */
export class Bitflags {
  constructor(public value: number) {}
  /** Test bit 0, then shift right. */
  next(): boolean {
    const set = (this.value & 1) > 0;
    this.value = Math.floor(this.value / 2); // >>> 1 but safe past 31 bits
    return set;
  }
}

export class BinaryReader {
  readonly view: DataView;
  position = 0;
  constructor(public readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  seek(pos: number) { this.position = pos; }
  readUInt8(): number { return this.view.getUint8(this.position++); }
  readInt8(): number { return this.view.getInt8(this.position++); }
  readUInt16(): number { const v = this.view.getUint16(this.position, true); this.position += 2; return v; }
  readInt16(): number { const v = this.view.getInt16(this.position, true); this.position += 2; return v; }
  readUInt32(): number { const v = this.view.getUint32(this.position, true); this.position += 4; return v; }
  readInt32(): number { const v = this.view.getInt32(this.position, true); this.position += 4; return v; }
  readFloat32(): number { const v = this.view.getFloat32(this.position, true); this.position += 4; return v; }
  /** Read `n` bytes. Throws (rather than silently clamping) when the read runs past the buffer. */
  readBytes(n: number): Uint8Array {
    if (this.position + n > this.bytes.length) {
      throw new RangeError(`readBytes out of range: position=${this.position} n=${n} bufferLength=${this.bytes.length}`);
    }
    const s = this.bytes.subarray(this.position, this.position + n);
    this.position += n;
    return s;
  }

  /** Read a null-terminated UTF-8 string at (offset + virtualBase), then restore the cursor. */
  readStringAt(offset: number, virtualBase: number): string {
    const saved = this.position;
    let p = offset + virtualBase;
    const start = p;
    while (p < this.bytes.length && this.bytes[p] !== 0) p++; // bound guard: corrupt offset -> clean stop, not a hang
    const s = textDecoder.decode(this.bytes.subarray(start, p));
    this.position = saved;
    return s;
  }

  // ---- bitflag-gated reads (consume one flag bit; read only if set) ----
  readBitflagInt32(f: Bitflags, dflt = 0): number { return f.next() ? this.readInt32() : dflt; }
  readBitflagUInt32(f: Bitflags, dflt = 0): number { return f.next() ? this.readUInt32() : dflt; }
  readBitflagInt16(f: Bitflags, dflt = 0): number { return f.next() ? this.readInt16() : dflt; }
  readBitflagUInt16(f: Bitflags, dflt = 0): number { return f.next() ? this.readUInt16() : dflt; }
  readBitflagUInt8(f: Bitflags, dflt = 0): number { return f.next() ? this.readUInt8() : dflt; }
  /** DELIBERATE: raw signed byte (reference uses ReadChar/UTF-8; we read one byte). */
  readBitflagInt8(f: Bitflags, dflt = 0): number { return f.next() ? this.readInt8() : dflt; }
  readBitflagFloat(f: Bitflags, dflt = 0): number { return f.next() ? this.readFloat32() : dflt; }
  /** Read int32 offset, then a null-terminated string at offset+virtualBase. */
  readBitflagString(f: Bitflags, virtualBase: number): string | null {
    if (!f.next()) return null;
    const offset = this.readInt32();
    return this.readStringAt(offset, virtualBase);
  }
  /** Read int32 offset, then `size` bytes at offset+virtualBase. */
  readBitflagDump(f: Bitflags, size: number, virtualBase: number): Uint8Array {
    if (!f.next()) return new Uint8Array(0);
    const offset = this.readInt32();
    const saved = this.position;
    this.position = offset + virtualBase;
    const out = this.readBytes(size).slice(); // copy: dumps are retained in the model; don't alias the file buffer
    this.position = saved;
    return out;
  }
}
