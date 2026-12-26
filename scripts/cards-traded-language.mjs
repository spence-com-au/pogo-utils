// The site is in English. In a browser set to another language, the Traded row of a Pokémon's details puts that
// language's date and English words in one line: "8. Sept. 2026, from ...". Exits 1 while it does, 0 once the date
// reads as English does, 2 if a step could not be done.
import { open, SYN } from '../harness/h.mjs';

const ENGLISH = /^\d{1,2} (?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec) \d{4}, from |^(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec) \d{1,2}, \d{4}, from /;
let s;
let wrong = 0;

try {
  for (const [locale, zone] of [
    ['de-DE', 'Europe/Berlin'],
    ['ja-JP', 'Asia/Tokyo'],
  ]) {
    s = await open({ size: 'phone', route: 'search', exportFile: `${SYN}/traded.json`, blockImages: true, locale, zone });
    s.page.setDefaultTimeout(8000);
    await s.search('traded');
    await s.page.waitForSelector('ul.mons > li');
    await s.page.locator('ul.mons > li button').first().tap();
    await s.page.waitForSelector('dialog.mon-detail[open]');
    await s.page.waitForTimeout(300);

    let traded = null;

    // The first of the traded Pokémon that names whom it came from.
    for (let i = 0; i < 30 && !/, from /.test(traded ?? ''); i++) {
      traded = await s.page.evaluate(
        () =>
          [...document.querySelectorAll('dialog.mon-detail[open] dt')].find((dt) => dt.textContent.trim() === 'Traded')?.nextElementSibling
            .textContent.trim() ?? null,
      );

      if (!/, from /.test(traded ?? '')) {
        await s.page.keyboard.press('ArrowRight');
        await s.page.waitForTimeout(80);
      }
    }

    if (traded === null || !/, from /.test(traded)) {
      throw new Error(`no traded Pokémon says whom it came from: ${traded}`);
    }

    const mixed = !ENGLISH.test(traded);

    wrong += mixed ? 1 : 0;
    console.log(`${locale}: "${traded}" ${mixed ? '(two languages in one line)' : '(English)'}`);

    if (locale === 'ja-JP') {
      await s.page.evaluate(() => document.querySelector('dialog.mon-detail[open]').scrollTo(0, 9999));
      await s.page.waitForTimeout(200);
      await s.shot('cards-traded-language');
    }

    await s.close();
    s = undefined;
  }

  process.exitCode = wrong > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
