/**
 * The key the auth client keeps its session under. The client derives it from the backend's host, and the cold start
 * reads the same storage without the client (data/cold-start.ts), so supabase.ts passes this value to the client
 * instead of leaving the two to agree by accident (a test compares it with the client's own).
 */
export function authStorageKeyFor(backendUrl: string): string {
  return `sb-${new URL(backendUrl).hostname.split('.')[0]}-auth-token`;
}
