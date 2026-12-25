import type { RefObject } from 'react';
import type { View } from 'react-native';
import { captureRef, captureScreen } from 'react-native-view-shot';

const OPTIONS = { format: 'jpg', quality: 0.6, result: 'base64' } as const;

/**
 * The screen as a JPEG in base64, or null when the phone will not give one: a report can go without a picture. A picture of
 * the screen leaves out a sheet or a dialog, which Android draws in a window of its own, so the open one is passed here.
 */
export async function captureScreenshot(window?: RefObject<View | null>): Promise<string | null> {
  try {
    const picture = await (window ? captureRef(window, OPTIONS) : captureScreen(OPTIONS));
    return picture.replace(/\s/g, '') || null;
  } catch {
    return null;
  }
}
