/**
 * The Nintendo Switch Link page: pairing with Pokémon GO as a Switch, over Bluetooth, from the browser. A page of its
 * own rather than a tab on Integrations, which hands this collection's data to other tools — this takes nothing and
 * gives nothing, it stands in for a console the game talks to. All of its working parts are `../coin-bag/`, the panel
 * here being only the heading and words around the one button.
 */

import { CoinBagConnect } from '../coin-bag/connect.js';

export default function SwitchLinkPage() {
  return (
    <>
      <header class="page">
        <h1 class="sr">Nintendo Switch Link</h1>
      </header>

      <main class="switch-link">
        <div class="body">
          <h2>Nintendo Switch Link</h2>

          <p>
            Pair with Pokémon GO as a Nintendo Switch, over Bluetooth, to receive its postcards — no Switch needed.
            Everything runs in your browser.
          </p>

          <CoinBagConnect />
        </div>
      </main>
    </>
  );
}
