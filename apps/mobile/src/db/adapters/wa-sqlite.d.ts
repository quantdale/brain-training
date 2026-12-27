/// <reference path="../../../node_modules/expo-sqlite/web/wa-sqlite/types/index.d.ts" />

declare module 'expo-sqlite/web/wa-sqlite/sqlite-api' {
  export const SQLITE_ROW: 100;
  export function Factory(module: object): SQLiteAPI;
}

declare module 'expo-sqlite/web/wa-sqlite/wa-sqlite' {
  export default function WaSQLiteFactory(options?: {
    locateFile?: (path: string, scriptDirectory: string) => string;
  }): Promise<object>;
}
