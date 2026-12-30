import { verifyPassword } from '../../src/common/crypto';
import {
  AdminAlreadyExistsError,
  AdminDbConnection,
  createAdminUser,
  parseAdminInputFromEnv,
} from '../../src/database/cli-create-admin';

function createMockConnection(existingRows: Array<{ id: string }> = []) {
  const query = jest.fn().mockResolvedValue([existingRows, []]);
  const execute = jest.fn().mockResolvedValue([{ affectedRows: 1 }, []]);
  const beginTransaction = jest.fn().mockResolvedValue(undefined);
  const commit = jest.fn().mockResolvedValue(undefined);
  const rollback = jest.fn().mockResolvedValue(undefined);

  const conn = {
    query,
    execute,
    beginTransaction,
    commit,
    rollback,
  } as unknown as AdminDbConnection;

  return { conn, query, execute, beginTransaction, commit, rollback };
}

describe('cli-create-admin', () => {
  test('creates an ADMIN user with scrypt password hash and writes ADMIN_BOOTSTRAPPED audit log', async () => {
    const { conn, query, execute, beginTransaction, commit, rollback } =
      createMockConnection([]);

    const result = await createAdminUser(conn, {
      email: '  OpsAdmin@Example.INVALID ',
      password: 'VeryStrongPassword!2026',
      fullName: 'Ops Admin',
      phone: '+919800000099',
    });

    expect(result.email).toBe('opsadmin@example.invalid');
    expect(result.fullName).toBe('Ops Admin');
    expect(result.phone).toBe('+919800000099');
    expect(result.userId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );

    expect(beginTransaction).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      ['opsadmin@example.invalid'],
    );
    expect(execute).toHaveBeenCalledTimes(2);

    const [userSql, userParams] = execute.mock.calls[0] as [string, unknown[]];
    expect(userSql).toContain('INSERT INTO users');
    expect(userSql).toContain("'ADMIN'");
    expect(userParams[0]).toBe(result.userId);
    expect(userParams[1]).toBe('opsadmin@example.invalid');
    expect(userParams[2]).toBe('+919800000099');
    expect(userParams[3]).toBeInstanceOf(Date);
    expect(typeof userParams[4]).toBe('string');
    expect((userParams[4] as string).startsWith('scrypt$')).toBe(true);
    expect(verifyPassword('VeryStrongPassword!2026', userParams[4] as string)).toBe(
      true,
    );
    expect(userParams[5]).toBe('Ops Admin');

    const [auditSql, auditParams] = execute.mock.calls[1] as [string, unknown[]];
    expect(auditSql).toContain('INSERT INTO audit_logs');
    expect(auditSql).toContain("'SYSTEM'");
    expect(auditSql).toContain("'ADMIN_BOOTSTRAPPED'");
    expect(auditParams[1]).toBe(result.userId);
    expect(JSON.parse(auditParams[2] as string)).toEqual({
      email: 'opsadmin@example.invalid',
      fullName: 'Ops Admin',
      phone: '+919800000099',
      role: 'ADMIN',
    });

    expect(commit).toHaveBeenCalledTimes(1);
    expect(rollback).not.toHaveBeenCalled();
  });

  test('throws AdminAlreadyExistsError and rolls back when email already exists', async () => {
    const { conn, execute, commit, rollback } = createMockConnection([
      { id: 'existing-user-id' },
    ]);

    await expect(
      createAdminUser(conn, {
        email: 'admin@example.invalid',
        password: 'VeryStrongPassword!2026',
        fullName: 'Duplicate Admin',
        phone: '+919800000001',
      }),
    ).rejects.toThrow(AdminAlreadyExistsError);

    expect(execute).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(rollback).toHaveBeenCalledTimes(1);
  });

  test('rejects passwords shorter than 12 characters before touching DB', async () => {
    const { conn, beginTransaction, execute } = createMockConnection([]);

    await expect(
      createAdminUser(conn, {
        email: 'admin@example.invalid',
        password: 'short-pass',
        fullName: 'Admin',
        phone: '+919800000001',
      }),
    ).rejects.toThrow(/at least 12 characters/);

    expect(beginTransaction).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  test('parseAdminInputFromEnv reads ADMIN_* variables and works with NODE_ENV=production', () => {
    const parsed = parseAdminInputFromEnv({
      NODE_ENV: 'production',
      ADMIN_EMAIL: 'prod-admin@example.invalid',
      ADMIN_PASSWORD: 'ProdPassword1234',
      ADMIN_FULL_NAME: 'Production Admin',
      ADMIN_PHONE: '+919811112222',
    });

    expect(parsed).toEqual({
      email: 'prod-admin@example.invalid',
      password: 'ProdPassword1234',
      fullName: 'Production Admin',
      phone: '+919811112222',
    });

    const parsedWithoutPhone = parseAdminInputFromEnv({
      NODE_ENV: 'production',
      ADMIN_EMAIL: 'prod-admin2@example.invalid',
      ADMIN_PASSWORD: 'ProdPassword1234',
      ADMIN_FULL_NAME: 'Production Admin 2',
    });
    expect(parsedWithoutPhone.phone).toBeNull();
  });
});
