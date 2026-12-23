// StoragePort (ARCHITECTURE §5) with the local-disk adapter. Keys are built by us, never by users.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export interface StoragePort {
  put(key: string, data: Uint8Array): Promise<void>;
  /** Parsers stream from a local path; a remote adapter downloads to a temp file first. */
  localPath(key: string): Promise<string>;
  remove(key: string): Promise<void>;
}

const KEY = /^workspaces\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/;

export function localStorage(root: string): StoragePort {
  const resolve = (key: string) => {
    if (!KEY.test(key)) throw new Error("Invalid storage key");
    return path.join(root, key);
  };
  return {
    async put(key, data) {
      const file = resolve(key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, data, { mode: 0o600 });
    },
    localPath: async (key) => resolve(key),
    remove: (key) => rm(resolve(key), { force: true }),
  };
}

/** The default is absolute: the standalone server changes directory, the worker does not. */
export const getStorage = (): StoragePort =>
  localStorage(process.env.FILES_DIR || path.join(homedir(), ".supplyradar", "files"));
