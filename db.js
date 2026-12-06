// Local storage in IndexedDB. Every record carries an id and updatedAt so
// later sync between devices can merge by "newest change wins".
const DB = (() => {
  const NAME = 'diar-uloh', VER = 1;
  let dbp;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(NAME, VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('tasks')) {
          const t = d.createObjectStore('tasks', { keyPath: 'id' });
          t.createIndex('createdAt', 'createdAt');
        }
        if (!d.objectStoreNames.contains('categories')) d.createObjectStore('categories', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      Promise.resolve(fn(s)).then(v => { out = v; });
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
    });
  }
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return {
    all: store => tx(store, 'readonly', s => reqP(s.getAll())),
    put: (store, obj) => tx(store, 'readwrite', s => reqP(s.put(obj))),
    del: (store, id) => tx(store, 'readwrite', s => reqP(s.delete(id))),
    persist: () => navigator.storage && navigator.storage.persist ? navigator.storage.persist() : Promise.resolve(false)
  };
})();
