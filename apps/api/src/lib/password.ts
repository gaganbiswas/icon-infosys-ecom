import argon2 from "argon2";

/**
 * Argon2id with the OWASP-recommended minimums (CLAUDE.md §7): 19 MiB memory, 2 iterations,
 * 1 lane. The parameters are encoded in each hash, so raising them later still verifies old
 * hashes; `needsRehash` tells the login flow when to upgrade one.
 */
export const PASSWORD_HASH_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, PASSWORD_HASH_OPTIONS);
}

/** False (never a throw) for a wrong password or a malformed hash. */
export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

export function needsRehash(hash: string): boolean {
  return argon2.needsRehash(hash, PASSWORD_HASH_OPTIONS);
}
