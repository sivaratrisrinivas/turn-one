// localStorage is optional and untrusted. All parsing happens at this boundary.
export function readText(key: string): string | null {
  try { return typeof window === "undefined" ? null : window.localStorage.getItem(key); }
  catch { return null; }
}

export function writeText(key: string, value: string): boolean {
  try {
    if (typeof window === "undefined") return false;
    window.localStorage.setItem(key, value);
    return true;
  } catch { return false; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordValue(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

export function readObject(key: string): Record<string, unknown> | null {
  try {
    const raw = readText(key);
    const value: unknown = raw === null ? null : JSON.parse(raw);
    return recordValue(value);
  } catch { return null; }
}

export function writeObject(key: string, value: object): boolean {
  return writeText(key, JSON.stringify(value));
}

export const finiteNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
export const textValue = (value: unknown): string | null => typeof value === "string" ? value : null;

export function parseList<T>(input: unknown, parse: (value: unknown) => T | null): T[] {
  if (!Array.isArray(input)) return [];
  const entries: unknown[] = input;
  return entries.flatMap(value => {
    const parsed = parse(value);
    return parsed === null ? [] : [parsed];
  });
}
