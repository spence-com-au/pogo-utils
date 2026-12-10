/**
 * What the demo phone in `demo-phone.ts` is found by: made up in a Pixel's form, so the phone button's panel reads as a
 * real phone's, but opening on `DEMO` where a Pixel's opens on digits, so nobody takes it for the serial of a phone
 * they own. Not in `demo-phone.ts`, so the Battle page can refuse it without fetching the demo phone, and not in
 * `phone-store.ts`, so the battle's Worker can read it without loading Preact and the document's phone store.
 */
export const DEMO_SERIAL = 'DEMO1FDJG00428';
