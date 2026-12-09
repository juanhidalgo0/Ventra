import { Controller, Get, Put, Post, Patch, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { GastroService } from './gastro.service';

/** Salón y comandas de restaurantes. Ver GastroService. */
@Controller('gastro')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GastroController {
  constructor(private gastro: GastroService) {}

  @Get('config') config() { return this.gastro.config(); }
  @Put('config') @Roles('ADMIN') saveConfig(@Body() body: any) { return this.gastro.saveConfig(body); }
  @Get('state') state() { return this.gastro.state(); }
  @Get('voids') @Roles('ADMIN') voids() { return this.gastro.voids(); }

  @Post('orders') open(@Body() b: any, @Request() r: any) { return this.gastro.open(b, r.user); }
  @Get('orders/:id') order(@Param('id') id: string) { return this.gastro.getOrder(id); }
  @Patch('orders/:id') patch(@Param('id') id: string, @Body() b: any, @Request() r: any) { return this.gastro.patch(id, b || {}, r.user); }
  @Post('orders/:id/send') send(@Param('id') id: string, @Body() b: any, @Request() r: any) { return this.gastro.send(id, b, r.user); }
  @Post('orders/:id/cancel') cancel(@Param('id') id: string, @Body() b: any, @Request() r: any) { return this.gastro.cancel(id, b, r.user); }
  @Post('orders/:id/merge') merge(@Param('id') id: string, @Body('intoId') into: string, @Request() r: any) { return this.gastro.merge(id, into, r.user); }
  @Post('orders/:id/fire') fire(@Param('id') id: string, @Body() b: any, @Request() r: any) { return this.gastro.fire(id, b || {}, r.user); }
  @Post('sold-out') soldOut(@Body() b: any, @Request() r: any) { return this.gastro.setSoldOut(b || {}, r.user); }
  @Post('sold-out/clear') clearSoldOut() { return this.gastro.clearSoldOut(); }
  @Get('reservations') reservations(@Query('date') date?: string) { return this.gastro.reservations(date); }
  @Post('reservations') saveReservation(@Body() b: any, @Request() r: any) { return this.gastro.saveReservation(b || {}, r.user); }
  @Post('reservations/:id/status') reservationStatus(@Param('id') id: string, @Body('status') status: string, @Request() r: any) { return this.gastro.reservationStatus(id, status, r.user); }
  @Post('reservations/:id/seat') seat(@Param('id') id: string, @Body() b: any, @Request() r: any) { return this.gastro.seatReservation(id, b || {}, r.user); }
  @Post('tips') addTip(@Body() b: any, @Request() r: any) { return this.gastro.addTip(b || {}, r.user); }
  @Post('tips/:id/delete') deleteTip(@Param('id') id: string, @Request() r: any) { return this.gastro.deleteTip(id, r.user); }
  @Get('shift') shift(@Query('day') day: string, @Request() r: any) { return this.gastro.shift(day, r.user); }
  @Post('translate') @Roles('ADMIN') translate(@Body('ids') ids: any) { return this.gastro.translate(ids); }
  @Get('report') @Roles('ADMIN') report(@Query('from') from?: string, @Query('to') to?: string) { return this.gastro.report(from, to); }
  @Post('orders/:id/delivered') delivered(@Param('id') id: string) { return this.gastro.delivered(id); }
  @Post('orders/:id/items/:itemId/void') voidItem(@Param('id') id: string, @Param('itemId') itemId: string, @Body() b: any, @Request() r: any) { return this.gastro.voidItem(id, itemId, b, r.user); }

  @Get('kitchen') kitchen(@Query('station') station?: string) { return this.gastro.kitchen(station); }
  @Get('print-queue') queue(@Query('stations') stations = '', @Query('since') since?: string) { return this.gastro.printQueue(stations.split(',').filter(Boolean), since); }
  @Post('qr-order') qrOrder(@Body() b: any, @Request() r: any) { return this.gastro.qrOrder(b, r.user); }
  @Post('comanda') external(@Body() b: any, @Request() r: any) { return this.gastro.external(b, r.user); }
  @Post('kitchen/:id/status') status(@Param('id') id: string, @Body('status') status: string, @Request() r: any) { return this.gastro.ticketStatus(id, status, r.user); }
  @Post('kitchen/:id/claim') claim(@Param('id') id: string, @Body('client') client: string) { return this.gastro.claim(id, client); }
  @Post('kitchen/:id/printed') printed(@Param('id') id: string, @Body() b: any) { return this.gastro.printed(id, !!b?.ok, b?.error); }
  @Post('kitchen/:id/reprint') reprint(@Param('id') id: string) { return this.gastro.reprint(id); }
}
