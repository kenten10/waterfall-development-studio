const draftPointer = 'waterfall-conflict-draft';
const draftLifetime = 8 * 60 * 60 * 1000;
const draftEncoder = new TextEncoder();
let draftDatabase;

export function conflictDraftSlot(create = false) {
 let slot = sessionStorage.getItem(draftPointer);
 if (!slot && create) {
  slot = crypto.randomUUID();
  sessionStorage.setItem(draftPointer, slot);
 }
 return slot;
}

export function forgetConflictDraftSlot() {
 const slot = conflictDraftSlot();
 sessionStorage.removeItem(draftPointer);
 return slot;
}

function openDraftDatabase() {
 draftDatabase ??= new Promise((resolve, reject) => {
  const request = indexedDB.open('waterfall-private-drafts', 1);
  request.onupgradeneeded = () => {
   request.result.createObjectStore('conflicts').createIndex('expires', 'expires');
  };
  request.onsuccess = () => {
   const db = request.result;
   db.onversionchange = () => {db.close(); draftDatabase = undefined;};
   const store = db.transaction('conflicts', 'readwrite').objectStore('conflicts');
   const expiry = store.index('expires').openKeyCursor(IDBKeyRange.upperBound(Date.now()));
   expiry.onsuccess = () => {
    const cursor = expiry.result;
    if (cursor) {
     store.delete(cursor.primaryKey);
     cursor.continue();
    }
   };
   resolve(db);
  };
  request.onerror = () => reject(request.error);
 }).catch(error => {draftDatabase = undefined; throw error;});
 return draftDatabase;
}

async function draftRecord(mode, operation) {
 const db = await openDraftDatabase();
 return new Promise((resolve, reject) => {
  const transaction = db.transaction('conflicts', mode);
  const request = operation(transaction.objectStore('conflicts'));
  transaction.oncomplete = () => resolve(request.result);
  transaction.onabort = () => reject(transaction.error ?? Error('下書きの保存が中断されました。'));
 });
}

function draftEncryptionKey(secret) {
 const bytes = Uint8Array.from(secret.match(/../g), part => Number.parseInt(part, 16));
 return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function writeConflictDraft(slot, secret, value) {
 const iv = crypto.getRandomValues(new Uint8Array(12));
 const algorithm = {name: 'AES-GCM', iv, additionalData: draftEncoder.encode(slot)};
 const payload = await crypto.subtle.encrypt(algorithm, await draftEncryptionKey(secret), draftEncoder.encode(JSON.stringify(value)));
 await draftRecord('readwrite', store => store.put({iv, payload, expires: Date.now() + draftLifetime}, slot));
}

export async function readConflictDraft(slot, secret) {
 const record = await draftRecord('readonly', store => store.get(slot));
 if (!record || record.expires <= Date.now()) return null;
 const algorithm = {name: 'AES-GCM', iv: record.iv, additionalData: draftEncoder.encode(slot)};
 try {
  const payload = await crypto.subtle.decrypt(algorithm, await draftEncryptionKey(secret), record.payload);
  return JSON.parse(new TextDecoder().decode(payload));
 } catch (error) {
  if (error.name === 'OperationError') return null;
  throw error;
 }
}

export function deleteConflictDraft(slot) {
 return draftRecord('readwrite', store => store.delete(slot));
}
