import { Controller, Get, Post, Body, Param, Query, UseGuards, Request, ForbiddenException } from '@nestjs/common';
import { SalesService } from './sales.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';

@Controller('sales')
@UseGuards(JwtAuthGuard)
export class SalesController {
  constructor(private salesService: SalesService) {}

  @Post()
  create(@Request() req, @Body() dto: any) {
    if (['MOZO', 'COCINA'].includes(req.user?.workRole)) throw new ForbiddenException('El cobro se hace en la caja');
    return this.salesService.create(req.user.sub, dto);
  }

  @Get()
  findAll(
    @Query('sessionId') sessionId?: string, 
    @Query('from') from?: string, 
    @Query('to') to?: string, 
    @Query('paymentMethod') paymentMethod?: string, 
    @Query('limit') limit?: string,
    @Query('search') search?: string,
    @Query('clientId') clientId?: string,
    @Query('locality') locality?: string,
  ) {
    return this.salesService.findAll({ sessionId, from, to, paymentMethod, limit: limit ? parseInt(limit) : undefined, search, clientId, locality });
  }

  @Get('virtual-metrics')
  getVirtualMetrics(
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.salesService.getVirtualMetrics(from, to);
  }

  @Get('history-summary')
  getHistorySummary(@Query('from') from?: string, @Query('to') to?: string) {
    return this.salesService.getHistorySummary(from, to);
  }

  @Get('reports/:type')
  getReport(
    @Param('type') type: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('tzOffset') tzOffset?: string,
    @Query('supplierId') supplierId?: string,
  ) {
    if (type === 'ventas_proveedor') return this.salesService.getSupplierSales(from, to, supplierId);
    return this.salesService.getReport(type, from, to, Number(tzOffset) || 0);
  }

  /** Logros del negocio (venta 10.000, día récord, aniversario…) para festejar con el dueño */
  @Get('milestones')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getMilestones(
    @Query('today') today: string, @Query('yesterday') yesterday: string,
    @Query('thisMonth') thisMonth: string, @Query('lastMonth') lastMonth: string, @Query('tzOffset') tzOffset?: string,
  ) {
    return this.salesService.getMilestones({ today, yesterday, thisMonth, lastMonth, tzOffset: Number(tzOffset) || 0 });
  }

  /** "Tu año en Ventra": resumen del año para el dueño */
  @Get('year-review')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getYearReview(@Query('from') from: string, @Query('to') to: string, @Query('tzOffset') tzOffset?: string) {
    return this.salesService.getYearReview(from, to, Number(tzOffset) || 0);
  }

  @Get('today-summary')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getTodaySummary(@Query('from') from?: string, @Query('to') to?: string, @Query('tz') tz?: string, @Query('lite') lite?: string) {
    return this.salesService.getTodaySummary(from, to, tz !== undefined ? Number(tz) : undefined, lite === '1');
  }

  /** Consumo de empleados (sin cargo) del mes, por empleado y valuado al costo. ?month=AAAA-MM */
  @Get('employee-consumption')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getEmployeeConsumption(@Query('month') month?: string) { return this.salesService.employeeConsumptionReport(month); }

  @Get('owner-summary')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getOwnerSummary(@Query('period') period?: 'day' | 'week' | 'month') {
    return this.salesService.getOwnerSummary(period === 'week' || period === 'month' ? period : 'day');
  }

  @Get('dashboard')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getDashboardData(
    @Query('period') period?: 'day' | 'week' | 'month',
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('top') top?: string,
    // Minutos de diferencia con UTC de la PC que pide (getTimezoneOffset: 180 en Argentina)
    @Query('tz') tz?: string,
    // lite=1: solo los días (para comparar con el período anterior sin rankings)
    @Query('lite') lite?: string,
  ) {
    return this.salesService.getDashboardData(period, from, to, Number(top) || undefined, tz !== undefined ? Number(tz) : undefined, lite === '1');
  }

  @Get('godelivery/metrics')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getGoDeliveryMetrics(
    @Query('email') email: string,
    @Query('from') from?: string,
    @Query('to') to?: string
  ) {
    return this.salesService.getGoDeliveryMetrics(email, from, to);
  }

  @Get('profit-split')
  @UseGuards(RolesGuard)
  @Roles('ADMIN')
  getProfitSplit(@Query('from') from?: string, @Query('to') to?: string) {
    return this.salesService.getProfitSplit(from, to);
  }

  /** Rango de números de esta caja y el próximo (para la numeración de las hojas impresas) */
  @Get('next-number')
  nextNumber() { return this.salesService.nextNumberInfo(); }

  @Get(':id')
  findById(@Param('id') id: string) { return this.salesService.findById(id); }

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Request() req) { return this.salesService.cancel(id, req.user.sub); }
}

