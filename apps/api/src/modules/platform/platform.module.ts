import { Global, Module } from '@nestjs/common';
import { PrivateStorageService } from '../../common/storage.service';
import { PlatformSettingsService } from './platform-settings.service';
import { PlatformController } from './platform.controller';

@Global()
@Module({
  controllers: [PlatformController],
  providers: [PlatformSettingsService, PrivateStorageService],
  exports: [PlatformSettingsService, PrivateStorageService],
})
export class PlatformModule {}
