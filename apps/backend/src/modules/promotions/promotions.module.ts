import { Module } from '@nestjs/common';
import { GoModule } from '../go/go.module';
import { PromotionsController } from './promotions.controller';

@Module({
  imports: [GoModule],
  controllers: [PromotionsController],
})
export class PromotionsModule {}
