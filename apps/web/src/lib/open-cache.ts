'use client'

/**
 * In-memory open cache for media bytes. Prefetch and explicit opens land
 * here; views render straight from it. Object URLs are minted on store and
 * revoked on clear. Session-scoped by design: sealed bytes must not survive
 * longer than the tab, and disconnect clears them (see `Navbar`).
 */

export interface OpenedMedia {
  url: string
  bytes: Uint8Array
  mime?: string
}

const cache = new Map<string, OpenedMedia>()

export function getOpened(locator: string): OpenedMedia | undefined {
  if (!locator) return undefined
  return cache.get(locator)
}

export function setOpened(locator: string, bytes: Uint8Array, mime?: string): OpenedMedia {
  const prev = cache.get(locator)
  if (prev) URL.revokeObjectURL(prev.url)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], ...(mime ? [{ type: mime }] : [])))
  const entry: OpenedMedia = { url, bytes, ...(mime ? { mime } : {}) }
  cache.set(locator, entry)
  return entry
}

const sealedCache = new Map<string, Uint8Array>()

/** Sealed bytes as fetched, kept so a failed open retries without re-downloading. */
export function getSealed(locator: string): Uint8Array | undefined {
  return locator ? sealedCache.get(locator) : undefined
}

export function setSealed(locator: string, bytes: Uint8Array): void {
  if (locator) sealedCache.set(locator, bytes)
}

export function deleteSealed(locator: string): void {
  sealedCache.delete(locator)
}

export function clearOpened(): void {
  sealedCache.clear()
  for (const entry of cache.values()) {
    try {
      URL.revokeObjectURL(entry.url)
    } catch {
      /* ignore */
    }
  }
  cache.clear()
}
