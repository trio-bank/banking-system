type QueryValue = string | number | boolean | readonly string[];

/**
 * Leaves out params that aren't set, empty strings and empty lists, so the backend uses its
 * defaults. A list goes out as a repeated param: ?type=A&type=B.
 */
export function withoutUnset(query: object): Record<string, QueryValue> {
  return Object.fromEntries(
    Object.entries(query).filter(
      (entry): entry is [string, QueryValue] =>
        entry[1] !== undefined &&
        entry[1] !== null &&
        entry[1] !== '' &&
        !(Array.isArray(entry[1]) && entry[1].length === 0),
    ),
  );
}
