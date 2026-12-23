/** The test-only actions of a journey build with the health probe on (platform.android.ts). Null everywhere else. */
export interface HealthProbe {
  /** Writes a weight with no FitLog marker, standing in for one another app recorded. */
  write(weightKg: number): Promise<void>;
  /** Removes every weight this app wrote since then. */
  clear(since: string): Promise<void>;
}
