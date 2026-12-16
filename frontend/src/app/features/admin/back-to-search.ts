/** Navigation state a search page sends along, so the back link returns to the same search. */
export interface BackToSearch {
  back?: string;
}

/**
 * The search URL to go back to: only one that starts with `searchUrl` (e.g. /admin/customers),
 * never something else put into the history state. Without one, the search itself.
 */
export function backUrlFrom(state: unknown, searchUrl: string): string {
  const back = (state as BackToSearch | null)?.back;
  return typeof back === 'string' && back.startsWith(searchUrl) ? back : searchUrl;
}
