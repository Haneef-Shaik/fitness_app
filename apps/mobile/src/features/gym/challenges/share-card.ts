import { Share } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

/** The exported picture's size in pixels (4:5, what chat apps show whole). */
export const CARD_PIXELS = { width: 1080, height: 1350 } as const;
const FILE_NAME = 'fitlog-share-card.png';

export interface Picture {
  toDataURL?: (done: (base64: string) => void, options?: object) => void;
}

/** A name on at most `lines` lines of about `width` characters; what does not fit is cut with a mark, never silently. */
export function wrapText(text: string, width: number, lines: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if ([...next].length <= width || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  const kept = out.slice(0, lines);
  if (out.length > lines) kept[lines - 1] = `${kept[lines - 1]}…`;
  return kept.map((each) => clip(each, width));
}

/** By characters, not UTF-16 units, so a Devanagari or emoji character is never split in two. */
function clip(line: string, width: number): string {
  const letters = [...line];
  return letters.length > width ? `${letters.slice(0, width - 1).join('')}…` : line;
}

/**
 * Hands the card to the system share sheet, only ever on the member's press. The picture is written to the cache for the sheet
 * and removed afterwards. Where a picture cannot be made or shared, the same words go as text, under the same choices.
 */
export async function shareCard(picture: Picture | null, words: string): Promise<void> {
  if (!picture?.toDataURL || !(await Sharing.isAvailableAsync())) {
    await Share.share({ message: words });
    return;
  }
  const base64 = await new Promise<string>((done) => picture.toDataURL!(done, CARD_PIXELS));
  const file = new File(Paths.cache, FILE_NAME);
  if (file.exists) file.delete();
  file.create();
  try {
    file.write(base64, { encoding: 'base64' });
    await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png' });
  } finally {
    file.delete();
  }
}
