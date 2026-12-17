import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

/** Roles que siempre pueden cambiar productos, proveedores y compras */
const MANAGERS = new Set(['ADMIN', 'SUPERVISOR']);

/**
 * "Empleados: solo vender y cobrar" (store_settings.staff_limited = '1', pedido de Limpissimo):
 * los usuarios que no son el dueño ni supervisor no ven proveedores ni compras y no cambian
 * precios ni stock (los productos los pueden mirar). Apagado, todo queda como siempre.
 */
@Injectable()
export class StaffLimitGuard implements CanActivate {
  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest();
    if (!user || MANAGERS.has(user.role)) return true;
    if (!(await staffLimited(this.prisma))) return true;
    throw new ForbiddenException('Tu usuario es para vender y cobrar: esto lo cambia el dueño');
  }
}

export async function staffLimited(prisma: PrismaService): Promise<boolean> {
  const rows: { value: string }[] = await prisma
    .$queryRawUnsafe<{ value: string }[]>(`SELECT value FROM store_settings WHERE id = 'staff_limited'`)
    .catch(() => []);
  const v = rows[0]?.value;
  try { return String(JSON.parse(v ?? 'null')) === '1'; } catch { return v === '1'; }
}
