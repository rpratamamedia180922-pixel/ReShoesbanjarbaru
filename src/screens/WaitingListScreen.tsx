import React, { useMemo, useState } from 'react';
import { Bell, Clock, ListChecks, PauseCircle, PlayCircle, Search, Wrench } from 'lucide-react';
import {
  EmptyStateCard,
  FilterChipRow,
  LiveDeadlineBadge,
  ModalDialog,
  ReShoesCard,
  SectionHeader,
  StatusBadge,
  TransitionFlagDot,
} from '../components/SharedComponents';
import { useReShoes } from '../store/ReShoesContext';
import { SERVICE_CODE_LABELS, ServiceCode, Shoe } from '../types/models';
import { formatDate, formatRupiah } from '../utils/formatters';

export const WaitingListScreen: React.FC = () => {
  const { state, activeTechnician, isManager, claimAssignment, requestHold, showToast } = useReShoes();
  const [skillFilter, setSkillFilter] = useState<'ALL' | ServiceCode>('ALL');
  const [search, setSearch] = useState('');
  const [holdTargetShoe, setHoldTargetShoe] = useState<Shoe | null>(null);
  const [holdReason, setHoldReason] = useState('');
  const [holdMinutes, setHoldMinutes] = useState(120);

  const waitingAssignments = useMemo(
    () =>
      state.assignments
        .filter((a) => !a.archived && (a.status === 'READY' || a.status === 'WAITING'))
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'READY' ? -1 : 1;
          const qa = a.queueNumber ?? 999999;
          const qb = b.queueNumber ?? 999999;
          if (qa !== qb) return qa - qb;
          return a.createdAt - b.createdAt;
        }),
    [state.assignments]
  );

  const stageBubbleCounts = useMemo(() => {
    const map = new Map<string, { stageName: string; total: number; transitionCount: number }>();
    waitingAssignments.forEach((a) => {
      const shoe = state.shoes.find((s) => s.id === a.shoeId);
      const existing = map.get(a.stageName) ?? { stageName: a.stageName, total: 0, transitionCount: 0 };
      existing.total += 1;
      if (shoe?.stageTransitionFlag) existing.transitionCount += 1;
      map.set(a.stageName, existing);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [waitingAssignments, state.shoes]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return waitingAssignments.filter((a) => {
      if (skillFilter !== 'ALL' && a.requiredSkill !== skillFilter) return false;
      const shoe = state.shoes.find((s) => s.id === a.shoeId);
      if (!q) return true;
      return (
        a.shoeCode.toLowerCase().includes(q) ||
        (shoe?.queueCode ?? '').toLowerCase().includes(q) ||
        a.orderNumber.toLowerCase().includes(q) ||
        a.stageName.toLowerCase().includes(q) ||
        a.serviceName.toLowerCase().includes(q) ||
        (a.shoeSummary ?? '').toLowerCase().includes(q)
      );
    });
  }, [waitingAssignments, skillFilter, search, state.shoes]);

  const myActiveCount = useMemo(() => {
    if (!activeTechnician) return 0;
    return state.assignments.filter(
      (a) =>
        a.technicianId === activeTechnician.id &&
        !a.archived &&
        (a.status === 'CLAIMED' || a.status === 'IN_PROGRESS' || a.status === 'REWORK')
    ).length;
  }, [state.assignments, activeTechnician]);

  const maxCap = activeTechnician?.maxActiveTasks ?? state.settings.maxActiveTasksPerTech;

  const handleSubmitHoldRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holdTargetShoe || !holdReason.trim()) {
      showToast('Alasan pengajuan hold wajib diisi.', 'warning');
      return;
    }
    const res = await requestHold({
      shoeId: holdTargetShoe.id,
      reason: holdReason.trim(),
      requestedDurationMinutes: Math.max(15, holdMinutes),
    });
    if (res.ok) {
      setHoldTargetShoe(null);
      setHoldReason('');
      setHoldMinutes(120);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Waiting List Produksi"
        subtitle="Tahapan siap diklaim FIFO dengan bubble notifikasi per tahap, flag perpindahan tahap, dan pengajuan Hold"
        action={
          activeTechnician ? (
            <StatusBadge
              label={`Kapasitas Anda: ${myActiveCount} / ${maxCap} aktif`}
              tone={myActiveCount >= maxCap ? 'error' : 'info'}
            />
          ) : null
        }
      />

      {/* Notification Bubbles per Stage */}
      {stageBubbleCounts.length > 0 && (
        <ReShoesCard className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
            <Bell className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span>Notifikasi Antrean per Tahap</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {stageBubbleCounts.map((b) => (
              <div
                key={b.stageName}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-1.5 text-xs"
              >
                <span className="font-bold text-[var(--text-primary)]">{b.stageName}</span>
                <span className="font-mono-num rounded-md bg-[var(--primary)] px-1.5 py-0.5 text-[11px] font-extrabold text-[var(--text-inverted)]">
                  {b.total}
                </span>
                {b.transitionCount > 0 && (
                  <span
                    className="inline-flex items-center gap-1 rounded-md bg-[var(--error-bg)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--error)]"
                    title="Ada pasang sepatu yang baru berpindah tahap"
                  >
                    <span className="h-2 w-2 rounded-full bg-[var(--error)]" />
                    {b.transitionCount}
                  </span>
                )}
              </div>
            ))}
          </div>
        </ReShoesCard>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari kode antrean (RSQ-...), sepatu, order, tahap..."
            className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--primary)]"
          />
        </div>
        <FilterChipRow
          options={[
            { value: 'ALL' as const, label: 'Semua', count: waitingAssignments.length },
            ...(Object.keys(SERVICE_CODE_LABELS) as ServiceCode[]).map((code) => ({
              value: code,
              label: SERVICE_CODE_LABELS[code],
              count: waitingAssignments.filter((a) => a.requiredSkill === code).length,
            })),
          ]}
          selected={skillFilter}
          onSelect={setSkillFilter}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyStateCard
          icon={<ListChecks className="h-6 w-6" />}
          title="Antrean Waiting List Kosong"
          subtitle="Tidak ada tahap yang menunggu untuk filter ini. Buat order baru dari POS atau selesaikan tahap sebelumnya."
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map((a) => {
            const shoe = state.shoes.find((s) => s.id === a.shoeId);
            const hasSkill = !activeTechnician || activeTechnician.skills.includes(a.requiredSkill);
            const isReady = a.status === 'READY';
            const isHeld = shoe?.queueStatus === 'HOLD' || shoe?.queueStatus === 'BLOCKED';
            const canClaim = isReady && !isHeld && (hasSkill || isManager);
            const hasPendingHold = state.holdRequests.some(
              (hr) => hr.shoeId === a.shoeId && hr.status === 'PENDING'
            );

            return (
              <ReShoesCard key={a.id} className="flex flex-col justify-between gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {shoe?.queueCode && (
                        <StatusBadge label={shoe.queueCode} tone="gold" />
                      )}
                      {typeof a.queueNumber === 'number' && (
                        <StatusBadge label={`FIFO #${a.queueNumber}`} tone={isReady ? 'success' : 'neutral'} />
                      )}
                      <span className="font-mono-num text-sm font-extrabold">{a.shoeCode}</span>
                      <StatusBadge label={a.stageName} tone="purple" />
                      <StatusBadge
                        label={isHeld ? 'On Hold' : isReady ? 'Siap Diambil' : 'Menunggu Giliran'}
                        tone={isHeld ? 'error' : isReady ? 'success' : 'warning'}
                      />
                      <TransitionFlagDot active={Boolean(shoe?.stageTransitionFlag)} />
                      {a.requireQc && <StatusBadge label="Perlu QC" tone="warning" />}
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[var(--text-primary)]">
                      {a.shoeSummary || a.serviceName}
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {a.orderNumber} • {a.serviceName}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <LiveDeadlineBadge
                        deadlineMillis={shoe?.deadlineMillis ?? a.deadlineMillis}
                        queueStatus={shoe?.queueStatus}
                        warningHours={state.settings.deadlineWarningHours}
                        criticalHours={state.settings.deadlineCriticalHours}
                        slaIncludeHoldTime={state.settings.slaIncludeHoldTime}
                      />
                      {hasPendingHold && (
                        <StatusBadge label="Pengajuan Hold Pending" tone="warning" />
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono-num text-sm font-extrabold text-[var(--success)]">
                      {formatRupiah(a.wageSnapshotRp)}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">Upah tahap</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--divider-subtle)] pt-3 text-xs">
                  <div className="flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <Wrench className="h-3.5 w-3.5" />
                      {SERVICE_CODE_LABELS[a.requiredSkill]}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {a.estimatedMinutes} mnt • DL {formatDate(shoe?.deadlineMillis ?? a.deadlineMillis)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {shoe && !isHeld && !hasPendingHold && (
                      <button
                        type="button"
                        onClick={() => {
                          setHoldTargetShoe(shoe);
                          setHoldReason('');
                          setHoldMinutes(120);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-bg)] px-2.5 py-2 text-[11px] font-bold text-[var(--warning)] hover:opacity-90"
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        Ajukan Hold
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={!canClaim}
                      onClick={() => {
                        void claimAssignment(a.id);
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold ${
                        canClaim
                          ? 'bg-[var(--primary)] text-[var(--text-inverted)] hover:bg-[var(--primary-hover)]'
                          : 'cursor-not-allowed bg-[var(--surface-secondary)] text-[var(--text-muted)]'
                      }`}
                    >
                      <PlayCircle className="h-3.5 w-3.5" />
                      {isHeld
                        ? 'Sedang Hold'
                        : !isReady
                          ? 'Menunggu Giliran (FIFO)'
                          : hasSkill || isManager
                            ? 'Ambil Tahap'
                            : 'Butuh Skill Lain'}
                    </button>
                  </div>
                </div>
              </ReShoesCard>
            );
          })}
        </div>
      )}

      {/* Request Hold Modal (Technician can request, only Owner/Admin approves) */}
      <ModalDialog
        open={Boolean(holdTargetShoe)}
        onClose={() => setHoldTargetShoe(null)}
        title={`Ajukan Hold Pekerjaan • ${holdTargetShoe?.queueCode || holdTargetShoe?.shoeCode || ''}`}
        subtitle="Pengajuan akan dikirim ke Owner / Admin untuk persetujuan sebelum status berubah menjadi HOLD."
        maxWidthClass="max-w-md"
      >
        {holdTargetShoe && (
          <form onSubmit={(e) => void handleSubmitHoldRequest(e)} className="space-y-3">
            <div className="rounded-xl bg-[var(--surface-secondary)] p-3 text-xs">
              <div className="font-bold">
                {holdTargetShoe.brand} {holdTargetShoe.model} ({holdTargetShoe.shoeCode})
              </div>
              <div className="text-[var(--text-secondary)]">
                Layanan: {holdTargetShoe.serviceName} • Pelanggan: {holdTargetShoe.customerName}
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">Alasan Hold *</label>
              <textarea
                rows={3}
                required
                value={holdReason}
                onChange={(e) => setHoldReason(e.target.value)}
                placeholder="Contoh: Menunggu konfirmasi warna cat dari pelanggan / stok sol pengganti..."
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] p-3 text-xs outline-none focus:border-[var(--primary)]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold">Estimasi Durasi Hold (Menit)</label>
              <input
                type="number"
                min={15}
                max={10080}
                value={holdMinutes}
                onChange={(e) => setHoldMinutes(Number(e.target.value) || 60)}
                className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setHoldTargetShoe(null)}
                className="rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[var(--warning)] px-4 py-2 text-xs font-bold text-[#0F172A]"
              >
                Kirim Pengajuan Hold
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
};
