import { View } from 'react-native';
import { t } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { AppText, Chip } from '@/ui';
import { categoryLabel } from './food-categories';

/** Which meal, as one row of chips. The meal chosen now is always among them, even one the list no longer has. */
export function MealChips({
  categories,
  value,
  onChange,
  label = t('foodChooseCategory'),
}: {
  readonly categories: readonly string[];
  readonly value: string;
  readonly onChange: (category: string) => void;
  readonly label?: string;
}) {
  const { theme } = useTheme();
  const names = categories.includes(value) ? categories : [...categories, value];
  return (
    <View>
      <AppText variant="label" tone="muted">
        {label}
      </AppText>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: theme.spacing.sm }}>
        {names.map((name) => (
          <Chip
            key={name}
            label={categoryLabel(name)}
            selected={name === value}
            onPress={() => onChange(name)}
          />
        ))}
      </View>
    </View>
  );
}
