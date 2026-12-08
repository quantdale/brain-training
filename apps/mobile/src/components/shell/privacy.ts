/**
 * Shared platform-specific privacy disclosure for device backups.
 *
 * iOS includes the Documents directory in device backups; Android excludes the
 * database but may carry exported backup files (see with-android-backup-rules).
 */
import { Platform } from 'react-native';

export const DEVICE_BACKUP_NOTE =
  Platform.OS === 'ios'
    ? "iCloud and computer backups of this iPhone can include this app's data."
    : "Android's device backup can carry exported backup files to a new phone.";
