import type { HealthSource } from '@fitlog/domain';

/** The health apps' own names, which are not translated. */
const NAMES: Record<HealthSource, string> = {
  health_connect: 'Health Connect',
  apple_health: 'Apple Health',
};

export const healthAppName = (source: HealthSource) => NAMES[source];
