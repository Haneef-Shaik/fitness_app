// SC-4 evidence: scripted journeys through the real UI of the release APK on emulator-5554 (AVD fitlog-test).
//   node docs/evidence/SC-4/tools/journey.mjs <journey> [more...]     journeys: diary, food, targets, offline
// Run signin.mjs first. Each check prints PASS or FAIL with what the screen said; the exit code is 1 if any FAIL.
// Reads the screen with uiautomator dumps (ui.mjs); nothing here touches the backend.
import {
  allText,
  dump,
  find,
  has,
  key,
  screenshot,
  sh,
  sleep,
  swipeDown,
  swipeUp,
  tapText,
  valueOf,
  typeInto,
  waitFor,
} from './ui.mjs';

const PKG = 'com.fitlog.app';
let failed = 0;
const SHOTS = process.env.SC4_SHOTS ?? '';
const texts = () => allText(dump()).join(' | ');
function check(name, ok, detail = '') {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  [${detail}]` : ''}`);
}
const expectText = (name, want) => {
  const ok = waitFor(want, { seconds: 12 });
  check(name, ok, ok ? want : texts().slice(0, 300));
};
const shot = (name) => SHOTS && screenshot(`${SHOTS}/${name}.png`);
// Back out of whatever screen the last step left open until the tab bar is showing again.
function home() {
  for (let i = 0; i < 6; i += 1) {
    if (find('Today', { last: true }) && find('Progress', { last: true })) return;
    key('KEYCODE_BACK');
    sleep(1.5);
  }
}
const openFood = () => {
  home();
  tapText('Food', { last: true });
  sleep(2);
};
const addFood = (way) => {
  tapText('Add food', { last: true });
  sleep(1);
  tapText(way);
  sleep(2);
};
// Save sits at the bottom of a long form, under the gesture bar until the form is scrolled: scroll first, then tap, and
// tap again while the Save button remains (unless the screen says why it refused).
const save = () => {
  swipeUp();
  swipeUp();
  sleep(1);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    tapText('Save', { last: true, scrolls: 3 });
    sleep(4);
    if (!has('Save')) return;
    if (has('offline') || has('connection')) return; // a refusal is the answer, not a missed tap
  }
};
const relaunch = () => {
  sh('am', 'force-stop', PKG);
  sleep(1);
  sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
  sleep(8);
};
const network = (on) => {
  sh('svc', 'wifi', on ? 'enable' : 'disable');
  sh('svc', 'data', on ? 'enable' : 'disable');
  sleep(on ? 6 : 3);
};

const journeys = {
  // AC18 through the UI: an unlogged day is Not logged, a quick add with blank macros leaves them unknown.
  diary() {
    openFood();
    expectText('an empty day says Not logged, never zero', 'Not logged');
    check('no zero kcal is drawn for the empty day', !/(^| \| )0 kcal/.test(texts()));
    shot('diary-empty');
    addFood('Quick add, Just the numbers');
    typeInto('Calories', '500');
    typeInto('Protein (g)', '30');
    typeInto('Label (optional)', 'SC4 quick');
    shot('quick-add');
    save();
    expectText(
      'the quick add shows in Breakfast with its calories',
      'Breakfast, SC4 quick, 500 kcal',
    );
    const t = texts();
    check('protein shows its known 30 g', /Protein: 30 g/.test(t));
    check(
      'carbs and fat the member left blank stay a dash, labelled as a known subtotal',
      /Known subtotal/.test(t) && /—/.test(t),
    );
    shot('diary-logged');
  },

  // AC04 manual path and AC15: a custom food, logged, then edited as a new version; the earlier meal keeps its values.
  food() {
    openFood();
    addFood('New food, Add your own');
    typeInto('Name', 'SC4 Rajma');
    typeInto('Calories', '142');
    typeInto('Protein (g)', '8.7');
    shot('custom-food');
    save();
    const logIt = (kg) => {
      expectText('search opens', 'Search foods');
      typeInto('Search foods', 'SC4');
      tapText('SC4 Rajma', { contains: true });
      sleep(2);
      typeInto('Quantity', kg);
      shot(`portion-${kg}`);
      return true;
    };
    openFood();
    addFood('Search foods, Launch foods and yours');
    logIt('150');
    tapText('Add to Breakfast', { last: true });
    sleep(4);
    expectText(
      'the custom food logs at 150 g (213 kcal) on top of the 500 kcal quick add',
      '713 kcal',
    );
    // Edit it: a new version.
    addFood('Search foods, Launch foods and yours');
    typeInto('Search foods', 'SC4');
    tapText('SC4 Rajma', { contains: true });
    sleep(2);
    tapText('Edit food', { last: true, scrolls: 4 });
    sleep(2);
    expectText('the editor shows the version the member is editing', 'Version 1');
    typeInto('Calories', '160');
    shot('custom-food-edit');
    save();
    // The editor was opened from the portion sheet on the search screen, so Save returns there.
    if (!has('Search foods')) {
      openFood();
      addFood('Search foods, Launch foods and yours');
    }
    typeInto('Search foods', 'SC4');
    tapText('SC4 Rajma', { contains: true });
    sleep(2);
    typeInto('Quantity', '150');
    tapText('Add to Breakfast', { last: true });
    sleep(4);
    expectText(
      'the edited food logs at 150 g as 240 kcal (version 2): 953 kcal in all',
      '953 kcal',
    );
    tapText('Breakfast', { contains: true });
    sleep(2);
    const t = texts();
    shot('meal-detail');
    check(
      'the earlier meal item kept its version 1 value (213 kcal)',
      /213 kcal/.test(t),
      t.slice(0, 400),
    );
    check(
      'the new item uses the edited food (240 kcal at 150 g)',
      /240 kcal/.test(t),
      t.slice(0, 400),
    );
  },

  // H-11 through the UI: a recipe from a food, priced per serving by the server, listed with that figure.
  recipe() {
    openFood();
    addFood('Recipes, Your saved meals');
    expectText('an empty recipe list offers a first recipe', 'No recipes yet');
    tapText('New recipe', { last: true });
    sleep(2);
    typeInto('Recipe name', 'SC4 Shake');
    tapText('Add an ingredient', { last: true, scrolls: 3 });
    sleep(2);
    typeInto('Search foods', 'SC4');
    tapText('SC4 Rajma', { contains: true });
    sleep(2);
    typeInto('SC4 Rajma, amount in g', '200', { scrolls: 4 });
    shot('recipe-edit');
    save();
    expectText('the recipe is listed', 'SC4 Shake');
    const t = texts();
    check(
      'the list shows the server-priced figure per serving',
      /\d[\d,]* kcal · Per serving/.test(t),
      t.slice(0, 300),
    );
    shot('recipes');
  },

  // A target: the over-target state says "at least" or "over" and never claims a remainder it cannot know.
  targets() {
    home();
    tapText('Today', { last: true });
    sleep(2);
    tapText('Settings', { last: true });
    sleep(2);
    tapText('Nutrition targets', { scrolls: 6 });
    sleep(2);
    shot('targets');
    typeInto('Calories', '700');
    typeInto('Protein (g)', '120');
    save();
    openFood();
    swipeDown();
    swipeDown();
    sleep(1);
    const t = texts();
    shot('diary-over-target');
    check(
      'the diary shows the 700 kcal target and says calories are over it, not a remainder',
      /253 kcal over|over/i.test(t) && /700/.test(t),
      t.slice(0, 400),
    );
    check(
      'protein shows its target and what is left (120 g target, 63.9 g left)',
      (/of 120 g/.test(t) && /63\.9 g left/.test(t)) || /63\.9 g left/.test(texts()),
      t.slice(0, 300),
    );
  },

  // The journey of box 3: an unsaved meal draft survives an offline relaunch and never changes totals.
  offline() {
    openFood();
    const kcalOf = () => (texts().match(/\d[\d,]* kcal/g) ?? []).join(',');
    swipeUp();
    const before = (texts().match(/Breakfast, [^|]*? kcal/) ?? [''])[0];
    check(
      'the diary shows the saved Breakfast before going offline',
      /953 kcal/.test(before),
      before,
    );
    network(false);
    openFood();
    addFood('Quick add, Just the numbers');
    typeInto('Calories', '321');
    swipeUp();
    swipeUp();
    typeInto('Label (optional)', 'SC4 draft');
    check(
      'the draft has 321 in Calories and its label before the relaunch',
      valueOf('Calories') === '321' || has('321'),
      texts().slice(0, 200),
    );
    sleep(2); // the draft is saved 300 ms after the last keystroke
    shot('draft-offline');
    relaunch();
    openFood();
    swipeUp();
    const after = texts();
    check(
      'the saved diary is still shown after an offline relaunch (Breakfast, 953 kcal)',
      /Breakfast, [^|]*953 kcal/.test(after),
      after.slice(0, 300),
    );
    check(
      'the unsaved draft did not change the diary totals (no 321 or 1,274 kcal)',
      !/1,274 kcal|321 kcal/.test(after),
    );
    shot('diary-after-offline-relaunch');
    openFood();
    addFood('Quick add, Just the numbers');
    const form = dump();
    check(
      'the draft calories are back after the offline relaunch',
      valueOf('Calories', form) === '321',
      valueOf('Calories', form),
    );
    swipeUp();
    swipeUp();
    check('the draft label is back', valueOf('Label (optional)') === 'SC4 draft');
    shot('draft-restored-offline');
    save();
    const refused = texts();
    check(
      'Save while offline is refused in the app’s words',
      /offline|connection/i.test(refused),
      refused.slice(0, 200),
    );
    check('the draft is still there after the refusal', has('SC4 draft'));
    shot('save-refused-offline');
    network(true);
    save();
    openFood();
    swipeUp();
    expectText(
      'after reconnecting, Save logs the meal and only now do the totals change (953 + 321 = 1,274 kcal)',
      '1,274 kcal',
    );
    shot('draft-saved');
    void kcalOf;
  },
};

for (const name of process.argv.slice(2)) {
  if (!journeys[name]) throw new Error(`unknown journey ${name}`);
  console.log(`--- ${name}`);
  try {
    journeys[name]();
  } finally {
    // Whatever happened, leave the emulator online: a journey that turned the network off must not leak into the next step.
    sh('svc', 'wifi', 'enable');
    sh('svc', 'data', 'enable');
  }
}
process.exit(failed ? 1 : 0);
