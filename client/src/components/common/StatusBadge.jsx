const TONE_CLASSES = {
  critical: 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]',
  high: 'text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]',
  warning: 'text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]',
  synthetic: 'text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]',
  medium: 'text-[#334155] bg-[#F1F5F9] border-[#CBD5E1]',
  healthy: 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]',
  resolved: 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]',
  completed: 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]',
  ok: 'text-[#047857] bg-[#ECFDF5] border-[#A7F3D0]',
  open: 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]',
  acknowledged: 'text-[#0F766E] bg-[#F0FDFA] border-[#99F6E4]',
  dismissed: 'text-[#475569] bg-[#F1F5F9] border-[#E2E8F0]',
  partial: 'text-[#92400E] bg-[#FFFBEB] border-[#FDE68A]',
  empty: 'text-[#475569] bg-[#F1F5F9] border-[#E2E8F0]',
  neutral: 'text-[#475569] bg-[#F1F5F9] border-[#E2E8F0]',
};

export function StatusBadge({ tone, label, className = '' }) {
  const key = (tone || label || 'neutral').toLowerCase();
  const styles = TONE_CLASSES[key] || TONE_CLASSES.neutral;
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium leading-4 border rounded ${styles} ${className}`}
    >
      {label}
    </span>
  );
}
