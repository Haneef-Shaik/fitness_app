import { useEffect, type RefObject } from 'react';
import type { View } from 'react-native';
import { ReportButton } from './ReportButton';

/** Where the button rests over a sheet or a dialog: near the top, where neither usually has a control. */
const REST_SHARE = 0.1;

export type OpenWindow = RefObject<View | null>;

export interface ReportWindowProps {
  window: OpenWindow;
  hidden: boolean;
  /** Told while the window is open; returns what to call once it closes. */
  onOpen: (window: OpenWindow) => () => void;
  onPress: () => void;
}

/** The report button of one open sheet or dialog. It stays mounted while hidden, so the window is still known to be open. */
export function ReportWindow({ window, hidden, onOpen, onPress }: ReportWindowProps) {
  useEffect(() => onOpen(window), [onOpen, window]);
  if (hidden) return null;
  return <ReportButton testID="report-window-button" restShare={REST_SHARE} onPress={onPress} />;
}
