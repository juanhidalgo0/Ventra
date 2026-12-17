import { Controller, Get, Post, Patch, Delete, Body, Param, UseGuards, Request, Query, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CashRegisterService } from '../cash-register/cash-register.service';
import { SuppliersService } from './suppliers.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { StaffLimitGuard } from '../../common/guards/staff-limit.guard';

@Controller('suppliers')
// Con "Empleados: solo vender y cobrar", los proveedores los ve solo el dueño
@UseGuards(JwtAuthGuard, StaffLimitGuard)
export class SuppliersController {
  constructor(private suppliersService: SuppliersService, private cash: CashRegisterService) {}

  @Get()
  findAll(@Query('startDate') startDate?: string, @Query('endDate') endDate?: string) {
    return this.suppliersService.findAll(startDate, endDate);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @Query('startDate') startDate?: string, @Query('endDate') endDate?: string) {
    return this.suppliersService.findOne(id, startDate, endDate);
  }

  @Post()
  create(@Body() data: any) {
    return this.suppliersService.create(data);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() data: any) {
    return this.suppliersService.update(id, data);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.suppliersService.remove(id);
  }

  @Post(':id/payments')
  async addPayment(@Param('id') id: string, @Body() data: any, @Request() req: any) {
    const { cashSource, userId: _u, ...rest } = data || {};
    // Primero sale la plata (si la caja no sirve, no queda un pago anotado sin descontar)
    const supplier = await this.suppliersService.findOne(id).catch(() => null);
    const movement: any = await this.cash.payOut(req.user.sub, req.user.role, cashSource, Number(rest.amount), `${(supplier as any)?.name || 'Proveedor'}${rest.reference ? ` · ${rest.reference}` : ''}`);
    return this.suppliersService.addPayment({ ...rest, amount: Number(rest.amount), supplierId: id, userId: req.user.sub }, movement?.id);
  }

  @Get(':id/payments')
  payments(@Param('id') id: string) {
    return this.suppliersService.payments(id);
  }

  /**
   * Anular un pago: vuelve la deuda y, si la plata salió de una caja, se borra también ese gasto
   * (con las mismas reglas que borrarlo desde Tesorería). Solo el dueño.
   */
  @Delete(':id/payments/:paymentId')
  async removePayment(@Param('id') id: string, @Param('paymentId') paymentId: string, @Request() req: any) {
    if (req.user.role !== 'ADMIN') throw new ForbiddenException('Solo el dueño puede anular pagos a proveedores');
    const pay = await this.suppliersService.payment(id, paymentId);
    if (pay.cashMovementId) {
      await this.cash.deleteCashMovement(pay.cashMovementId, req.user.sub, req.user.role).catch((e: any) => {
        if (!(e instanceof NotFoundException)) throw e; // el gasto ya no estaba: se anula solo el pago
      });
    }
    await this.suppliersService.deletePayment(paymentId);
    return { ok: true };
  }
}
