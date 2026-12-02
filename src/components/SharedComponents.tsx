import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, X, LayoutGrid, Table as TableIcon, Clock, AlertTriangle, PauseCircle, CheckCircle2 } from 'lucide-react';
import {
  ARCHIVE_STATUS_LABELS,
  ASSIGNMENT_STATUS_LABELS,
  OPEX_STATUS_LABELS,
  ORDER_PAYMENT_STATUS_LABELS,
  ORDER_STATUS_LABELS,
  PAYROLL_STATUS_LABELS,
  WA_DELIVERY_STATUS_LABELS,
  Shoe,
  ShoeQueueStatus,
} from '../types/models';
import { DeadlineUrgency, formatCompactRupiah, formatDate, formatLiveCountdown, formatRupiah } from '../utils/formatters';

export const ReShoesCard: React.FC<{
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}> = ({ children, className = '', onClick }) => {
  const base =
    'bento-glass rounded-2xl p-4 sm:p-5 transition-all shadow-[0_6px_24px_rgba(3,9,18,0.18)]';
  if (onClick) {
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        className={`${base} cursor-pointer hover:border-[var(--border-strong)] ${className}`}
      >
        {children}
      </div>
    );
  }
  return <div className={`${base} ${className}`}>{children}</div>;
};

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'error' | 'info' | 'purple' | 'gold';

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--surface-secondary)] text-[var(--text-secondary)] border-[var(--border-default)]',
  success: 'bg-[var(--success-bg)] text-[var(--success)] border-transparent',
  warning: 'bg-[var(--warning-bg)] text-[var(--warning)] border-transparent',
  error: 'bg-[var(--error-bg)] text-[var(--error)] border-transparent',
  info: 'bg-[var(--info-bg)] text-[var(--info)] border-transparent',
  purple: 'bg-[var(--accent-purple-bg)] text-[var(--accent-purple)] border-transparent',
  gold: 'bg-[var(--primary-tint)] text-[var(--warning)] border-transparent',
};

export const StatusBadge: React.FC<{ label: string; tone?: BadgeTone; className?: string }> = ({
  label,
  tone = 'neutral',
  className = '',
}) => (
  <span
    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-tight ${TONE_CLASSES[tone]} ${className}`}
  >
    {label}
  </span>
);

export function getStatusToneAndLabel(status: string): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'APPROVED':
    case 'COMPLETED':
    case 'PAID':
    case 'RESET_EXECUTED':
    case 'OPENED_IN_WHATSAPP':
      return {
        label:
          ASSIGNMENT_STATUS_LABELS[status as keyof typeof ASSIGNMENT_STATUS_LABELS] ??
          ORDER_PAYMENT_STATUS_LABELS[status as keyof typeof ORDER_PAYMENT_STATUS_LABELS] ??
          ARCHIVE_STATUS_LABELS[status as keyof typeof ARCHIVE_STATUS_LABELS] ??
          WA_DELIVERY_STATUS_LABELS[status as keyof typeof WA_DELIVERY_STATUS_LABELS] ??
          status,
        tone: 'success',
      };
    case 'PENDING_QC':
    case 'DP':
    case 'PARTIALLY_PAID':
    case 'PENDING_APPROVAL':
    case 'REVIEWED':
    case 'VERIFIED':
      return {
        label:
          ASSIGNMENT_STATUS_LABELS[status as keyof typeof ASSIGNMENT_STATUS_LABELS] ??
          ORDER_PAYMENT_STATUS_LABELS[status as keyof typeof ORDER_PAYMENT_STATUS_LABELS] ??
          PAYROLL_STATUS_LABELS[status as keyof typeof PAYROLL_STATUS_LABELS] ??
          ARCHIVE_STATUS_LABELS[status as keyof typeof ARCHIVE_STATUS_LABELS] ??
          WA_DELIVERY_STATUS_LABELS[status as keyof typeof WA_DELIVERY_STATUS_LABELS] ??
          status,
        tone: 'warning',
      };
    case 'REWORK':
    case 'REJECTED':
    case 'UNPAID':
    case 'FAILED':
    case 'HOLD':
    case 'BLOCKED':
      return {
        label:
          ASSIGNMENT_STATUS_LABELS[status as keyof typeof ASSIGNMENT_STATUS_LABELS] ??
          OPEX_STATUS_LABELS[status as keyof typeof OPEX_STATUS_LABELS] ??
          ORDER_PAYMENT_STATUS_LABELS[status as keyof typeof ORDER_PAYMENT_STATUS_LABELS] ??
          WA_DELIVERY_STATUS_LABELS[status as keyof typeof WA_DELIVERY_STATUS_LABELS] ??
          status,
        tone: 'error',
      };
    case 'IN_PROGRESS':
    case 'CLAIMED':
    case 'OPEN':
    case 'READY':
      return {
        label:
          ASSIGNMENT_STATUS_LABELS[status as keyof typeof ASSIGNMENT_STATUS_LABELS] ??
          ORDER_STATUS_LABELS[status as keyof typeof ORDER_STATUS_LABELS] ??
          status,
        tone: 'info',
      };
    case 'WAITING':
      return { label: ASSIGNMENT_STATUS_LABELS.WAITING, tone: 'purple' };
    case 'LOCKED':
      return { label: ASSIGNMENT_STATUS_LABELS.LOCKED, tone: 'neutral' };
    default:
      return {
        label:
          ASSIGNMENT_STATUS_LABELS[status as keyof typeof ASSIGNMENT_STATUS_LABELS] ??
          ORDER_STATUS_LABELS[status as keyof typeof ORDER_STATUS_LABELS] ??
          PAYROLL_STATUS_LABELS[status as keyof typeof PAYROLL_STATUS_LABELS] ??
          status,
        tone: 'neutral',
      };
  }
}

export const KpiMetricCard: React.FC<{
  title: string;
  value: string;
  subtitle?: string;
  accent?: BadgeTone;
  icon?: React.ReactNode;
  onClick?: () => void;
}> = ({ title, value, subtitle, accent = 'neutral', icon, onClick }) => (
  <ReShoesCard onClick={onClick} className="flex flex-col justify-between gap-2">
    <div className="flex items-start justify-between gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
        {title}
      </span>
      {icon && (
        <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${TONE_CLASSES[accent]}`}>
          {icon}
        </span>
      )}
    </div>
    <div className="font-mono-num text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
      {value}
    </div>
    {subtitle && <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p>}
  </ReShoesCard>
);

export const EmptyStateCard: React.FC<{
  icon?: React.ReactNode;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}> = ({ icon, title, subtitle, action }) => (
  <ReShoesCard className="flex flex-col items-center justify-center py-10 text-center">
    {icon && (
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--surface-secondary)] text-[var(--text-muted)]">
        {icon}
      </div>
    )}
    <h3 className="text-sm font-bold text-[var(--text-primary)]">{title}</h3>
    <p className="mt-1 max-w-md text-xs text-[var(--text-secondary)]">{subtitle}</p>
    {action && <div className="mt-4">{action}</div>}
  </ReShoesCard>
);

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => (
  <div className="flex flex-wrap items-end justify-between gap-2">
    <div>
      <h2 className="text-base font-bold tracking-tight text-[var(--text-primary)]">{title}</h2>
      {subtitle && <p className="text-xs text-[var(--text-secondary)]">{subtitle}</p>}
    </div>
    {action}
  </div>
);

export function FilterChipRow<T extends string>({
  options,
  selected,
  onSelect,
}: {
  options: Array<{ value: T; label: string; count?: number }>;
  selected: T;
  onSelect: (val: T) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const active = opt.value === selected;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onSelect(opt.value)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
              active
                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--text-inverted)]'
                : 'border-[var(--border-default)] bg-[var(--surface-primary)] text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]'
            }`}
          >
            <span>{opt.label}</span>
            {opt.count !== undefined && (
              <span className={`font-mono-num text-[11px] ${active ? 'opacity-85' : 'text-[var(--text-muted)]'}`}>
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface TableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  render: (row: T) => React.ReactNode;
}

export function ResponsiveDataView<T>({
  data,
  columns,
  renderMobileCard,
  emptyState,
  defaultMode = 'table',
}: {
  data: T[];
  columns: TableColumn<T>[];
  renderMobileCard: (row: T) => React.ReactNode;
  emptyState: React.ReactNode;
  defaultMode?: 'table' | 'cards';
}) {
  const [mode, setMode] = React.useState<'table' | 'cards'>(defaultMode);

  if (data.length === 0) return <>{emptyState}</>;

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <div className="inline-flex rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] p-0.5">
          <button
            type="button"
            onClick={() => setMode('table')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
              mode === 'table'
                ? 'bg-[var(--primary)] text-[var(--text-inverted)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <TableIcon className="h-3.5 w-3.5" />
            Tabel
          </button>
          <button
            type="button"
            onClick={() => setMode('cards')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold ${
              mode === 'cards'
                ? 'bg-[var(--primary)] text-[var(--text-inverted)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            Kartu
          </button>
        </div>
      </div>

      {mode === 'table' ? (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--surface-primary)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-default)] bg-[var(--surface-secondary)]">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`whitespace-nowrap px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] ${
                      col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                    }`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--divider-subtle)]">
              {data.map((row, idx) => (
                <tr key={idx} className="hover:bg-[var(--surface-secondary)]/50">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 align-middle ${
                        col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {data.map((row, idx) => (
            <React.Fragment key={idx}>{renderMobileCard(row)}</React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

export const ModalDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidthClass = 'max-w-xl', children }) => {
  if (!open) return null;
  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div
        className={`flex max-h-[90vh] w-full ${maxWidthClass} flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--surface-primary)] shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-default)] px-5 py-4">
          <div>
            <h3 className="text-base font-bold text-[var(--text-primary)]">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-[var(--text-secondary)]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-secondary)] hover:text-[var(--text-primary)]"
            aria-label="Tutup dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
};

export const ShoeQrCodeModal: React.FC<{ shoe: Shoe | null; onClose: () => void }> = ({ shoe, onClose }) => (
  <ModalDialog
    open={Boolean(shoe)}
    onClose={onClose}
    title={`QR Tag Sepatu • ${shoe?.shoeCode ?? ''}`}
    subtitle={shoe ? `${shoe.brand}${shoe.model ? ` ${shoe.model}` : ''} — ${shoe.serviceName}` : ''}
    maxWidthClass="max-w-sm"
  >
    {shoe && (
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="rounded-2xl border border-[var(--border-default)] bg-white p-4">
          <QRCodeSVG value={shoe.qrPayload || shoe.shoeCode} size={200} level="M" />
        </div>
        <div className="w-full rounded-xl bg-[var(--surface-secondary)] p-3 text-left text-xs">
          <div className="flex justify-between">
            <span className="text-[var(--text-muted)]">Order</span>
            <span className="font-mono-num font-bold">{shoe.orderNumber}</span>
          </div>
          <div className="mt-1 flex justify-between">
            <span className="text-[var(--text-muted)]">Pelanggan</span>
            <span className="font-semibold">{shoe.customerName}</span>
          </div>
          <div className="mt-1 flex justify-between">
            <span className="text-[var(--text-muted)]">Deadline</span>
            <span>{formatDate(shoe.deadlineMillis)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2.5 text-xs font-bold text-[var(--text-inverted)]"
        >
          <Printer className="h-4 w-4" />
          Cetak Tag QR
        </button>
      </div>
    )}
  </ModalDialog>
);

export const FullScreenPhotoModal: React.FC<{
  imageUrl: string | null;
  caption?: string;
  onClose: () => void;
}> = ({ imageUrl, caption, onClose }) => {
  if (!imageUrl) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-4"
      onClick={onClose}
    >
      <div className="relative max-h-[85vh] max-w-3xl" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onClose}
          className="absolute -right-2 -top-10 rounded-full bg-white/15 p-2 text-white hover:bg-white/25"
          aria-label="Tutup foto"
        >
          <X className="h-5 w-5" />
        </button>
        <img src={imageUrl} alt={caption || 'Dokumentasi'} className="max-h-[78vh] rounded-2xl object-contain" />
        {caption && <p className="mt-2 text-center text-xs text-white/85">{caption}</p>}
      </div>
    </div>
  );
};

export const PrintableDocumentModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--border-default)] bg-white text-slate-900 shadow-2xl">
        <div className="no-print flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3">
          <h3 className="text-sm font-bold text-slate-900">{title}</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Printer className="h-4 w-4" />
              Cetak / Simpan PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-200"
              aria-label="Tutup"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="overflow-y-auto p-6 sm:p-8">{children}</div>
      </div>
    </div>
  );
};

export const LiveDeadlineBadge: React.FC<{
  deadlineMillis: number;
  queueStatus?: ShoeQueueStatus | string;
  warningHours?: number;
  criticalHours?: number;
  isCompleted?: boolean;
  slaIncludeHoldTime?: boolean;
}> = ({
  deadlineMillis,
  queueStatus,
  warningHours = 24,
  criticalHours = 6,
  isCompleted = false,
  slaIncludeHoldTime,
}) => {
  const [nowMillis, setNowMillis] = useState(() => Date.now());

  useEffect(() => {
    if (isCompleted) return;
    const timer = setInterval(() => setNowMillis(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, [isCompleted]);

  const info = formatLiveCountdown(
    deadlineMillis,
    nowMillis,
    queueStatus,
    warningHours,
    criticalHours,
    isCompleted
  );

  const styleMap: Record<DeadlineUrgency, string> = {
    NORMAL: 'border-[var(--success)]/30 bg-[var(--success-bg)] text-[var(--success)]',
    WARNING: 'border-[var(--warning)]/35 bg-[var(--warning-bg)] text-[var(--warning)]',
    CRITICAL: 'border-[var(--error)]/40 bg-[var(--error-bg)] text-[var(--error)] animate-pulse',
    OVERDUE: 'border-[var(--error)]/60 bg-[var(--error-bg)] text-[var(--error)]',
    ON_HOLD: 'border-[var(--info)]/35 bg-[var(--info-bg)] text-[var(--info)]',
  };

  const Icon =
    info.urgency === 'ON_HOLD'
      ? PauseCircle
      : info.urgency === 'OVERDUE' || info.urgency === 'CRITICAL'
        ? AlertTriangle
        : isCompleted
          ? CheckCircle2
          : Clock;

  return (
    <span
      className={`font-mono-num inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-bold ${styleMap[info.urgency]}`}
      title={
        info.urgency === 'ON_HOLD' && slaIncludeHoldTime !== undefined
          ? slaIncludeHoldTime
            ? 'Kebijakan SLA: waktu hold tetap dihitung'
            : 'Kebijakan SLA: waktu hold dikecualikan dari SLA'
          : undefined
      }
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span>{info.label}</span>
    </span>
  );
};

export const TransitionFlagDot: React.FC<{ active?: boolean; label?: string }> = ({
  active,
  label = 'Perpindahan tahap — siap diambil',
}) => {
  if (!active) return null;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-md border border-[var(--error)]/40 bg-[var(--error-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--error)]"
      title={label}
    >
      <span className="h-2 w-2 rounded-full bg-[var(--error)]" />
      Transisi Tahap
    </span>
  );
};

export const GoogleWriteConfirmModal: React.FC<{
  open: boolean;
  title: string;
  description: string;
  targetName: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ open, title, description, targetName, busy = false, onCancel, onConfirm }) => (
  <ModalDialog open={open} onClose={onCancel} title={title} maxWidthClass="max-w-md">
    <div className="space-y-4">
      <div className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-bg)] p-3 text-xs text-[var(--warning)]">
        <div className="font-bold">Konfirmasi Penulisan Google Workspace</div>
        <p className="mt-1 opacity-90">{description}</p>
      </div>
      <div className="rounded-xl bg-[var(--surface-secondary)] px-3.5 py-2.5 text-xs">
        <div className="text-[11px] text-[var(--text-muted)]">Target Dokumen / Sheet</div>
        <div className="mt-0.5 font-bold text-[var(--text-primary)]">{targetName}</div>
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold hover:bg-[var(--surface-secondary)]"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="rounded-xl bg-[var(--primary)] px-4 py-2 text-xs font-bold text-[var(--text-inverted)] disabled:opacity-50"
        >
          {busy ? 'Mengirim...' : 'Konfirmasi & Kirim'}
        </button>
      </div>
    </div>
  </ModalDialog>
);

export interface SvgChartDatum {
  label: string;
  value: number;
  secondaryValue?: number;
  color?: string;
}

export const ResponsiveSvgChart: React.FC<{
  title: string;
  subtitle?: string;
  type: 'line' | 'bar' | 'donut' | 'horizontal_bar';
  data: SvgChartDatum[];
  primaryLabel?: string;
  secondaryLabel?: string;
  primaryColor?: string;
  secondaryColor?: string;
  isCurrency?: boolean;
}> = ({
  title,
  subtitle,
  type,
  data,
  primaryLabel = 'Nilai',
  secondaryLabel = 'Pembanding',
  primaryColor = '#FACC15',
  secondaryColor = '#38BDF8',
  isCurrency = true,
}) => {
  const fmt = (v: number) => (isCurrency ? formatCompactRupiah(v) : v.toLocaleString('id-ID'));
  const fmtFull = (v: number) => (isCurrency ? formatRupiah(v) : v.toLocaleString('id-ID'));
  const hasAnyPositive = data.some((d) => Math.abs(d.value) > 0 || Math.abs(d.secondaryValue ?? 0) > 0);

  if (data.length === 0 || !hasAnyPositive) {
    return (
      <ReShoesCard className="flex flex-col justify-between">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{title}</h4>
          {subtitle && <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{subtitle}</p>}
        </div>
        <div className="my-6 rounded-xl border border-dashed border-[var(--border-default)] py-6 text-center text-xs text-[var(--text-muted)]">
          Belum ada data transaksi tercatat pada periode ini.
        </div>
      </ReShoesCard>
    );
  }

  if (type === 'donut') {
    const total = data.reduce((a, b) => a + Math.max(0, b.value), 0) || 1;
    const palette = ['#FACC15', '#38BDF8', '#22C55E', '#A78BFA', '#F59E0B', '#EF4444'];
    let cumulative = 0;
    const radius = 44;
    const circumference = 2 * Math.PI * radius;

    return (
      <ReShoesCard>
        <div className="mb-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{title}</h4>
          {subtitle && <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{subtitle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-5">
          <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0 -rotate-90">
            <circle cx="60" cy="60" r={radius} fill="none" stroke="var(--surface-secondary)" strokeWidth="14" />
            {data.map((d, idx) => {
              const val = Math.max(0, d.value);
              const frac = val / total;
              const dash = frac * circumference;
              const offset = -cumulative * circumference;
              cumulative += frac;
              return (
                <circle
                  key={d.label}
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke={d.color || palette[idx % palette.length]}
                  strokeWidth="14"
                  strokeDasharray={`${dash} ${circumference}`}
                  strokeDashoffset={offset}
                />
              );
            })}
          </svg>
          <div className="min-w-0 flex-1 space-y-1.5 text-xs">
            {data.map((d, idx) => {
              const pct = total > 0 ? ((Math.max(0, d.value) / total) * 100).toFixed(1) : '0.0';
              return (
                <div key={d.label} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 truncate">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-xs"
                      style={{ backgroundColor: d.color || palette[idx % palette.length] }}
                    />
                    <span className="truncate text-[var(--text-secondary)]">{d.label}</span>
                  </span>
                  <span className="font-mono-num shrink-0 font-bold">
                    {fmtFull(d.value)} ({pct}%)
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </ReShoesCard>
    );
  }

  if (type === 'horizontal_bar') {
    const maxVal = Math.max(1, ...data.map((d) => Math.max(0, d.value)));
    return (
      <ReShoesCard>
        <div className="mb-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{title}</h4>
          {subtitle && <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{subtitle}</p>}
        </div>
        <div className="space-y-2.5">
          {data.map((d) => {
            const pct = Math.min(100, Math.round((Math.max(0, d.value) / maxVal) * 100));
            return (
              <div key={d.label} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[var(--text-secondary)]">{d.label}</span>
                  <span className="font-mono-num shrink-0 font-bold">{fmtFull(d.value)}</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-secondary)]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: d.color || primaryColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </ReShoesCard>
    );
  }

  // Line or Bar SVG (responsive 420x170 viewBox)
  const w = 420;
  const h = 165;
  const padL = 44;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const allVals = data.flatMap((d) => [d.value, d.secondaryValue ?? 0]);
  const maxV = Math.max(1, ...allVals);
  const minV = Math.min(0, ...allVals);
  const span = Math.max(1, maxV - minV);
  const yFor = (val: number) => padT + ((maxV - val) / span) * plotH;
  const zeroY = yFor(0);

  return (
    <ReShoesCard>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">{title}</h4>
          {subtitle && <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-3 text-[10px] font-semibold text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: primaryColor }} />
            {primaryLabel}
          </span>
          {data.some((d) => d.secondaryValue !== undefined) && (
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-xs" style={{ backgroundColor: secondaryColor }} />
              {secondaryLabel}
            </span>
          )}
        </div>
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} className="w-full overflow-visible">
        {[0, 0.5, 1].map((frac) => {
          const val = minV + frac * span;
          const y = yFor(val);
          return (
            <g key={frac}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--divider-subtle)" strokeDasharray="3 3" />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9" fill="var(--text-muted)">
                {fmt(val)}
              </text>
            </g>
          );
        })}

        {type === 'line' && (
          <>
            <polyline
              fill="none"
              stroke={primaryColor}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={data
                .map((d, i) => {
                  const x = padL + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
                  return `${x},${yFor(d.value)}`;
                })
                .join(' ')}
            />
            {data.map((d, i) => {
              const x = padL + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
              const showLabel = data.length <= 8 || i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 6) === 0;
              return (
                <g key={`${d.label}-${i}`}>
                  <circle cx={x} cy={yFor(d.value)} r="3" fill={primaryColor} />
                  {showLabel && (
                    <text x={x} y={h - 6} textAnchor="middle" fontSize="9" fill="var(--text-muted)">
                      {d.label.slice(0, 7)}
                    </text>
                  )}
                </g>
              );
            })}
          </>
        )}

        {type === 'bar' &&
          data.map((d, i) => {
            const slotW = plotW / Math.max(1, data.length);
            const hasSec = d.secondaryValue !== undefined;
            const barW = Math.min(20, hasSec ? slotW * 0.34 : slotW * 0.56);
            const cx = padL + i * slotW + slotW / 2;
            const y1 = yFor(Math.max(0, d.value));
            const h1 = Math.max(2, zeroY - y1);
            const x1 = hasSec ? cx - barW - 1 : cx - barW / 2;
            const showLabel = data.length <= 8 || i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 6) === 0;

            return (
              <g key={`${d.label}-${i}`}>
                <rect x={x1} y={y1} width={barW} height={h1} rx="3" fill={d.color || primaryColor} />
                {hasSec && (
                  <rect
                    x={cx + 1}
                    y={yFor(Math.max(0, d.secondaryValue ?? 0))}
                    width={barW}
                    height={Math.max(2, zeroY - yFor(Math.max(0, d.secondaryValue ?? 0)))}
                    rx="3"
                    fill={secondaryColor}
                  />
                )}
                {showLabel && (
                  <text x={cx} y={h - 6} textAnchor="middle" fontSize="9" fill="var(--text-muted)">
                    {d.label.slice(0, 7)}
                  </text>
                )}
              </g>
            );
          })}
      </svg>
    </ReShoesCard>
  );
};

