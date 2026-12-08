/**
 * File-system backup transport (Campaign 010, architecture-debt D2).
 *
 * Wires the `BackupTransport` seam to real device storage: backups persist
 * under `<documentDirectory>/backups` via expo-file-system (SDK 57
 * object-oriented API), exports can be handed to the system share sheet, and
 * imports can source from the system document picker.
 *
 * Native failures are reported to the screen. Writes and recovery sweeps share
 * a queue because they access the same directory and can interleave at native
 * await points, even if they come from different transport instances.
 *
 * LAZY NATIVE IMPORTS (campaign 011 operational fix): the three native
 * modules below are required lazily, at first operation — never at module
 * evaluation. History: campaign 010 added these dependencies AFTER the
 * installed dev-client APK was built; because they were statically imported,
 * any startup path reaching this module crashed the whole app with
 * `Cannot find native module 'ExpoDocumentPicker'` (see campaign011 W16 F2).
 * Lazy requires keep this module safe to import from anywhere (route tables,
 * barrels, tests) even when the installed binary predates the dependency;
 * a stale dev client now surfaces as a typed, catchable error inside the
 * data-management screen instead of a startup crash. Rebuild the dev client
 * (`npx expo run:android`) after adding native-backed dependencies.
 */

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

/** Backups live in a dedicated folder so listing/deleting stays scoped. */
export const BACKUP_DIRECTORY_NAME = "backups";
export { isInternalBackupArtifact } from './replacement';

/**
 * Keep transport names inside the app-owned backup directory AND listable.
 *
 * Rejecting a name the listing would hide is what turns a silent data-loss trap
 * into an input error: the user is told at write time, rather than discovering
 * months later that a backup exists that the app can neither show nor restore.
 */
function validateBackupName(name: string): void {
  if (!isStructurallyValidBackupName(name)) {
    throw new Error("Backup name must be a non-empty file name inside the backups directory");
  }
  if (isInternalBackupArtifact(name)) {
    // Distinct message: the name is structurally fine, it is just unlistable,
    // and the user needs to know WHICH rule they hit to pick a different name.
    throw new Error(
      `Backup name "${name}" is reserved for internal backup files and cannot be used. ` +
        "A backup must not start with '.' or end with '.tmp', because the backup list hides those names.",
    );
  }
}

type FileSystemModule = typeof import("expo-file-system");
type PickerModule = typeof import("expo-document-picker");
type SharingModule = typeof import("expo-sharing");
/** Instance types resolved through the module shape — no static value import. */
type FsDirectory = InstanceType<FileSystemModule["Directory"]>;
type FsFile = InstanceType<FileSystemModule["File"]>;

/**
 * Require a native-backed module with a diagnostic error naming the remedy.
 * Thrown only when the JS package is present but the running binary lacks the
 * compiled module (stale dev client) — callers above the transport already
 * try/catch, so this degrades to an inline message instead of a red screen.
 */
function requireNativeModule<T>(name: string, load: () => T): T {
 try {
  return load();
 } catch (err) {
  const detail = err instanceof Error ? err.message : String(err);
  throw new Error(
   `Native module '${name}' is unavailable in this app build ` +
    `(stale dev client). Rebuild and reinstall the dev client ` +
    `(npx expo run:android) after adding native dependencies. ` +
    `Original error: ${detail}`,
  );
 }
}

let fsCache: FileSystemModule | undefined;
function fileSystem(): FileSystemModule {
 fsCache ??= requireNativeModule(
  "expo-file-system",
  // Lazy native load: keeps this module importable before the dev client is
  // rebuilt (see LAZY NATIVE IMPORTS note above).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  () => require("expo-file-system") as FileSystemModule,
 );
 return fsCache;
}

let pickerCache: PickerModule | undefined;
function documentPicker(): PickerModule {
 pickerCache ??= requireNativeModule(
  "expo-document-picker",
  // Lazy native load: a stale dev client must surface as a typed error at
  // first use, not crash startup (see LAZY NATIVE IMPORTS note above).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  () => require("expo-document-picker") as PickerModule,
 );
 return pickerCache;
}

let sharingCache: SharingModule | undefined;
function sharing(): SharingModule {
 sharingCache ??= requireNativeModule(
  "expo-sharing",
  // Lazy native load: same stale-dev-client hazard as above; defer until
  // first share operation.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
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

let backupOperationTail = Promise.resolve();

function serializeBackupOperation<Args extends unknown[], T>(
  operation: (...args: Args) => Promise<T>,
): (...args: Args) => Promise<T> {
  return (...args) => {
    const result = backupOperationTail.then(() => operation(...args));
    // A failed operation must not strand subsequent reads or repairs.
    backupOperationTail = result.then(() => undefined, () => undefined);
    return result;
  };
}

function listFileNames(fs: FileSystemModule, dir: FsDirectory): string[] {
  return dir.list().filter((entry): entry is FsFile => entry instanceof fs.File).map((entry) => entry.name);
}

function validateStrandedName(name: string): void {
  if (!isRotationArtifact(name) && !(isStructurallyValidBackupName(name) && isInternalBackupArtifact(name))) {
    throw new Error(`"${name}" is not a hidden backup artifact; use the saved backup controls instead.`);
  }
}

/** The rotation port never interprets a legacy filename as a writer-owned path. */
function rotationFsFor(fs: FileSystemModule, dir: FsDirectory): RotationFileSystem {
  const rotation = new fs.Directory(fs.Paths.document, ROTATION_DIRECTORY_NAME);
  const file = (name: string): FsFile => {
    if (isRotationArtifact(name)) return new fs.File(rotation, name.slice(ROTATION_DIRECTORY_NAME.length + 1));
    if (!isStructurallyValidBackupName(name)) throw new Error(`Invalid backup path: "${name}"`);
    return new fs.File(dir, name);
  };
  return {
    exists: (name) => file(name).exists,
    write: (name, text) => {
      if (isRotationArtifact(name) && !rotation.exists) rotation.create({ intermediates: true, idempotent: true });
      file(name).write(text);
    },
    // Never request overwrite: on supported devices it can delete first.
    move: async (from, to) => { await file(from).move(file(to)); },
    delete: (name) => {
      const target = file(name);
      if (target.exists) target.delete();
    },
    read: async (name) => file(name).text(),
    listNames: () => [
      ...listFileNames(fs, dir),
      ...(rotation.exists ? listFileNames(fs, rotation).map((name) => `${ROTATION_DIRECTORY_NAME}/${name}`) : []),
    ],
  };
}

async function readPickedBackupFile(file: FsFile, name: string, reportedSize?: number): Promise<string> {
  const sizeHint = (size: unknown) =>
    typeof size === 'number' && Number.isFinite(size) && size >= 0 ? size : 0;
  let bytes = sizeHint(reportedSize);
  try {
    bytes = Math.max(bytes, sizeHint(file.size));
  } catch {
    // A missing native stat must not erase a valid picker size hint.
  }
  if (bytes > MAX_BACKUP_TEXT_LENGTH) {
    throw new MalformedBackupError(`Picked backup "${name}" is too large (${bytes} bytes; the maximum file size is ${MAX_BACKUP_TEXT_LENGTH} bytes).`);
  }
  const text = await file.text();
  assertBackupTextFits(text);
  return text;
}

/**
 * Production `BackupTransport` backed by the app document directory.
 *
 * Replacement guarantee (Change 070): writing an existing name rotates the old
 * content to a private `.prev` copy, renames the new content into place, VERIFIES it
 * reads back, and only then deletes `.prev`. At every instant at least one
 * complete readable copy exists; the only gap is between the rotation and the
 * rename, and in that gap the complete previous copy is readable at `.prev`.
 *
 * This is NOT a claim that the platform rename is atomic. The installed
 * `expo-file-system` Android move is a delete-then-rename (sources and line
 * references in `replacement.ts`), which is why the guarantee comes from the
 * sequence. See the module header there before changing this.
 *
 * Physical durability (fsync) is a separate, still-open owner decision: ordering
 * removes the logical loss window, not the window between "written" and "on
 * storage".
 */
export function createFileBackupTransport(): BackupTransport {
 return {
  writeBackup: serializeBackupOperation(async (name: string, contents: string, options?: WriteBackupOptions) => {
   validateBackupName(name);
   assertBackupTextFits(contents);
   const fs = fileSystem();
   const dir = ensureBackupDirectory();
   const rotationFs = rotationFsFor(fs, dir);
   await sweepRotationLeftovers(rotationFs);

   // An unresolved private recovery copy reserves the basename too.
   const target = options?.saveNew ? allocateBackupName(name, (candidate) =>
    rotationFs.exists(candidate) || rotationFs.exists(previousBackupName(candidate)) ||
    rotationFs.exists(pendingBackupName(candidate))) : name;
   if (options?.overwrite !== true && rotationFs.exists(target)) {
    throw new BackupNameCollisionError(target);
   }
   await replaceWithRotation(rotationFs, target, contents, {
    beforeStep(step) {
     if (step === 'rotate-existing' && options?.overwrite !== true) {
      throw new BackupNameCollisionError(target);
     }
    },
   });
   return target;
  }),

  readBackup: serializeBackupOperation(async (name: string) => {
   validateBackupName(name);
   const fs = fileSystem();
   const dir = ensureBackupDirectory();
   // Repair an interrupted replacement first: a read is exactly when the
   // guarantee matters, and the contract is that a read of the name yields
   // complete previous or complete new content — never "no such file" while a
   // complete copy sits in a hidden rotation sibling.
   await sweepRotationLeftovers(rotationFsFor(fs, dir));
   const file = new fs.File(dir, name);
   if (!file.exists) {
    throw new Error(`No backup named "${name}" found in app backups`);
   }
   return file.text();
  }),

  listBackups: serializeBackupOperation(async () => {
   const fs = fileSystem();
   const dir = ensureBackupDirectory();
   // Sweep before listing so an interrupted rotation is repaired before the
   // user sees the inventory: an orphaned rotation sibling is promoted to its
   // live name (so the backup APPEARS), while a sibling whose live name is
   // healthy is reclaimed as litter.
   await sweepRotationLeftovers(rotationFsFor(fs, dir));
   return listFileNames(fs, dir)
    .filter((fileName) => !isInternalBackupArtifact(fileName))
    .sort((a, b) => b.localeCompare(a));
  }),

  deleteBackup: serializeBackupOperation(async (name: string) => {
   validateBackupName(name);
   const fs = fileSystem();
   const rotationFs = rotationFsFor(fs, ensureBackupDirectory());
   // Remove only the positively owned prior copy. Deleting that before the
   // live name prevents a failed cleanup from later resurrecting the backup.
   rotationFs.delete(previousBackupName(name));
   rotationFs.delete(name);
  }),

  /** Report ambiguous legacy files and owned leftovers the sweep cannot repair. */
  listStrandedArtifacts: serializeBackupOperation(async () => {
   const fs = fileSystem();
   const dir = ensureBackupDirectory();
   const rotationFs = rotationFsFor(fs, dir);
   await sweepRotationLeftovers(rotationFs);
   return rotationFs
    .listNames()
    .filter((name) => isRotationArtifact(name) || (isStructurallyValidBackupName(name) && isInternalBackupArtifact(name)))
    .sort();
  }),

  readStrandedArtifact: serializeBackupOperation(async (name: string) => {
   validateStrandedName(name);
   const fs = fileSystem();
   return rotationFsFor(fs, ensureBackupDirectory()).read(name);
  }),

  deleteStrandedArtifact: serializeBackupOperation(async (name: string) => {
   validateStrandedName(name);
   const fs = fileSystem();
   rotationFsFor(fs, ensureBackupDirectory()).delete(name);
  }),
 };
}

/** A backup file chosen by the user through the system document picker. */
export interface PickedBackupFile {
 /** Original file name as reported by the picker. */
 name: string;
 /** Full text of the picked backup envelope. */
 text: string;
}

function normalizeFileUri(uri: string): string {
  return uri.replace(/\/+$/, "");
}

/**
 * Returns true ONLY when `uri` is a `file://` path strictly contained inside
 * the app's own cache directory (`Paths.cache`), with no query/hash suffix or
 * path-traversal segments. Prevents picker cleanup from ever touching
 * user-owned external URIs (`content://`, Downloads, documents, etc.).
 */
function isAppOwnedPickerCacheUri(
  uri: string,
  cacheDirUri: string | undefined,
): boolean {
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

function cleanupPickedCacheUri(
  fs: FileSystemModule,
  uri: string | undefined,
): void {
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
    // Best-effort cleanup: never mask a successful read or the original error.
  }
}

/**
 * Let the user choose a backup JSON from outside the app sandbox (Downloads,
 * Drive, other apps). Resolves `null` when the picker is canceled.
 *
 * Always cleans up app-owned temporary cache copies produced by
 * `copyToCacheDirectory: true` across success, cancellation, and error paths
 * without ever touching user-owned external URIs.
 */
export async function pickBackupFile(): Promise<PickedBackupFile | null> {
 const picker = documentPicker();
 const fs = fileSystem();
 const result = await picker.getDocumentAsync({
  // Any type: backup files have no registered MIME across vendors.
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
  // Provider metadata describes the original, not necessarily the copy.
  // Check both sizes before materializing the document in JS.
  return { name: asset.name, text: await readPickedBackupFile(file, asset.name, asset.size) };
 } finally {
  for (const asset of assets) {
   cleanupPickedCacheUri(fs, asset?.uri);
  }
 }
}

/**
 * Hand a saved backup to the system share sheet (save to Files / send to
 * another app). Resolves `false` when sharing is unavailable; missing backups
 * and native I/O errors are reported to the caller.
 */
export const shareBackupFile = serializeBackupOperation(async (
 name: string,
 dialogTitle: string = "Share backup",
): Promise<boolean> => {
 validateBackupName(name);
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
});
