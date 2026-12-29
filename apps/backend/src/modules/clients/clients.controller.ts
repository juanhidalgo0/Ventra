import { Controller, Get, Post, Body, Patch, Param, UseGuards, Request, Delete, ForbiddenException, Query } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller('clients')
@UseGuards(JwtAuthGuard)
export class ClientsController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get()
  findAll(@Request() req: any) { return this.clientsService.findAll(req.user); }

  /** Los que pueden ser vendedor de un cliente (para elegirlo y para filtrar): sin claves ni permisos */
  @Get('sellers')
  sellers() { return this.clientsService.sellers(); }

  /** Resumen de cuenta: saldo anterior, cada venta a cuenta y cada pago con el saldo que dejó, y el saldo final */
  @Get(':id/statement')
  async statement(@Param('id') id: string, @Request() req: any, @Query('from') from?: string, @Query('to') to?: string) {
    await this.clientsService.assertCanSee(id, req.user);
    return this.clientsService.statement(id, { from, to });
  }

  /** Cobros de los empleados que esperan que el dueño los acepte */
  @Get('payments/pending')
  pendingPayments(@Request() req: any) {
    if (req.user?.role !== 'ADMIN') throw new ForbiddenException('Los cobros los acepta el administrador');
    return this.clientsService.pendingPayments();
  }

  @Post('payments/:movementId/accept')
  acceptPayment(@Param('movementId') id: string, @Request() req: any) {
    if (req.user?.role !== 'ADMIN') throw new ForbiddenException('Los cobros los acepta el administrador');
    return this.clientsService.acceptPayment(id, req.user.sub);
  }

  @Post('payments/:movementId/reject')
  rejectPayment(@Param('movementId') id: string, @Body() body: any, @Request() req: any) {
    if (req.user?.role !== 'ADMIN') throw new ForbiddenException('Los cobros los acepta el administrador');
    return this.clientsService.rejectPayment(id, req.user.sub, body?.reason);
  }

  /** Engancha el cobro recién hecho con su venta de la caja */
  @Post('payments/:movementId/sale')
  linkPaymentSale(@Param('movementId') id: string, @Body() body: any, @Request() req: any) {
    return this.clientsService.linkMovementSale(id, body?.saleId, req.user?.sub);
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Request() req: any) {
    await this.clientsService.assertCanSee(id, req.user);
    return this.clientsService.findOne(id);
  }

  @Post()
  create(@Body() data: any, @Request() req: any) { return this.clientsService.create(data, req.user?.role === 'ADMIN', req.user); }

  @Patch(':id')
  async update(@Param('id') id: string, @Body() data: any, @Request() req: any) {
    await this.clientsService.assertCanSee(id, req.user);
    // Un vendedor con el ajuste prendido no se pasa clientes ni se los pasa a otro
    if (await this.clientsService.ownSellerOf(req.user)) delete data.sellerId;
    return this.clientsService.update(id, data, req.user?.role === 'ADMIN');
  }

  // Quién hizo el movimiento sale siempre de la sesión: el navegador no puede anotarlo a nombre de otro
  @Post(':id/movement')
  async addMovement(@Param('id') id: string, @Body() data: any, @Request() req: any) {
    await this.clientsService.assertCanSee(id, req.user);
    return this.clientsService.addMovement(id, { type: data?.type, amount: data?.amount, description: data?.description, saleId: data?.saleId, userId: req.user?.sub, counter: data?.channel === 'MOSTRADOR' }, req.user?.role, req.user?.workRole);
  }

  @Post(':id/movements')
  async addMovements(@Param('id') id: string, @Body() data: any, @Request() req: any) {
    await this.clientsService.assertCanSee(id, req.user);
    return this.clientsService.addMovement(id, { type: data?.type, amount: data?.amount, description: data?.description, saleId: data?.saleId, userId: req.user?.sub, counter: data?.channel === 'MOSTRADOR' }, req.user?.role, req.user?.workRole);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req: any) {
    if (req.user?.role !== 'ADMIN') throw new ForbiddenException('Solo el administrador puede borrar clientes');
    return this.clientsService.remove(id);
  }
}
