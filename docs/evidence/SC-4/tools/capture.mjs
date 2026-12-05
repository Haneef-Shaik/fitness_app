// SC-4 evidence: capture every food screen on emulator-5554 in one theme, from the real release APK.
//   node docs/evidence/SC-4/tools/capture.mjs <dark|light> <output dir>
// Needs a signed-in member whose diary already has a meal and a custom food (journey.mjs diary food recipe).
// Sets the theme through the device's night mode, then walks to each screen and takes a screencap. A screen that cannot
// be reached is logged as FAILED and skipped, never faked; the exit code is 1 if any failed.
import { mkdirSync } from 'node:fs';
import { find, key, screenshot, sh, sleep, tapText, waitFor } from './ui.mjs';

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
const back = () => {
  key('KEYCODE_BACK');
  sleep(1.5);
};
const openFood = () => tap('Food', { last: true });
const addFood = (way) => {
  tap('Add food', { last: true });
  tap(way);
};

// Theme through the device's night mode, as MS-2's capture-shell.sh does (the app follows the device setting): set it,
// relaunch the signed-in app, wait for it to draw.
const nightBefore = sh('cmd', 'uimode', 'night').trim().split(/\s+/).at(-1);
process.on('exit', () => sh('cmd', 'uimode', 'night', nightBefore));
sh('settings', 'put', 'system', 'font_scale', '1.0');
sh('cmd', 'uimode', 'night', theme === 'dark' ? 'yes' : 'no');
sleep(6);
sh('am', 'force-stop', 'com.fitlog.app');
sleep(2);
sh('am', 'start', '-W', '-n', 'com.fitlog.app/.MainActivity');
sleep(10);
home();

let failures = 0;
function step(name, work) {
  home();
  try {
    work();
  } catch (error) {
    failures += 1;
    console.log(`FAILED ${name}-${theme}: ${error.message}`);
  }
}
step('H-01-food', () => {
  openFood();
  shot('H-01-food');
});
step('H-03-chooser', () => {
  openFood();
  tap('Add food', { last: true });
  shot('H-03-chooser');
});
step('H-13-quick-add', () => {
  openFood();
  addFood('Quick add, Just the numbers');
  shot('H-13-quick-add');
});
step('H-04-search', () => {
  openFood();
  addFood('Search foods, Launch foods and yours');
  shot('H-04-search');
});
step('H-05-portion', () => {
  openFood();
  addFood('Search foods, Launch foods and yours');
  waitFor('SC4 Rajma', { seconds: 6 });
  tap('SC4 Rajma', { contains: true });
  shot('H-05-portion');
});
step('H-10-custom-food', () => {
  openFood();
  addFood('New food, Add your own');
  shot('H-10-custom-food');
});
step('H-11-recipes', () => {
  openFood();
  addFood('Recipes, Your saved meals');
  shot('H-11-recipes');
});
step('H-02-meal', () => {
  openFood();
  tap('Breakfast', { contains: true });
  shot('H-02-meal');
});
step('H-12-copy', () => {
  openFood();
  tap('Breakfast', { contains: true });
  tap('Copy', { last: true });
  shot('H-12-copy');
});
step('H-14-analytics', () => {
  openFood();
  tap('Analytics');
  shot('H-14-analytics');
});
step('H-16-categories', () => {
  openFood();
  tap('Categories');
  shot('H-16-categories');
});
step('H-15-targets', () => {
  tap('Today', { last: true });
  tap('Settings', { last: true });
  tap('Nutrition targets', { scrolls: 6 });
  shot('H-15-targets');
});
console.log(`captured the food screens in ${theme}, ${failures} failed`);
process.exit(failures ? 1 : 0);
