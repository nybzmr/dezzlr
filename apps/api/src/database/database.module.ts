import { Global, Module } from '@nestjs/common';
import { getAppConfig } from '../config/env';
import { APP_CONFIG, DatabaseService } from './database.service';

@Global()
@Module({
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: () => getAppConfig(),
    },
    DatabaseService,
  ],
  exports: [APP_CONFIG, DatabaseService],
})
export class DatabaseModule {}
