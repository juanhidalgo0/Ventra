import { Module } from '@nestjs/common';
import { SyncService } from './sync.service';
import { SyncController } from './sync.controller';
import { FirstLinkController } from './first-link.controller';

@Module({
  providers: [SyncService],
  controllers: [SyncController, FirstLinkController],
  exports: [SyncService],
})
export class SyncModule {}
