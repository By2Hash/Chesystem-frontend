export function Skeleton({ width = '100%', height = 16, radius = 8, className = '' }) {
  return (
    <span
      className={`skeleton ${className}`.trim()}
      style={{ width, height, borderRadius: radius }}
      aria-hidden="true"
    />
  )
}

export function SkeletonCard() {
  return (
    <div className="card" aria-busy="true" aria-live="polite">
      <Skeleton width="40%" height={14} />
      <div style={{ height: 12 }} />
      <Skeleton width="70%" height={28} />
      <div style={{ height: 12 }} />
      <Skeleton width="100%" height={12} />
    </div>
  )
}

export default Skeleton
