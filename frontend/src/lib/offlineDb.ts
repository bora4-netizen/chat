import type { Conversation, Message } from '../types';

const DB_NAME = 'bora-offline';
const DB_VERSION = 1;

export type OutboxStatus = 'pending' | 'failed';

export interface OutboxItem {
  clientId: string;
  conversationId: string;
  body: string;
  replyToId: string | null;
  createdAt: string;
  status: OutboxStatus;
  attempts: number;
  lastError?: string;
  // optional attachment (stored offline for sync)
  attachment?: {
    name: string;
    type: string;
    data: ArrayBuffer;
  } | null;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('conversations')) {
        db.createObjectStore('conversations', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('messages')) {
        const store = db.createObjectStore('messages', { keyPath: 'id' });
        store.createIndex('conversation_id', 'conversation_id', { unique: false });
        store.createIndex('conversation_created', ['conversation_id', 'created_at'], { unique: false });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        const store = db.createObjectStore('outbox', { keyPath: 'clientId' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(storeNames: string[], mode: IDBTransactionMode, fn: (stores: Record<string, IDBObjectStore>) => Promise<T> | T): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(storeNames, mode);
    const stores: Record<string, IDBObjectStore> = {};
    for (const name of storeNames) stores[name] = transaction.objectStore(name);
    let result: T;
    Promise.resolve(fn(stores))
      .then((r) => { result = r; })
      .catch((e) => { try { transaction.abort(); } catch {} reject(e); });
    transaction.oncomplete = () => { db.close(); resolve(result); };
    transaction.onerror = () => { const err = transaction.error; db.close(); reject(err); };
    transaction.onabort = () => { const err = transaction.error; db.close(); reject(err); };
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheConversations(conversations: Conversation[]) {
  await tx(['conversations'], 'readwrite', async ({ conversations: store }) => {
    // Replace full set to keep it in sync (remove stale)
    await reqToPromise(store.clear());
    for (const c of conversations) await reqToPromise(store.put(c));
  });
}

export async function getCachedConversations(): Promise<Conversation[]> {
  return tx(['conversations'], 'readonly', async ({ conversations: store }) => {
    const all = await reqToPromise(store.getAll()) as Conversation[];
    // sort by updated_at desc like API
    return all.sort((a, b) => String(b.updated_at || '').localeCompare(String(a.updated_at || '')));
  });
}

export async function cacheMessages(conversationId: string, messages: Message[]) {
  await tx(['messages'], 'readwrite', async ({ messages: store }) => {
    // Upsert server messages; keep pending local messages (id starts with local:)
    for (const m of messages) await reqToPromise(store.put({ ...m, _pending: false }));
    // Also clean up server messages that were deleted? we'll be conservative: leave them.
  });
}

export async function upsertMessage(message: Message & { _pending?: boolean }) {
  await tx(['messages'], 'readwrite', async ({ messages: store }) => {
    await reqToPromise(store.put(message));
  });
}

export async function deleteMessageLocal(id: string) {
  await tx(['messages'], 'readwrite', async ({ messages: store }) => {
    await reqToPromise(store.delete(id));
  });
}

export async function getCachedMessages(conversationId: string): Promise<any[]> {
  return tx(['messages'], 'readonly', async ({ messages: store }) => {
    const idx = store.index('conversation_id');
    const rows = await reqToPromise(idx.getAll(conversationId)) as any[];
    return rows.sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  });
}

export async function addToOutbox(item: OutboxItem) {
  await tx(['outbox'], 'readwrite', async ({ outbox }) => {
    await reqToPromise(outbox.put(item));
  });
}

export async function updateOutboxItem(clientId: string, patch: Partial<OutboxItem>) {
  await tx(['outbox'], 'readwrite', async ({ outbox }) => {
    const existing = await reqToPromise(outbox.get(clientId)) as OutboxItem | undefined;
    if (!existing) return;
    await reqToPromise(outbox.put({ ...existing, ...patch }));
  });
}

export async function removeFromOutbox(clientId: string) {
  await tx(['outbox'], 'readwrite', async ({ outbox }) => {
    await reqToPromise(outbox.delete(clientId));
  });
}

export async function getOutboxItems(): Promise<OutboxItem[]> {
  return tx(['outbox'], 'readonly', async ({ outbox }) => {
    const all = await reqToPromise(outbox.getAll()) as OutboxItem[];
    return all.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  });
}

export async function getOutboxCount(): Promise<number> {
  const items = await getOutboxItems();
  return items.filter(i => i.status === 'pending' || i.status === 'failed').length;
}

export async function getPendingOutboxCount(): Promise<number> {
  const items = await getOutboxItems();
  return items.filter(i => i.status === 'pending').length;
}

export async function clearOutboxForConversation(conversationId: string) {
  const items = await getOutboxItems();
  await tx(['outbox'], 'readwrite', async ({ outbox }) => {
    for (const item of items) {
      if (item.conversationId === conversationId) await reqToPromise(outbox.delete(item.clientId));
    }
  });
}
