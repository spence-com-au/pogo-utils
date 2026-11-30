/**
 * PGSData.dat as JSON text and back, over the values `java-serialization.ts` reads and writes. A backup `pgsdata.ts`
 * builds comes back byte for byte, and whatever value JSON cannot carry is refused rather than approximated.
 *
 * JSON has one kind of number where Java has three, so a plain number is a `Float`, which is what PGSharp keeps its
 * controls in, and the others are tagged: `{"I": 5}` is an `Integer` and `{"J": "5"}` a `Long`, a string because a
 * 64-bit value does not fit a JavaScript number. A string that itself holds JSON, as `hlfavor` does, stays a string:
 * its spelling differs by key, as `favourites.ts` says.
 */

import { JavaSer, type JavaValue } from '../java-serialization.ts';

type Json = null | string | number | boolean | Json[] | { [key: string]: Json };
type Boxed = ReturnType<typeof JavaSer.box>;

/** Whether a map of these keys is, or would read back as, a tagged number. */
const isTag = (keys: readonly unknown[]) => keys.length === 1 && (keys[0] === 'I' || keys[0] === 'J');

/** Refuses the keys a JavaScript object moves ahead of the rest, whatever order they were added in. */
function checkKey(key: string) {
  if (/^(0|[1-9]\d*)$/.test(key) && Number(key) < 2 ** 32 - 1) {
    throw new Error(`JSON cannot keep the map key "${key}" in its place`);
  }
}

/** The shortest decimal that is still this float, so that `0.1` prints as that and not as the double nearest it. */
function shortest(float: number): number {
  if (!Number.isFinite(float) || Object.is(float, -0)) {
    throw new Error(`JSON cannot hold the Float ${Object.is(float, -0) ? '-0' : float}`);
  }

  // Nine significant digits tell every float from its neighbours, so the last of these always answers.
  for (let digits = 1; digits < 9; digits++) {
    const decimal = Number(float.toPrecision(digits));

    if (Math.fround(decimal) === float) {
      return decimal;
    }
  }

  return Number(float.toPrecision(9));
}

function toJson(value: JavaValue): Json {
  if (value === null || typeof value === 'string') {
    return value;
  }

  if (value instanceof Map) {
    if (isTag([...value.keys()])) {
      throw new Error('a map whose only key is "I" or "J" would read back as a number');
    }

    // `fromEntries` defines each key rather than assigning it, so `__proto__` is a key like any other.
    return Object.fromEntries(
      Array.from(value, ([key, entry]): [string, Json] => {
        if (typeof key !== 'string') {
          throw new Error('JSON cannot hold a map key that is not a string');
        }

        checkKey(key);

        return [key, toJson(entry)];
      }),
    );
  }

  switch (value.code) {
    case 'F':
      return shortest(Number(value.value));

    case 'I':
      return { I: Number(value.value) };

    case 'J':
      return { J: String(value.value) };

    case 'Z':
      return Boolean(value.value);
  }
}

/**
 * Boxes as Java's `valueOf` hands them out: one object for each `Boolean` and for each `Integer` and `Long` from -128
 * to 127, and a new one otherwise. The stream writes an object met again as a back-reference, so which are shared
 * decides the bytes.
 */
function boxes() {
  const shared = new Map<string, Boxed>();

  return (code: Boxed['code'], value: Boxed['value']): Boxed => {
    if (code === 'F' || (typeof value !== 'boolean' && (value < -128 || value > 127))) {
      return JavaSer.box(code, value);
    }

    const key = `${code}${value}`;
    const box = shared.get(key) ?? JavaSer.box(code, value);
    shared.set(key, box);

    return box;
  };
}

function fromJson(json: Json, box: ReturnType<typeof boxes>): JavaValue {
  if (json === null || typeof json === 'string') {
    return json;
  }

  if (typeof json === 'boolean') {
    return box('Z', json);
  }

  if (typeof json === 'number') {
    if (!Number.isFinite(Math.fround(json))) {
      throw new Error(`${json} does not fit a Float`);
    }

    return box('F', json);
  }

  if (Array.isArray(json)) {
    throw new Error('a backup cannot hold a JSON array');
  }

  if (isTag(Object.keys(json))) {
    const { I: int, J: long } = json;

    if (typeof int === 'number' && int === (int | 0)) {
      return box('I', int);
    }

    if (typeof long === 'string' && /^-?\d+$/.test(long) && BigInt.asIntN(64, BigInt(long)) === BigInt(long)) {
      return box('J', BigInt(long));
    }

    throw new Error(`not an Integer or a Long: ${JSON.stringify(json)}`);
  }

  return new Map(
    Object.entries(json).map(([key, entry]): [string, JavaValue] => {
      checkKey(key);

      return [key, fromJson(entry, box)];
    }),
  );
}

export const datToJson = (bytes: Uint8Array) => `${JSON.stringify(toJson(JavaSer.loads(bytes)), null, 2)}\n`;

export const jsonToDat = (text: string) => JavaSer.dumps(fromJson(JSON.parse(text) as Json, boxes()));
