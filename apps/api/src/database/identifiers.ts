import crypto from 'node:crypto';

export function duplicateKey(error: unknown, key: string): boolean {
  const mysql = error as { code?: string; sqlMessage?: string } | null;
  return mysql?.code === 'ER_DUP_ENTRY' && !!mysql.sqlMessage?.endsWith(`for key '${key}'`);
}

// Only the failed InnoDB statement may run again. Never wrap a transaction,
// a provider call or an insert that has already published its identifier.
export async function retryUnique<T>(keys: readonly string[], write: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await write();
    } catch (error) {
      if (attempt >= 3 || !keys.some(key => duplicateKey(error, key))) throw error;
    }
  }
}

export function insertId(table: string, write: (id: string) => Promise<unknown>): Promise<string> {
  return retryUnique([`${table}.PRIMARY`], async () => {
    const id = crypto.randomUUID();
    await write(id);
    return id;
  });
}

export async function insertOnce(table: string, key: string, write: (id: string) => Promise<unknown>) {
  try {
    await insertId(table, write);
    return true;
  } catch (error) {
    if (duplicateKey(error, `${table}.${key}`)) return false;
    throw error;
  }
}
