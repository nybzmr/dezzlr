export function databaseTls(mode: 'disabled' | 'preferred' | 'required') {
  if (mode === 'required') return { rejectUnauthorized: true, verifyIdentity: true };
  if (mode === 'preferred') return { rejectUnauthorized: false };
  return undefined;
}
