import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Copy, Check, ShieldCheck, Home } from 'lucide-react';
import { copyTextToClipboard } from '../utils/clipboard';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  copied: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  private copyTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      error,
      errorInfo: null,
      copied: false,
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an unhandled runtime error:', error, errorInfo);
    
    // Auto-reload once if dynamic import / chunk load failed due to a new deployment
    if (
      error?.message?.includes('Failed to fetch dynamically imported module') ||
      error?.message?.includes('ChunkLoadError') ||
      error?.message?.includes('Importing a module script failed')
    ) {
      if (typeof window !== 'undefined') {
        const reloaded = sessionStorage.getItem('error_boundary_chunk_reloaded');
        if (!reloaded) {
          sessionStorage.setItem('error_boundary_chunk_reloaded', 'true');
          window.location.reload();
          return;
        }
      }
    }

    this.setState({
      error,
      errorInfo,
    });
  }

  private handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
    });
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  public componentWillUnmount() {
    if (this.copyTimer !== null) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
  }

  private handleCopyError = async () => {
    const errorDetails = `Error: ${this.state.error?.message || 'Unknown'}\nStack: ${this.state.error?.stack || ''}\nComponentStack: ${this.state.errorInfo?.componentStack || ''}`;
    const ok = await copyTextToClipboard(errorDetails);
    if (ok) {
      this.setState({ copied: true });
      if (this.copyTimer !== null) clearTimeout(this.copyTimer);
      this.copyTimer = setTimeout(() => {
        this.setState({ copied: false });
        this.copyTimer = null;
      }, 2500);
    }
  };

  public render() {
    if (this.state.hasError) {
      const isChunkLoadError =
        this.state.error?.message?.includes('Failed to fetch dynamically imported module') ||
        this.state.error?.message?.includes('ChunkLoadError') ||
        this.state.error?.message?.includes('Importing a module script failed');

      return (
        <div className="min-h-screen w-full flex items-center justify-center p-4 bg-[#0D0F12] text-[#E2E8F0] select-none font-sans">
          <div className="w-full max-w-lg bg-[#13151A] border border-[#232732] rounded-2xl shadow-2xl overflow-hidden p-6 animate-in fade-in zoom-in-95">
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-3 shadow-md ${
              isChunkLoadError
                ? 'bg-blue-950/60 border border-blue-700/60 text-blue-400'
                : 'bg-rose-950/60 border border-rose-800/60 text-rose-400'
            }`}>
              {isChunkLoadError ? (
                <RefreshCw className="w-6 h-6 stroke-[2.2]" />
              ) : (
                <AlertTriangle className="w-6 h-6 stroke-[2.2]" />
              )}
            </div>

            <div className="text-center">
              <h2 className="text-base sm:text-lg font-bold text-neutral-100 tracking-tight">
                {isChunkLoadError
                  ? 'Pembaruan Aplikasi Tersedia'
                  : this.props.fallbackTitle || 'Terjadi Kendala pada Antarmuka'}
              </h2>
              <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed max-w-sm mx-auto">
                {isChunkLoadError
                  ? 'Versi aplikasi terbaru telah dirilis di server. Muat ulang halaman untuk memuat pembaruan terkini.'
                  : 'Aplikasi mendeteksi interupsi tak terduga. Seluruh catatan, jadwal, dan basis data Anda tetap tersimpan aman di penyimpanan browser & cadangan cloud Anda.'}
              </p>
            </div>

            {/* Error Message Box */}
            <div className="mt-4 p-3 rounded-xl bg-[#161820] border border-[#252934] font-mono text-[11px] text-zinc-300 overflow-x-auto max-h-32">
              <span className={`font-semibold ${isChunkLoadError ? 'text-blue-400' : 'text-rose-400'}`}>
                {isChunkLoadError ? 'Status: ' : 'Pesan: '}
              </span>
              {isChunkLoadError
                ? 'Modul versi lama telah diperbarui di server.'
                : this.state.error?.message || 'Unknown runtime error'}
            </div>

            {/* Action Buttons */}
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={this.handleReload}
                className="px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-600 text-white font-medium text-xs flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                id="btn-error-reload-now"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Muat Ulang Versi Terbaru</span>
              </button>

              {!isChunkLoadError && (
                <button
                  type="button"
                  onClick={this.handleReset}
                  className="px-3.5 py-2 rounded-xl bg-[#181B22] hover:bg-[#20242D] border border-[#272B35] text-zinc-200 font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                  id="btn-error-retry"
                >
                  <Home className="w-3.5 h-3.5 text-zinc-400" />
                  <span>Pulihkan Tampilan</span>
                </button>
              )}

              <button
                type="button"
                onClick={this.handleCopyError}
                className="px-3 py-2 rounded-xl bg-[#181B22] hover:bg-[#20242D] border border-[#272B35] text-zinc-300 font-medium text-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                id="btn-error-copy"
                title="Salin rincian error untuk tim teknis"
              >
                {this.state.copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-zinc-400" />
                    <span>Salin Log</span>
                  </>
                )}
              </button>
            </div>

            <div className="mt-4 pt-3 border-t border-[#1F232D] flex items-center justify-between text-[10px] text-zinc-500 font-mono">
              <span className="flex items-center gap-1 text-emerald-400">
                <ShieldCheck className="w-3 h-3" />
                <span>Browser &amp; Cloud Data Protected</span>
              </span>
              <span>GoWa Studio v1.0.1</span>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
