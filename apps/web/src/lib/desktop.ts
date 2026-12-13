'use client'

/**
 * Cross-app hand-off to the Desktop 98 host (`haven-os:v1`).
 *
 * A post locked by another app (or a newer lock format) used to send the
 * reader to an external new tab — which silently dropped the desktop
 * wallet, unlocks and window context. Embedded in the desktop, we instead
 * ask the host to open My Files at that entity, where it can be opened with
 * a compatible app (or unlocked once, everywhere). Standalone, or when the
 * bridge handshake hasn't completed, the previous new-tab behaviour stands.
 */

/** Extract the entity key (`?v=0x…`) a foreign-watch href points at, if any. */
export function entityKeyFromWatchHref(href: string | undefined): string | undefined {
  if (!href) return undefined
  try {
    const v = new URL(href).searchParams.get('v')
    return v && /^0x[0-9a-fA-F]{64}$/.test(v) ? v.toLowerCase() : undefined
  } catch {
    return undefined
  }
}

/**
 * Ask the desktop host to open My Files (Explorer), selecting `entityKey`
 * when given. Resolves true only when the host bridge is connected and the
 * hand-off message was posted to the verified host origin.
 */
export async function openInDesktopExplorer(entityKey?: string): Promise<boolean> {
  if (typeof window === 'undefined' || window.self === window.top) return false
  try {
    const sdk = await import('haven-aol')
    const bridge = sdk.getHavenOsBridge()
    if (!bridge?.connectedToHost || !bridge.hostOrigin) return false
    window.parent.postMessage(
      {
        type: 'HAVEN_OS_OPEN_APP',
        appId: 'explorer',
        params: entityKey ? { entityKey } : {},
      },
      bridge.hostOrigin,
    )
    return true
  } catch {
    return false
  }
}

/**
 * Open a foreign-locked entity the friendly way: in the desktop when
 * embedded (unlocks carry over); standalone, a Desktop 98 deep link that
 * lands on the same file in My Files (the legacy watch-page host this used
 * to point at is no longer reliably reachable); the fallback href last.
 */
export async function openForeignEntity(entityKey: string | undefined, fallbackHref?: string): Promise<void> {
  if (await openInDesktopExplorer(entityKey)) return
  if (entityKey) {
    window.open(
      `https://web3-desktop.pinme.dev/?app=explorer&entityKey=${encodeURIComponent(entityKey)}`,
      '_blank',
      'noreferrer',
    )
    return
  }
  if (fallbackHref) window.open(fallbackHref, '_blank', 'noreferrer')
}
