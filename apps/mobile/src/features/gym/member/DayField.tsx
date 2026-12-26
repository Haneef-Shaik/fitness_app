import { addDays } from '@fitlog/domain';
import { DateField } from '@/ui';

const YEAR_DAYS = 366;

/** A day at the gym, chosen on the calendar and never typed. It starts on the day it holds, so it has no empty state. */
export function DayField(props: {
  readonly label: string;
  /** YYYY-MM-DD */
  readonly value: string;
  readonly onChange: (day: string) => void;
  readonly today: string;
  readonly min?: string;
  readonly max?: string;
}) {
  const { label, value, onChange, today, min, max } = props;
  return (
    <DateField
      label={label}
      value={value}
      onChange={onChange}
      placeholder={label}
      openYear={Number(today.slice(0, 4))}
      min={min ?? addDays(today, -YEAR_DAYS)}
      max={max ?? addDays(today, YEAR_DAYS)}
    />
  );
}
