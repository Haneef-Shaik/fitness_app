import { useCallback, useEffect, useMemo, useState } from 'react';
import { isOpenAnalysis, type AiAnalysis, type AiFoodStatus } from '@fitlog/domain';
import { asFoodAiError, nativeFoodAi, type FoodAiErrorCode } from '@/data/food-ai';

export const POLL_MS = 2_000;
/** Without a connection the screen asks again more slowly. */
const RETRY_MS = 6_000;

export const useFoodAiClient = () => useMemo(() => nativeFoodAi(), []);

/** Whether this account may use food AI: the plan and the member's permission, both read from the server. */
export function useAiStatus() {
  const client = useFoodAiClient();
  const [status, setStatus] = useState<AiFoodStatus | null>(null);
  const [error, setError] = useState<FoodAiErrorCode | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    client.status().then(
      (next) => live && (setStatus(next), setError(null)),
      (e: unknown) => live && setError(asFoodAiError(e).code),
    );
    return () => {
      live = false;
    };
  }, [client, round]);
  const allow = useCallback(async () => {
    try {
      setStatus(await client.consent('accepted'));
      setError(null);
    } catch (e) {
      setError(asFoodAiError(e).code);
    }
  }, [client]);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  return { status, error, allow, reload };
}

/** One analysis, read again while it is queued or processing. */
export function useAnalysis(id: string) {
  const client = useFoodAiClient();
  const [analysis, setAnalysis] = useState<AiAnalysis | null>(null);
  const [error, setError] = useState<FoodAiErrorCode | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const next = await client.get(id);
        if (!live) return;
        setAnalysis(next);
        setError(null);
        if (isOpenAnalysis(next.status)) timer = setTimeout(() => void load(), POLL_MS);
      } catch (e) {
        if (!live) return;
        const code = asFoodAiError(e).code;
        setError(code);
        // Only a missing analysis ends the polling: a passing failure must not leave the screen waiting forever.
        if (code !== 'not_found') timer = setTimeout(() => void load(), RETRY_MS);
      }
    };
    void load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [client, id, round]);
  return { client, analysis, error, setAnalysis, reload: () => setRound((n) => n + 1) };
}
