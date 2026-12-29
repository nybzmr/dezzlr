import mysql from 'mysql2/promise';
import { runMigrations } from '../../src/database/migrator';
import { DatabaseService } from '../../src/database/database.service';
import { AppConfig } from '../../src/config/env';

jest.mock('mysql2/promise', () => ({
  createConnection: jest.fn(),
  createPool: jest.fn(() => ({ on: jest.fn() })),
}));

test('required TLS checks the server identity during migrations and normal queries', async () => {
  const config = { DB_HOST: 'db.example.invalid', DB_SSL_MODE: 'required' } as AppConfig;
  const expected = expect.objectContaining({
    host: config.DB_HOST, ssl: { rejectUnauthorized: true, verifyIdentity: true },
  });
  (mysql.createConnection as jest.Mock).mockRejectedValueOnce(new Error('offline'));
  await expect(runMigrations(config)).rejects.toThrow('offline');
  expect(mysql.createConnection).toHaveBeenCalledWith(expected);
  new DatabaseService(config);
  expect(mysql.createPool).toHaveBeenCalledWith(expected);
});
