import { AiModule } from '../ai/ai.module';
import { Module } from '@nestjs/common';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { SupplierClaimsService } from './supplier-claims.service';
import { ScanJobsService } from './scan-jobs.service';
import { PrismaModule } from '../../database/prisma.module';
import { CashRegisterModule } from '../cash-register/cash-register.module';
import { ProductsModule } from '../products/products.module';

@Module({
  imports: [PrismaModule, ProductsModule, AiModule, CashRegisterModule],
  controllers: [PurchasesController],
  providers: [PurchasesService, ScanJobsService, SupplierClaimsService],
  exports: [PurchasesService],
})
export class PurchasesModule {}
