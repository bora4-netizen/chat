import { api } from './api';
import {
  getOutboxItems,
  removeFromOutbox,
  updateOutboxItem,
  upsertMessage,
  deleteMessageLocal,
  type OutboxItem,
} from './offlineDb';
import type { Message } from '../types';

let syncing = false;
const listeners = new Set<() => void>();

export function onSyncChange(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notify() { listeners.forEach((fn) => fn()); }
export function isSyncing() { return syncing; }

function buildFormData(item: OutboxItem) {
  const form = new FormData();
  form.append('body', item.body || '');
  form.append('clientId', item.clientId);
  if (item.replyToId) form.append('replyToId', item.replyToId);
  if (item.attachment) {
    const blob = new Blob([item.attachment.data], { type: item.attachment.type || 'application/octet-stream' });
    form.append('file', blob, item.attachment.name || 'attachment');
  }
  return form;
}

async function patchLocalMessage(id: string, patch: Record<string, any>) {
  // direct IDB patch to avoid circular deps
  await new Promise<void>((resolve) => {
    const reqOpen = indexedDB.open('bora-offline', 1);
    reqOpen.onsuccess = () => {
      const db = reqOpen.result;
      const tx = db.transaction(['messages'], 'readwrite');
      const store = tx.objectStore('messages');
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const existing = getReq.result;
        if (existing) store.put({ ...existing, ...patch });
      };
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
    };
    reqOpen.onerror = () => resolve();
  });
}

export async function syncOutbox(): Promise<{ synced: number; failed: number; remaining: number }> {
  if (syncing) return { synced: 0, failed: 0, remaining: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) return { synced: 0, failed: 0, remaining: 0 };
  syncing = true;
  notify();
  let synced = 0;
  let failed = 0;
  try {
    const items = await getOutboxItems();
    for (const item of items) {
      if (item.status === 'failed' && (item.attempts || 0) >= 5) continue;
      try {
        const res = await api.post(`/conversations/${item.conversationId}/messages`, buildFormData(item), {
          timeout: 20000,
        });
        const message = res.data.message as Message;
        await deleteMessageLocal(item.clientId);
        await upsertMessage({ ...(message as any), _pending: false, _failed: false });
        await removeFromOutbox(item.clientId);
        synced++;
        notify();
      } catch (err: any) {
        const isNetwork = !err?.response;
        if (isNetwork) {
          await updateOutboxItem(item.clientId, { status: 'pending', lastError: 'Network error' });
          break;
        }
        const msg = err?.response?.data?.message || 'Failed to send';
        await updateOutboxItem(item.clientId, { status: 'failed', attempts: (item.attempts || 0) + 1, lastError: msg });
        await patchLocalMessage(item.clientId, { _pending: false, _failed: true, _error: msg });
        failed++;
        notify();
      }
    }
  } finally {
    syncing = false;
    notify();
  }
  const remaining = (await getOutboxItems()).filter(i => i.status === 'pending').length;
  return { synced, failed, remaining };
}

export async function retryFailedOutboxItem(clientId: string) {
  await updateOutboxItem(clientId, { status: 'pending', lastError: undefined, attempts: 0 });
  await patchLocalMessage(clientId, { _pending: true, _failed: false, _error: undefined });
  notify();
  return syncOutbox();
}
