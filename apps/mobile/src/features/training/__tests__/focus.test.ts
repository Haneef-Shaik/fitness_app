/** What a workout trains, in plain words, so a day called "Lower 2" says it is legs (docs/24 §4). */
import catalogue from '../../../../../../content/exercises/muscles.json';
import { setCurrentLocale } from '@/lib/i18n/locale';
import { areaOf, areasText, dayTitle, focusText } from '../programmes/focus';
import { exercise } from './train-fixtures';

const works = (...muscles: string[][]) =>
  muscles.map((primaryMuscles) => ({ exercise: exercise({ primaryMuscles }) }));

describe('focusText', () => {
  it('knows every muscle and region of the catalogue', () => {
    for (const { name } of [...catalogue.muscles, ...catalogue.regions])
      expect([name, areaOf(name)]).not.toEqual([name, null]);
  });

  it('names what is trained, the most trained first', () => {
    expect(focusText(works(['Abs'], ['Quadriceps'], ['Hamstrings', 'Glutes'], ['Calves']))).toBe(
      'Legs and core',
    );
    expect(focusText(works(['Chest'], ['Chest', 'Triceps'], ['Side delts']))).toBe(
      'Chest, arms and shoulders',
    );
    expect(focusText(works(['Quads']))).toBe('Legs');
  });

  it('says upper or full body once a list would be longer than that', () => {
    expect(focusText(works(['Chest'], ['Lats'], ['Side delts'], ['Biceps']))).toBe('Upper body');
    expect(focusText(works(['Quadriceps'], ['Chest'], ['Lats']))).toBe('Full body');
    expect(focusText(works(['Quadriceps'], ['Lower back']))).toBe('Legs and back');
    expect(focusText(works(['Quadriceps'], ['Chest'], ['Side delts'], ['Biceps']))).toBe(
      'Full body',
    );
  });

  it('does not call a pull day full body because its deadlift works the legs', () => {
    expect(
      focusText(works(['Lats'], ['Hamstrings', 'Lower back'], ['Upper back'], ['Biceps'])),
    ).toBe('Back, legs and arms');
  });

  it('counts an exercise once for an area, however many of its muscles it works', () => {
    expect(focusText(works(['Biceps', 'Forearms', 'Triceps'], ['Chest'], ['Chest']))).toBe(
      'Chest and arms',
    );
  });

  it('says nothing for muscles it does not know, rather than guess', () => {
    expect(focusText(works(['Something else']))).toBeNull();
    expect(focusText([])).toBeNull();
    expect(focusText(works(['Something else'], ['chest ']))).toBe('Chest');
  });

  it('reads in Hindi', () => {
    setCurrentLocale('hi');
    expect(focusText(works(['Quadriceps'], ['Abs']))).toBe('पैर और पेट');
    setCurrentLocale('en');
  });
});

describe('areasText', () => {
  it('says the parts of the body once each, and keeps a name it does not know', () => {
    expect(areasText(['Front delts', 'Side delts', 'Quadriceps', 'Glutes'])).toBe(
      'Shoulders, legs',
    );
    expect(areasText(['Something else'])).toBe('Something else');
    expect(areasText([])).toBe('');
  });
});

describe('dayTitle', () => {
  it('leads with the plain words and keeps the plan’s own name beside them', () => {
    expect(dayTitle('Lower 2', works(['Quadriceps']))).toEqual({ title: 'Legs', name: 'Lower 2' });
  });
  it('uses the name alone when there are no plain words, or when it says the same', () => {
    expect(dayTitle('Odds and ends', [])).toEqual({ title: 'Odds and ends', name: null });
    expect(dayTitle('Full Body', works(['Quads'], ['Chest'], ['Lats']))).toEqual({
      title: 'Full Body',
      name: null,
    });
  });
});
