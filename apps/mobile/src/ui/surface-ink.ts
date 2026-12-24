import { createContext } from 'react';
import type { CardTone } from './Card';

/**
 * The ink text takes on the surface around it. A filled `Card` provides it, so `AppText` inside reads in the
 * ink that pair is checked against (docs/22 §4) without each screen asking; a component that paints its own
 * surface inside a card provides `null` to go back to the surface inks.
 */
export const SurfaceInk = createContext<Extract<CardTone, 'accent' | 'tonal'> | null>(null);
