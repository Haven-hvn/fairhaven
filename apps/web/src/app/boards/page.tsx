'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { CHAIN_LABEL, parseGateSpec } from '@fairhaven/board-core'
import { useBoards } from '@/hooks/useBoard'
import { RateLimitNotice } from '@/components/RateLimitNotice'

export default function BoardsPage() {
  const boards = useBoards()
  const router = useRouter()
  const [gateSpec, setGateSpec] = useState('')
  const valid = parseGateSpec(gateSpec) !== undefined

  return (
    <div>
      <h1 className="subject" style={{ margin: '8px 0 4px' }}>
        Boards
      </h1>
      <p className="muted" style={{ margin: '0 0 8px' }}>
        A board is built around a token. Hold it to read and post everything; otherwise you see what members made public. Anything published under that token anywhere on this desktop shows up here as a thread. The <Link href="/">front page</Link> is every board at once.
      </p>
      {boards.isLoading && <div className="muted">Loading boards…</div>}
      {boards.error && <RateLimitNotice error={boards.error} />}
      {boards.data && boards.data.length === 0 && <div className="muted">No boards yet. Open a token below or start a new board.</div>}
      {boards.data && boards.data.length > 0 && (
        <table className="boards">
          <thead>
            <tr>
              <th>Board</th>
              <th>Title</th>
              <th>Token</th>
              <th>Threads/page</th>
              <th>Bump limit</th>
            </tr>
          </thead>
          <tbody>
            {boards.data.map((b) => (
              <tr key={b.key}>
                <td>
                  <Link href={`/board?b=${encodeURIComponent(b.board)}`}>/{b.board}/</Link>
                </td>
                <td>{b.title}</td>
                <td className="muted" title={b.gate.tokenAddress}>
                  ≥ {b.gate.threshold.toString()} of {b.gate.tokenAddress.slice(0, 8)}… on {CHAIN_LABEL[b.gate.chain]}
                </td>
                <td>{b.pageSize}</td>
                <td>{b.bumpLimit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <hr />
      <div>
        <b>Open a board by its token</b> <span className="muted">(no need to define it first)</span>
        <br />
        <input type="text" style={{ width: 420, maxWidth: '100%' }} placeholder="gate:8453:0xTOKEN…:1" aria-label="Token spec to open" value={gateSpec} onChange={(e) => setGateSpec(e.target.value)} />{' '}
        <button disabled={!valid} onClick={() => router.push(`/board?b=${encodeURIComponent(gateSpec.trim())}`)}>
          Open
        </button>
      </div>
      <p className="muted">
        Or <Link href="/new">define a board</Link> for a gate you hold.
      </p>
    </div>
  )
}
