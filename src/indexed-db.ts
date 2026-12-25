/**
 * What this app keeps in IndexedDB is small and touched seldom, so each use opens its database, does one thing and
 * closes it again rather than keeping a connection open: `inStore` for the one request the battle's stay-awake setting
 * and the inventory make at a time, and `readDatabase` and `replaceDatabase` for a site backup, which carries a
 * database whole.
 */

/** A database's stores by name, each holding its values by their keys. */
export type Stores = Record<string, Record<string, unknown>>;

/** What `request` answers, once it has. */
const answered = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB refused a request'));
  });

/**
 * The handler for `onblocked` on an `IDBOpenDBRequest`: the request keeps running once blocked and cannot be cancelled,
 * so a rejection here would claim failure while the operation runs on anyway once the other tab released it. Log the
 * block so the dev tools name why `answered` is sitting on the request rather than resolving, and tell `onBlocked`, so
 * a caller with a reader waiting on it can say why too.
 */
const logBlocked = (kind: string, onBlocked?: () => void) => () => {
  console.warn(`IndexedDB ${kind} is waiting for another tab holding the database to release it`);
  onBlocked?.();
};

/** Once `transaction` has committed. A request that fails aborts it, and why is in its `error` only once it has. */
const committed = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB did not commit a transaction'));
  });

/**
 * `database` opened, with `store` in it where `create` says to make it: added by a version above the one found where a
 * restored site backup left the database without it. Without `create`, a database or store not there is null, and
 * nothing is made — a read that made one would leave an empty database behind on every visit, for a site backup to
 * carry.
 */
async function openedWith(database: string, store: string, create: boolean): Promise<IDBDatabase | null> {
  const opening = indexedDB.open(database);

  // Only a database not there yet is upgraded, opened as it is without a version.
  opening.onupgradeneeded = () => {
    if (create) {
      opening.result.createObjectStore(store);
    } else {
      opening.transaction?.abort();
    }
  };

  const opened = await answered(opening).catch((error: unknown) => {
    if (opening.error?.name === 'AbortError') {
      return null;
    }

    throw error;
  });

  if (opened === null || opened.objectStoreNames.contains(store)) {
    return opened;
  }

  opened.close();

  if (!create) {
    return null;
  }

  const upgrading = indexedDB.open(database, opened.version + 1);
  upgrading.onupgradeneeded = () => upgrading.result.createObjectStore(store);
  upgrading.onblocked = logBlocked(`open("${database}", ${opened.version + 1})`);

  return answered(upgrading);
}

/**
 * One request against one object store: its database opened, asked and closed again, the answer handed back once the
 * transaction has committed. A write makes the database and store where they are not there; a read of one not there
 * answers undefined and makes nothing.
 */
export async function inStore<T>(
  database: string,
  store: string,
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  const opened = await openedWith(database, store, mode !== 'readonly');

  if (opened === null) {
    return undefined;
  }

  try {
    const transaction = opened.transaction(store, mode);
    const request = act(transaction.objectStore(store));

    await committed(transaction);

    return request.result;
  } finally {
    opened.close();
  }
}

/** The names of the databases this origin holds. */
export async function databaseNames(): Promise<string[]> {
  return (await indexedDB.databases()).flatMap(({ name }) => (name === undefined ? [] : [name]));
}

/**
 * Everything `name` holds, store by store. Only values under string keys are read, those being all a file can name;
 * none of this app's stores keys by anything else.
 */
export async function readDatabase(name: string): Promise<Stores> {
  const opened = await answered(indexedDB.open(name));

  try {
    const names = [...opened.objectStoreNames];

    if (names.length === 0) {
      return {};
    }

    const transaction = opened.transaction(names, 'readonly');
    const asked = names.map((store) => {
      const objectStore = transaction.objectStore(store);

      return [store, objectStore.getAllKeys(), objectStore.getAll()] as const;
    });

    // Closed sooner, the connection would still hold up a `replaceDatabase`, as another tab's does, until this is over.
    await committed(transaction);

    const stores: Stores = {};

    for (const [store, keys, values] of asked) {
      stores[store] = Object.fromEntries(
        keys.result.flatMap((key, index) => (typeof key === 'string' ? [[key, values.result[index]]] : [])),
      );
    }

    return stores;
  } finally {
    opened.close();
  }
}

/**
 * Clears every store of `opened`, which has those `stores` names and no other, and writes theirs, in one transaction: a
 * browser that refuses it leaves what was there.
 */
async function rewrite(opened: IDBDatabase, stores: Stores): Promise<void> {
  const names = Object.keys(stores);

  // A transaction has to be over a store at least.
  if (names.length === 0) {
    return;
  }

  const transaction = opened.transaction(names, 'readwrite');

  for (const [store, entries] of Object.entries(stores)) {
    const objectStore = transaction.objectStore(store);

    objectStore.clear();

    for (const [key, value] of Object.entries(entries)) {
      objectStore.put(value, key);
    }
  }

  await committed(transaction);
}

/**
 * Replaces `name` with a database holding `stores` and nothing else, or deletes it where `stores` is null. A database
 * with just those stores already is written over where it is, so that a browser without the room for the new values
 * keeps the old. Any other is deleted and made again at version 1, and `onBlocked` hears each time the delete or the
 * open waits on another tab that has the database open, the replacement carrying on once that tab lets it go.
 */
export async function replaceDatabase(name: string, stores: Stores | null, onBlocked?: () => void): Promise<void> {
  // Looked for by name first, since opening a database that is not there makes an empty one.
  if (stores !== null && (await databaseNames()).includes(name)) {
    const present = await answered(indexedDB.open(name));

    try {
      const names = [...present.objectStoreNames];

      if (names.length === Object.keys(stores).length && names.every((store) => Object.hasOwn(stores, store))) {
        await rewrite(present, stores);

        return;
      }
    } finally {
      present.close();
    }
  }

  const deleting = indexedDB.deleteDatabase(name);
  deleting.onblocked = logBlocked(`deleteDatabase("${name}")`, onBlocked);
  await answered(deleting);

  if (stores === null) {
    return;
  }

  const opening = indexedDB.open(name, 1);
  opening.onblocked = logBlocked(`open("${name}", 1)`, onBlocked);

  opening.onupgradeneeded = () => {
    for (const store of Object.keys(stores)) {
      opening.result.createObjectStore(store);
    }
  };

  const opened = await answered(opening);

  try {
    await rewrite(opened, stores);
  } finally {
    opened.close();
  }
}
