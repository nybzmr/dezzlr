import fs from 'node:fs';
import path from 'node:path';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { APP_GUARD, ModulesContainer, Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { PUBLIC_KEY, ROLES_KEY } from '../../src/modules/auth/auth.decorators';
import { JwtAuthGuard } from '../../src/modules/auth/auth.guard';
import { AuthModule } from '../../src/modules/auth/auth.module';

const roleLabels: Record<string, string> = {
  CUSTOMER: 'Customer', ADMIN: 'Admin', MERCHANT_OWNER: 'Owner', MERCHANT_STAFF: 'Staff',
};

it('keeps the global auth guard and controller roles aligned with the reviewed HTTP inventory', async () => {
  expect(Reflect.getMetadata('providers', AuthModule)).toContainEqual({
    provide: APP_GUARD, useClass: JwtAuthGuard,
  });
  const inventory = fs.readFileSync(path.resolve(__dirname, '../../../../docs/review/ROUTES.md'), 'utf8');
  const expected = inventory.split('\n')
    .filter(line => /^\| [A-Z]+ \| /.test(line))
    .map(line => {
      const [, verb, route, role] = line.split('|').map(column => column.trim());
      return [verb, route!.replaceAll('`', ''), role].join(' ');
    });
  expect(expected.length).toBeGreaterThan(0);
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  try {
    const reflector = mod.get(Reflector);
    const actual: string[] = [];
    for (const entry of mod.get(ModulesContainer).values()) {
      for (const { metatype: controller } of entry.controllers.values()) {
        if (!controller) continue;
        for (const name of Object.getOwnPropertyNames(controller.prototype)) {
          const handler = controller.prototype[name];
          if (typeof handler !== 'function') continue;
          const method = Reflect.getMetadata(METHOD_METADATA, handler);
          if (method === undefined) continue;
          const parts = [Reflect.getMetadata(PATH_METADATA, controller), Reflect.getMetadata(PATH_METADATA, handler)];
          const route = '/' + parts.flatMap(part => part.split('/')).filter(Boolean).join('/');
          const prefix = ['/ready', '/health', '/metrics'].includes(route) ? '' : '/api/v1';
          const targets = [handler, controller];
          const roles = reflector.getAllAndOverride<string[]>(ROLES_KEY, targets);
          const access = reflector.getAllAndOverride(PUBLIC_KEY, targets)
            ? 'Public'
            : roles?.map(role => roleLabels[role] ?? role).sort().join(', ') || 'Signed in';
          actual.push(`${RequestMethod[method]} ${prefix}${route} ${access}`);
        }
      }
    }
    expect(actual.sort()).toEqual(expected.sort());
  } finally {
    await mod.close();
  }
});
