// Small IndexedDB wrapper. iPadOS sometimes drops the database connection after the app sleeps,
// so every operation reopens and retries before it reports a failure.
export const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const wait = ms => new Promise(r => setTimeout(r, ms));

export class DB {
  // warm(db): one tiny write each time the database is opened. The first write after a cold start is slow,
  // and Chrome drops it if the page closes at that very moment; after this one, last-moment writes are kept.
  constructor(name, version, upgrade, warm) { this.name = name; this.version = version; this.upgrade = upgrade; this.warm = warm; this.p = null; }
  open() {
    if (this.p) return this.p;
    const p = this.p = new Promise((ok, no) => {
      let done = false;
      const timer = setTimeout(() => { if (!done) { done = true; no(new Error('Database did not open')); } }, 8000);
      const r = indexedDB.open(this.name, this.version);
      r.onupgradeneeded = e => this.upgrade(r.result, e.oldVersion, r.transaction);
      r.onerror = () => { done = true; clearTimeout(timer); no(r.error); };
      r.onsuccess = () => {
        clearTimeout(timer);
        const db = r.result;
        if (done) { db.close(); return; }
        done = true;
        db.onversionchange = () => { db.close(); if (this.p === p) this.p = null; };
        db.onclose = () => { if (this.p === p) this.p = null; };
        try { this.warm?.(db); } catch {}
        ok(db);
      };
    });
    p.catch(() => { if (this.p === p) this.p = null; });
    return p;
  }
  async reset() { const p = this.p; this.p = null; try { (await p)?.close(); } catch {} }
  // fn receives store(name) and may await requests made on that transaction. It must be safe to run again.
  async tx(stores, mode, fn) {
    let last;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await wait([0, 60, 300, 1200][attempt]);
      try {
        const db = await this.open();
        return await new Promise((ok, no) => {
          let t, out, err = null;
          try { t = db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined); } catch (e) { no(e); return; }
          t.oncomplete = () => err ? no(err) : ok(out);
          t.onabort = () => no(err || t.error || new Error('Transaction aborted'));
          t.onerror = () => { err = err || t.error; };
          Promise.resolve().then(() => fn(n => t.objectStore(n))).then(v => { out = v; if (mode === 'readwrite') try { t.commit?.(); } catch {} }, e => { err = e; try { t.abort(); } catch { no(e); } });
        });
      } catch (e) {
        last = e;
        if (e && (e.name === 'QuotaExceededError' || e.name === 'DataCloneError' || e.name === 'DataError' || e.fatal)) throw e;
        await this.reset();
      }
    }
    throw last;
  }
  get(s, k) { return this.tx([s], 'readonly', st => req(st(s).get(k))); }
  all(s) { return this.tx([s], 'readonly', st => req(st(s).getAll())); }
  keys(s) { return this.tx([s], 'readonly', st => req(st(s).getAllKeys())); }
  put(s, v, k) { return this.tx([s], 'readwrite', st => { k === undefined ? st(s).put(v) : st(s).put(v, k); }); }
  del(s, k) { return this.tx([s], 'readwrite', st => { st(s).delete(k); }); }
}
