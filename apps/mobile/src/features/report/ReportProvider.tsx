import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { useSegments } from 'expo-router';
import { getCurrentLocale } from '@/lib/i18n';
import { useTheme } from '@/theme';
import { WindowOverlay, type RenderWindowOverlay } from '@/ui/WindowOverlay';
import { captureScreenshot } from './capture';
import { ReportBoundary } from './ReportBoundary';
import { ReportButton } from './ReportButton';
import { ReportContext, type ReportSubject } from './report-context';
import { nextTrail, type ReportAnswers } from './report-details';
import { reportPayload, screenPattern, type ReportDraft } from './report-payload';
import { ReportSheet } from './ReportSheet';
import { ReportWindow, type OpenWindow } from './ReportWindow';
import { sendReport } from './send-report';

const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/**
 * Problem reports from testers. Only a build with EXPO_PUBLIC_REPORT_URL has them (the Play testing bundle,
 * scripts/staging/build-aab.mjs); any other build draws its children and nothing else.
 */
export function ReportProvider({ children }: PropsWithChildren) {
  const url = process.env.EXPO_PUBLIC_REPORT_URL ?? '';
  return url ? <Reporter url={url}>{children}</Reporter> : children;
}

function Reporter({ url, children }: PropsWithChildren<{ url: string }>) {
  const { theme } = useTheme();
  const { width, height, fontScale } = useWindowDimensions();
  const screen = screenPattern(useSegments());
  const [draft, setDraft] = useState<ReportDraft | null>(null);
  const [capturing, setCapturing] = useState(false);
  const busy = useRef(false);
  /** The sheets and dialogs that are open, the topmost last. */
  const windows = useRef<readonly OpenWindow[]>([]);
  /** The last few screens, the open one last. */
  const visited = useRef<readonly string[]>([]);
  useEffect(() => {
    visited.current = nextTrail(visited.current, screen);
  }, [screen]);

  const open = useCallback(
    async (subject: ReportSubject = {}) => {
      if (busy.current) return;
      busy.current = true;
      const trail = visited.current.slice(0, -1);
      try {
        // The button leaves the screen first, so it does not cover what the tester wants to show.
        setCapturing(true);
        await frame();
        await frame();
        const screenshot = await captureScreenshot(windows.current.at(-1));
        setDraft({ id: Crypto.randomUUID(), screen, trail, screenshot, ...subject });
      } finally {
        setCapturing(false);
        busy.current = false;
      }
    },
    [screen],
  );

  const onOpen = useCallback((window: OpenWindow) => {
    windows.current = [...windows.current, window];
    return () => {
      windows.current = windows.current.filter((other) => other !== window);
    };
  }, []);
  const hidden = capturing || draft !== null;
  const overlay = useCallback<RenderWindowOverlay>(
    (window) => (
      <ReportWindow window={window} hidden={hidden} onOpen={onOpen} onPress={() => void open()} />
    ),
    [hidden, onOpen, open],
  );

  const send = (ready: ReportDraft, answers: ReportAnswers) =>
    sendReport(
      url,
      reportPayload(ready, answers, {
        platform: Platform.OS,
        osVersion: String(Platform.Version ?? ''),
        window: `${Math.round(width)}x${Math.round(height)}`,
        fontScale,
        locale: getCurrentLocale(),
        scheme: theme.scheme,
        appVersion: Constants.expoConfig?.version ?? '',
        build: process.env.EXPO_PUBLIC_BUILD_ID ?? '',
      }),
    );

  return (
    <ReportContext.Provider value={open}>
      {/* The button is inside, so a screen that crashes offers only the report that carries the crash. */}
      <ReportBoundary onReport={(subject) => void open(subject)}>
        {/* Not on iOS, where the report below cannot open while another window is up. */}
        <WindowOverlay.Provider value={Platform.OS === 'ios' ? null : overlay}>
          {children}
        </WindowOverlay.Provider>
        {!hidden && <ReportButton onPress={() => void open()} />}
      </ReportBoundary>
      {draft && (
        <ReportSheet key={draft.id} draft={draft} onSend={send} onClose={() => setDraft(null)} />
      )}
    </ReportContext.Provider>
  );
}
