/// <reference path="../../../node_modules/expo-sqlite/web/wa-sqlite/types/index.d.ts" />

/**
 * Expo bundles wa-sqlite's declarations under its original package names,
 * while the preview adapter imports Expo's embedded JavaScript files. Reuse
 * the shipped SQLiteAPI type at the two actual import paths without changing
 * Metro's runtime resolution or maintaining a second SQLite API definition.
 */
declare module 'expo-sqlite/web/wa-sqlite/sqlite-api' {
  export const SQLITE_ROW: 100;
  export function Factory(module: object): SQLiteAPI;
}

declare module 'expo-sqlite/web/wa-sqlite/wa-sqlite' {
  export default function WaSQLiteFactory(options?: {
    locateFile?: (path: string, scriptDirectory: string) => string;
  }): Promise<object>;
}
