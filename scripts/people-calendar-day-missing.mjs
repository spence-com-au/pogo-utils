// "What is on on New Year's Day?" The Calendar has no 1 January, though six in-game events run through it.
//
// The Calendar lists a day only when something starts or ends on it, and says what else is on under today alone. So a
// day in the middle of an event is missing, and a day with one start on it looks as if that were all there is.
//
// Takes every event from the Cards view, works out which in-game events (all but the regional ones) run right through
// each day from tomorrow to the end of next month, then looks for those days in the Calendar.
//
// Exits 1 while a day with an event running through it has no entry, 0 once each has one, and 2 where no event in the
// feed runs right through a day, so that there is nothing to check.
import { open } from '../harness/h.mjs';

let s;

try {
  s = await open({ size: 'phone', route: 'events', context: { deviceScaleFactor: 2 } });

  const { page } = s;
  await page.waitForTimeout(1500);

  const [year, month, date] = await page.evaluate(() => [new Date().getFullYear(), new Date().getMonth(), new Date().getDate()]);

  // Each card reads: kind, name, "29 Dec, 10:00 am – 4 Jan 2027, 8:00 pm", … A date without a year is this year's.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  const cards = await page.locator('.card').evaluateAll((all) => all.map((card) => card.innerText.split('\n').filter((line) => /\p{L}/u.test(line))));

  /** A date as the cards write it, on one clock that every date here is put on, so that they can be compared. */
  const at = (text) => {
    const found = /(\d+) (\w+)(?: (\d{4}))?, (\d+):(\d+) (am|pm)/.exec(text ?? '');

    if (found === null) {
      return null;
    }

    const [, day, name, written, hour, minute, half] = found;

    return Date.UTC(Number(written ?? year), MONTHS.indexOf(name), Number(day), (Number(hour) % 12) + (half === 'pm' ? 12 : 0), Number(minute));
  };
  const events = cards.map(([kind, name, dates]) => {
    const [start, end] = (dates ?? '').split(' – ');

    return { kind, name, start: at(start), end: at(end) };
  });
  const through = (day) => events.filter(({ kind, start, end }) => kind !== 'REGIONAL EVENT' && start !== null && end !== null && start < day && end >= day + 86_400_000);

  await page.locator('.viewtoggle button', { hasText: 'Calendar' }).click();
  await page.waitForTimeout(400);

  const listed = async () => page.locator('.agenda-day').evaluateAll((days) => days.map((day) => day.innerText.replace(/\s*\n\s*/g, ' ')));
  const months = [await listed()];
  await page.locator('.calbar button').nth(1).click();
  await page.waitForTimeout(400);
  months.push(await listed());
  await s.shot('people-calendar-day-missing');

  const write = (day) => new Date(day).toLocaleDateString('en-AU', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  const missing = [];
  let checked = 0;

  for (let day = Date.UTC(year, month, date + 1); day < Date.UTC(year, month + 2, 1); day += 86_400_000) {
    const running = through(day);

    if (running.length === 0) {
      continue;
    }

    const here = new Date(day);
    const entries = months[here.getUTCMonth() === month ? 0 : 1];

    checked++;

    if (!entries.some((entry) => new RegExp(`^\\w{3} ${here.getUTCDate()}\\b`).test(entry))) {
      missing.push({ day, running });
    }
  }

  if (checked === 0) {
    throw new Error('no in-game event in the feed runs right through a day, so there is nothing to check');
  }

  for (const { day, running } of missing) {
    console.log(`${write(day)} is not in the Calendar. On all day: ${running.map(({ name }) => name).join('; ')}`);
  }

  console.log(`Next month in the Calendar begins: ${months[1].slice(0, 3).join(' | ')}`);
  console.log(`Want: every one of the ${checked} days with an in-game event on all day is listed. Got: ${missing.length} are not.`);
  process.exitCode = missing.length > 0 ? 1 : 0;
} catch (error) {
  console.error('Could not run the check:', error);
  process.exitCode = 2;
} finally {
  await s?.close();
}
