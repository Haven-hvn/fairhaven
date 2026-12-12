import { Mark } from '@/components/Mark'

export default function ExpiredPage() {
  return (
    <div className="notice">
      <div style={{ color: 'var(--border)' }}>
        <Mark size={48} />
      </div>
      <h1>Thread expired</h1>
      <p>This thread's time ran out, and its key is gone with it. Posts here are never archived.</p>
    </div>
  )
}
