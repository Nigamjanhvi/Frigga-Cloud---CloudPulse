import { AlertTriangle, CheckCircle2, Clock, XCircle } from 'lucide-react';

const STATUS_META = {
  UP: { className: 'status-badge--up', label: 'UP', Icon: CheckCircle2 },
  DEGRADED: { className: 'status-badge--degraded', label: 'DEGRADED', Icon: AlertTriangle },
  DOWN: { className: 'status-badge--down', label: 'DOWN', Icon: XCircle },
  PENDING: { className: 'status-badge--pending', label: 'PENDING', Icon: Clock },
  OPEN: { className: 'status-badge--open', label: 'OPEN', Icon: XCircle },
  RESOLVED: { className: 'status-badge--resolved', label: 'RESOLVED', Icon: CheckCircle2 },
};

export default function StatusBadge({ status }) {
  const normalized = String(status || 'PENDING').toUpperCase();
  const meta = STATUS_META[normalized] || STATUS_META.PENDING;
  const { Icon } = meta;

  return (
    <span className={`status-badge ${meta.className}`}>
      <Icon size={12} aria-hidden="true" />
      <span>{meta.label}</span>
    </span>
  );
}
