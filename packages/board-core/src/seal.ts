/**
 * Sealing primitives shared by every Fairhaven writer and reader.
 *
 * - Text plaintext encoding with zero-padding to a size bucket.
 * - FEE (FRC-0120) scheme 2 streaming envelope: COSE_Encrypt (Tag 96),
 *   chunked AES-256-GCM STREAM (alg -65793), per-file CEK wrapped under
 *   the VetKD KEK via A256KW (alg -5).
 *
 * Key wrapping (IBE under the canister's v3 derived public key) is NOT here:
 * it needs `@icp-sdk/vetkeys` and a canister round-trip, which each client
 * wires itself. This module only needs WebCrypto.
 */

import * as fee from 'filecoin-encryption-envelope'
import {
  FRAME_BASE_IV_BYTES,
  FRAME_HEADER_BYTES,
  GCM_TAG_BYTES,
  PAD_BUCKETS,
  PAD_STEP,
  TEXT_MAX_BYTES,
} from './constants.ts'
import { randomBytes, utf8Bytes, utf8Decode, utf8Encode } from './bytes.ts'

// ── Keys ────────────────────────────────────────────────────────────────

export function freshAesKey(): Uint8Array {
  return randomBytes(32)
}

// ── Text plaintext encoding ─────────────────────────────────────────────

/** Bucket size for a plaintext length (bytes). */
export function padBucket(n: number): number {
  for (const b of PAD_BUCKETS) if (n <= b) return b
  return Math.ceil(n / PAD_STEP) * PAD_STEP
}

/**
 * `utf8(JSON {"t": text})` zero-padded to a bucket. JSON never contains a raw
 * NUL byte, so trailing zeros are unambiguous on decode.
 */
export function encodeTextPlain(text: string): Uint8Array {
  if (utf8Bytes(text) > TEXT_MAX_BYTES) {
    throw new Error(`board-core: text is ${utf8Bytes(text)} bytes, over the ${TEXT_MAX_BYTES}-byte limit`)
  }
  const body = utf8Encode(JSON.stringify({ t: text }))
  const out = new Uint8Array(padBucket(body.length))
  out.set(body)
  return out
}

export function decodeTextPlain(bytes: Uint8Array): string {
  let end = bytes.length
  while (end > 0 && bytes[end - 1] === 0) end--
  const parsed = JSON.parse(utf8Decode(bytes.subarray(0, end))) as { t?: unknown }
  if (typeof parsed.t !== 'string') throw new Error('board-core: text plaintext missing "t"')
  return parsed.t
}

export interface OpenProgress {
  /** Plaintext chunks opened so far and total. */
  chunk: number
  chunks: number
}

// ── FEE (FRC-0120) streaming envelope ───────────────────────────────────

/** Default FEE scheme 2 plaintext chunk size (256 KiB). */
export const FEE_CHUNK_SIZE: number = fee.constants.DEFAULT_CHUNK_SIZE

/**
 * Derive the 16-byte FEE recipient `kid` from a Haven-AOL derivation input:
 * `sha256("haven-fee-kid:" || derivationInput)[:16]`.
 * Matches `haven-cli` and `dsh-haven-aol` byte-for-byte.
 */
export async function deriveFeeKid(derivationInput: Uint8Array): Promise<Uint8Array> {
  const prefix = utf8Encode('haven-fee-kid:')
  const combined = new Uint8Array(prefix.length + derivationInput.length)
  combined.set(prefix, 0)
  combined.set(derivationInput, prefix.length)
  const digest = await crypto.subtle.digest('SHA-256', combined)
  return new Uint8Array(digest, 0, 16)
}

/**
 * Cheap prefix check for a FEE (FRC-0120) COSE envelope:
 * - COSE_Encrypt (CBOR Tag 96): `0xd8 0x60`
 * - COSE_Encrypt0 (CBOR Tag 16): `0xd0`
 */
export function isFeeEnvelope(data: Uint8Array): boolean {
  if (data.length < 2) return false
  return (data[0] === 0xd8 && data[1] === 0x60) || data[0] === 0xd0
}

function streamFromBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      if (bytes.length > 0) controller.enqueue(bytes)
      controller.close()
    },
  })
}

async function collectStream(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let total = 0
  const reader = stream.getReader()
  try {
    for (;;) {
      if (signal?.aborted) {
        await reader.cancel()
        throw new DOMException('Open cancelled', 'AbortError')
      }
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.length
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

/**
 * Seal bytes into a FEE (FRC-0120) scheme 2 envelope (COSE_Encrypt Tag 96,
 * chunked AES-256-GCM STREAM alg -65793) with a fresh 32-byte CEK wrapped
 * under `kek` using A256KW (alg -5).
 */
export async function sealFee(
  plaintext: Uint8Array,
  kek: Uint8Array,
  opts?: { kid?: Uint8Array; chunkSize?: number },
): Promise<Uint8Array> {
  if (kek.length !== fee.constants.KEY_SIZE) {
    throw new Error(`board-core: AES key must be ${fee.constants.KEY_SIZE} bytes, got ${kek.length}`)
  }
  const cek = freshAesKey()
  try {
    const recipient = opts?.kid !== undefined
      ? { alg: fee.constants.ALG_A256KW as -5, kek, kid: opts.kid }
      : { alg: fee.constants.ALG_A256KW as -5, kek }
    const encryptedStream = streamFromBytes(plaintext).pipeThrough(
      fee.encrypt({
        cek,
        contentLength: plaintext.length,
        ...(opts?.chunkSize !== undefined ? { chunkSize: opts.chunkSize } : {}),
        recipients: [recipient],
      }),
    )
    return await collectStream(encryptedStream)
  } finally {
    cek.fill(0)
  }
}

/**
 * Decrypt a FEE (FRC-0120) scheme 2 envelope using an A256KW KEK.
 */
export async function openFee(
  sealed: Uint8Array,
  kek: Uint8Array,
  opts?: { kid?: Uint8Array; signal?: AbortSignal },
): Promise<Uint8Array> {
  if (kek.length !== fee.constants.KEY_SIZE) {
    throw new Error(`board-core: AES key must be ${fee.constants.KEY_SIZE} bytes, got ${kek.length}`)
  }
  if (!isFeeEnvelope(sealed)) {
    throw new Error('board-core: payload is not a FEE (FRC-0120) COSE envelope')
  }
  const keys = opts?.kid !== undefined ? [{ kek, kid: opts.kid }, { kek }] : [{ kek }]
  const unwrapper = await fee.recipients.createA256KWUnwrapper(keys)
  const decryptedStream = streamFromBytes(sealed).pipeThrough(fee.decryptWith(unwrapper))
  return await collectStream(decryptedStream, opts?.signal)
}

/**
 * Authenticated byte-range decryption of a FEE (FRC-0120) scheme 2 envelope
 * in O(chunk_size) work. `start` is inclusive, `end` is exclusive.
 */
export async function openFeeRange(
  sealed: Uint8Array,
  kek: Uint8Array,
  start: number,
  end: number,
  opts?: { kid?: Uint8Array; signal?: AbortSignal },
): Promise<Uint8Array> {
  if (kek.length !== fee.constants.KEY_SIZE) {
    throw new Error(`board-core: AES key must be ${fee.constants.KEY_SIZE} bytes, got ${kek.length}`)
  }
  if (!isFeeEnvelope(sealed)) {
    throw new Error('board-core: payload is not a FEE (FRC-0120) COSE envelope')
  }
  const keys = opts?.kid !== undefined ? [{ kek, kid: opts.kid }, { kek }] : [{ kek }]
  const unwrapper = await fee.recipients.createA256KWUnwrapper(keys)
  const result = await fee.decryptRangeWith(sealed, unwrapper, { offset: start, length: end - start })
  return await collectStream(result.stream, opts?.signal)
}

/** Decrypt a FEE (FRC-0120) envelope and emit completion progress. */
export async function openAny(sealed: Uint8Array, aesKey: Uint8Array, onProgress?: (p: OpenProgress) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const plain = await openFee(sealed, aesKey, signal !== undefined ? { signal } : undefined)
  onProgress?.({ chunk: 1, chunks: 1 })
  return plain
}

// ── Convenience: text round-trip ────────────────────────────────────────

export async function sealText(text: string, aesKey: Uint8Array): Promise<Uint8Array> {
  return sealFee(encodeTextPlain(text), aesKey)
}

export async function openText(sealed: Uint8Array, aesKey: Uint8Array): Promise<string> {
  return decodeTextPlain(await openAny(sealed, aesKey))
}

/** The `cid` field the v3 gate JSON carries for inline text. */
export function gateCidForText(sha256CtHex: string): string {
  return `sha256:${sha256CtHex.replace(/^0x/i, '').toLowerCase()}`
}

/** Number of frosted lines to draw for a sealed text of `sealedBytes` length. */
export function frostLinesFor(sealedBytes: number): number {
  const plain = Math.max(0, sealedBytes - FRAME_BASE_IV_BYTES - FRAME_HEADER_BYTES - GCM_TAG_BYTES)
  return Math.max(1, Math.min(12, Math.ceil(plain / 160)))
}
