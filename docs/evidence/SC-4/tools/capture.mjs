// SC-4 evidence: capture every food screen on emulator-5554 in one theme, from the real release APK.
//   node docs/evidence/SC-4/tools/capture.mjs <dark|light> <output dir>
// Needs a signed-in member whose diary already has a meal and a custom food (journey.mjs diary food recipe).
// Sets the theme through the app's own Appearance screen, then walks to each screen and takes a screencap.
import { mkdirSync } from 'node:fs';
import { find, key, screenshot, sleep, tapText, waitFor } from './ui.mjs';

// Back out of whatever screen the last step left open until the tab bar is showing again.
function home() {
  for (let i = 0; i < 6; i += 1) {
    if (find('Today', { last: true }) && find('Progress', { last: true })) return;
    key('KEYCODE_BACK');
    sleep(1.5);
  }
}

const [theme, dir] = process.argv.slice(2);
if (!['dark', 'light'].includes(theme) || !dir)
  throw new Error('usage: capture.mjs <dark|light> <output dir>');
mkdirSync(dir, { recursive: true });
const shot = (name) => {
  sleep(1.5);
  screenshot(`${dir}/${name}-${theme}.png`);
  console.log(`captured ${name}-${theme}`);
};
const tap = (label, opts) => {
  tapText(label, opts);
  sleep(1.5);
};
const back = () => tap('Back', { last: false });
const openFood = () => tap('Food', { last: true });
const addFood = (way) => {
  tap('Add food', { last: true });
  tap(way);
};

// Theme through Settings > Appearance.
home();
tap('Today', { last: true });
tap('Settings', { last: true });
tap('Appearance');
tap(theme === 'dark' ? 'Dark' : 'Light', { contains: true });
back();
back();

openFood();
shot('H-01-food');
tap('Add food', { last: true });
shot('H-03-chooser');
tap('Quick add, Just the numbers');
shot('H-13-quick-add');
back();
addFood('Search foods, Launch foods and yours');
shot('H-04-search');
waitFor('SC4 Rajma', { seconds: 6 });
tap('SC4 Rajma', { contains: true });
shot('H-05-portion');
tap('Close', { last: true });
back();
addFood('New food, Add your own');
shot('H-10-custom-food');
back();
addFood('Recipes, Your saved meals');
shot('H-11-recipes');
back();
tap('Breakfast', { contains: true });
shot('H-02-meal');
tap('Copy', { last: true });
shot('H-12-copy');
tap('Close', { last: true });
back();
tap('Analytics', { last: false });
shot('H-14-analytics');
back();
tap('Categories', { last: false });
shot('H-16-categories');
back();
home();
tap('Today', { last: true });
tap('Settings', { last: true });
tap('Nutrition targets', { scrolls: 6 });
shot('H-15-targets');
console.log(`captured the food screens in ${theme}`);
