import { Platform } from "react-native";

import { assertBackupTextFits, MAX_BACKUP_TEXT_LENGTH } from "./deserialize";
import {
  isInternalBackupArtifact,
  isRotationArtifact,
  isStructurallyValidBackupName,
  pendingBackupName,
  previousBackupName,
  replaceWithRotation,
  ROTATION_DIRECTORY_NAME,
  sweepRotationLeftovers,
  type RotationFileSystem,
} from "./replacement";
import type { BackupTransport, WriteBackupOptions } from "./transport";
import { allocateBackupName, BackupNameCollisionError } from "./transport";
import { MalformedBackupError } from "./types";

export const BACKUP_DIRECTORY_NAME = "backups";
export { isInternalBackupArtifact } from "./replacement";

const WEB_BACKUP_IDB_NAME = "brain-training-backups-v1";
const WEB_BACKUP_IDB_STORE = "backups";
const WEB_PICKER_FOCUS_CANCEL_DELAY_MS = 300;

function isWebPlatform(): boolean {
  return Platform.OS === "web";
}

function validateBackupName(name: string): void {
  if (!isStructurallyValidBackupName(name)) {
    throw new Error("Backup name must be a non-empty file name inside the backups directory");
  }
  if (isInternalBackupArtifact(name)) {
    throw new Error(
      `Backup name "${name}" is reserved for internal backup files and cannot be used. ` +
        "A backup must not start with '.' or end with '.tmp', because the backup list hides those names.",
    );
  }
}

type FileSystemModule = typeof import("expo-file-system");
type PickerModule = typeof import("expo-document-picker");
type SharingModule = typeof import("expo-sharing");
type FsDirectory = InstanceType<FileSystemModule["Directory"]>;
type FsFile = InstanceType<FileSystemModule["File"]>;

function requireNativeModule<T>(name: string, load: () => T): T {
  try {
    return load();
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Backup file storage (${name}) is unavailable in this app build. ` +
        `Try updating or reinstalling the app. (${detail})`,
    );
  }
}

let fsCache: FileSystemModule | undefined;
function fileSystem(): FileSystemModule {
  fsCache ??= requireNativeModule(
    "expo-file-system",
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy native load keeps module importable on web and in Node tests
    () => require("expo-file-system") as FileSystemModule,
  );
  return fsCache;
}

let pickerCache: PickerModule | undefined;
function documentPicker(): PickerModule {
  pickerCache ??= requireNativeModule(
    "expo-document-picker",
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy native load defers document-picker evaluation until first native pick
    () => require("expo-document-picker") as PickerModule,
  );
  return pickerCache;
}

let sharingCache: SharingModule | undefined;
function sharing(): SharingModule {
  sharingCache ??= requireNativeModule(
    "expo-sharing",
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy native load defers sharing evaluation until first native share
    () => require("expo-sharing") as SharingModule,
  );
  return sharingCache;
}

function backupDirectory(): FsDirectory {
  const fs = fileSystem();
  return new fs.Directory(fs.Paths.document, BACKUP_DIRECTORY_NAME);
}

function ensureBackupDirectory(): FsDirectory {
  const dir = backupDirectory();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

const webMemoryBackups = new Map<string, string>();
let cachedWebBackupIdb: Promise<IDBDatabase | null> | null = null;
let cachedWebBackupIdbFactory: IDBFactory | null = null;

export function resetWebBackupTransportForTests(): void {
  webMemoryBackups.clear();
  cachedWebBackupIdb = null;
  cachedWebBackupIdbFactory = null;
}

function openWebBackupStore(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(null);
  }
  const factory = indexedDB;
  if (cachedWebBackupIdbFactory !== factory) {
    cachedWebBackupIdb = null;
    cachedWebBackupIdbFactory = factory;
  }
  if (!cachedWebBackupIdb) {
    let syncFailed = false;
    const pending = new Promise<IDBDatabase | null>((resolve, reject) => {
      try {
        const req = factory.open(WEB_BACKUP_IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const idb = req.result;
          if (!idb.objectStoreNames.contains(WEB_BACKUP_IDB_STORE)) {
            idb.createObjectStore(WEB_BACKUP_IDB_STORE);
          }
        };
        req.onsuccess = () => {
          const idb = req.result;
          idb.onclose = () => {
            if (cachedWebBackupIdbFactory === factory) {
              cachedWebBackupIdb = null;
            }
          };
          idb.onversionchange = () => {
            idb.close();
            if (cachedWebBackupIdbFactory === factory) {
              cachedWebBackupIdb = null;
            }
          };
          resolve(idb);
        };
        req.onerror = () => {
          if (cachedWebBackupIdb === pending) {
            cachedWebBackupIdb = null;
          }
          reject(req.error ?? new Error("Could not open browser backup storage"));
        };
        req.onblocked = () => {
          if (cachedWebBackupIdb === pending) {
            cachedWebBackupIdb = null;
          }
          reject(new Error("Browser backup storage is blocked by another tab"));
        };
      } catch (err) {
        syncFailed = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
    if (!syncFailed) {
      cachedWebBackupIdb = pending;
    }
    return pending;
  }
  return cachedWebBackupIdb;
}

async function webListBackupNames(): Promise<string[]> {
  const idb = await openWebBackupStore();
  if (!idb) {
    return [...webMemoryBackups.keys()];
  }
  return new Promise<string[]>((resolve, reject) => {
    try {
      const tx = idb.transaction(WEB_BACKUP_IDB_STORE, "readonly");
      const store = tx.objectStore(WEB_BACKUP_IDB_STORE);
      const req = store.getAllKeys();
      req.onsuccess = () => {
        const keys = Array.isArray(req.result) ? req.result.map(String) : [];
        resolve(keys);
      };
      req.onerror = () => reject(req.error ?? new Error("Could not list browser backups"));
      tx.onabort = () => reject(tx.error ?? new Error("Browser backup list aborted"));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function webReadBackupText(name: string): Promise<string | null> {
  const idb = await openWebBackupStore();
  if (!idb) {
    return webMemoryBackups.get(name) ?? null;
  }
  return new Promise<string | null>((resolve, reject) => {
    try {
      const tx = idb.transaction(WEB_BACKUP_IDB_STORE, "readonly");
      const store = tx.objectStore(WEB_BACKUP_IDB_STORE);
      const req = store.get(name);
      req.onsuccess = () => {
        resolve(typeof req.result === "string" ? req.result : null);
      };
      req.onerror = () => reject(req.error ?? new Error(`Could not read browser backup "${name}"`));
      tx.onabort = () => reject(tx.error ?? new Error(`Reading browser backup "${name}" aborted`));
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function webPutBackupText(name: string, contents: string): Promise<void> {
  const idb = await openWebBackupStore();
  if (!idb) {
    webMemoryBackups.set(name, contents);
    return;
  }
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(
        err instanceof Error
          ? err
          : new Error(err ? String(err) : `Could not save browser backup "${name}"`),
      );
    };
    try {
      const tx = idb.transaction(WEB_BACKUP_IDB_STORE, "readwrite");
      const store = tx.objectStore(WEB_BACKUP_IDB_STORE);
      const req = store.put(contents, name);
      req.onerror = () => fail(req.error ?? tx.error);
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      tx.onerror = () => fail(tx.error ?? req.error);
      tx.onabort = () => fail(tx.error ?? new Error(`Saving browser backup "${name}" aborted`));
    } catch (err) {
      fail(err);
    }
  });
}

async function webDeleteBackupText(name: string): Promise<void> {
  const idb = await openWebBackupStore();
  if (!idb) {
    webMemoryBackups.delete(name);
    return;
  }
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      reject(
        err instanceof Error
          ? err
          : new Error(err ? String(err) : `Could not delete browser backup "${name}"`),
      );
    };
    try {
      const tx = idb.transaction(WEB_BACKUP_IDB_STORE, "readwrite");
      const store = tx.objectStore(WEB_BACKUP_IDB_STORE);
      const req = store.delete(name);
      req.onerror = () => fail(req.error ?? tx.error);
      tx.oncomplete = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      tx.onerror = () => fail(tx.error ?? req.error);
      tx.onabort = () => fail(tx.error ?? new Error(`Deleting browser backup "${name}" aborted`));
    } catch (err) {
      fail(err);
    }
  });
}

function triggerBrowserJsonDownload(name: string, contents: string): boolean {
  if (
    typeof document === "undefined" ||
    typeof document.createElement !== "function" ||
    typeof Blob === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return false;
  }
  const downloadName = name.toLowerCase().endsWith(".json") ? name : `${name}.json`;
  const blob = new Blob([contents], { type: "application/json" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = downloadName;
  anchor.rel = "noopener";
  anchor.style.display = "none";

  const parent = document.body ?? document.documentElement;
  parent?.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    if (typeof URL.revokeObjectURL === "function") {
      setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 0);
    }
  }
  return true;
}

async function readBrowserFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  if (typeof FileReader !== "undefined") {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () =>
        reject(reader.error ?? new Error(`Could not read picked file "${file.name}"`));
      reader.readAsText(file);
    });
  }
  throw new Error(`Could not read picked file "${file.name}"`);
}

function pickWebBackupFile(): Promise<PickedBackupFile | null> {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return Promise.reject(
      new Error("File selection is unavailable in this browser environment."),
    );
  }
  return new Promise<PickedBackupFile | null>((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.multiple = false;
    input.style.display = "none";

    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (focusTimer !== null) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      input.removeEventListener("change", onChange);
      input.removeEventListener("cancel", onCancel);
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", onWindowFocus);
      }
      input.remove();
    };

    const finishResolve = (value: PickedBackupFile | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    const onCancel = () => {
      finishResolve(null);
    };

    const onWindowFocus = () => {
      if (focusTimer !== null || settled) return;
      focusTimer = setTimeout(() => {
        focusTimer = null;
        if (!settled && (!input.files || input.files.length === 0)) {
          finishResolve(null);
        }
      }, WEB_PICKER_FOCUS_CANCEL_DELAY_MS);
    };

    const onChange = () => {
      if (focusTimer !== null) {
        clearTimeout(focusTimer);
        focusTimer = null;
      }
      const file = input.files?.[0] ?? null;
      if (!file) {
        finishResolve(null);
        return;
      }
      const fileName = file.name || "backup.json";
      if (
        typeof file.size === "number" &&
        Number.isFinite(file.size) &&
        file.size > MAX_BACKUP_TEXT_LENGTH
      ) {
        finishReject(
          new MalformedBackupError(
            `Picked backup "${fileName}" is too large (${file.size} bytes; the maximum file size is ${MAX_BACKUP_TEXT_LENGTH} bytes).`,
          ),
        );
        return;
      }
      void readBrowserFileText(file)
        .then((text) => {
          assertBackupTextFits(text);
          finishResolve({ name: fileName, text });
        })
        .catch((err) => {
          finishReject(err);
        });
    };

    input.addEventListener("change", onChange);
    input.addEventListener("cancel", onCancel);
    if (typeof window !== "undefined") {
      window.addEventListener("focus", onWindowFocus);
    }

    const parent = document.body ?? document.documentElement;
    parent?.appendChild(input);
    try {
      input.click();
    } catch (err) {
      finishReject(err);
    }
  });
}

let backupOperationTail = Promise.resolve();

function serializeBackupOperation<Args extends unknown[], T>(
  operation: (...args: Args) => Promise<T>,
): (...args: Args) => Promise<T> {
  return (...args) => {
    const result = backupOperationTail.then(() => operation(...args));
    backupOperationTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };
}

function listFileNames(fs: FileSystemModule, dir: FsDirectory): string[] {
  return dir
    .list()
    .filter((entry): entry is FsFile => entry instanceof fs.File)
    .map((entry) => entry.name);
}

function validateStrandedName(name: string): void {
  if (
    !isRotationArtifact(name) &&
    !(isStructurallyValidBackupName(name) && isInternalBackupArtifact(name))
  ) {
    throw new Error(
      `"${name}" is not a hidden backup artifact; use the saved backup controls instead.`,
    );
  }
}

function rotationFsFor(fs: FileSystemModule, dir: FsDirectory): RotationFileSystem {
  const rotation = new fs.Directory(fs.Paths.document, ROTATION_DIRECTORY_NAME);
  const file = (name: string): FsFile => {
    if (isRotationArtifact(name))
      return new fs.File(rotation, name.slice(ROTATION_DIRECTORY_NAME.length + 1));
    if (!isStructurallyValidBackupName(name)) throw new Error(`Invalid backup path: "${name}"`);
    return new fs.File(dir, name);
  };
  return {
    exists: (name) => file(name).exists,
    write: (name, text) => {
      if (isRotationArtifact(name) && !rotation.exists)
        rotation.create({ intermediates: true, idempotent: true });
      file(name).write(text);
    },
    move: async (from, to) => {
      await file(from).move(file(to));
    },
    delete: (name) => {
      const target = file(name);
      if (target.exists) target.delete();
    },
    read: async (name) => file(name).text(),
    listNames: () => [
      ...listFileNames(fs, dir),
      ...(rotation.exists
        ? listFileNames(fs, rotation).map((name) => `${ROTATION_DIRECTORY_NAME}/${name}`)
        : []),
    ],
  };
}

async function readPickedBackupFile(
  file: FsFile,
  name: string,
  reportedSize?: number,
): Promise<string> {
  const sizeHint = (size: unknown) =>
    typeof size === "number" && Number.isFinite(size) && size >= 0 ? size : 0;
  let bytes = sizeHint(reportedSize);
  try {
    bytes = Math.max(bytes, sizeHint(file.size));
  } catch {
  }
  if (bytes > MAX_BACKUP_TEXT_LENGTH) {
    throw new MalformedBackupError(
      `Picked backup "${name}" is too large (${bytes} bytes; the maximum file size is ${MAX_BACKUP_TEXT_LENGTH} bytes).`,
    );
  }
  const text = await file.text();
  assertBackupTextFits(text);
  return text;
}

export function createFileBackupTransport(): BackupTransport {
  return {
    writeBackup: serializeBackupOperation(
      async (name: string, contents: string, options?: WriteBackupOptions) => {
        validateBackupName(name);
        assertBackupTextFits(contents);

        if (isWebPlatform()) {
          const existing = new Set(await webListBackupNames());
          const target = options?.saveNew
            ? allocateBackupName(name, (candidate) => existing.has(candidate))
            : name;
          if (options?.overwrite !== true && existing.has(target)) {
            throw new BackupNameCollisionError(target);
          }
          await webPutBackupText(target, contents);
          return target;
        }

        const fs = fileSystem();
        const dir = ensureBackupDirectory();
        const rotationFs = rotationFsFor(fs, dir);
        await sweepRotationLeftovers(rotationFs);

        const target = options?.saveNew
          ? allocateBackupName(
              name,
              (candidate) =>
                rotationFs.exists(candidate) ||
                rotationFs.exists(previousBackupName(candidate)) ||
                rotationFs.exists(pendingBackupName(candidate)),
            )
          : name;
        if (options?.overwrite !== true && rotationFs.exists(target)) {
          throw new BackupNameCollisionError(target);
        }
        await replaceWithRotation(rotationFs, target, contents, {
          beforeStep(step) {
            if (step === "rotate-existing" && options?.overwrite !== true) {
              throw new BackupNameCollisionError(target);
            }
          },
        });
        return target;
      },
    ),

    readBackup: serializeBackupOperation(async (name: string) => {
      validateBackupName(name);

      if (isWebPlatform()) {
        const text = await webReadBackupText(name);
        if (text === null) {
          throw new Error(`No backup named "${name}" found in app backups`);
        }
        return text;
      }

      const fs = fileSystem();
      const dir = ensureBackupDirectory();
      await sweepRotationLeftovers(rotationFsFor(fs, dir));
      const file = new fs.File(dir, name);
      if (!file.exists) {
        throw new Error(`No backup named "${name}" found in app backups`);
      }
      return file.text();
    }),

    listBackups: serializeBackupOperation(async () => {
      if (isWebPlatform()) {
        return (await webListBackupNames())
          .filter((fileName) => !isInternalBackupArtifact(fileName))
          .sort((a, b) => b.localeCompare(a));
      }

      const fs = fileSystem();
      const dir = ensureBackupDirectory();
      await sweepRotationLeftovers(rotationFsFor(fs, dir));
      return listFileNames(fs, dir)
        .filter((fileName) => !isInternalBackupArtifact(fileName))
        .sort((a, b) => b.localeCompare(a));
    }),

    deleteBackup: serializeBackupOperation(async (name: string) => {
      validateBackupName(name);

      if (isWebPlatform()) {
        await webDeleteBackupText(name);
        return;
      }

      const fs = fileSystem();
      const rotationFs = rotationFsFor(fs, ensureBackupDirectory());
      rotationFs.delete(previousBackupName(name));
      rotationFs.delete(name);
    }),

    listStrandedArtifacts: serializeBackupOperation(async () => {
      if (isWebPlatform()) {
        return [];
      }

      const fs = fileSystem();
      const dir = ensureBackupDirectory();
      const rotationFs = rotationFsFor(fs, dir);
      await sweepRotationLeftovers(rotationFs);
      return rotationFs
        .listNames()
        .filter(
          (name) =>
            isRotationArtifact(name) ||
            (isStructurallyValidBackupName(name) && isInternalBackupArtifact(name)),
        )
        .sort();
    }),

    readStrandedArtifact: serializeBackupOperation(async (name: string) => {
      validateStrandedName(name);
      if (isWebPlatform()) {
        throw new Error(`No hidden backup named "${name}" found`);
      }
      const fs = fileSystem();
      return rotationFsFor(fs, ensureBackupDirectory()).read(name);
    }),

    deleteStrandedArtifact: serializeBackupOperation(async (name: string) => {
      validateStrandedName(name);
      if (isWebPlatform()) {
        return;
      }
      const fs = fileSystem();
      rotationFsFor(fs, ensureBackupDirectory()).delete(name);
    }),
  };
}

export interface PickedBackupFile {
  name: string;
  text: string;
}

function normalizeFileUri(uri: string): string {
  return uri.replace(/\/+$/, "");
}

function isAppOwnedPickerCacheUri(uri: string, cacheDirUri: string | undefined): boolean {
  if (!cacheDirUri || !uri) return false;
  const normalizedCache = normalizeFileUri(cacheDirUri);
  if (!normalizedCache.startsWith("file://") || !uri.startsWith("file://")) {
    return false;
  }
  if (uri.includes("?") || uri.includes("#")) return false;
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri);
  } catch {
    return false;
  }
  if (!decoded.startsWith(`${normalizedCache}/`)) return false;
  const relative = decoded.slice(normalizedCache.length + 1);
  if (!relative) return false;
  const segments = relative.split("/");
  return !segments.some((seg) => seg === "" || seg === "." || seg === "..");
}

function cleanupPickedCacheUri(fs: FileSystemModule, uri: string | undefined): void {
  if (!uri) return;
  const cacheUri = fs.Paths?.cache?.uri;
  if (!isAppOwnedPickerCacheUri(uri, cacheUri)) {
    return;
  }
  try {
    const tempFile = new fs.File(uri);
    if (tempFile.exists) {
      tempFile.delete();
    }
  } catch {
  }
}

export async function pickBackupFile(): Promise<PickedBackupFile | null> {
  if (isWebPlatform()) {
    return pickWebBackupFile();
  }

  const picker = documentPicker();
  const fs = fileSystem();
  const result = await picker.getDocumentAsync({
    type: "*/*",
    copyToCacheDirectory: true,
    multiple: false,
  });
  const assets = Array.isArray(result.assets) ? result.assets : [];
  try {
    if (result.canceled || assets.length === 0) {
      return null;
    }
    const asset = assets[0];
    const file = new fs.File(asset.uri);
    if (!file.exists) {
      throw new Error(`Picked file "${asset.name}" could not be opened`);
    }
    return { name: asset.name, text: await readPickedBackupFile(file, asset.name, asset.size) };
  } finally {
    for (const asset of assets) {
      cleanupPickedCacheUri(fs, asset?.uri);
    }
  }
}

export const shareBackupFile = serializeBackupOperation(
  async (name: string, dialogTitle: string = "Share backup"): Promise<boolean> => {
    validateBackupName(name);

    if (isWebPlatform()) {
      const contents = await webReadBackupText(name);
      if (contents === null) {
        throw new Error(`No backup named "${name}" found in app backups`);
      }
      return triggerBrowserJsonDownload(name, contents);
    }

    const share = sharing();
    const fs = fileSystem();
    const dir = backupDirectory();
    if (dir.exists) await sweepRotationLeftovers(rotationFsFor(fs, dir));
    const file = new fs.File(dir, name);
    if (!file.exists) {
      throw new Error(`No backup named "${name}" found in app backups`);
    }
    if (!(await share.isAvailableAsync())) {
      return false;
    }
    await share.shareAsync(file.uri, {
      mimeType: "application/json",
      dialogTitle,
    });
    return true;
  },
);
