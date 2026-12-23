import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { widgetPublisher } from './publish';
import type { WidgetPublisher } from './publisher';

/**
 * Takes the figures off the widgets when the account leaves this phone: signed out, refused (the app signs it out), or
 * replaced by another. Mounted outside the member workspace, so it outlives it. The initial event is ignored: a start
 * with the server out of reach opens the member without a session (D15). Renders nothing.
 */
export function WidgetAccountWatch({
  auth = supabase?.auth,
  publisher = widgetPublisher,
}: {
  auth?: Pick<SupabaseClient['auth'], 'onAuthStateChange'>;
  publisher?: Pick<WidgetPublisher, 'sessionChanged'>;
}) {
  useEffect(() => {
    if (!auth) return;
    const {
      data: { subscription },
    } = auth.onAuthStateChange((event, session) => {
      // A clear that fails is tried again by the signed-out screens and by the next account's first publish.
      if (event !== 'INITIAL_SESSION')
        publisher.sessionChanged(session?.user.id ?? null).catch(() => undefined);
    });
    return () => subscription.unsubscribe();
  }, [auth, publisher]);
  return null;
}
