import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  isTemporaryConnectivity: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      isTemporaryConnectivity: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = String(error?.message || '').toLowerCase();
    const isTemporaryConnectivity =
      raw.includes('chunk') ||
      raw.includes('dynamically imported module') ||
      raw.includes('failed to fetch') ||
      raw.includes('network');

    return {
      hasError: true,
      isTemporaryConnectivity,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application recovery triggered:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-6 shadow-md space-y-4 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              {this.state.isTemporaryConnectivity
                ? 'Connection Refresh Needed'
                : 'Please Reload Kutumba Finance'}
            </h2>
            <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
              {this.state.isTemporaryConnectivity
                ? 'The app updated or your connection dropped briefly. Reload to continue safely.'
                : 'Something interrupted the screen while loading. Your saved data is safe—please reload to continue.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 px-4 text-xs font-bold text-white hover:bg-emerald-700 transition"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Reload Application</span>
          </button>
        </div>
      </div>
    );
  }
}
