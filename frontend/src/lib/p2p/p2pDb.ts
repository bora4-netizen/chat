import type { P2PMessage, P2PPeer } from './types';

const DB_NAME = 'bora-p2p-v2';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('messages')) {
        const s = db.createObjectStore('messages', { keyPath: 'id' });
        s.createIndex('conversationId', 'conversationId', { unique: false });
        s.createIndex('createdAt', 'createdAt', { unique: false });
        s.createIndex('syncedToServer', 'syncedToServer', { unique: false });
      }
      if (!db.objectStoreNames.contains('peers')) {
        const s = db.createObjectStore('peers', { keyPath: 'peerId' });
        s.createIndex('userId', 'userId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function reqP<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
}
async function tx<T>(names: string[], mode: IDBTransactionMode, fn: (s: Record<string, IDBObjectStore>) => Promise<T>): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(names, mode);
    const stores: Record<string, IDBObjectStore> = {};
    for (const n of names) stores[n] = t.objectStore(n);
    let out!: T;
    fn(stores).then(v => { out = v; }).catch(e => { try { t.abort(); } catch {} reject(e); });
    t.oncomplete = () => { db.close(); resolve(out); };
    t.onerror = () => { const e = t.error; db.close(); reject(e); };
    t.onabort = () => { const e = t.error; db.close(); reject(e); };
  });
}

export async function saveP2PMessage(msg: P2PMessage): Promise<{ saved: boolean; duplicate: boolean }> {
  return tx(['messages'], 'readwrite', async ({ messages }) => {
    const existing = await reqP(messages.get(msg.id)) as P2PMessage | undefined;
    if (existing) return { saved: false, duplicate: true };
    await reqP(messages.put(msg));
    return { saved: true, duplicate: false };
  });
}

export async function upsertP2PMessage(msg: P2PMessage): Promise<void> {
  await tx(['messages'], 'readwrite', async ({ messages }) => { await reqP(messages.put(msg)); });
}

export async function getP2PMessage(id: string): Promise<P2PMessage | undefined> {
  return tx(['messages'], 'readonly', async ({ messages }) => (await reqP(messages.get(id))) as P2PMessage | undefined);
}

export async function listP2PMessages(conversationId: string): Promise<P2PMessage[]> {
  return tx(['messages'], 'readonly', async ({ messages }) => {
    const idx = messages.index('conversationId');
    const rows = (await reqP(idx.getAll(conversationId))) as P2PMessage[];
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  });
}

export async function listUnsyncedP2PMessages(): Promise<P2PMessage[]> {
  return tx(['messages'], 'readonly', async ({ messages }) => {
    const all = (await reqP(messages.getAll())) as P2PMessage[];
    return all.filter(m => !m.syncedToServer && m.direction === 'out' || (!m.syncedToServer && m.direction === 'in'));
  });
}

export async function markP2PMessageSynced(id: string): Promise<void> {
  await tx(['messages'], 'readwrite', async ({ messages }) => {
    const existing = (await reqP(messages.get(id))) as P2PMessage | undefined;
    if (existing) await reqP(messages.put({ ...existing, syncedToServer: true }));
  });
}

export async function savePeer(peer: P2PPeer): Promise<void> {
  await tx(['peers'], 'readwrite', async ({ peers }) => { await reqP(peers.put(peer)); });
}
export async function getPeer(peerId: string): Promise<P2PPeer | undefined> {
  return tx(['peers'], 'readonly', async ({ peers }) => (await reqP(peers.get(peerId))) as P2PPeer | undefined);
}
export async function listPeers(): Promise<P2PPeer[]> {
  return tx(['peers'], 'readonly', async ({ peers }) => (await reqP(peers.getAll())) as P2PPeer[]);
}
export async function removePeer(peerId: string): Promise<void> {
  await tx(['peers'], 'readwrite', async ({ peers }) => { await reqP(peers.delete(peerId)); });
}
