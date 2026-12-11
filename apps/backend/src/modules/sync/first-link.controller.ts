import { Controller, ForbiddenException, Get, Post, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SubscriptionService } from '../subscription/subscription.service';
import { SyncService } from './sync.service';

/**
 * "Entrar con Google y traer mis datos" desde la pantalla de entrada, sin usuario.
 *
 * Caso real (2026-12-10): una PC nueva de un comercio que ya usaba Ventra en la web quedó con un
 * administrador creado a mano en esa PC; el dueño escribía el usuario de la web y le decía
 * "Credenciales inválidas". Vincular solo se podía después de entrar, y "olvidé la clave" pide la
 * PC ya vinculada: no había salida.
 *
 * Vincular le da a la cuenta de Google todos los datos de la PC, así que sin usuario solo se
 * permite en una PC SIN vincular y SIN productos ni ventas: no hay nada que llevarse. Al
 * vincularse, la bajada completa reemplaza todo lo local (usuarios incluidos) por lo de la nube.
 */
@Controller('subscription/first-link')
export class FirstLinkController {
  constructor(
    private prisma: PrismaService,
    private subscription: SubscriptionService,
    private sync: SyncService,
  ) {}

  private async available(): Promise<boolean> {
    if (process.env.DEMO_MODE === 'true') return false;
    if ((process.env.VENTRA_NODE_KIND || 'pc') === 'cloud') return false;
    if (this.subscription.getDeviceCredentials()) return false;
    try {
      const r: any[] = await this.prisma.$queryRawUnsafe(`SELECT (SELECT COUNT(*) FROM products) + (SELECT COUNT(*) FROM sales) AS n`);
      return Number(r[0].n) === 0;
    } catch {
      return false;
    }
  }

  /** Solo datos sin secretos: si se puede vincular, si quedó vinculada y cómo va la bajada. */
  private async state() {
    const s = this.subscription.getStatus();
    const sync = await this.sync.getStatus();
    const available = await this.available();
    return {
      available,
      linked: !!this.subscription.getDeviceCredentials(),
      // El código lo puede haber pedido el administrador desde Mi cuenta: sin usuario no se muestra
      // nunca en una PC con datos, si no cualquiera podría vincularla a su propia cuenta
      pending: available && s.pending ? { url: s.pending.url, expiresAt: s.pending.expiresAt } : null,
      sync: { phase: sync.phase, progress: sync.progress, lastError: sync.lastError, lastSyncAt: sync.lastSyncAt },
    };
  }

  @Get()
  status() {
    return this.state();
  }

  @Post('start')
  async start() {
    if (!(await this.available())) {
      throw new ForbiddenException('Esta PC ya tiene datos o ya está vinculada: entrá con tu usuario y vinculala desde Mi cuenta.');
    }
    try {
      await this.subscription.startLink();
    } catch {
      throw new ServiceUnavailableException('No hay conexión con ventra.store. Revisá internet y probá de nuevo.');
    }
    return this.state();
  }

  /** La pantalla la llama cada pocos segundos: confirma la vinculación y arranca la bajada. */
  @Post('check')
  async check() {
    const wasLinked = !!this.subscription.getDeviceCredentials();
    if (!wasLinked && this.subscription.getStatus().pending) await this.subscription.refresh().catch(() => null);
    // Recién vinculada: se baja todo ya, sin esperar el próximo ciclo (no se espera a que termine)
    if (!wasLinked && this.subscription.getDeviceCredentials()) this.sync.syncNow().catch(() => {});
    return this.state();
  }
}
