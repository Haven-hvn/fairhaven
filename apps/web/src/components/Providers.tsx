'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cookieToInitialState, WagmiProvider, type Config } from 'wagmi'
import { connect, disconnect, getConnection } from '@wagmi/core'
import { injected } from '@wagmi/connectors'
import { getCurrentWagmiConfig, initialWagmiConfig, registerWagmiConfigSwap } from '@/lib/wallet'
import { forgetKeys } from '@/lib/aol'
import { useSession } from '@/store/session'
import { loadPersisted, persistQueryCache } from '@/lib/persist'

function getClientCookies(): string | null {
  if (typeof document !== 'undefined') return document.cookie || null
  return null
}

/**
 * Connects Fairhaven to the parent Haven OS runtime (`haven-os:v1`) when
 * embedded in an iframe (same-origin or cross-site `*.pinme.dev`), sharing
 * the OS wallet and VetKD epoch keyring with zero extra popups.
 */
function HavenOsBridgeSync() {
  const router = useRouter()
  const routerRef = useRef(router)
  routerRef.current = router
  useEffect(() => {
    let cancelled = false
    let unsubAccounts: (() => void) | undefined
    let unsubKeyring: (() => void) | undefined
    let unsubOpen: (() => void) | undefined

    ;(async () => {
      const { registerHavenOsBridge } = await import('haven-aol')
      const bridge = registerHavenOsBridge({ appId: 'fairhaven' })
      if (!bridge || cancelled) return

      const syncWallet = async (addr: string | null) => {
        if (cancelled) return
        const conn = getConnection(getCurrentWagmiConfig() as Config)
        if (addr) {
          if (conn.address?.toLowerCase() === addr.toLowerCase()) return
          const connector = injected({
            target: () => ({
              id: 'haven-os-bridge',
              name: 'Desktop Wallet',
              provider: bridge.provider as never,
            }),
          })
          await connect(getCurrentWagmiConfig() as Config, { connector }).catch(() => undefined)
        } else if (conn.isConnected && conn.connector?.id === 'haven-os-bridge') {
          forgetKeys()
          await disconnect(getCurrentWagmiConfig() as Config).catch(() => undefined)
        }
      }

      const welcome = await bridge.waitForWelcome()
      if (cancelled || !welcome) return
      if (welcome.wallet.address && !welcome.wallet.watchOnly) {
        await syncWallet(welcome.wallet.address)
      }
      if (welcome.unlockedGates.length > 0) {
        useSession.getState().bumpUnlock()
      }

      unsubAccounts = bridge.onEvent('accountsChanged', (accounts) => {
        const list = Array.isArray(accounts) ? accounts : []
        const next = typeof list[0] === 'string' ? list[0] : null
        void syncWallet(next)
      })
      unsubKeyring = bridge.onEvent('keyringChanged', () => {
        useSession.getState().bumpUnlock()
      })
      // Warm deep link: "Open in Imageboard" for a file while this window is
      // already open. The thread page resolves board + root from the key.
      unsubOpen = bridge.onEvent('openEntity', (data) => {
        const d = data as { entityKey?: unknown; gateKey?: unknown } | null
        const entityKey = typeof d?.entityKey === 'string' ? d.entityKey : null
        if (entityKey && /^0x[0-9a-fA-F]{64}$/.test(entityKey)) {
          routerRef.current.push(`/thread?k=${entityKey.toLowerCase()}`)
          return
        }
        const gateKey = typeof d?.gateKey === 'string' ? d.gateKey : null
        const m = gateKey ? /^gate:(\d+):(0x[0-9a-fA-F]{40}):(\d+)$/.exec(gateKey) : null
        if (m && BigInt(m[3]) > 0n) {
          routerRef.current.push(`/board?b=${encodeURIComponent(gateKey!)}`)
        }
      })
    })()

    return () => {
      cancelled = true
      unsubAccounts?.()
      unsubKeyring?.()
      unsubOpen?.()
    }
  }, [])
  return null
}

/**
 * Reports the current in-app route (path + query) to the Desktop 98 host so
 * a restored session reopens this board at the same page instead of the
 * front door. Best-effort: only embedded, only to the referrer origin.
 */
function RouteReporter() {
  const pathname = usePathname()
  useEffect(() => {
    if (typeof window === 'undefined' || window.self === window.top) return
    try {
      const origin = document.referrer ? new URL(document.referrer).origin : ''
      if (!origin || origin === window.location.origin) return
      window.parent.postMessage(
        { type: 'HAVEN_OS_ROUTE', path: `${pathname}${window.location.search}` },
        origin,
      )
    } catch {
      // Restoring the exact page is a nicety, never a blocker.
    }
  }, [pathname])
  return null
}

/**
 * Restores scroll position per route across reloads (session storage).
 * Boards load content async, so restoration retries briefly until the page
 * is tall enough; any user scroll input cancels it immediately. Saving is
 * debounced and also flushed on navigation away.
 */
function ScrollRestorer() {
  const pathname = usePathname()
  useEffect(() => {
    if (typeof window === 'undefined') return
    const key = `scrollpos:${pathname}${window.location.search}`
    const save = () => {
      try {
        sessionStorage.setItem(key, String(Math.round(window.scrollY)))
      } catch {
        // storage unavailable: restoration is best-effort
      }
    }
    let saveTimer: number | undefined
    const onScroll = () => {
      window.clearTimeout(saveTimer)
      saveTimer = window.setTimeout(save, 200)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', save)

    let cancelled = false
    let tries = 0
    let timer: number | undefined
    const userMoved = () => {
      cancelled = true
    }
    let saved = 0
    try {
      const v = Number(sessionStorage.getItem(key))
      saved = Number.isFinite(v) && v > 0 ? v : 0
    } catch {
      saved = 0
    }
    if (saved > 0) {
      window.addEventListener('wheel', userMoved, { passive: true })
      window.addEventListener('touchmove', userMoved, { passive: true })
      timer = window.setInterval(() => {
        if (cancelled || tries++ > 30) {
          window.clearInterval(timer)
          return
        }
        const max = document.documentElement.scrollHeight - window.innerHeight
        window.scrollTo(0, Math.min(saved, Math.max(0, max)))
        if (Math.abs(window.scrollY - saved) < 8) window.clearInterval(timer)
      }, 100)
    }
    return () => {
      cancelled = true
      window.clearTimeout(saveTimer)
      window.clearInterval(timer)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', save)
      window.removeEventListener('wheel', userMoved)
      window.removeEventListener('touchmove', userMoved)
      save()
    }
  }, [pathname])
  return null
}

export function Providers({ children }: { children: ReactNode }) {
  // Never retry a 429 (it only burns more anonymous quota); one retry otherwise.
  const [qc] = useState(() => { const c = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: (count, e) => count < 1 && !(e instanceof Error && (e.name === 'RateLimitError' || /\b429\b|ANON_COST_LIMITED/.test(e.message))) } } }); loadPersisted(c); return c })
  const [initialState] = useState(() => cookieToInitialState(initialWagmiConfig as Config, getClientCookies()))
  useEffect(() => persistQueryCache(qc), [qc])
  // Boot on the plain injected-only config; the first standalone Connect
  // click lazily swaps in the AppKit adapter's config (lib/wallet).
  const [wagmiCfg, setWagmiCfg] = useState(initialWagmiConfig)
  useEffect(() => {
    registerWagmiConfigSwap(setWagmiCfg)
    return () => registerWagmiConfigSwap(null)
  }, [])
  const theme = useSession((s) => s.theme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    // Browser chrome follows the board theme's --bg.
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) meta.content = theme === 'parchment' ? '#ffffee' : '#eef2ff'
  }, [theme])
  return (
    <WagmiProvider config={wagmiCfg as Config} initialState={initialState}>
      <QueryClientProvider client={qc}>
        <HavenOsBridgeSync />
        <RouteReporter />
        <ScrollRestorer />
        {children}
      </QueryClientProvider>
    </WagmiProvider>
  )
}
