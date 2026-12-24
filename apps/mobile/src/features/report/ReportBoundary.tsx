import { Component, type ErrorInfo, type PropsWithChildren } from 'react';
import { t } from '@/lib/i18n';
import { captureError } from '@/lib/monitoring';
import { Screen, StatePanel } from '@/ui';
import type { ReportSubject } from './report-context';
import { describeFailure } from './report-payload';

interface Props {
  readonly onReport: (subject: ReportSubject) => void;
}

interface State {
  readonly failure: string | null;
}

/**
 * Catches a screen that fails to draw, which would otherwise close the app and take the report button with it. The
 * failure still reaches the error monitor, and the member can report it or try again.
 */
export class ReportBoundary extends Component<PropsWithChildren<Props>, State> {
  state: State = { failure: null };

  static getDerivedStateFromError(error: unknown): State {
    return { failure: describeFailure(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    captureError(error);
    this.setState({ failure: describeFailure(error, info.componentStack) });
  }

  render() {
    const { failure } = this.state;
    if (failure === null) return this.props.children;
    return (
      <Screen>
        <StatePanel
          kind="error"
          testID="report-crash"
          title={t('reportCrashTitle')}
          body={t('reportCrashBody')}
          action={{ label: t('reportThis'), onPress: () => this.props.onReport({ failure }) }}
          secondaryAction={{
            label: t('tryAgain'),
            onPress: () => this.setState({ failure: null }),
          }}
        />
      </Screen>
    );
  }
}
