import { useDevicePreference } from '@/features/progress/use-device-preference';
import { DEFAULT_LAYOUT, parseLayout } from './today-model';

// The Today layout is a display preference kept on this device for each member (B-02): card names only.
export const layoutKey = (memberId: string) => `fitlog.today.layout.v1.${memberId}`;

export function useTodayLayout(memberId: string) {
  const { value, save, saveFailed } = useDevicePreference(
    layoutKey(memberId),
    parseLayout,
    DEFAULT_LAYOUT,
  );
  return { layout: value, save, saveFailed };
}
