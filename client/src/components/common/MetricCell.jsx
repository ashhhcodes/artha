export function MetricCell({ children, className = '' }) {
  return <span className={`mono-tabular ${className}`}>{children}</span>;
}
