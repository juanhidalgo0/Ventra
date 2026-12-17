import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Request, UseInterceptors, UploadedFile, BadRequestException, Res } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { ProductsService } from './products.service';
import { SyncImageService } from './sync-image.service';
import { SharedCatalogService } from './shared-catalog.service';
import { VentraImportService } from './ventra-import.service';
import { HardwareImageService } from './hardware-image.service';
import { PdfImagesService } from './pdf-images.service';
import { PriceEditorService } from './price-editor.service';
import { ProductMergeService } from './product-merge.service';
import { PrismaService } from '../../database/prisma.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { StaffLimitGuard } from '../../common/guards/staff-limit.guard';
import * as path from 'path';
import * as fs from 'fs';

// Lo que cambia o borra el catálogo entero es del administrador (o el encargado);
// el cajero sigue pudiendo consultar, vender y editar productos de a uno.
const MANAGERS = ['ADMIN', 'SUPERVISOR'];

@Controller('products')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ProductsController {
  constructor(
    private shared: SharedCatalogService,
    private productsService: ProductsService,
    private syncImageService: SyncImageService,
    private ventraImport: VentraImportService,
    private hardwareImages: HardwareImageService,
    private pdfImages: PdfImagesService,
    private priceEditor: PriceEditorService,
    private merger: ProductMergeService,
    private prisma: PrismaService,
  ) {}

  @Get()
  findAll(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('isActive') isActive?: string,
    @Query('isFavorite') isFavorite?: string,
    @Query('lowStock') lowStock?: string,
    @Query('hasImage') hasImage?: string,
    @Query('noBarcode') noBarcode?: string,
    @Query('channel') channel?: string,
    @Query('trade') trade?: string,
    @Query('skip') skip?: string,
    @Query('take') take?: string,
  ) {
    console.log(`GET /api/products - params: search="${search}", skip=${skip}, take=${take}, hasImage=${hasImage}`);
    
    const skipNum = skip ? parseInt(skip) : 0;
    const takeNum = take ? parseInt(take) : 50;

    return this.productsService.findAll({
      search,
      categoryId,
      isActive: isActive === 'true' ? true : isActive === 'false' ? false : undefined,
      isFavorite: isFavorite === 'true',
      lowStock: lowStock === 'true',
      hasImage: hasImage === 'true' ? true : hasImage === 'false' ? false : undefined,
      noBarcode: noBarcode === 'true',
      channel,
      trade: trade === 'with' || trade === 'without' ? trade : undefined,
      skip: isNaN(skipNum) ? 0 : skipNum,
      take: isNaN(takeNum) ? 50 : takeNum,
    });
  }

  @Get('count')
  getCount(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('hasImage') hasImage?: string,
    @Query('noBarcode') noBarcode?: string,
    @Query('channel') channel?: string,
    @Query('trade') trade?: string,
  ) {
    return this.productsService.count({
      search,
      categoryId,
      hasImage: hasImage === 'true' ? true : hasImage === 'false' ? false : undefined,
      noBarcode: noBarcode === 'true',
      channel,
      trade: trade === 'with' || trade === 'without' ? trade : undefined,
    });
  }

  @Get('internal-barcode/next')
  getNextInternalBarcode() {
    return this.productsService.getNextInternalBarcode();
  }

  @Post('internal-barcode/assign')
  assignInternalBarcodes(@Body('ids') ids?: string[]) {
    return this.productsService.assignInternalBarcodes(Array.isArray(ids) ? ids : undefined);
  }

  @Get('barcode/:barcode')
  findByBarcode(@Param('barcode') barcode: string) {
    return this.productsService.findByBarcode(barcode);
  }

  /**
   * Boletas sin código de barras (tanda 7.2 de boletas): los productos que entraron en compras de las
   * últimas 3 semanas y todavía no tienen código. La caja los ofrece al escanear un código no registrado.
   */
  @Get('recent-without-barcode')
  @Roles(...MANAGERS)
  async recentWithoutBarcode() {
    const since = new Date(Date.now() - 21 * 864e5);
    const items = await (this.prisma as any).purchaseItem.findMany({
      where: { purchase: { status: 'COMPLETED', createdAt: { gte: since } }, product: { isActive: true, OR: [{ barcode: null }, { barcode: '' }] } },
      select: { productId: true, product: { select: { id: true, name: true, salePrice: true, stock: true } }, purchase: { select: { createdAt: true } } },
      orderBy: { purchase: { createdAt: 'desc' } }, take: 200,
    });
    const seen = new Set<string>();
    return items.filter((i: any) => i.product && !seen.has(i.productId) && seen.add(i.productId)).slice(0, 12)
      .map((i: any) => ({ ...i.product, boughtAt: i.purchase.createdAt }));
  }

  /** "Es este": el código escaneado queda como código de barras de ese producto (si nadie más lo usa) */
  @Post(':id/assign-barcode')
  @Roles(...MANAGERS)
  async assignBarcode(@Param('id') id: string, @Body() body: { barcode: string }) {
    const code = String(body?.barcode || '').trim();
    if (!/^[0-9A-Za-z-]{4,40}$/.test(code)) throw new BadRequestException('Ese código no es válido');
    const taken = await this.prisma.product.findFirst({ where: { OR: [{ barcode: code }, { additionalBarcodes: { some: { barcode: code } } }] }, select: { id: true, name: true } });
    if (taken && taken.id !== id) throw new BadRequestException(`Ese código ya es de ${taken.name}`);
    const p = await this.prisma.product.findUnique({ where: { id }, select: { barcode: true } });
    if (!p) throw new BadRequestException('No encontré ese producto');
    if (p.barcode && p.barcode !== code) throw new BadRequestException('Ese producto ya tiene otro código de barras');
    await this.prisma.product.update({ where: { id }, data: { barcode: code } });
    return this.productsService.findByBarcode(code);
  }

  /** Liviano (sin fotos): qué productos están en o por debajo del stock mínimo. Lo usa la app del celular. */
  @Get('low-stock-ids')
  getLowStockIds() {
    return this.productsService.getLowStockIds();
  }

  // --- Aumentar precios por grupos (pantalla "Aumentar precios") ---
  @Get('price-editor')
  @Roles(...MANAGERS)
  priceEditorSearch(@Query() q: any) {
    return this.priceEditor.search({ search: q.search, brandId: q.brandId, categoryId: q.categoryId, supplierId: q.supplierId, staleDays: Number(q.staleDays) || 0 });
  }

  @Get('price-editor/last')
  @Roles(...MANAGERS)
  priceEditorLast() {
    return this.priceEditor.lastBatch();
  }

  @Post('price-editor/apply')
  @Roles(...MANAGERS)
  priceEditorApply(@Request() req, @Body() body: any) {
    return this.priceEditor.apply(body, req.user?.sub);
  }

  @Post('price-editor/undo/:batchId')
  @Roles(...MANAGERS)
  priceEditorUndo(@Request() req, @Param('batchId') batchId: string) {
    return this.priceEditor.undo(batchId, req.user?.sub);
  }

  /** Productos que cambiaron de precio de venta en los últimos días (para reimprimir etiquetas) */
  @Get('price-changes')
  getPriceChanges(@Query('days') days?: string) {
    return this.productsService.getPriceChanges(Number(days) || 1);
  }

  /** Lotes vencidos o por vencer, para el panel y los avisos. */
  @Get('expiring')
  getExpiring() {
    return this.productsService.getExpiring();
  }

  @Patch('lots/:lotId')
  updateLot(@Param('lotId') lotId: string, @Body() data: any) {
    return this.productsService.updateLot(lotId, data);
  }

  @Post('lots/:lotId/write-off')
  writeOffLot(@Param('lotId') lotId: string, @Request() req) {
    return this.productsService.writeOffLot(lotId, req.user?.sub);
  }

  @Get(':id/lots')
  getLots(@Param('id') id: string) {
    return this.productsService.getLots(id);
  }

  @Post(':id/lots')
  createLot(@Param('id') id: string, @Body() data: any) {
    return this.productsService.createLot(id, data);
  }

  @Get('pos-catalog')
  getPOSCatalog(@Query('updatedAfter') updatedAfter?: string, @Query('changesAfter') changesAfter?: string) {
    return this.productsService.getPOSCatalog(updatedAfter, changesAfter);
  }

  /** Productos marcados para la tienda, sin fotos (solo si tienen): para saber si hay cambios sin publicar. */
  @Get('online-summary')
  getOnlineSummary() {
    return this.productsService.getOnlineSummary();
  }

  /** Costo actual de estos productos (para la ganancia estimada de la tienda online). */
  @Post('costs')
  getCosts(@Body() body: { ids?: string[] }) {
    return this.productsService.getCosts(Array.isArray(body?.ids) ? body.ids.map(String).slice(0, 5000) : []);
  }

  // ── Productos repetidos (ver ProductMergeService): nada se borra, juntar oculta y se puede separar ──
  /** Grupos de productos repetidos (mismo nombre, o las mismas palabras y tamaños) con ventas, stock y códigos */
  @Get('duplicates')
  @Roles(...MANAGERS)
  findDuplicates(@Query('limit') limit?: string) {
    return this.merger.duplicates(limit ? Number(limit) : 200);
  }

  /** "Son distintos": ese grupo (ids) no se vuelve a ofrecer como repetido */
  @Post('duplicates/distinct')
  @Roles(...MANAGERS)
  markDistinct(@Body() body: { ids: string[] }) {
    return this.merger.markDistinct(body?.ids || []);
  }

  /** Juntar repetidos: keepId queda; mergeIds se ocultan y pasan sus códigos de barras, stock y lotes al que queda */
  @Post('merge')
  @Roles(...MANAGERS)
  mergeProducts(@Body() body: { keepId: string; mergeIds: string[] }, @Request() req) {
    return this.merger.merge(String(body?.keepId || ''), body?.mergeIds || [], req.user.sub);
  }

  /** Separar una unificación (deja los productos como estaban) */
  @Post('merge/:mergeId/undo')
  @Roles(...MANAGERS)
  undoMerge(@Param('mergeId') mergeId: string, @Request() req) {
    return this.merger.undo(mergeId, req.user.sub);
  }

  /** Las últimas unificaciones, para separarlas */
  @Get('merges')
  @Roles(...MANAGERS)
  recentMerges() {
    return this.merger.recent();
  }

  // Variantes (talle / color): se declaran antes de ':id' para que no las capture esa ruta
  @Get('variant-group/:variantGroupId')
  findVariantGroup(@Param('variantGroupId') variantGroupId: string) {
    return this.productsService.findVariantGroup(variantGroupId);
  }

  @Post('variant-matrix')
  saveVariantMatrix(@Body() data: any, @Request() req) {
    return this.productsService.saveVariantMatrix(data, req.user.sub);
  }

  /** Catálogo inicial del rubro (alta del comercio): marca los que ya están cargados en esta caja */
  @Get('initial-catalog/:rubro')
  async initialCatalog(@Param('rubro') rubro: string) {
    const { items } = await this.shared.initialCatalog(rubro);
    const codes = items.map((i) => i.barcode).filter(Boolean) as string[];
    const have = new Set((await this.productsService['prisma'].product.findMany({ where: { barcode: { in: codes } }, select: { barcode: true } })).map((p: any) => p.barcode));
    return { items: items.map((i) => ({ ...i, exists: !!(i.barcode && have.has(i.barcode)) })) };
  }

  /** Importa una tanda del catálogo inicial: sin precio (se completa al vender) y sin control de stock */
  @Post('initial-catalog/import')
  async importInitialCatalog(@Body() body: any) {
    const prisma = this.productsService['prisma'];
    const items = (Array.isArray(body?.items) ? body.items : []).slice(0, 60);
    const catIds = new Map<string, string>();
    let created = 0;
    for (const it of items) {
      const name = String(it?.name || '').trim();
      if (!name) continue;
      const barcode = /^\d{8,14}$/.test(String(it?.barcode || '')) ? String(it.barcode) : null;
      if (barcode && await prisma.product.findFirst({ where: { barcode }, select: { id: true } })) continue;
      let categoryId: string | null = null;
      const cat = String(it?.category || '').trim().toUpperCase();
      if (cat) {
        if (!catIds.has(cat)) {
          const found = await prisma.category.findFirst({ where: { name: cat }, select: { id: true } });
          catIds.set(cat, found?.id || (await prisma.category.create({ data: { name: cat } })).id);
        }
        categoryId = catIds.get(cat)!;
      }
      try {
        await this.productsService.create({
          name, barcode, categoryId, salePrice: 0, costPrice: 0, stock: 0, unlimitedStock: true,
          unit: ['KG', 'MT', 'L'].includes(it?.unit) ? it.unit : 'UNIT',
          imageUrl: /^https:\/\//.test(String(it?.imageUrl || '')) ? it.imageUrl : undefined,
        });
        created++;
      } catch { /* uno que falla no corta la tanda */ }
    }
    return { created };
  }

  @Get(':id')
  findById(@Param('id') id: string) {
    return this.productsService.findById(id);
  }

  @Post()
  async create(@Body() data: any, @Request() req) {
    const product = await this.productsService.create(data);
    const sourceImage = /^https:\/\//.test(String(data?.imageUrl || '')) ? String(data.imageUrl) : null;
    // Cargado de apuro desde la caja (un código que no estaba), lo cargue quien lo cargue, o por un
    // empleado desde cualquier lado: queda para que el dueño lo revise (precio, categoría, foto)
    if (product?.id && (data?.fromPos === true || req.user?.role !== 'ADMIN')) {
      await this.productsService.markForReview(product, req.user?.sub, sourceImage).catch(() => {});
    } else if (product?.barcode) {
      // Lo cargó el dueño: su nombre y su foto suman al catálogo compartido de Ventra
      this.shared.confirm([{ barcode: product.barcode, name: product.name, imageUrl: sourceImage }]).catch(() => {});
    }
    return product;
  }

  /** Productos que cargaron los empleados y el dueño todavía no revisó */
  @Get('reviews/pending')
  @Roles(...MANAGERS)
  pendingReviews() {
    return this.productsService.pendingReviews();
  }

  /** El dueño lo revisó (lo dejó como estaba, lo editó o lo borró): sale de la lista */
  @Post('reviews/:id/done')
  @Roles(...MANAGERS)
  reviewDone(@Param('id') id: string, @Body('verdict') verdict?: 'keep' | 'edit' | 'delete') {
    return this.productsService.reviewDone(id, verdict);
  }

  @Patch(':id')
  @UseGuards(StaffLimitGuard)
  update(@Param('id') id: string, @Body() data: any, @Request() req) {
    return this.productsService.update(id, data, req.user.sub);
  }

  @Patch(':id/favorite')
  toggleFavorite(@Param('id') id: string) {
    return this.productsService.toggleFavorite(id);
  }

  @Post(':id/movement')
  @UseGuards(StaffLimitGuard)
  addMovement(@Param('id') id: string, @Body() data: any, @Request() req) {
    return this.productsService.addMovement(id, { ...data, userId: req.user.sub });
  }

  @Get('movements/all')
  getMovements(@Query('productId') productId?: string, @Query('limit') limit?: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.productsService.getMovements({ productId, limit: limit ? parseInt(limit) : 50, from, to });
  }

  @Post('import')
  @Roles(...MANAGERS)
  @UseInterceptors(FileInterceptor('file', { dest: path.join(process.cwd(), 'uploads') }))
  importFile(@UploadedFile() file: Express.Multer.File) {
    if (!file) {
      throw new Error('No se recibió ningún archivo');
    }
    return this.productsService.importFile(file);
  }

  // --- Formato propio de Ventra (.xlsx): exportar, plantilla, vista previa e importación ---
  private sendXlsx(res: Response, buffer: Buffer, filename: string) {
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
    res.send(buffer);
  }

  @Get('export/ventra')
  async exportVentra(@Res() res: Response) {
    const date = new Date().toISOString().split('T')[0];
    this.sendXlsx(res, await this.ventraImport.exportProducts(), `ventra_productos_${date}.xlsx`);
  }

  @Get('import/ventra/template')
  ventraTemplate(@Res() res: Response) {
    this.sendXlsx(res, this.ventraImport.template(), 'ventra_plantilla_productos.xlsx');
  }

  @Post('import/ventra/preview')
  @Roles(...MANAGERS)
  @UseInterceptors(FileInterceptor('file'))
  previewVentraImport(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No se recibió ningún archivo');
    return this.ventraImport.preview(file.buffer);
  }

  @Post('import/ventra')
  @Roles(...MANAGERS)
  @UseInterceptors(FileInterceptor('file'))
  importVentra(@UploadedFile() file: Express.Multer.File, @Body('updateStock') updateStock: string, @Request() req) {
    if (!file) throw new BadRequestException('No se recibió ningún archivo');
    return this.ventraImport.import(file.buffer, { updateStock: updateStock !== 'false' }, req.user?.sub);
  }

  // --- Fotos desde un catálogo en PDF: cada foto con el producto del código que tiene al lado ---
  @Post('images/from-pdf/preview')
  @Roles(...MANAGERS)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 60 * 1024 * 1024 } }))
  previewPdfImages(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No se recibió ningún archivo');
    return this.pdfImages.preview(file.buffer);
  }

  @Post('images/from-pdf/apply')
  @Roles(...MANAGERS)
  applyPdfImages(@Body('token') token: string, @Body('productIds') productIds: string[], @Body('images') images: Record<string, string>) {
    return this.pdfImages.apply(token, productIds, images);
  }

  // --- Fotos para ferretería (productos sin código de barras) ---
  @Post('images/hardware/start')
  startHardwareImages(@Body('retryDiscarded') retryDiscarded?: boolean) {
    return this.hardwareImages.start({ retryDiscarded: !!retryDiscarded });
  }

  @Post('images/hardware/cancel')
  cancelHardwareImages() {
    this.hardwareImages.cancel();
    return { success: true };
  }

  @Get('images/hardware/summary')
  hardwareImagesSummary() {
    return this.hardwareImages.summary();
  }

  @Get('images/hardware/suggestions')
  hardwareImageSuggestions(@Query('skip') skip?: string, @Query('take') take?: string) {
    return this.hardwareImages.listPending(skip ? parseInt(skip) : 0, take ? Math.min(parseInt(take), 50) : 20);
  }

  @Post('images/hardware/suggestions/:id/accept')
  acceptImageSuggestion(@Param('id') id: string, @Body('url') url: string) {
    return this.hardwareImages.accept(id, url);
  }

  @Post('images/hardware/suggestions/:id/reject')
  rejectImageSuggestion(@Param('id') id: string) {
    return this.hardwareImages.reject(id);
  }

  @Post('images/hardware/suggestions/:id/search')
  researchImageSuggestion(@Param('id') id: string, @Body('query') query: string) {
    return this.hardwareImages.research(id, query);
  }

  @Get('images/search')
  searchImages(@Query('q') q: string) {
    return this.hardwareImages.searchByText(q);
  }

  @Post('import-local-dbf')
  @Roles('ADMIN')
  importLocalDbf() {
    return this.productsService.importFromLocalDbf();
  }

  @Post('sync-all')
  @Roles(...MANAGERS)
  syncAll(@Request() req, @Body('googleEmail') googleEmail?: string) {
    return this.productsService.syncAllToGoDelivery(req.user?.sub, googleEmail);
  }

  @Post('bulk-update-prices')
  @Roles(...MANAGERS)
  bulkUpdatePrices(@Body() body: any) {
    return this.productsService.bulkUpdatePrices(body);
  }

  @Post('bulk-round-prices')
  @Roles(...MANAGERS)
  bulkRoundPrices(@Body('multiple') multiple?: number) {
    return this.productsService.bulkRoundPrices(multiple ? Number(multiple) : 10);
  }

  @Post('bulk-reset-stock')
  @Roles('ADMIN')
  bulkResetStock() {
    return this.productsService.bulkResetStock();
  }

  @Post('bulk-delete')
  @Roles('ADMIN')
  bulkDelete(@Request() req) {
    return this.productsService.bulkDeleteAll(req.user?.sub);
  }

  @Post('bulk-delete-zero-negative')
  @Roles('ADMIN')
  bulkDeleteZeroNegative(@Request() req) {
    return this.productsService.bulkDeleteZeroNegative(req.user?.sub);
  }

  @Post('bulk-remove-images')
  @Roles('ADMIN')
  bulkRemoveImages() {
    return this.productsService.bulkRemoveAllImages();
  }

  @Post('auto-assign-images')
  autoAssignImages(@Request() req, @Body('all') all?: boolean) {
    this.syncImageService.assignImagesToProducts(req.user.sub, { all: all === true }).catch(err => {
      console.error('Error running auto-image assigner:', err);
    });
    return { success: true, message: 'Buscador de imágenes de alta precisión iniciado' };
  }

  @Post('auto-assign-images/cancel')
  cancelAutoAssignImages() {
    this.syncImageService.cancelAssignment();
    return { success: true, message: 'Proceso de asignación de imágenes cancelado' };
  }

  @Get('export/godelivery')
  exportGoDelivery() {
    return this.productsService.exportForGoDelivery();
  }

  @Get('godelivery/stats')
  getGoDeliveryStats(@Request() req, @Query('email') email?: string) {
    return this.productsService.getGoDeliveryStats(req.user?.sub, email);
  }

  @Post('godelivery/settings')
  @Roles(...MANAGERS)
  updateGoDeliverySettings(@Request() req, @Body() body: any) {
    const { googleEmail, ...configData } = body;
    return this.productsService.updateGoDeliverySettings(req.user?.sub, configData, googleEmail);
  }

  @Post('bulk-remove-images-subset')
  @Roles(...MANAGERS)
  bulkRemoveImagesSubset(@Body('ids') ids: string[]) {
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      throw new BadRequestException('Se debe proporcionar una lista de IDs de productos.');
    }
    return this.productsService.bulkRemoveImagesSubset(ids);
  }

  @Post('bulk-delete-subset')
  @Roles(...MANAGERS)
  bulkDeleteSubset(@Request() req, @Body('ids') ids: string[]) {
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      throw new BadRequestException('Se debe proporcionar una lista de IDs de productos.');
    }
    return this.productsService.bulkDeleteSubset(ids, req.user?.sub);
  }

  @Post('bulk-update-category-subset')
  @Roles(...MANAGERS)
  bulkUpdateCategorySubset(@Body('ids') ids: string[], @Body('categoryId') categoryId: string) {
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      throw new BadRequestException('Se debe proporcionar una lista de IDs de productos.');
    }
    if (!categoryId) {
      throw new BadRequestException('Se debe proporcionar el ID de la nueva categoría.');
    }
    return this.productsService.bulkUpdateCategorySubset(ids, categoryId);
  }

  @Post('bulk-set-show-online')
  @Roles(...MANAGERS)
  bulkSetShowOnline(@Body('ids') ids: string[] | undefined, @Body('showOnline') showOnline: boolean) {
    return this.productsService.bulkSetShowOnline(ids, showOnline);
  }

  /** Código que no está cargado: nombre y foto según los supermercados, para darlo de alta en la caja */
  @Get('barcode-info/:barcode')
  async barcodeInfo(@Param('barcode') barcode: string) {
    // Nombre y foto de la misma fuente, y hasta 3 fotos para elegir (ver lookupBarcode)
    const r = await this.syncImageService.lookupBarcode(barcode);
    const sure = r.candidates.find((c) => c.imageUrl === r.imageUrl && !c.doubtful);
    return { name: r.name, imageUrl: sure ? r.imageUrl : null, source: r.source, candidates: r.candidates };
  }

  @Get('search-external-image/:barcode')
  async searchExternalImage(@Param('barcode') barcode: string) {
    const imageUrl = await this.syncImageService.searchImageByBarcode(barcode);
    return { imageUrl };
  }

  @Delete(':id')
  @UseGuards(StaffLimitGuard)
  delete(@Request() req, @Param('id') id: string) {
    return this.productsService.delete(id, req.user?.sub);
  }
}
