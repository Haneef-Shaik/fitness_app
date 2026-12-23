import { useSyncExternalStore } from 'react';
import { checkinEntries, type CheckinEntry } from '@/data/gym-checkin-outbox';
import { useMember } from '@/data/MemberProvider';

/** This account's check-ins at one gym, kept on the phone, re-read whenever the store changes (a send settling shows at once). */
export function useCheckinEntries(gymId: string): readonly CheckinEntry[] {
  const { store } = useMember();
  useSyncExternalStore(store.subscribe, store.getSnapshot);
  return checkinEntries(store, gymId);
}
