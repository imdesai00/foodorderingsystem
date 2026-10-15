import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from '@/components/ui';

/** Last line of defence: a render error shows a designed screen with a reload, never a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(error: Error, info: ErrorInfo) { console.error('UI error', error, info.componentStack); }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="container-page flex min-h-[60vh] items-center justify-center py-16">
        <ErrorState title="Something broke on our side" message="Please reload the page. If it keeps happening, call or email us." onRetry={() => window.location.reload()} retryLabel="Reload page" />
      </div>
    );
  }
}
