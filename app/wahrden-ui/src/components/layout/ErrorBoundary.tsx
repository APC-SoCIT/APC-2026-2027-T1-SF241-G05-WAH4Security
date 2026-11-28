import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorPanel } from '../ui/Feedback';

interface Props { children: ReactNode; resetKey: string }
interface State { failed: boolean; code: string }

/** Core pattern 8: staff never see code, file paths or traces. They see what happened, what to do, and a reference code. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, code: '' };

  static getDerivedStateFromError(): State {
    return { failed: true, code: `WAH-${Math.random().toString(36).slice(2, 6).toUpperCase()}` };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The technical detail goes to the console for developers, never to the screen.
    console.error('[WAHrden]', error, info.componentStack);
  }

  componentDidUpdate(prev: Props): void {
    if (prev.resetKey !== this.props.resetKey && this.state.failed) this.setState({ failed: false, code: '' });
  }

  render(): ReactNode {
    if (this.state.failed) {
      return <ErrorPanel code={this.state.code} onRetry={() => this.setState({ failed: false, code: '' })} />;
    }
    return this.props.children;
  }
}
