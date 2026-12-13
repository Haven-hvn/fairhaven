'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useAccount, useDisconnect } from 'wagmi'
import { shortAddress } from '@fairhaven/board-core'
import { useBoards } from '@/hooks/useBoard'
import { useMounted } from '@/hooks/useMounted'
import { useSession } from '@/store/session'
import { forgetKeys } from '@/lib/aol'
import { clearOpened } from '@/lib/open-cache'
import { modal } from '@/lib/wallet'

export function Navbar() {
  const boards = useBoards()
  const { address, isConnected } = useAccount()
  const { disconnect } = useDisconnect()
  const theme = useSession((s) => s.theme)
  const setTheme = useSession((s) => s.setTheme)
  // Wallet + theme state legitimately differ between SSR and the browser
  // (connection, modal, saved theme), so both render static placeholders
  // until mounted. See hooks/useMounted.
  const mounted = useMounted()
  const pathname = usePathname()
  // Which board is open lives in ?b=, read after mount (no useSearchParams
  // suspense bailout in the root layout).
  const [boardParam, setBoardParam] = useState<string | null>(null)
  useEffect(() => {
    setBoardParam(
      pathname === '/board' ? new URLSearchParams(window.location.search).get('b') : null,
    )
  }, [pathname])
  // Standalone visitors get a way into Desktop 98 (where wallet + unlocks are
  // shared with the other apps); embedded, the desktop chrome already does that.
  const [standalone, setStandalone] = useState(false)
  useEffect(() => {
    setStandalone(window.parent === window)
  }, [])

  return (
    <div className="nav">
      <span>
        [<Link href="/" aria-current={pathname === '/' ? 'page' : undefined}>all</Link>]
      </span>
      <span>
        [<Link href="/boards" aria-current={pathname === '/boards' ? 'page' : undefined}>boards</Link>]
      </span>
      {(boards.data ?? []).slice(0, 8).map((b) => (
        <span key={b.key}>
          [
          <Link
            href={`/board?b=${encodeURIComponent(b.board)}`}
            aria-current={boardParam === b.board ? 'page' : undefined}
          >
            {b.board}
          </Link>
          ]
        </span>
      ))}
      <span>
        [<Link href="/new" aria-current={pathname === '/new' ? 'page' : undefined}>new</Link>]
      </span>
      <span>
        [<Link href="/filters" aria-current={pathname === '/filters' ? 'page' : undefined}>filters</Link>]
      </span>
      <span className="spacer" />
      {mounted && standalone && (
        <span>
          [
          <a
            href="https://web3-desktop.pinme.dev/?app=fairhaven"
            target="_blank"
            rel="noopener noreferrer"
            title="Open inside Desktop 98 — wallet and unlocks shared with every app"
          >
            desktop ↗
          </a>
          ]
        </span>
      )}
      <span>
        [
        {mounted ? (
          <a
            href="#"
            aria-label={`Switch to the ${theme === 'daybreak' ? 'parchment' : 'daybreak'} theme`}
            title={`Switch to the ${theme === 'daybreak' ? 'parchment' : 'daybreak'} theme`}
            onClick={(e) => {
              e.preventDefault()
              setTheme(theme === 'daybreak' ? 'parchment' : 'daybreak')
            }}
          >
            {theme === 'daybreak' ? 'parchment' : 'daybreak'}
          </a>
        ) : (
          <span className="muted">theme</span>
        )}
        ]
      </span>
      <span>
        [
        {mounted && isConnected && address ? (
          <a
            href="#"
            title={address}
            onClick={(e) => {
              e.preventDefault()
              forgetKeys()
              clearOpened()
              disconnect()
            }}
          >
            {shortAddress(address)} · disconnect
          </a>
        ) : mounted && modal ? (
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault()
              modal?.open()
            }}
          >
            connect wallet
          </a>
        ) : (
          <span className="muted" title={mounted ? 'Set NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID' : undefined}>
            {mounted ? 'wallet unavailable' : 'connect wallet'}
          </span>
        )}
        ]
      </span>
    </div>
  )
}
