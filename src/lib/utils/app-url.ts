/**
 * The address people are given for the app: its Home screen. The invitation mail, User Management's
 * App link and the menu's Copy Home link all read it here.
 */
export function homeUrl(origin: string): string {
  return `${origin}/dashboard`;
}
