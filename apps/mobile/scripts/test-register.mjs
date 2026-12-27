/**
 * Registers the lightweight TypeScript/alias ESM loader for `node --test`.
 */
import { register } from 'node:module';

register('./test-loader.mjs', import.meta.url);
