type Json = Record<string, any>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Merge `patch` into `base`. Objects merge recursively; arrays are unioned
 * (existing items kept, new ones appended); anything else is overwritten.
 */
export function mergeDeep(base: Json, patch: Json): Json {
  const result: Json = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    const current = result[key];
    if (isObject(current) && isObject(value)) {
      result[key] = mergeDeep(current, value);
    } else if (Array.isArray(current) && Array.isArray(value)) {
      const seen = new Set(current.map((item) => JSON.stringify(item)));
      result[key] = [...current, ...value.filter((item) => !seen.has(JSON.stringify(item)))];
    } else {
      result[key] = value;
    }
  }
  return result;
}
