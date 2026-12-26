// The Battle page plays the reader's own account and never says that this breaks the game's rules, that it can cost
// the account, or that the game has to be in English. The README and the command line say so between them.
//
// README.md, under Trainer battles: "automating input breaks Niantic's terms of service, so run it on an account whose
// loss you would accept". scripts/battle.mts, line 25: "with the phone plugged in, USB debugging on and Pokémon GO in
// English".
//
// Reads the page's words with no phone, with the demo phone ready and while the demo battle runs, with 📱 open.
//
// Exits 1 while none of them names the risk or the language, 0 once both are said.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'desktop', route: 'battle' });

  const { page } = s;
  const said = [];
  const listen = async () =>
    said.push(
      await page.evaluate(() =>
        [
          document.body.innerText,
          ...[...document.querySelectorAll('[title], [aria-label], [placeholder]')].flatMap((element) =>
            ['title', 'aria-label', 'placeholder'].map((name) => element.getAttribute(name) ?? ''),
          ),
        ].join('\n'),
      ),
    );

  await page.waitForTimeout(800);
  await listen();
  await s.shot('people-battle-says-no-risk');

  await page.locator('.menu.phone .menu-toggle').click();
  await page.waitForTimeout(300);
  await listen();
  await page.getByRole('button', { name: 'Try the demo phone' }).click();
  await page.waitForTimeout(1500);
  await listen();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await listen();

  // Start: does anything ask or warn before it plays?
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.waitForTimeout(2500);

  const asked = await page.locator('dialog[open]').count();

  await listen();
  console.log(`Start ${asked > 0 ? 'asks first' : 'plays at once, with no question'}.`);

  const words = said.join('\n');
  const find = (pattern) => words.split('\n').find((line) => pattern.test(line))?.trim();
  const risk = find(/terms of service|\brules\b|\bban(ned)?\b|own risk|lose (the|your) account|Niantic/i);
  const language = find(/\benglish\b|\blanguage\b/i);

  console.log(`The page's introduction: ${(await page.locator('header.page .sub').innerText()).replace(/\s+/g, ' ')}`);
  console.log(`On the risk to the account: ${risk ?? 'nothing'}`);
  console.log(`On the game's language: ${language ?? 'nothing'}`);
  console.log(`Want: both said on the page. Got: ${[risk, language].filter(Boolean).length} of 2.`);
  process.exitCode = risk && language ? 0 : 1;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
