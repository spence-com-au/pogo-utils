/**
 * The Leaflet map itself, with the background it draws and what it does for the page beyond the entries' own layers.
 *
 * Leaflet's stylesheet is not imported here, nor by any other module that needs it: a sheet imported from a dynamically
 * imported page lands in that page's own CSS file, which esbuild emits and ships no runtime to fetch — see
 * `src/main.tsx`, which imports them all.
 */

import * as L from 'leaflet';

import type { RefObject } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

import { useKeptPlace } from '../kept.js';
import { goStraight } from '../still-map.js';
import { followCopies } from '../world-copies.js';
import { afterZoom, goOn, viewOf, type MapView } from './map-moves.js';
import type { Selection } from './map-selection.js';

/**
 * Makes the map in `mapRef`, for as long as the page is open. `rows` holds each row of the list, for the focus to go to
 * as a popup closes.
 */
export function useLeafletMap(
  mapRef: RefObject<L.Map | null>,
  { latest, deselect }: Pick<Selection, 'latest' | 'deselect'>,
  rows: RefObject<ReadonlyMap<string, HTMLElement>>,
) {
  /** Whether the background map came to nothing, with every tile of the first view failing and none loaded since. */
  const [tilesFailed, setTilesFailed] = useState(false);

  /** The view of the map the reader left, where they have come back to it. */
  const [left, keepView] = useKeptPlace<MapView>('view');

  /**
   * Whether the map has been moved since it was made, which only the reader does until its entries are on it. Not asked
   * of a map the reader has come back to, which `goOn` can move as well.
   */
  const moved = useRef(false);

  const mapNode = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);

  /**
   * The map itself, made once. `zoomSnap: 0` lets `fit` land on a fractional zoom; snapping to whole levels rounds
   * down, which can leave the fitted layers filling as little as half the map — a lot of dead space on a narrow phone
   * viewport.
   */
  useEffect(() => {
    const node = mapNode.current;

    if (node === null) {
      return;
    }

    const map = L.map(node, { zoomSnap: 0 }).setView(left?.centre ?? [20, 0], left?.zoom ?? 2);

    goStraight(map);
    followCopies(map);

    // From the first move to start, as a turn of the phone ends a move of its own without starting one.
    map.once('movestart', () => {
      moved.current = true;

      map.on('moveend', () => {
        // A zoom under way as the reader leaves ends after that, with the map gone and another page's history entry.
        if (mapRef.current !== null) {
          keepView(viewOf(map));
        }
      });
    });

    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> ' +
        'contributors',
    });

    // Leaflet's own link, which has no option for a new tab.
    map.attributionControl.setPrefix(
      String(map.attributionControl.options.prefix).replace('<a ', '<a target="_blank" rel="noopener" '),
    );

    // `load` is Leaflet's word for every tile in view having loaded or failed, so one missing among many says nothing.
    const settled = () => setTilesFailed(true);

    tiles
      .once('load', settled)
      .once('tileload', () => {
        tiles.off('load', settled);
        setTilesFailed(false);
      })
      .addTo(map);

    // After the background map, which has the closest zoom that the map can be fitted at.
    if (left !== undefined) {
      goOn(map, left);
    }

    // Leaflet's credit takes more lines the larger the text, so Show all and the message are kept on top of it.
    const credit = map.attributionControl.getContainer();

    const credited = new ResizeObserver(() =>
      footRef.current?.style.setProperty('bottom', `${credit?.offsetHeight}px`),
    );

    if (credit) {
      credited.observe(credit);
    }

    const gone = new AbortController();

    // Leaflet leaves a tile that failed blank until a zoom, so each is asked for again once the browser is back online.
    // One off the page by then, as the map has moved on from it, is not. It is asked for by the address it had, as past
    // the edge of the world the event's `coords` are not wrapped, and there is no tile at the address they give.
    tiles.on('tileerror', ({ tile }) => {
      const image = tile as HTMLImageElement;
      const { src } = image;

      const ask = () => {
        if (image.isConnected) {
          image.src = src;
        }
      };

      addEventListener('online', ask, { once: true, signal: gone.signal });
    });

    // Not heard for a drag, nor for a press on an entry, which its popup stops short of the map. With nothing selected
    // it is left alone, as a link can still be waiting for its entries to load.
    map.on('click', () => {
      if (latest.current.length > 0) {
        deselect();
      }
    });

    // A popup takes the focus with it as it goes. One closed by a key gives it to the row of the entry selected.
    map.on('popupclose', ({ popup }) => {
      const focused = document.activeElement;

      if (focused?.matches(':focus-visible') && popup.getElement()?.contains(focused)) {
        rows.current
          .get(latest.current[0] ?? '')
          ?.querySelector<HTMLElement>('.name')
          ?.focus();
      }
    });

    mapRef.current = map;

    // Leaflet keeps listeners on the window and a resize observer of its own, so leaving the page has to remove them.
    return () => {
      gone.abort();
      credited.disconnect();
      mapRef.current = null;

      // A turn of the wheel starts its zoom this much later, with no sign of it before then and nothing to call it off.
      setTimeout(() => afterZoom(map, () => map.remove()), map.options.wheelDebounceTime);
    };
  }, []);

  /**
   * Escape closes a popup wherever the focus is. Leaflet closes one only while the map itself has it, and pressing a
   * dot leaves it on the body. The filter keeps its Escape, which empties it, and so do a dialog and an open menu of
   * the top bar, which it closes. Heard on the way down, while such a menu is still open.
   */
  useEffect(() => {
    const escape = ({ key, target }: KeyboardEvent) => {
      const taken =
        target instanceof HTMLInputElement ||
        document.querySelector('dialog[open], .topbar [aria-expanded="true"]') !== null;

      if (key === 'Escape' && !taken) {
        mapRef.current?.closePopup();
      }
    };

    document.addEventListener('keydown', escape, { capture: true });

    return () => document.removeEventListener('keydown', escape, { capture: true });
  }, []);

  return { mapNode, footRef, returned: left !== undefined, moved, tilesFailed, setTilesFailed };
}
