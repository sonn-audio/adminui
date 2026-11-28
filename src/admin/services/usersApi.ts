import { API_BASE } from '../config/apiConfig';
import { requestJson } from './http';

/** An account in the server's own user store, without its password. */
export type UserAccount = {
  username: string;
  /** May sign in here and change settings. Without it the account can only stream. */
  admin: boolean;
  /** `loxone`: recorded from a Miniserver login, refreshed on every one after it. */
  source: 'local' | 'loxone';
  label?: string;
  verifiedAt?: string;
};

type UsersResponse = { users: UserAccount[] };

export async function listUsers(): Promise<UserAccount[]> {
  const body = await requestJson<UsersResponse>(`${API_BASE}/users`);
  return body.users ?? [];
}

/**
 * Create an account, or change one. Leaving `password` out keeps the stored one; a change made
 * here makes the account a local one, so a later Loxone login no longer overwrites it.
 */
export async function saveUser(user: {
  username: string;
  password?: string;
  admin?: boolean;
  label?: string;
}): Promise<UserAccount[]> {
  const body = await requestJson<UsersResponse>(`${API_BASE}/users`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(user),
  });
  return body.users ?? [];
}

export async function removeUser(username: string): Promise<UserAccount[]> {
  const body = await requestJson<UsersResponse>(`${API_BASE}/users/${encodeURIComponent(username)}`, {
    method: 'DELETE',
  });
  return body.users ?? [];
}

/** What the server accepts as a name: it travels in URLs and Subsonic query strings. */
export const USERNAME_PATTERN = /^[A-Za-z0-9._@-]{1,64}$/;
