import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, Monitor, Moon, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import { ModalDialog, ReShoesCard, StatusBadge } from '../components/SharedComponents';
import { useReShoes } from '../store/ReShoesContext';
import { APP_ROLE_LABELS, WorkshopMember } from '../types/models';

export const AuthScreen: React.FC = () => {
  const {
    state,
    ownerInitialized,
    setupInitialOwnerPin,
    loginAsMember,
    setAppearanceMode,
    isStandaloneApp,
    serverUrl,
    setServerUrl,
    testServerConnection,
    connectionStatus,
    showToast,
  } = useReShoes();

  const [selectedMember, setSelectedMember] = useState<WorkshopMember | null>(null);
  const [setupOwnerMode, setSetupOwnerMode] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPinInput, setConfirmPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [serverUrlDraft, setServerUrlDraft] = useState(serverUrl);
  const [testingConn, setTestingConn] = useState(false);
  const [connTestResult, setConnTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const activeMembers = state.members.filter((m) => m.active);

  const handleSelectMember = (member: WorkshopMember) => {
    setFormError(null);
    setPinInput('');
    setConfirmPinInput('');
    setShowPin(false);

    if (!ownerInitialized && member.role === 'OWNER') {
      setSelectedMember(member);
      setSetupOwnerMode(true);
      return;
    }

    if (!member.hasPin) {
      const msg =
        member.role === 'OWNER'
          ? 'PIN Owner belum aktif. Ketuk akun Owner untuk membuat PIN pertama.'
          : 'PIN akun ini belum diatur oleh Owner. Minta Owner masuk terlebih dahulu untuk mengatur PIN.';
      showToast(msg, 'warning');
      return;
    }

    setSelectedMember(member);
    setSetupOwnerMode(false);
  };

  const closeModal = () => {
    setSelectedMember(null);
    setSetupOwnerMode(false);
    setPinInput('');
    setConfirmPinInput('');
    setFormError(null);
  };

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    setFormError(null);
    const cleaned = pinInput.trim();
    if (!/^\d{4,8}$/.test(cleaned)) {
      setFormError('PIN wajib 4 sampai 8 digit angka.');
      return;
    }

    if (setupOwnerMode) {
      if (cleaned !== confirmPinInput.trim()) {
        setFormError('Konfirmasi PIN tidak cocok.');
        return;
      }
      setSubmitting(true);
      const res = await setupInitialOwnerPin(cleaned);
      setSubmitting(false);
      if (!res.ok) {
        setFormError(res.error ?? 'Gagal mengaktifkan PIN Owner.');
        return;
      }
      closeModal();
      return;
    }

    setSubmitting(true);
    const res = await loginAsMember(selectedMember.id, cleaned);
    setSubmitting(false);
    if (!res.ok) {
      setFormError(res.error ?? 'PIN salah. Coba lagi.');
      return;
    }
    closeModal();
  };

  return (
    <div className="bg-grain-canvas min-h-screen bg-[var(--bg)] px-3 py-5 text-[var(--text-primary)] sm:px-6 sm:py-8">
      <div className="mx-auto max-w-4xl space-y-5">
        {/* Hero Brand Card */}
        <div className="bento-hero-glow relative overflow-hidden rounded-3xl border border-[var(--border-default)] bg-[#101C28] text-white shadow-xl">
          <img
            src="/images/hero-workshop.jpg"
            alt="Workshop ReShoes Banjarbaru"
            className="absolute inset-0 h-full w-full object-cover opacity-25"
          />
          <div className="relative z-10 flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-7">
            <div className="flex items-center gap-3.5">
              <img
                src="/images/reshoes-logo.png"
                alt="ReShoes Banjarbaru Logo"
                className="h-14 w-14 rounded-2xl border border-white/15 bg-[#101C28] object-cover shadow-md sm:h-16 sm:w-16"
              />
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-[#FACC15]">
                  Workshop Operations &amp; Financial OS
                </div>
                <h1 className="mt-0.5 text-xl font-extrabold tracking-tight sm:text-3xl">
                  ReShoes Banjarbaru
                </h1>
                <p className="mt-1 text-xs text-slate-300 sm:text-sm">
                  Sistem produksi per-tahap, POS &amp; thermal receipt, QC, payroll teknisi, dan analitik Owner.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 self-start rounded-xl border border-white/15 bg-black/30 p-1 sm:self-center">
              {(
                [
                  { mode: 'light', icon: <Sun className="h-3.5 w-3.5" />, label: 'Terang' },
                  { mode: 'dark', icon: <Moon className="h-3.5 w-3.5" />, label: 'Gelap' },
                  { mode: 'system', icon: <Monitor className="h-3.5 w-3.5" />, label: 'Sistem' },
                ] as const
              ).map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  onClick={() => setAppearanceMode(item.mode)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                    state.appearanceMode === item.mode
                      ? 'bg-[#E5B339] text-[#101C28]'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Security Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">Login Akun Workshop (Wajib PIN)</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              {ownerInitialized
                ? 'Setiap akun memiliki PIN rahasia yang dikelola sepenuhnya oleh Owner.'
                : 'Langkah pertama: Ketuk akun Owner untuk membuat PIN akses Owner pertama kali.'}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-primary)] px-3 py-1.5 text-xs font-bold text-[var(--brand-gold)]">
            <Lock className="h-3.5 w-3.5" />
            PIN Terenkripsi Server
          </span>
        </div>

        {/* Account Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {activeMembers.map((member) => {
            const isOwnerRole = member.role === 'OWNER';
            const isAdminRole = member.role === 'ADMIN' || member.role === 'QC_INSPECTOR';
            const needsOwnerInit = !ownerInitialized && isOwnerRole;
            const pinReady = Boolean(member.hasPin);
            return (
              <ReShoesCard
                key={member.id}
                onClick={() => handleSelectMember(member)}
                className="flex flex-col justify-between gap-3 hover:bg-[var(--surface-secondary)]/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${
                        isOwnerRole
                          ? 'bg-[#E5B339] text-[#101C28]'
                          : isAdminRole
                            ? 'bg-[var(--info-bg)] text-[var(--info)]'
                            : 'bg-[var(--surface-secondary)] text-[var(--text-primary)]'
                      }`}
                    >
                      {member.slotCode}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-[var(--text-primary)]">{member.displayName}</div>
                      <div className="truncate text-[11px] text-[var(--text-muted)]">{member.email}</div>
                    </div>
                  </div>
                  <StatusBadge
                    label={APP_ROLE_LABELS[member.role]}
                    tone={isOwnerRole ? 'gold' : isAdminRole ? 'info' : 'neutral'}
                  />
                </div>

                <div className="flex items-center justify-between border-t border-[var(--divider-subtle)] pt-2.5 text-xs">
                  {needsOwnerInit ? (
                    <StatusBadge label="Aktivasi PIN Awal" tone="warning" />
                  ) : pinReady ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--success)]">
                      <KeyRound className="h-3.5 w-3.5" />
                      PIN Aktif
                    </span>
                  ) : (
                    <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                      PIN belum diatur Owner
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 font-bold text-[var(--primary)]">
                    <UserCheck className="h-3.5 w-3.5" />
                    {needsOwnerInit ? 'Buat PIN Owner' : 'Masuk dengan PIN'}
                  </span>
                </div>
              </ReShoesCard>
            );
          })}
        </div>

        {/* Standalone APK Server Config */}
        {isStandaloneApp && (
          <ReShoesCard className="space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-extrabold">Koneksi Server Workshop (Mode APK)</span>
              <StatusBadge
                label={
                  connectionStatus === 'online'
                    ? 'Terhubung'
                    : !serverUrl
                      ? 'Belum Diatur'
                      : connectionStatus === 'offline'
                        ? 'Offline'
                        : 'Menghubungkan'
                }
                tone={connectionStatus === 'online' ? 'success' : 'warning'}
              />
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const saved = setServerUrl(serverUrlDraft);
                setServerUrlDraft(saved);
                setConnTestResult(null);
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={serverUrlDraft}
                onChange={(e) => setServerUrlDraft(e.target.value)}
                placeholder="http://192.168.1.10:3000 atau https://server-anda.com"
                className="min-w-0 flex-1 rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={testingConn}
                onClick={async () => {
                  setTestingConn(true);
                  const res = await testServerConnection(serverUrlDraft);
                  setTestingConn(false);
                  if (res.normalizedUrl) {
                    setServerUrlDraft(res.normalizedUrl);
                  }
                  setConnTestResult(
                    res.ok
                      ? { ok: true, text: `Terhubung ke ${res.normalizedUrl || 'server'} (${res.latencyMs ?? 0} ms)` }
                      : { ok: false, text: res.error ?? 'Gagal terhubung ke server.' }
                  );
                }}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 font-semibold disabled:opacity-50"
              >
                {testingConn ? 'Menguji...' : 'Uji Koneksi'}
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[var(--primary)] px-4 py-2 font-bold text-[var(--text-inverted)]"
              >
                Simpan Server
              </button>
            </form>
            {connTestResult && (
              <div
                className={`text-[11px] font-semibold ${
                  connTestResult.ok ? 'text-[var(--success)]' : 'text-[var(--error)]'
                }`}
              >
                {connTestResult.text}
              </div>
            )}
          </ReShoesCard>
        )}

        <footer className="border-t border-[var(--divider-subtle)] pt-4 text-center text-[11px] text-[var(--text-muted)]">
          ReShoes Banjarbaru • Workshop Operations &amp; Financial OS • Created by <span className="font-semibold text-[var(--text-secondary)]">Rio Pratama</span>
        </footer>
      </div>

      {/* Mandatory PIN Dialog */}
      <ModalDialog
        open={Boolean(selectedMember)}
        onClose={closeModal}
        title={
          setupOwnerMode
            ? 'Aktivasi PIN Owner Pertama Kali'
            : `Masukkan PIN — ${selectedMember?.displayName ?? ''}`
        }
        maxWidthClass="max-w-sm"
      >
        {selectedMember && (
          <form onSubmit={(e) => void handlePinSubmit(e)} className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-xl bg-[var(--surface-secondary)] px-3 py-2">
              <div>
                <div className="font-bold">{selectedMember.displayName}</div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {selectedMember.slotCode} · {APP_ROLE_LABELS[selectedMember.role]}
                </div>
              </div>
              <ShieldCheck className="h-4 w-4 text-[var(--brand-gold)]" />
            </div>

            {setupOwnerMode && (
              <p className="rounded-xl border border-[var(--warning)]/30 bg-[var(--warning-bg)] p-2.5 text-[11px] text-[var(--warning)]">
                Buat PIN 4–8 digit angka untuk akun Owner. Setelah masuk, Anda dapat mengatur PIN Admin &amp; Teknisi di menu Akun.
              </p>
            )}

            <div>
              <label className="mb-1 block font-semibold">
                {setupOwnerMode ? 'PIN Baru Owner (4–8 digit)' : 'PIN Akses (4–8 digit)'}
              </label>
              <div className="relative">
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••••"
                  autoFocus
                  className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3.5 py-2.5 pr-10 text-base tracking-[0.3em] outline-none focus:border-[var(--primary)]"
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  aria-label="Tampilkan atau sembunyikan PIN"
                >
                  {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {setupOwnerMode && (
              <div>
                <label className="mb-1 block font-semibold">Konfirmasi PIN Owner</label>
                <input
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={8}
                  value={confirmPinInput}
                  onChange={(e) => setConfirmPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••••"
                  className="font-mono-num w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3.5 py-2.5 text-base tracking-[0.3em] outline-none focus:border-[var(--primary)]"
                />
              </div>
            )}

            {formError && (
              <div className="rounded-xl border border-[var(--error)]/30 bg-[var(--error-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--error)]">
                {formError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeModal}
                className="min-h-[38px] rounded-xl border border-[var(--border-default)] px-3.5 py-2 font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[38px] rounded-xl bg-[var(--primary)] px-4 py-2 font-bold text-[var(--text-inverted)] disabled:opacity-50"
              >
                {submitting ? 'Memverifikasi...' : setupOwnerMode ? 'Aktifkan PIN & Masuk' : 'Verifikasi & Masuk'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
};
