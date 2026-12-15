'use client'

import { useEffect, useState } from 'react'
import { CHAIN_LABEL, gateSpecOf, parseGateSpec, shortAddress } from '@fairhaven/board-core'
import { useMounted } from '@/hooks/useMounted'
import { useFilters } from '@/store/filters'

export default function FiltersPage() {
  const { filters, unmuteAddress, muteAddress, unmuteCommunity, muteCommunity, setHideClear, setShowStubs, clear } = useFilters()
  const mounted = useMounted()
  const [addr, setAddr] = useState('')
  const [spec, setSpec] = useState('')
  // Two-step confirm (native confirm() is blocked in the desktop sandbox).
  const [confirmClear, setConfirmClear] = useState(false)
  useEffect(() => {
    if (!confirmClear) return
    const t = window.setTimeout(() => setConfirmClear(false), 4000)
    return () => window.clearTimeout(t)
  }, [confirmClear])
  const addrOk = /^0x[0-9a-fA-F]{40}$/.test(addr.trim())
  const specGate = parseGateSpec(spec)

  // Saved filters rehydrate synchronously on the client, so SSR (defaults)
  // and a returning browser would disagree. Static until mounted.
  if (!mounted) return <div className="muted">Loading…</div>

  return (
    <div>
      <h1 className="subject" style={{ margin: '8px 0 4px' }}>
        Personal filters
      </h1>
      <p className="muted" style={{ margin: '0 0 8px' }}>
        Nobody moderates a board for you. These lists hide posts on this device only. They are never published, never shared, and never change the order of threads: every reader still sees the same index, you just see less of it.
      </p>

      <table className="form">
        <tbody>
          <tr>
            <td>Addresses</td>
            <td>
              {filters.addresses.length === 0 && <span className="muted">none</span>}
              {filters.addresses.map((a) => (
                <div key={a}>
                  <span title={a}>{shortAddress(a)}</span>{' '}
                  <a href="#" onClick={(e) => (e.preventDefault(), unmuteAddress(a))}>
                    [unhide]
                  </a>
                </div>
              ))}
              <div style={{ marginTop: 4 }}>
                <input type="text" value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="0x…" aria-label="Address to hide" autoCapitalize="none" autoCorrect="off" spellCheck={false} style={{ width: 'min(340px, calc(100vw - 170px))' }} />{' '}
                <button disabled={!addrOk} onClick={() => (muteAddress(addr.trim()), setAddr(''))}>
                  Hide
                </button>
              </div>
            </td>
          </tr>
          <tr>
            <td>Communities</td>
            <td>
              {filters.communities.length === 0 && <span className="muted">none</span>}
              {filters.communities.map((g) => (
                <div key={gateSpecOf(g)}>
                  holders of ≥ {g.threshold.toString()} of <span title={g.tokenAddress}>{g.tokenAddress.slice(0, 10)}…</span> on {CHAIN_LABEL[g.chain]}{' '}
                  <a href="#" onClick={(e) => (e.preventDefault(), unmuteCommunity(g))}>
                    [unhide]
                  </a>
                </div>
              ))}
              <div style={{ marginTop: 4 }}>
                <input type="text" value={spec} onChange={(e) => setSpec(e.target.value)} placeholder="gate:8453:0xTOKEN…:1" aria-label="Community token to hide" style={{ width: 'min(340px, calc(100vw - 170px))' }} />{' '}
                <button disabled={!specGate} onClick={() => (specGate && muteCommunity(specGate), setSpec(''))}>
                  Hide
                </button>
                <div className="exposure">Hides posters who hold at least that much of the token.</div>
              </div>
            </td>
          </tr>
          <tr>
            <td>Options</td>
            <td>
              <label>
                <input type="checkbox" checked={filters.hideClear} onChange={(e) => setHideClear(e.target.checked)} /> hide posts whose text is public (show members-only posts only)
              </label>
              <br />
              <label>
                <input type="checkbox" checked={filters.showStubs} onChange={(e) => setShowStubs(e.target.checked)} /> show a one-line stub where a post was hidden
              </label>
            </td>
          </tr>
          <tr>
            <td></td>
            <td>
              <button
                onClick={() => {
                  if (!confirmClear) {
                    setConfirmClear(true)
                    return
                  }
                  setConfirmClear(false)
                  clear()
                }}
              >
                {confirmClear ? 'Really clear all filters?' : 'Clear all'}
              </button>
              {confirmClear && <span className="muted"> Click again to clear every filter on this device.</span>}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
