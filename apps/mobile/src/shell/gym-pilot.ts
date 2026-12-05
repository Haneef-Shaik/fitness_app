/**
 * Whether the gym pilot is enabled in this build (PRD 19.1: "Before gym pilot is enabled, hide Gym").
 *
 * There is no backend switch for it yet, so it is a build-time flag, off unless the build sets
 * `EXPO_PUBLIC_GYM_PILOT=1`. The bundler inlines the value, so a build without it carries no Gym tab.
 * It hides the member's Gym tab only; it does not open or close any route (the route gate does that).
 */
export const GYM_PILOT_ENABLED = process.env.EXPO_PUBLIC_GYM_PILOT === '1';
