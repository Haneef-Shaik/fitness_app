import type { HealthProbe } from './probe';
import type { HealthStore } from './types';

/** AP-10: there is no health store on the web. Metro picks platform.android.ts or platform.ios.ts on a phone. */
export const healthStore: HealthStore | null = null;
export const healthProbe: HealthProbe | null = null;
