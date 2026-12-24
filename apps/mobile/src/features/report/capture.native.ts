import { captureScreen } from 'react-native-view-shot';

/** The screen as a JPEG in base64, or null when the phone will not give one: a report can go without a picture. */
export async function captureScreenshot(): Promise<string | null> {
  try {
    const picture = await captureScreen({ format: 'jpg', quality: 0.6, result: 'base64' });
    return picture.replace(/\s/g, '') || null;
  } catch {
    return null;
  }
}
