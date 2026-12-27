export function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj).sort()) {
      Object.defineProperty(sorted, key, {
        value: canonicalize(obj[key]),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return sorted;
  }
  return value;
}

const CANONICAL_EMIT_FLUSH_SIZE = 16 * 1024;

export function writeCanonicalJson(
  value: unknown,
  emit: (chunk: string) => void,
): void {
  let buffer = '';
  writeValue(value, (chunk) => {
    buffer += chunk;
    if (buffer.length >= CANONICAL_EMIT_FLUSH_SIZE) {
      const flushed = buffer;
      buffer = '';
      emit(flushed);
    }
  });
  if (buffer.length > 0) {
    emit(buffer);
  }
}

function writeValue(value: unknown, emit: (chunk: string) => void): void {
  switch (typeof value) {
    case 'string':
      emit(JSON.stringify(value));
      return;
    case 'number':
      emit(Number.isFinite(value) ? String(value) : 'null');
      return;
    case 'boolean':
      emit(value ? 'true' : 'false');
      return;
    case 'undefined':
    case 'function':
    case 'symbol':
      emit('null');
      return;
    case 'bigint':
      throw new TypeError('canonical JSON cannot serialize BigInt values');
    case 'object': {
      if (value === null) {
        emit('null');
        return;
      }
      const toJSON = (value as { toJSON?: unknown }).toJSON;
      if (typeof toJSON === 'function') {
        writeValue((toJSON as (this: unknown) => unknown).call(value), emit);
        return;
      }
      if (Array.isArray(value)) {
        emit('[');
        for (let i = 0; i < value.length; i++) {
          if (i > 0) emit(',');
          writeValue(value[i], emit);
        }
        emit(']');
        return;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        emit(JSON.stringify(value));
        return;
      }
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj);
      keys.sort();
      emit('{');
      let first = true;
      for (const key of keys) {
        const v = obj[key];
        if (v === undefined || typeof v === 'function' || typeof v === 'symbol') {
          continue;
        }
        if (!first) emit(',');
        first = false;
        emit(JSON.stringify(key));
        emit(':');
        writeValue(v, emit);
      }
      emit('}');
      return;
    }
  }
}

export function canonicalChunks(value: unknown): string[] {
  const chunks: string[] = [];
  writeCanonicalJson(value, (chunk) => chunks.push(chunk));
  return chunks;
}

export function canonicalString(value: unknown): string {
  return canonicalChunks(value).join('');
}
