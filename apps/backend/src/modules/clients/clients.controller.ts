import { Controller, Get, Post, Body, Patch, Param, UseGuards, Request, Delete, ForbiddenException, Query } from '@nestjs/common';
import { ClientsService } from './clients.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';

@Controller('clients')
@UseGuards(JwtAuthGuard)
export class ClientsController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get()
  findAll() { return this.clientsService.findAll(); }

  /** Los que pueden ser vendedor de un cliente (para elegirlo y para filtrar): sin claves ni permisos */
  @Get('sellers')
  sellers() { return this.clientsService.sellers(); }

  /** Resumen de cuenta: saldo anterior, cada venta a cuenta y cada pago con el saldo que dejó, y el saldo final */
  @Get(':id/statement')
  statement(@Param('id') id: string, @Query('from') from?: string, @Query('to') to?: string) { return this.clientsService.statement(id, { from, to }); }

  @Get(':id')
  findOne(@Param('id') id: string) { return this.clientsService.findOne(id); }

  @Post()
  create(@Body() data: any, @Request() req: any) { return this.clientsService.create(data, req.user?.role === 'ADMIN'); }

  @Patch(':id')
  update(@Param('id') id: string, @Body() data: any, @Request() req: any) { return this.clientsService.update(id, data, req.user?.role === 'ADMIN'); }

  // Quién hizo el movimiento sale siempre de la sesión: el navegador no puede anotarlo a nombre de otro
  @Post(':id/movement')
  addMovement(@Param('id') id: string, @Body() data: any, @Request() req: any) {
    return this.clientsService.addMovement(id, { type: data?.type, amount: data?.amount, description: data?.description, saleId: data?.saleId, userId: req.user?.sub });
  }

  @Post(':id/movements')
  addMovements(@Param('id') id: string, @Body() data: any, @Request() req: any) {
    return this.clientsService.addMovement(id, { type: data?.type, amount: data?.amount, description: data?.description, saleId: data?.saleId, userId: req.user?.sub });
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Request() req: any) {
    if (req.user?.role !== 'ADMIN') throw new ForbiddenException('Solo el administrador puede borrar clientes');
    return this.clientsService.remove(id);
  }
}
