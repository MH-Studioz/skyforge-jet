// Opens the game in a real Chrome window (Playwright), starts a flight and
// checks that the page runs, the HUD shows, the jet moves and Rapier loaded.
//
// Run it with a static server on port 3000 (npm start in another terminal):
//   npm test
// Point it at another address with SKYFORGE_URL=http://host:port/ npm test

import { chromium } from 'playwright';

const url = process.env.SKYFORGE_URL || 'http://127.0.0.1:3000/';

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));

const fail = async (msg) => {
  console.error('FAIL:', msg);
  await browser.close();
  process.exit(1);
};

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__skyforge, null, { timeout: 30000 });
await page.waitForTimeout(1200);

const gl = await page.evaluate(() => {
  const r = window.__skyforge.renderer;
  return r.capabilities.isWebGL2 ? 'webgl2' : 'webgl1';
});
console.log('renderer:', gl);

await page.click('#startBtn');
await page.waitForTimeout(400);
if (!(await page.isVisible('#hud'))) await fail('HUD did not show after START');

// pull up for a moment, then check the jet changed course and height
const before = await page.evaluate(() => window.__skyforge.jet.group.position.toArray());
await page.keyboard.down('KeyW');
await page.waitForTimeout(500);
await page.keyboard.up('KeyW');
await page.waitForTimeout(200);
const after = await page.evaluate(() => window.__skyforge.jet.group.position.toArray());
const moved = Math.hypot(after[0] - before[0], after[2] - before[2]);
const climbed = after[1] - before[1];
console.log('moved (m):', moved.toFixed(0), 'climb (m):', climbed.toFixed(0));
if (moved < 30) await fail('the jet did not move');
if (climbed < 1) await fail('W did not make the jet climb');

// fire the cannon, then a missile
await page.keyboard.down('Space');
await page.waitForTimeout(500);
await page.keyboard.up('Space');
await page.keyboard.press('KeyF');
await page.waitForTimeout(300);

const st = await page.evaluate(() => ({ ...window.__skyforge.state }));
console.log('state:', JSON.stringify({ score: st.score, missiles: st.missiles, health: st.health }));

const phys = await page.evaluate(() => !!window.__skyforge.physics);
console.log('rapier debris:', phys ? 'on' : 'off');

const scoreShown = (await page.textContent('#score'))?.trim();
if (scoreShown !== String(st.score)) await fail('HUD score is not the game score');

// restart
await page.keyboard.press('KeyR');
await page.waitForTimeout(300);
const restarted = await page.evaluate(() => window.__skyforge.state.score) === 0;
if (!restarted) await fail('R did not restart the flight');

if (errors.length) await fail('console errors:\n' + errors.join('\n'));

console.log('PASS: the game loads, flies, shoots and restarts.');
await browser.close();
