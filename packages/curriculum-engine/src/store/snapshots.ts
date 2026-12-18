import type { App } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";

/** Immutable, content-addressed document snapshots (`curriculum-snapshots/{sha256}`). */
export interface SnapshotStore {
  put(sha256: string, bytes: Uint8Array, contentType: string): Promise<string>;
  get(path: string): Promise<Uint8Array>;
}

export const snapshotPath = (sha256: string) => `curriculum-snapshots/${sha256}`;

export function firebaseSnapshotStore(app: App, bucketName: string): SnapshotStore {
  const bucket = getStorage(app).bucket(bucketName);
  return {
    async put(sha256, bytes, contentType) {
      const path = snapshotPath(sha256);
      const file = bucket.file(path);
      const [exists] = await file.exists();
      if (!exists) await file.save(Buffer.from(bytes), { contentType, resumable: false, metadata: { cacheControl: "private, max-age=0" } });
      return path;
    },
    async get(path) {
      const [buf] = await bucket.file(path).download();
      return new Uint8Array(buf);
    },
  };
}

export function memorySnapshotStore(): SnapshotStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async put(sha256, bytes) {
      const path = snapshotPath(sha256);
      if (!files.has(path)) files.set(path, bytes);
      return path;
    },
    async get(path) {
      const f = files.get(path);
      if (!f) throw new Error(`Snapshot ${path} not found`);
      return f;
    },
  };
}
