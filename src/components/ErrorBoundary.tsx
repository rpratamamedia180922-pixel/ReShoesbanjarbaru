import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let msg = error.message || 'Terjadi kesalahan pada aplikasi.';
    try {
      const parsed = JSON.parse(msg) as { error?: string; operationType?: string; path?: string };
      if (parsed.error && parsed.operationType) {
        msg = `Akses data cloud (${parsed.operationType}) gagal: ${parsed.error}`;
      }
    } catch {
      // Standard error message
    }
    return { hasError: true, message: msg };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('ReShoes ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#0B141D] p-6 text-white">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-white/10 bg-[#101C28] p-6 shadow-xl">
            <h1 className="text-lg font-extrabold text-[#E5B339]">Pemulihan Aplikasi ReShoes</h1>
            <p className="text-xs text-slate-300">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#E5B339] px-4 py-2 text-xs font-extrabold text-[#101C28]"
            >
              Muat Ulang Aplikasi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
