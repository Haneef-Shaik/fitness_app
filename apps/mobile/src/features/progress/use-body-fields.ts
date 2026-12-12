import { useDevicePreference } from './use-device-preference';
import { DEFAULT_FIELDS, parseFields } from './body-model';

/** The body fields the member tracks (I-06), kept on this device. */
export const fieldsKey = (memberId: string) => `fitlog.body.fields.v1.${memberId}`;
export function useBodyFields(memberId: string) {
  return useDevicePreference(fieldsKey(memberId), parseFields, [...DEFAULT_FIELDS]);
}
