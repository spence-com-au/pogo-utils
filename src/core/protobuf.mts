/**
 * As much of a protobuf reader as `PGSStats.json` asks for, since PGSharp leaves one message in it encoded: the fields
 * that are strings or messages of their own. The rest are stepped over, so that a field the game adds is no surprise.
 */

/**
 * Each length-delimited field of `message`, a string or a message within it, as its number and its bytes, in the order
 * they were written. Throws a `RangeError` where `message` is cut short or is no protobuf at all.
 */
export function* fieldsOf(message: Uint8Array): Generator<[number: number, bytes: Uint8Array]> {
  let at = 0;

  /** Moves past the next `length` bytes, and answers where they start. */
  const step = (length: number) => {
    const start = at;

    at += length;

    if (at > message.length) {
      throw new RangeError('the message is cut short');
    }

    return start;
  };

  /** A number written seven bits to a byte, the lowest first, each byte but the last with its top bit set. */
  const varint = () => {
    let value = 0;

    // Ten bytes hold the 64 bits of the longest. One past 2 ** 53 is rounded, which only a value stepped over can be.
    for (let place = 0; place < 10; place++) {
      const byte = message[step(1)] ?? 0;

      value += (byte & 127) * 128 ** place;

      if (byte < 128) {
        return value;
      }
    }

    throw new RangeError('a number in the message never ends');
  };

  while (at < message.length) {
    const tag = varint();

    // The low three bits are how the value is written, and the rest is the field's number.
    switch (tag % 8) {
      case 0:
        varint();
        break;
      case 1:
        step(8);
        break;
      case 2:
        yield [Math.floor(tag / 8), message.subarray(step(varint()), at)];
        break;
      case 5:
        step(4);
        break;
      default:
        throw new RangeError(`the message has a value written in no known way, ${tag % 8}`);
    }
  }
}
