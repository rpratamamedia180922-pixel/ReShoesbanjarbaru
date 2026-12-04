import React, { useMemo, useState } from 'react';
import { ArrowRight, Mail, Monitor, Moon, ShieldCheck, Sun, UserCheck, UserPlus } from 'lucide-react';
import { ReShoesCard, StatusBadge } from '../components/SharedComponents';
import { useReShoes } from '../store/ReShoesContext';
import { APP_ROLE_LABELS } from '../types/models';

export const AuthScreen: React.FC = () => {
  const {
    state,
    loginWithEmail,
    loginWithGoogleEmail,
    setAppearanceMode,
    isStandaloneApp,
    serverUrl,
    setServerUrl,
    resetServerUrl,
    testServerConnection,
    connectionStatus,
  } = useReShoes();

  const [emailInput, setEmailInput] = useState('');
  const [submittingEmail, setSubmittingEmail] = useState<string | null>(null);
  const [submittingGoogle, setSubmittingGoogle] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [serverUrlDraft, setServerUrlDraft] = useState(serverUrl);
  const [testingConn, setTestingConn] = useState(false);
  const [connTestResult, setConnTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const activeMembers = useMemo(() => state.members.filter((m) => m.active), [state.members]);
  const pendingInvites = useMemo(
    () =>
      state.invites.filter(
        (inv) =>
          (inv.status === 'PENDING' || !inv.status) &&
          !activeMembers.some((m) => m.email.toLowerCase() === inv.email.toLowerCase())
      ),
    [state.invites, activeMembers]
  );

  const performEmailLogin = async (targetEmail: string) => {
    const cleaned = targetEmail.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setFormError('Masukkan alamat email yang valid.');
      return;
    }
    setFormError(null);
    setSubmittingEmail(cleaned);
    const res = await loginWithEmail(cleaned);
    setSubmittingEmail(null);
    if (!res.ok) {
      setFormError(res.error ?? 'Email belum terdaftar atau belum diundang oleh Owner.');
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performEmailLogin(emailInput);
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
                  Sistem produksi per-tahap (batch 5 pasang), thermal print langsung, payroll teknisi, dan akses undangan email.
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

        {/* Email Login Card */}
        <ReShoesCard className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold">Masuk dengan Email &amp; Undangan Owner</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Tanpa PIN. Gunakan email akun terdaftar atau email yang sudah diundang oleh Owner workshop.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-1.5 text-xs font-bold text-[var(--brand-gold)]">
              <ShieldCheck className="h-3.5 w-3.5" />
              {connectionStatus === 'online' ? 'Terintegrasi Web Online' : 'Akses Email & Undangan'}
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <form onSubmit={(e) => void handleFormSubmit(e)} className="flex flex-1 flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Masukkan email akun atau email undangan (misal: shoesre7@gmail.com)"
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] py-2.5 pl-9 pr-3 text-xs outline-none focus:border-[var(--primary)]"
                />
              </div>
              <button
                type="submit"
                disabled={Boolean(submittingEmail) || submittingGoogle}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[var(--primary)] px-5 py-2 text-xs font-extrabold text-[var(--text-inverted)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
              >
                <span>{submittingEmail ? 'Memasukkan...' : 'Masuk dengan Email'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>

            {!isStandaloneApp && (
              <button
                type="button"
                disabled={Boolean(submittingEmail) || submittingGoogle}
                onClick={async () => {
                  setFormError(null);
                  setSubmittingGoogle(true);
                  const res = await loginWithGoogleEmail();
                  setSubmittingGoogle(false);
                  if (!res.ok) {
                    setFormError(res.error ?? 'Email Google belum terdaftar atau belum diundang Owner.');
                  }
                }}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[var(--border-strong)] bg-[var(--surface-secondary)] px-4 py-2 text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-tertiary)] disabled:opacity-60"
              >
                <Mail className="h-3.5 w-3.5 text-[var(--brand-gold)]" />
                <span>{submittingGoogle ? 'Menghubungkan...' : 'Masuk via Google'}</span>
              </button>
            )}
          </div>

          {formError && (
            <div className="rounded-xl border border-[var(--error)]/30 bg-[var(--error-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--error)]">
              {formError}
            </div>
          )}
        </ReShoesCard>

        {/* Active Workshop Accounts */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-muted)]">
              Pilih Akun Workshop Terdaftar ({activeMembers.length})
            </h3>
            <span className="text-[11px] text-[var(--text-muted)]">
              Owner memiliki akses penuh untuk berpindah ke semua akun setelah masuk
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {activeMembers.map((member) => {
              const isOwnerRole = member.role === 'OWNER';
              const isAdminRole = member.role === 'ADMIN' || member.role === 'QC_INSPECTOR';
              const isBusy = submittingEmail === member.email.toLowerCase();
              return (
                <ReShoesCard
                  key={member.id}
                  onClick={() => {
                    if (!submittingEmail) {
                      setEmailInput(member.email);
                      void performEmailLogin(member.email);
                    }
                  }}
                  className="flex flex-col justify-between gap-3 hover:bg-[var(--surface-secondary)]/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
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
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--success)]">
                      <Mail className="h-3.5 w-3.5" />
                      Email Terverifikasi
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-[var(--primary)]">
                      <UserCheck className="h-3.5 w-3.5" />
                      {isBusy ? 'Masuk...' : 'Masuk'}
                    </span>
                  </div>
                </ReShoesCard>
              );
            })}
          </div>
        </div>

        {/* Active Pending Email Invites */}
        {pendingInvites.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--brand-gold)]">
              Undangan Email Aktif dari Owner ({pendingInvites.length})
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pendingInvites.map((inv) => {
                const isBusy = submittingEmail === inv.email.toLowerCase();
                return (
                  <ReShoesCard
                    key={inv.id}
                    onClick={() => {
                      if (!submittingEmail) {
                        setEmailInput(inv.email);
                        void performEmailLogin(inv.email);
                      }
                    }}
                    className="flex flex-col justify-between gap-2.5 border-[var(--brand-gold)]/45 bg-[var(--primary-tint)]/20 hover:opacity-95"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[var(--text-primary)]">{inv.displayName}</div>
                        <div className="truncate text-[11px] text-[var(--text-muted)]">{inv.email}</div>
                      </div>
                      <StatusBadge label="Undangan Baru" tone="gold" />
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--divider-subtle)] pt-2 text-xs">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        {APP_ROLE_LABELS[inv.role]} · {inv.slotCode}
                      </span>
                      <span className="inline-flex items-center gap-1 font-bold text-[var(--primary)]">
                        <UserPlus className="h-3.5 w-3.5" />
                        {isBusy ? 'Mengaktifkan...' : 'Terima & Masuk'}
                      </span>
                    </div>
                  </ReShoesCard>
                );
              })}
            </div>
          </div>
        )}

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
              <button
                type="button"
                onClick={() => {
                  const next = resetServerUrl();
                  setServerUrlDraft(next);
                  setConnTestResult(null);
                }}
                className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-secondary)] px-3 py-2 font-semibold"
              >
                Reset Default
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
          ReShoes Banjarbaru v1.1.0 (Web + Cloud) • Workshop Operations &amp; Financial OS • Created by <span className="font-semibold text-[var(--text-secondary)]">Rio Pratama</span>
        </footer>
      </div>
    </div>
  );
};
