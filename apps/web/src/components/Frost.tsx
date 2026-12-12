'use client'

import { frostLinesFor, type BoardGate } from '@fairhaven/board-core'
import { FrostCaptionLine, useFrostAction } from './FrostCaption'
import { ArrowUpRight, Lock, XMark } from './Icons'

/**
 * Frosted placeholder for sealed text. Height ∝ ciphertext bucket, so length
 * leaks only the bucket. The frost explains itself (why it is frosted, what
 * the viewer can do) and clicking it performs that step.
 */
export function FrostText({ sealedBytes, state, reason, gate }: { sealedBytes: number; state: 'locked' | 'unlocking' | 'failed' | 'foreign'; reason?: string; gate: BoardGate }) {
  const lines = frostLinesFor(sealedBytes)
  const action = useFrostAction(gate, state, reason)
  return (
    <div>
      <div
        className={`frost text${state === 'unlocking' ? ' shimmer' : ''}`}
        style={{ height: lines * 11, cursor: action.verb ? 'pointer' : 'default' }}
        title={action.label}
        aria-label={`${action.label}${action.verb ? `. ${action.verb}` : ''}`}
        role="button"
        tabIndex={0}
        onClick={action.run}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action.run() } }}
      >
        <span className="lock">{state === 'failed' ? <XMark /> : state === 'foreign' ? <ArrowUpRight /> : <Lock />}</span>
      </div>
      <FrostCaptionLine action={action} />
    </div>
  )
}
