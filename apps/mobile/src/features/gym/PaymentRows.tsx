import { View } from 'react-native';
import { formatDateTime } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { ListRow } from '@/ui';
import type { RecentPayment } from './dashboard';
import { useGym } from './GymProvider';
import { inr } from './hooks';
import { paymentMethodLabel } from './payment-method';
import { useGymOpen } from './use-gym-open';

/** Payments as rows: who, how and when, and how much. A row opens the member, where the receipt is. */
export function PaymentRows({ payments }: { readonly payments: readonly RecentPayment[] }) {
  const { gym } = useGym();
  const open = useGymOpen();
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.sm }}>
      {payments.map((payment) => (
        <ListRow
          key={payment.id}
          title={payment.name}
          supporting={`${paymentMethodLabel(payment.method)} · ${formatDateTime(payment.received_at, gym.timezone)}`}
          figure={inr(payment.amount_paise)}
          onPress={() => open.member(payment.member_id)}
        />
      ))}
    </View>
  );
}
