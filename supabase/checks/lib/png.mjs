// Shared by the checks: makes test pictures and reads the size of a JPEG.
// Nothing here needs anything installed besides Node.

import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

// Writes a PNG picture file. colorAt(x, y) gives [red, green, blue] for a pixel.
export function writePng(path, width, height, colorAt) {
  const row = width * 3 + 1
  const raw = Buffer.alloc(row * height)
  for (let y = 0; y < height; y++) {
    // Each row starts with one byte that says "stored as is".
    for (let x = 0; x < width; x++) {
      const [red, green, blue] = colorAt(x, y)
      const at = y * row + 1 + x * 3
      raw[at] = red
      raw[at + 1] = green
      raw[at + 2] = blue
    }
  }
  const chunk = (type, data) => {
    const head = Buffer.alloc(8)
    head.writeUInt32BE(data.length, 0)
    head.write(type, 4, 'latin1')
    const tail = Buffer.alloc(4)
    tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0)
    return Buffer.concat([head, data, tail])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits per color
  header[9] = 2 // red, green, blue
  writeFileSync(
    path,
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

// The width and height written inside a JPEG file, or null when it is not one.
export function jpegSize(bytes) {
  const data = Buffer.from(bytes)
  if (data[0] !== 0xff || data[1] !== 0xd8) return null
  let at = 2
  while (at + 9 < data.length) {
    if (data[at] !== 0xff) return null
    const marker = data[at + 1]
    // The "start of frame" part holds the size. c4, c8 and cc are other things.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: data.readUInt16BE(at + 5), width: data.readUInt16BE(at + 7) }
    }
    at += 2 + data.readUInt16BE(at + 2)
  }
  return null
}
