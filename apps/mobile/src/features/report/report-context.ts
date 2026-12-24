import { createContext, useContext } from 'react';

/** What a report may carry about the failure it was opened from. Nothing here is typed by the member. */
export interface ReportSubject {
  /** The support reference the member sees on an error state (`supportReference`). */
  readonly reference?: string;
  /** A render failure, already redacted (`describeFailure`). */
  readonly failure?: string;
}

/** Opens the problem report. Null in every build without a report address, so nothing offers it there. */
export const ReportContext = createContext<((subject?: ReportSubject) => void) | null>(null);

export const useReportProblem = () => useContext(ReportContext);
