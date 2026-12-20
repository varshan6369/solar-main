import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
  variant?: 'panel' | 'fullscreen';
}

const MAX_SOFT_RETRIES = 2;
const RETRY_WINDOW_MS = 10_000;

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  resetKey: number;
  retryCount: number;
  lastErrorAt: number;
}

/**
 * Prevents an uncaught React render error inside any HUD panel or 3D view
 * from blanking out the entire observatory application.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    hasError: false,
    message: '',
    resetKey: 0,
    retryCount: 0,
    lastErrorAt: 0,
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  public override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const now = Date.now();
    this.setState((prev) => ({
      retryCount: now - prev.lastErrorAt < RETRY_WINDOW_MS ? prev.retryCount + 1 : 1,
      lastErrorAt: now,
    }));
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = (): void => {
    this.setState((prev) => ({
      hasError: false,
      message: '',
      resetKey: prev.resetKey + 1,
    }));
  };

  public override render(): React.ReactNode {
    if (this.state.hasError) {
      const canSoftRecover = this.state.retryCount <= MAX_SOFT_RETRIES;
      const isFullscreen = (this.props.variant ?? 'fullscreen') === 'fullscreen';
      return (
        <div className={isFullscreen ? "fixed inset-0 z-50 bg-[#04070f] text-slate-100 flex items-center justify-center p-6" : "relative w-full h-full min-h-[8rem] bg-slate-950/90 text-slate-100 flex items-center justify-center p-4 rounded-xl border border-white/15"}>
          <div className="max-w-md w-full rounded-2xl border border-white/15 bg-slate-900/90 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-300">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h2 className="text-sm font-semibold tracking-tight">
                {this.props.fallbackTitle ?? 'Observatory Viewport Recovery'}
              </h2>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {canSoftRecover
                ? 'A rendering error interrupted the current view. You can reset the interface below without leaving the page.'
                : 'This view crashed repeatedly during recovery. Reload the application to reset the 3D context cleanly.'}
            </p>
            {this.state.message && (
              <p className="text-[10px] font-mono text-slate-400 bg-black/40 border border-white/10 rounded p-2 break-words">
                {this.state.message}
              </p>
            )}
            <div className="flex items-center gap-2 pt-1">
              {canSoftRecover && (
                <button
                  type="button"
                  onClick={this.handleReload}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Recover View</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => window.location.reload()}
                className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  canSoftRecover
                    ? 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/15'
                    : 'bg-sky-500/25 hover:bg-sky-500/35 text-sky-100 border border-sky-400/50'
                }`}
              >
                Reload App
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>;
  }
}
