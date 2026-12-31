'use strict';
window.Smartly = window.Smartly || {};

/* ============================================================
   PERSISTENT STORAGE WRAPPER
   Bruker IndexedDB (primær) med automatisk fallback til
   localStorage hvis IndexedDB feiler eller er blokkert
   (f.eks. i privat vindu eller streng file://-policy).
   ============================================================ */
Smartly.Store = (() => {
  const DB_NAME = 'RaptorQS';
  const STORE = 'kv';
  const VERSION = 1;
  const LS_PREFIX = 'smartly_kv_';
  let _dbPromise = null;
  let _useLocalStorage = false;

  function lsGet(key) {
    try {
      const raw = localStorage.getItem(LS_PREFIX + key);
      return raw === null ? null : JSON.parse(raw);
    } catch (_) {
      return null;
    }
  }

  function lsSet(key, val) {
    try {
      localStorage.setItem(LS_PREFIX + key, JSON.stringify(val));
      return true;
    } catch (_) {
      return false;
    }
  }

  function lsRemove(key) {
    try {
      localStorage.removeItem(LS_PREFIX + key);
      return true;
    } catch (_) {
      return false;
    }
  }

  function openDB() {
    if (_useLocalStorage || typeof indexedDB === 'undefined') {
      _useLocalStorage = true;
      return Promise.reject(new Error('IndexedDB utilgjengelig'));
    }
    if (_dbPromise) return _dbPromise;
    _dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(STORE)) {
            db.createObjectStore(STORE);
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => {
          _useLocalStorage = true;
          reject(e.target.error || new Error('IndexedDB open feilet'));
        };
      } catch (err) {
        _useLocalStorage = true;
        reject(err);
      }
    });
    return _dbPromise;
  }

  async function get(key) {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE, 'readonly');
        const req = tx.objectStore(STORE).get(key);
        req.onsuccess = () => resolve(req.result !== undefined ? req.result : lsGet(key));
        req.onerror = () => resolve(lsGet(key));
      });
    } catch (_) {
      return lsGet(key);
    }
  }

  async function set(key, val) {
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(val, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(lsSet(key, val));
      });
    } catch (_) {
      return lsSet(key, val);
    }
  }

  async function remove(key) {
    lsRemove(key);
    try {
      const db = await openDB();
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      });
    } catch (_) {
      return true;
    }
  }

  function mode() {
    return _useLocalStorage ? 'localStorage' : 'IndexedDB';
  }

  return { get, set, remove, mode };
})();
