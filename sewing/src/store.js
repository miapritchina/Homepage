// Saved bodies ("mannequin") and garments.
//
// Everything is kept in this browser's localStorage. If Supabase is configured
// in config.js, the same library is also kept there, with no sign-in: each
// browser makes a long random library key, and every read and write names it.
// Opening the "library link" on another device makes that device use the same
// key, so both see the same saved items (the newest edit of each item wins).

const KINDS = ['mannequin', 'garment'];
const key = kind => `toile.lib.${kind}`;
const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const randomKey = () => (crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((b, i) => (i === 6 ? (b & 15) | 64 : i === 8 ? (b & 63) | 128 : b).toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'));

const cfg = (window.TOILE_CONFIG || {}).supabase || {};
const listeners = new Set();
let status = 'local';   // 'local' (no cloud) | 'synced' | 'syncing' | 'error'
let library = null;

async function rpc(fn, args) {
  const res = await fetch(`${cfg.url.replace(/\/$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    let msg = `${res.status}`;
    try { msg = (await res.json()).message || msg; } catch { /* keep the status code */ }
    throw new Error(`Cloud library: ${msg}`);
  }
  return res.status === 204 ? null : res.json();
}
const push = (kind, row) => rpc('toile_save', { p_library: library, p_id: row.id, p_kind: kind, p_name: row.name, p_data: row.data, p_updated_at: row.updated_at });

export const store = {
  configured: !!(cfg.url && cfg.anonKey),
  get status() { return status; },
  onChange(fn) { listeners.add(fn); },

  list(kind) { return read(key(kind), []).slice().sort((a, b) => a.name.localeCompare(b.name)); },
  get(kind, id) { return read(key(kind), []).find(i => i.id === id) || null; },

  /** Save or overwrite an item: { id, name, data }. Returns a note when the cloud copy failed. */
  async save(kind, item) {
    const items = read(key(kind), []).filter(i => i.id !== item.id);
    const row = { id: item.id, name: item.name, data: item.data, updated_at: new Date().toISOString(), synced: false };
    items.push(row);
    if (!write(key(kind), items)) throw new Error('This browser is out of storage space.');
    let note = null;
    if (library) {
      try { await push(kind, row); row.synced = true; write(key(kind), items); status = 'synced'; }
      catch (err) { status = 'error'; note = `Saved on this device, but not to the cloud library (${err.message}).`; }
    }
    emit();
    return note;
  },

  /** Add a starter item. It is dated in the past, so a copy already in the cloud library always wins over it. */
  seed(kind, item) {
    const items = read(key(kind), []);
    if (items.some(i => i.id === item.id)) return;
    items.push({ id: item.id, name: item.name, data: item.data, updated_at: new Date(0).toISOString(), synced: false });
    write(key(kind), items);
  },

  async remove(kind, id) {
    const was = read(key(kind), []).find(i => i.id === id);
    write(key(kind), read(key(kind), []).filter(i => i.id !== id));
    if (was && was.synced) write('toile.lib.deleted', [...read('toile.lib.deleted', []), id]);
    if (library) await flushDeletes().catch(() => { status = 'error'; });
    emit();
  },

  /** A link that makes another device share this library. Anyone holding it can read and change the library. */
  link() { return library ? `${location.origin}${location.pathname}#library=${library}` : null; },

  async init() {
    if (!this.configured) return;
    library = localStorage.getItem('toile.library');
    // index.html moves the key from a library link's address into sessionStorage before anything else runs.
    let joined = null;
    try { joined = sessionStorage.getItem('toile.join'); sessionStorage.removeItem('toile.join'); } catch { /* no session storage */ }
    const fromLink = joined ? [null, joined] : null;
    if (fromLink && UUID.test(fromLink[1])) {
      if (fromLink[1].toLowerCase() !== library) {
        // Joining another library: everything saved here gets merged into it.
        library = fromLink[1].toLowerCase();
        for (const kind of KINDS) write(key(kind), read(key(kind), []).map(i => ({ ...i, synced: false })));
        write('toile.lib.deleted', []);
      }
    }
    if (!library || !UUID.test(library)) library = randomKey();
    localStorage.setItem('toile.library', library);
    await this.sync();
  },

  /** Two-way merge with the cloud library. */
  async sync() {
    if (!library) return;
    status = 'syncing'; emit();
    try {
      await flushDeletes();
      const remote = await rpc('toile_list', { p_library: library });
      for (const kind of KINDS) {
        const local = read(key(kind), []), rById = new Map(remote.filter(r => r.kind === kind).map(r => [r.id, r])), out = [];
        for (const l of local) {
          const r = rById.get(l.id);
          if (!r) { if (!l.synced) { await push(kind, l); out.push({ ...l, synced: true }); } /* else: deleted on another device */ }
          else if (Date.parse(l.updated_at) > Date.parse(r.updated_at)) { await push(kind, l); out.push({ ...l, synced: true }); }
          else out.push({ id: r.id, name: r.name, data: r.data, updated_at: r.updated_at, synced: true });
          rById.delete(l.id);
        }
        for (const r of rById.values()) out.push({ id: r.id, name: r.name, data: r.data, updated_at: r.updated_at, synced: true });
        write(key(kind), out);
      }
      status = 'synced';
    } catch (err) { status = 'error'; emit(); throw err; }
    emit();
  },
};

async function flushDeletes() {
  const gone = read('toile.lib.deleted', []), left = [];
  for (const id of gone) {
    try { await rpc('toile_delete', { p_library: library, p_id: id }); } catch { left.push(id); }
  }
  write('toile.lib.deleted', left);
  if (left.length) throw new Error('Cloud library: could not remove deleted items.');
}

function emit() { for (const fn of listeners) fn(); }

// The document being worked on right now, saved after every change.
export const autosave = {
  load: () => read('toile.doc', null),
  save: doc => write('toile.doc', doc),
};
