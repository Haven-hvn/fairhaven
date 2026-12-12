/**
 * Content sniffing as a mime fallback (see todo.md "Content sniffing").
 *
 * Metadata first, magic bytes second: a known record mime enum always wins.
 * Only when the mime is absent/unknown (`0` or not in ENUM_TO_MIME) do we
 * sniff the DECRYPTED plaintext. A miss changes nothing (kind stays `file`).
 * Never run this on sealed/ciphertext bytes — presentation only, never
 * storage/gating/verification decisions.
 */
import { ENUM_TO_MIME } from './constants.ts'

function ascii(b: Uint8Array, off: number, s: string): boolean {
  if (b.length < off + s.length) return false
  for (let i = 0; i < s.length; i++) if (b[off + i] !== s.charCodeAt(i)) return false
  return true
}

/** Sniff a plaintext buffer's leading bytes. Returns undefined on a miss. */
export function sniffMime(b: Uint8Array): string | undefined {
  if (!b || b.length === 0) return undefined
  // MP3 ID3v2
  if (ascii(b, 0, 'ID3')) return 'audio/mpeg'
  // MP3 raw frame sync: FF, next byte & E0 == E0, valid version+layer bits
  const b1 = b[1] ?? 0
  if (b.length >= 2 && b[0] === 0xff && (b1 & 0xe0) === 0xe0) {
    const version = (b1 >> 3) & 0x03 // 01 = reserved
    const layer = (b1 >> 1) & 0x03 // 00 = reserved
    if (version !== 1 && layer !== 0) return 'audio/mpeg'
  }
  // WAV
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return 'audio/wav'
  // Ogg
  if (ascii(b, 0, 'OggS')) return 'audio/ogg'
  // FLAC
  if (ascii(b, 0, 'fLaC')) return 'audio/flac'
  // MP4/M4A/MOV: ftyp at offset 4, major brand at 8 distinguishes audio/video
  if (ascii(b, 4, 'ftyp') && b.length >= 12) {
    const brand = String.fromCharCode(b[8] ?? 0, b[9] ?? 0, b[10] ?? 0, b[11] ?? 0)
    if (brand === 'M4A ' || brand === 'M4B ' || brand === 'M4P ' || brand === 'mp41' || brand === 'mp42') return 'audio/mp4'
    if (brand === 'qt  ') return 'video/quicktime'
    return 'video/mp4'
  }
  // WebM (EBML)
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm'
  // PNG
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png'
  // JPEG
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  // GIF
  if (ascii(b, 0, 'GIF8')) return 'image/gif'
  // PDF
  if (ascii(b, 0, '%PDF')) return 'application/pdf'
  // ZIP / CBZ
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'application/zip'
  return undefined
}

/**
 * Effective presentation mime for opened bytes: known record mime always
 * wins (even on disagreement); sniff only when the enum is absent/unknown.
 * Returns the record label, a sniff hit, or undefined (stays kind `file`).
 */
export function resolveMime(recordMimeEnum: number, plaintext?: Uint8Array): string | undefined {
  const known = ENUM_TO_MIME[recordMimeEnum]
  if (known) return known
  return plaintext ? sniffMime(plaintext) : undefined
}
