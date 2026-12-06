/**
 * Reads the one AMF0 shape a recording's data track uses: a string (the handler name) followed by an object whose
 * `payload` member is a string. Every other member is walked past, never kept. A packet this reader cannot follow to
 * the object's end answers `payload: null`; it never throws.
 */

const STRING = 0x02
const OBJECT = 0x03
const NUMBER = 0x00
const BOOLEAN = 0x01
const NULL = 0x05
const ECMA_ARRAY = 0x08
const OBJECT_END = 0x09
const LONG_STRING = 0x0c

class Unreadable extends Error {}

class Reader {
  private at = 0
  private readonly view: DataView
  private readonly bytes: Uint8Array

  constructor(bytes: Uint8Array) {
    this.bytes = bytes
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  private take(length: number): number {
    if (this.at + length > this.bytes.length) throw new Unreadable("packet ends early")
    const start = this.at
    this.at += length
    return start
  }

  byte(): number {
    return this.view.getUint8(this.take(1))
  }

  u16(): number {
    return this.view.getUint16(this.take(2))
  }

  u32(): number {
    return this.view.getUint32(this.take(4))
  }

  skip(length: number): void {
    this.take(length)
  }

  utf8(length: number): string {
    const start = this.take(length)
    return new TextDecoder().decode(this.bytes.subarray(start, start + length))
  }
}

const readMembers = (reader: Reader, visit: (name: string, value: string | null) => void): void => {
  for (;;) {
    const length = reader.u16()
    if (length === 0) {
      if (reader.byte() !== OBJECT_END) throw new Unreadable("object has no end marker")
      return
    }
    const name = reader.utf8(length)
    visit(name, readValue(reader))
  }
}

const readValue = (reader: Reader): string | null => {
  const type = reader.byte()
  switch (type) {
    case STRING:
      return reader.utf8(reader.u16())
    case LONG_STRING:
      return reader.utf8(reader.u32())
    case NUMBER:
      reader.skip(8)
      return null
    case BOOLEAN:
      reader.skip(1)
      return null
    case NULL:
      return null
    case OBJECT:
      readMembers(reader, () => {})
      return null
    case ECMA_ARRAY:
      reader.skip(4)
      readMembers(reader, () => {})
      return null
    default:
      throw new Unreadable(`unknown AMF0 type ${type}`)
  }
}

export interface AmfPacket {
  readonly handler: string
  readonly payload: string | null
}

export const payloadOf = (packet: Uint8Array): AmfPacket => {
  const reader = new Reader(packet)
  let handler = ""
  try {
    if (reader.byte() !== STRING) return { handler, payload: null }
    handler = reader.utf8(reader.u16())
    if (reader.byte() !== OBJECT) return { handler, payload: null }
    let payload: string | null = null
    readMembers(reader, (name, value) => {
      if (name === "payload") payload = value
    })
    return { handler, payload }
  } catch (cause) {
    if (cause instanceof Unreadable || cause instanceof RangeError) return { handler, payload: null }
    throw cause
  }
}
