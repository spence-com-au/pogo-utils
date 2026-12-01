/**
 * A placeholder RSA-2048 key, generated for this repository and committed in the open on purpose. It is **not** the
 * Nintendo Switch accessory key, and nothing here is: the real device key is what lets a message past Pokémon GO's
 * check that it is talking to genuine Nintendo hardware, so this project neither ships it nor fetches it.
 *
 * The consequence is deliberate and is the whole shape of the in-browser tool. Pairing (mode `0x00`) writes an
 * identifier and signs nothing, so it works with no key at all. Receiving a postcard (mode `0x01`) signs the
 * transaction, and the game verifies that signature against the real device key — so a postcard signed with this key
 * is refused by the real game, every time. The key exists so the exchange code and its tests have *a* key to sign
 * with, and so the signing path is exercised rather than stubbed; it is useless for getting a postcard out of
 * Pokémon GO, which is the point.
 *
 * `publicExponent` is the usual 65537. It is here so a test can verify a signature this key produced without a second
 * copy of the number — `sig ** e mod n` recovers the padded digest — not because the exchange needs it: the game
 * verifies our signature, we never verify it ourselves.
 */

export interface RsaKey {
  readonly modulus: bigint;
  readonly privateExponent: bigint;
  readonly publicExponent: bigint;
}

export const PLACEHOLDER_KEY: RsaKey = {
  modulus: BigInt(
    '0xa666716ad74a7cc30dbf412a31183a2d4666766f2eed221fd94406e8c6d16ee68b5b437759544cbce55ac8f6930aa5c3cc3b638b' +
      '20f66bcfd0dadef797e16452f438d222b1d6262be0a7dac0ee76a0f41e78b77915eb4cb7bbc004a1fd92c5cd151e17bec1847925' +
      '518cbd76830c62dba291695c2a3ac738d21b549c8454da6996bfc00457918572f53bf39c5c30e814abec776516c2c0533e04b352' +
      '5790ecb85afda3fe6153878ba8aa5312c91b8f3634a6f28bf94a7242ebd7e92564e2e6af4d31412ed8a87669395db9a1421cb0be' +
      'cb078e2c287b7d58758cd6ef078e8ddec11ea1fa33730308d901b8c462ad8021ae4408b65cfdf1743b12cc6f8feeb03b',
  ),
  privateExponent: BigInt(
    '0x4765bd54727beb7c65f1a22c50546ce1f04b16962e346167f8f94f5da1b14b3c709f001bbda0862ca6dc854e07599236a8f2f28b' +
      '47e173f0ff546a47224bfb97fc624507cdf66cfa76b28f12293f8d603192ea6672193c19b9dd721f6f860289347e6d01d456db04' +
      '40317b39d69101f9eb8f28fdfac0adaa9bbc4e59ba0e0e887e4aaece2464c461f8ea60e5f0891f1649cb95e4faea79cdc0d47dce' +
      '11907a0c08f2dc9e3ce343c77ddf514c1c80232736f51d7e50b2c3800edc4cd01721931fdccfbc055c2655fa8fad090a93b8dc9f' +
      '886ca0441f64c4526a49e684acf1595f4d0a7156fc9802f010a2bd83878c95a0829f446a9d107f1f4a6dbe823a6932c1',
  ),
  publicExponent: 65537n,
};
