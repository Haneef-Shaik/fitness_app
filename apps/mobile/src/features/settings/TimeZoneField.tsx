import { useEffect, useRef, useState } from 'react';
import { t, tf } from '@/lib/i18n';
import { AppButton, Field } from '@/ui';
import { StatusLine } from './parts';
import { sameTimeZone, zoneNameFrom } from './time-zone';

/**
 * The time zone, typed by name or taken from this phone. Many names start with another one (Etc/GMT+1, Etc/GMT+10), so it is
 * saved when the member is done with the field: on leaving it, on the keyboard's Done, and on leaving the screen.
 */
export function TimeZoneField({
  value,
  refused,
  onSave,
}: {
  value: string;
  /** A name the server did not know: it stays in the field, with the error, until it is changed. */
  refused: string | null;
  onSave: (zone: string) => void;
}) {
  // Null follows the saved zone. The ref is what is typed right now, so Done and the blur after it save once.
  const [typed, setTyped] = useState<string | null>(null);
  const latest = useRef<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const shown = typed ?? refused ?? value;

  const type = (text: string | null) => {
    latest.current = text;
    setTyped(text);
    setInvalid(false);
  };
  const commit = () => {
    if (latest.current === null) return;
    const zone = zoneNameFrom(latest.current);
    if (zone === null) return setInvalid(true);
    type(null);
    onSave(zone);
  };
  // Going back does not always take the focus from the field first.
  const leave = useRef(commit);
  useEffect(() => {
    leave.current = commit;
  });
  useEffect(() => () => leave.current(), []);

  return (
    <>
      <Field
        label={t('timezoneLabel')}
        value={shown}
        onChangeText={type}
        onBlur={commit}
        onSubmitEditing={commit}
        returnKeyType="done"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {(invalid || (typed === null && refused !== null)) && (
        <StatusLine text={t('setZoneInvalid')} tone="error" />
      )}
      {!sameTimeZone(shown.trim(), deviceZone) && (
        <AppButton
          variant="outline"
          label={tf('setUseDeviceZone', { zone: deviceZone })}
          onPress={() => {
            type(null);
            onSave(deviceZone);
          }}
        />
      )}
    </>
  );
}
