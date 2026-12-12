import { Mark } from '@/components/Mark'

export default function ExpiredPage() {
  return (
    <div className="notice">
      <div style={{ color: 'var(--border)' }}>
        <Mark size={48} />
      </div>
      <h1>Thread expired</h1>
      <p>This thread has expired. Old posts are deleted, not kept.</p>
      <p><a href="/">Back to the front page</a></p>
    </div>
  )
}
