import type { NativeStackNavigationOptions } from 'expo-router';

/** The screens a cold start passes through on its way to Today: the start route and the member tabs. */
const OPENS_WITHOUT_ANIMATION = new Set(['index', '(member)']);

/**
 * The root stack's options for one screen. The start route redirects to Today, and a redirect animates the new screen in unless
 * told not to: the first Today a member sees is then a few hundred milliseconds from its settled picture (QA-3.cold). Those two
 * screens open without an animation; every other screen keeps the default, so a screen opened over Today still slides in.
 */
export function rootScreenOptions(
  routeName: string,
  surface: string,
): NativeStackNavigationOptions {
  return {
    headerShown: false,
    contentStyle: { backgroundColor: surface },
    ...(OPENS_WITHOUT_ANIMATION.has(routeName) ? { animation: 'none' as const } : {}),
  };
}
