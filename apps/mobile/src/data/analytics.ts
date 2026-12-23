import { useEffect } from 'react';
import * as Crypto from 'expo-crypto';
import { analyticsRecordArgsSchema, type ClientAnalyticsEvent } from '@fitlog/domain';
import { supabase } from '@/lib/supabase';

// PL-10: the two product events only the phone can see (docs/operations/EVENTS.md). One call each, sent once and never stored,
// so nothing waits on the phone to cross into another account or to be cleared at sign-out or erasure. The call names the
// account that did the thing; the server drops it unless that account is still the signed-in one.

export async function recordAnalyticsEvent(
  event: ClientAnalyticsEvent,
  userId: string,
): Promise<void> {
  if (!supabase) return;
  try {
    const args = analyticsRecordArgsSchema.parse({
      p_event: event,
      p_operation_id: Crypto.randomUUID(),
      p_user: userId,
    });
    await supabase.rpc('analytics_record_v1', args);
  } catch {
    // A measurement is never the member's problem: no message, no retry, nothing kept.
  }
}

/** Records `event` once each time the screen opens. */
export function useScreenEvent(event: ClientAnalyticsEvent, userId: string): void {
  useEffect(() => {
    void recordAnalyticsEvent(event, userId);
  }, [event, userId]);
}
