import { Component, type PropsWithChildren } from 'react';
import { t } from '@/lib/i18n';
import { Card, StatePanel } from '@/ui';

interface State {
  failed: boolean;
}

/** One Today card's failure stays inside that card (PRD 11.3): the panel names it, the other cards keep drawing. */
export class CardBoundary extends Component<
  PropsWithChildren<{ card: string; resetKey: unknown }>,
  State
> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  /** New records may draw the card again, so a changed source clears the failure. */
  componentDidUpdate(previous: { resetKey: unknown }) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey)
      this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Card>
        <StatePanel
          kind="error"
          title={t('todayCardFailed')}
          testID={`today-card-error-${this.props.card}`}
        />
      </Card>
    );
  }
}
