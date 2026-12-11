/**
 * MB-5 revoked direct writes on foods, meal_items, recipes and nutrition_targets: the app writes them only as server
 * commands. This keeps a direct writer from coming back unnoticed.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as api from '../api';

const SRC = join(__dirname, '..', '..');
// MB-6 adds the body, goal and photo tables: they too are written only by server commands and the image Edge Function.
const TABLES = [
  'foods',
  'meal_items',
  'recipes',
  'nutrition_targets',
  'food_favourites',
  'body_entries',
  'goals',
  'progress_photos',
  'assets',
];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('food data is written through commands only', () => {
  it('exports no direct meal or target writer', () => {
    expect(Object.keys(api)).not.toEqual(expect.arrayContaining(['saveMeal']));
    expect(Object.keys(api)).not.toEqual(expect.arrayContaining(['saveTargets']));
    expect(typeof api.sendOperation).toBe('function');
  });

  it.each(TABLES)('has no insert, upsert, update or delete on %s anywhere in the app', (table) => {
    const direct = new RegExp(
      `from\\(\\s*['"]${table}['"]\\s*\\)\\s*\\.(insert|upsert|update|delete)\\b`,
    );
    const offenders = sources(SRC).filter((file) => direct.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
