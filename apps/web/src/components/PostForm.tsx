'use client'

import { useEffect, useRef, useState } from 'react'
import { useAccount, useWalletClient } from 'wagmi'
import { MEDIA_MAX_BYTES, TEXT_MAX_BYTES, SUBJECT_MAX_BYTES, utf8Bytes, type ResolvedBoard, type ThreadRecord } from '@fairhaven/board-core'
import { useMyMembership } from '@/hooks/useBoard'
import { submitReply, submitThread, writeProgressLabel, type WriteProgress } from '@/lib/post'
import { useSession } from '@/store/session'
import { Lock } from './Icons'

interface PostDraft {
  subject: string
  text: string
  sealText: boolean
  sealMedia: boolean
  noBump: boolean
}

/** Unposted drafts survive reloads (per board + thread). The attached file
 * can't persist — only the text fields. Cleared on successful post. */
function loadPostDraft(key: string): Partial<PostDraft> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return {}
    const p = JSON.parse(raw) as Partial<PostDraft>
    const out: Partial<PostDraft> = {}
    if (typeof p.subject === 'string') out.subject = p.subject.slice(0, 500)
    if (typeof p.text === 'string') out.text = p.text.slice(0, 20000)
    if (typeof p.sealText === 'boolean') out.sealText = p.sealText
    if (typeof p.sealMedia === 'boolean') out.sealMedia = p.sealMedia
    if (typeof p.noBump === 'boolean') out.noBump = p.noBump
    return out
  } catch {
    return {}
  }
}

export interface PostFormProps {
  board: ResolvedBoard
  /** Present for replies. */
  root?: ThreadRecord
  currentBlock?: number
  /** Key to quote (set by clicking a post number). */
  quote?: string | null
  onQuoteConsumed?: () => void
  onPosted?: (key: string) => void
}

export function PostForm({ board, root, currentBlock, quote, onQuoteConsumed, onPosted }: PostFormProps) {
  const { address, isConnected } = useAccount()
  const { data: wc } = useWalletClient()
  const me = useMyMembership(board.ref.gate)
  const addPending = useSession((s) => s.addPending)
  const setPendingStage = useSession((s) => s.setPendingStage)
  const resolvePending = useSession((s) => s.resolvePending)
  const failPending = useSession((s) => s.failPending)

  const draftKey = `fh-post-draft:${board.ref.slug}:${root ? root.key : 'new'}`
  const [draft] = useState<Partial<PostDraft>>(() => loadPostDraft(draftKey))
  const [subject, setSubject] = useState(draft.subject ?? '')
  const textRef = useRef<HTMLTextAreaElement>(null)
  const subjRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(draft.text ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [sealText, setSealText] = useState(draft.sealText ?? board.defaults.sealText)
  const [sealMedia, setSealMedia] = useState(draft.sealMedia ?? board.defaults.sealMedia)
  const [noBump, setNoBump] = useState(draft.noBump ?? false)

  useEffect(() => {
    const write = () => {
      try {
        if (!subject && !text) localStorage.removeItem(draftKey)
        else localStorage.setItem(draftKey, JSON.stringify({ subject, text, sealText, sealMedia, noBump }))
      } catch {
        // ignore quota/unavailable storage
      }
    }
    const t = window.setTimeout(write, 300)
    // Flush on pagehide so closing the tab inside the debounce window
    // doesn't lose the last keystrokes.
    window.addEventListener('pagehide', write)
    return () => {
      window.clearTimeout(t)
      window.removeEventListener('pagehide', write)
    }
  }, [draftKey, subject, text, sealText, sealMedia, noBump])
  const [progress, setProgress] = useState<WriteProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [parentKey, setParentKey] = useState<string | undefined>(undefined)

  useEffect(() => {
    if (quote) {
      setText((t) => `${t}${t && !t.endsWith('\n') ? '\n' : ''}>>${quote.slice(2, 10)}\n`)
      setParentKey(quote)
      onQuoteConsumed?.()
    }
  }, [quote])

  const isReply = !!root
  const textBytes = utf8Bytes(text)
  const subjBytes = utf8Bytes(subject)
  const canPost = isConnected && !!wc && me.data?.member && text.trim().length > 0 && textBytes <= TEXT_MAX_BYTES && (isReply || (subject.trim().length > 0 && subjBytes <= SUBJECT_MAX_BYTES)) && !progress && (!file || file.size <= MEDIA_MAX_BYTES)

  const submit = async () => {
    if (!canPost || !wc) return
    setError(null)
    const tempId = crypto.randomUUID()
    addPending({ tempId, board: board.ref.slug, ...(root ? { root: root.key } : {}), ...(subject ? { subject } : {}), text, sealedText: sealText, createdAtMs: Date.now() })
    const onProgress = (p: WriteProgress) => {
      setProgress(p)
      setPendingStage(tempId, p.stage)
    }
    try {
      const res = isReply
        ? await submitReply({ wallet: wc as never, board, root: root!, ...(parentKey ? { parentKey } : {}), text, sealText, noBump, ...(currentBlock !== undefined ? { currentBlock } : {}), onProgress })
        : await submitThread({ wallet: wc as never, board, subject, text, sealText, ...(file ? { file } : {}), sealMedia, onProgress })
      resolvePending(tempId, res.key)
      setText('')
      setSubject('')
      setFile(null)
      setNoBump(false)
      setParentKey(undefined)
      if (isReply) textRef.current?.focus()
      else subjRef.current?.focus()
      onPosted?.(res.key)
    } catch (e) {
      const raw = e instanceof Error ? e.message.toLowerCase() : ''
      const msg =
        raw.includes('user rejected') || raw.includes('user denied') || raw.includes('rejected the request')
          ? 'Cancelled — nothing was signed.'
          : raw.includes('over the') && e instanceof Error
            ? e.message.split('\n')[0]
            : 'Posting failed — try again'
      failPending(tempId, msg)
      setError(msg)
      if (isReply) textRef.current?.focus()
      else subjRef.current?.focus()
    } finally {
      setProgress(null)
    }
  }

  const exposure = (
    <div className="exposure">
      {!isReply && (
        <>
          Subject · <b>public</b> &nbsp;·&nbsp;{' '}
        </>
      )}
      Text · <b>{sealText ? 'members' : 'public'}</b>
      {!isReply && file && (
        <>
          {' '}
          &nbsp;·&nbsp; File · <b>{sealMedia ? 'members' : 'public'}</b>
        </>
      )}
      {' '}&nbsp;·&nbsp; Posted as <b>{address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '—'}</b>
    </div>
  )

  return (
    <table
      className="form"
      onPaste={(e) => {
        // Paste-to-attach (screenshots land on the clipboard as files):
        // hijack only when there's no plain text to paste into the field.
        const file = e.clipboardData.files?.[0];
        if (!file) return;
        const target = e.target as HTMLElement;
        const typingText = target instanceof HTMLTextAreaElement || target.isContentEditable;
        if (typingText && e.clipboardData.getData('text/plain')) return;
        e.preventDefault();
        setFile(file);
      }}
      onKeyDown={(e) => {
        // ⌘/Ctrl+Enter posts from anywhere in the form (explicit chord, so
        // no accidental wallet-signing popups from a stray Enter).
        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canPost) {
          e.preventDefault()
          void submit()
        }
      }}
    >
      <tbody>
        {!isReply && (
          <tr>
            <td>Subject</td>
            <td>
              <input
                ref={subjRef}
                type="text"
                value={subject}
                maxLength={128}
                onChange={(e) => setSubject(e.target.value)}
                onKeyDown={(e) => {
                  // Enter in the single-line subject moves to the comment box
                  // (this table isn't a <form>, so Enter would else do nothing).
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    textRef.current?.focus()
                  }
                }}
                placeholder="Title — everyone can see this"
                aria-label="Subject"
              />
              {subjBytes > SUBJECT_MAX_BYTES && <span className="error"> too long</span>}
            </td>
          </tr>
        )}
        <tr>
          <td>
            Comment
            <label className="lock">
              <input type="checkbox" checked={sealText} onChange={(e) => setSealText(e.target.checked)} /> <Lock /> members only
            </label>
          </td>
          <td>
            <textarea ref={textRef} value={text} onChange={(e) => setText(e.target.value)} aria-label="Comment" placeholder={isReply ? 'Reply. Quote with >>12345678. Lines starting with > are green.' : 'Say something.'} />
            <div className="exposure">
              {textBytes}/{TEXT_MAX_BYTES} bytes
            </div>
          </td>
        </tr>
        {!isReply && (
          <tr>
            <td>
              File
              <label className="lock">
                <input type="checkbox" checked={sealMedia} onChange={(e) => setSealMedia(e.target.checked)} /> <Lock /> members only
              </label>
            </td>
            <td
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                setFile(e.dataTransfer.files?.[0] ?? null)
              }}
            >
              <input type="file" aria-label="Attach a file (or drop a file here)" accept="image/*,video/*,audio/*,.pdf,.txt,.md,.cbz,.cbr" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              {file && <span className="muted"> {file.name} ({Math.round(file.size / 1024)} KB, stored online when you post)</span>}
              {file && file.size > MEDIA_MAX_BYTES && <span className="error"> too large (max 25 MB)</span>}
            </td>
          </tr>
        )}
        {isReply && (
          <tr>
            <td>Options</td>
            <td>
              <label>
                <input type="checkbox" checked={noBump} onChange={(e) => setNoBump(e.target.checked)} /> don\'t bump to top
              </label>
              {parentKey && parentKey !== root?.key && <span className="muted"> · replying to {`>>${parentKey.slice(2, 10)}`}</span>}
            </td>
          </tr>
        )}
        <tr>
          <td></td>
          <td>
            {exposure}
            <button onClick={submit} disabled={!canPost}>
              {progress ? writeProgressLabel(progress) : isReply ? 'Reply' : 'Post'}
            </button>
            {!isConnected && <span className="muted"> connect a wallet to post</span>}
            {isConnected && me.data && !me.data.member && <span className="muted"> you don't hold this board's token yet</span>}
            {error && <div className="error">{error}</div>}
          </td>
        </tr>
      </tbody>
    </table>
  )
}
