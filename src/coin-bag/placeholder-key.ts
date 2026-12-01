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
 * A full private JWK, including the CRT fields, so `crypto.subtle.importKey` takes it and `crypto.subtle.sign` does the
 * RSASSA-PKCS1-v1_5 signing rather than this code reimplementing it. `src/coin-bag/protocol.ts` imports it once.
 */

export const PLACEHOLDER_KEY_JWK: JsonWebKey = {
  kty: 'RSA',
  n:
    'vmk00in22N1DiY227qWgP_VPG_1E0GQRPhyBoo_1d1NUITMjDDZUdZo1gzKdpWGhzL-C0wsXyjzxG8bo8Ie0l7w9upDlB3mazeksHfhkiJ4whe' +
    'ezJXabNAXiEnIGrpjX28cmZW75ul37W-CXTmzS3NB6xzIiavs3DV01Y-fKKymoZVeLDb5x5MP3vaOS6y1kvTnKKxZfIDGyBC0VUrOidwXaCZ9a' +
    '_-ZweIf4XeSwWjxZlE0JhmexZr8GqVaN7znV4ohMRoYDHljFOiyEWAXR41ukIAuA2M2xdeI-fWcLKIZ_rf44QRe5SzLeO1Hz46qPMMn_kocVHy' +
    'QUpriXA1-9qw',
  e: 'AQAB',
  d:
    'T1N3LQNMkoaDx3-hsYSQ4XRqU8fM7mByCoVHwJjm86JkjzxFoqXTw_bNym3A3ZByHuG-N_wMGjYPYLoae3Kd2wUSVnJc6CNSSeyVc5rzDzOQFY' +
    'k0yivCdwboazTT8dM9QpOSPHniUjErMdi8UHDn3BSCwg_x5M3p3ohxYMDFKfuF3OeKIf2M72hheJzYKhOC5Sh1ndsLpWqxsXEe9HmZkL83P1F-' +
    'i5Q-rSjcnpG95cg5_4tYa6YCqfqRaly_fi65Vxo2aZU2J93euhU3B4TT_RFgadztETMAhwJsLM6kv4EAa-xZ6z6Y_Us3-uQODgBv5f8e2cLoX2' +
    'jUez8iPb36OQ',
  p:
    '4_2qYorWqIQuQnoqDiU3l0jPJixpRKtTv89-N9hzMdu6QXdMQ3aSja84g7vyV0_zn8xqWG1yAJY1CN_FGTrWWafeF-t6LaF2BZyffCPCzxrBqk' +
    'csma72tuo5155qgDROlC1PdPU7TBXn6Y4hLIAV5aJ-J-L02sKQQ_cmaA004g0',
  q:
    '1c2mGPqzEIshnMNywq0UICp0DA8Y4PT7IiU0YR1YtvGuSmDBNT_F3H25KmWPZ7fuZZpXgGWzS2Hg1KBSC6wlFNRTwoxs1XMYwAwUK8e5ONRPGh' +
    '40eKwkF3PS5xbXssE7kWgqdyCc5naFf6G0TNc7dSENpFB9I7cJo2XUknkWCJc',
  dp:
    'a8bttfnWMgGScMCZguhbGDxGGNCjzt-DDsjC7Rl4k1hA-1OvDLFP5ISxnazKijX0gFU87KKIYvifB5vo691hmS5_EiWyM0IBrfN1fVTWcds_NA' +
    'TDc78_SAb_4wszY3nWr7uftTV8m6I7aLBUxFmkgFLJeoeSopuZYVfDoyqjFj0',
  dq:
    'WPrkdKLpoSn2TDK_cSvtI1HnyBkEZqMuXVCUkxJOmJzOx5-q6UloRFKCnJV18FmJOvnYDtTEoMvUcUlju_3h1OBlF6Ovq8nh9BNS1cGiYXdikG' +
    'Efv1UNFEGc9ZX5ISjwbJyoh7mn8vZCqxKWYiB1W1LtRYRGAHYt6bX4mRkRxXM',
  qi:
    'p1feCkuMMqmo2MbUzUNQgf8hGzW71iTXfFNG-iYnYsBzmftlir75aJjUuLOlvidgmNEDheuoz5Kae7_91eu6P7THwBkSmLuiMXmww0GloOouCT' +
    '2XqYn3wt9sBC69WxRzW3vQxyUv8KcauteW3QAuMkIHMmstKmrz8Gg854f9iAg',
};
