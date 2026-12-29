/**
 * Local vault scan shared by the Sync, Pull, and Push engines.
 *
 * A listed file that exists but cannot be read is returned with `unreadable: true`.
 * Leaving it out would make the classifier treat it as deleted.
 */

import { sanitizeErrorMessage } from "../security/redact";
import { calculateCanonicalGitBlobSha } from "./hashUtils";
import { LocalFileDescriptor, LocalFileStore } from "./localFileStore";
import { LocalFileEntry } from "./syncTypes";

export type LocalFileHasher = (file: LocalFileDescriptor) => Promise<string>;

export async function hashLocalFile(localStore: LocalFileStore, file: LocalFileDescriptor): Promise<string> {
  return calculateCanonicalGitBlobSha(await localStore.readBinary(file.path), file.path);
}

export async function scanLocalFiles(
  localStore: LocalFileStore,
  files: LocalFileDescriptor[],
  hashFile: LocalFileHasher = (file) => hashLocalFile(localStore, file)
): Promise<Map<string, LocalFileEntry>> {
  const localFiles = new Map<string, LocalFileEntry>();

  for (const { path, size, mtime } of files) {
    try {
      localFiles.set(path, { path, sha: await hashFile({ path, size, mtime }), size, mtime });
    } catch (err) {
      if (await isConfirmedAbsent(localStore, path)) continue;
      console.warn(`[Vault Relay] Failed to read ${path}:`, sanitizeErrorMessage(err));
      localFiles.set(path, { path, sha: "", size, mtime, unreadable: true });
    }
  }

  return localFiles;
}

/** True only when the file is known to be gone, for example removed after it was listed. */
async function isConfirmedAbsent(localStore: LocalFileStore, path: string): Promise<boolean> {
  try {
    return !(await localStore.exists(path));
  } catch {
    return false;
  }
}
