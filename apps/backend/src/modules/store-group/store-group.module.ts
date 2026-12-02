import { BadRequestException, Body, Controller, Get, HttpException, Injectable, Module, Post, ServiceUnavailableException, UseGuards } from '@nestjs/common';
import axios from 'axios';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard, Roles } from '../../common/guards/roles.guard';
import { SubscriptionService } from '../subscription/subscription.service';

const FUNCTIONS_URL = process.env.VENTRA_FUNCTIONS_URL || 'https://us-central1-ventra-9cba5.cloudfunctions.net';

/**
 * Grupos de comercios (multi-sucursal) desde la app instalada: el administrador ve los otros
 * comercios de su grupo y entra a cualquiera. Esta PC sigue siendo de su comercio (sus datos,
 * sin internet también); el otro se abre en una ventana con su caja en la nube, con un pase de
 * un solo uso que da la nube de Ventra (ventraStoreGroup, firebase/functions/store-groups.js).
 * En la caja web el selector habla con el anfitrión (/_ventra/group/…), que sabe con qué cuenta
 * entró la persona.
 */
@Injectable()
export class StoreGroupService {
  constructor(private subscription: SubscriptionService) {}

  private async call(action: 'list' | 'switch', body: Record<string, unknown> = {}) {
    const creds = this.subscription.getDeviceCredentials();
    if (!creds) return null;
    try {
      const { data } = await axios.post(`${FUNCTIONS_URL}/ventraStoreGroup`, { ...creds, action, ...body }, { timeout: 20_000 });
      return data;
    } catch (err: any) {
      const status = err?.response?.status;
      const message = err?.response?.data?.error;
      if (status && message) throw new HttpException(message, status >= 500 ? 503 : status);
      throw new ServiceUnavailableException('Para entrar a otro comercio hace falta internet. Revisá la conexión y probá de nuevo.');
    }
  }

  /** Los comercios del grupo. Sin vincular o sin grupo: lista vacía (el selector no aparece). */
  async list(logo?: string | null) {
    try {
      const data = await this.call('list', logo === undefined ? {} : { logo: logo === null ? null : String(logo).slice(0, 60000) });
      if (!data) return { group: null, canSwitch: false, stores: [] };
      return { group: data.group || null, canSwitch: !!data.canSwitch, stores: Array.isArray(data.stores) ? data.stores : [] };
    } catch {
      // Sin internet la PC sigue con su comercio: el selector simplemente no se muestra
      return { group: null, canSwitch: false, stores: [], offline: true };
    }
  }

  async switchTo(to: string, pin?: string) {
    if (!/^[A-Za-z0-9_-]{6,128}$/.test(String(to || ''))) throw new BadRequestException('Comercio inválido');
    const data = await this.call('switch', { to, pin: pin == null || pin === '' ? null : String(pin).slice(0, 12) });
    if (!data) throw new BadRequestException('Esta caja tiene que estar vinculada a tu cuenta de Ventra (Configuración → Plan y nube).');
    return { url: data.url, name: data.name || null };
  }
}

@Controller('store-group')
@UseGuards(JwtAuthGuard, RolesGuard)
export class StoreGroupController {
  constructor(private service: StoreGroupService) {}

  @Get()
  @Roles('ADMIN')
  list() { return this.service.list(); }

  /** La caja manda su logo (achicado) para que lo vean los otros comercios del grupo */
  @Post('list')
  @Roles('ADMIN')
  listWithLogo(@Body('logo') logo?: string | null) { return this.service.list(logo === undefined ? undefined : logo); }

  @Post('switch')
  @Roles('ADMIN')
  switchTo(@Body('to') to: string, @Body('pin') pin?: string) { return this.service.switchTo(to, pin); }
}

@Module({ controllers: [StoreGroupController], providers: [StoreGroupService] })
export class StoreGroupModule {}
