import { timingSafeEqual } from 'crypto';
import { Injectable, UnauthorizedException, BadRequestException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../../database/prisma.service';
import { ProductsService } from '../products/products.service';
import { assertValidPassword } from './password-policy';
import { LoginThrottle } from './login-throttle';
import { loginFailureMessage } from './login-hint';
import { logPasswordChange } from './password-audit';
import { agendaStaffIdOf } from '../agenda-pros/agenda-pros.store';

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwtService: JwtService,
    private config: ConfigService,
    private productsService: ProductsService,
  ) {}

  // Sin bloqueos largos (lo pidió el dueño de Ventra: los comercios quedaban afuera hasta 15
  // minutos), pero con una demora creciente por equipo después de varias claves incorrectas.
  private throttle = new LoginThrottle();

  async login(username: string, password: string, longSession = false, origin = '') {
    return this.throttle.run(origin || 'local', async () => {
      const normUsername = username.toUpperCase();
      let user = await this.prisma.user.findUnique({ where: { username: normUsername } });
      // Los que el sync renombró por repetidos ("BRIAN (1a2b3c)") tienen minúsculas en el final
      if (!user && /\(.+\)$/.test(normUsername)) {
        const base = normUsername.slice(0, normUsername.lastIndexOf('(')).trimEnd();
        const like = await this.prisma.user.findMany({ where: { username: { startsWith: `${base} (` } }, take: 20 });
        user = like.find((u) => u.username.toUpperCase() === normUsername) || null;
      }
      const passwordValid = !!user && user.isActive && await bcrypt.compare(password, user.passwordHash);
      if (!user || !passwordValid) {
        throw new UnauthorizedException(await loginFailureMessage(normUsername, user, {
          adminWithPassword: async () => {
            const admins = await this.prisma.user.findMany({
              where: { role: 'ADMIN', isActive: true, NOT: { username: normUsername } },
              select: { username: true, passwordHash: true },
            });
            for (const a of admins) if (await bcrypt.compare(String(password || ''), a.passwordHash)) return a.username;
            return null;
          },
          renamedLike: async () => (await this.prisma.user.findMany({
            where: { username: { startsWith: `${normUsername} (` }, isActive: true },
            select: { username: true }, take: 3,
          })).map((u) => u.username),
        }));
      }

      return this.issueSession(user, longSession && user.role === 'ADMIN', 'LOGIN');
    });
  }

  /**
   * Acceso de administrador desde la caja (candado del menú y del POS): con la contraseña del
   * administrador del comercio, se llame como se llame (el usuario con rol ADMIN; hay uno solo).
   * Antes se probaba contra un usuario llamado literalmente "ADMIN" y en los comercios cuyo
   * administrador tiene otro nombre la clave nunca coincidía.
   */
  async adminUnlock(password: string, origin = '') {
    // Misma demora que la entrada: este candado pide solo la clave, así que es el más fácil de probar
    return this.throttle.run(origin || 'local', async () => {
      const admins = await this.prisma.user.findMany({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' } });
      for (const admin of admins) {
        if (await bcrypt.compare(String(password || ''), admin.passwordHash)) return this.issueSession(admin, false, 'ADMIN_UNLOCK');
      }
      throw new UnauthorizedException('Contraseña de administrador incorrecta');
    });
  }

  /**
   * Soporte de Ventra desde ventra.store/admin: entra como el administrador del comercio
   * sin contraseña. Solo en la caja en la nube, y solo si el pedido trae la llave que el
   * anfitrión le dio a esta caja al arrancarla (el anfitrión la agrega él mismo y descarta
   * cualquiera que mande el navegador). En las PCs no hay llave y esto siempre se rechaza.
   *
   * También la usa el cambio de comercio de un grupo (multi-sucursal): el anfitrión agrega la llave
   * una sola vez, cuando el administrador de otro comercio del grupo llega a esta caja.
   */
  async supportLogin(key: string | undefined, action: 'SUPPORT_LOGIN' | 'GROUP_SWITCH_LOGIN' = 'SUPPORT_LOGIN') {
    const expected = Buffer.from(process.env.VENTRA_SUPPORT_KEY || '');
    const given = Buffer.from(String(key || ''));
    if (!expected.length || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException('Acceso de soporte no autorizado');
    }
    const user = await this.prisma.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' } });
    if (!user) throw new UnauthorizedException('El comercio no tiene un administrador activo');
    return this.issueSession(user, false, action);
  }

  async issueSession(
    user: { id: string; username: string; fullName: string; role: string; workRole?: string | null; avatarUrl: string | null },
    longSession: boolean,
    action: string,
  ) {
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date() },
    });

    const payload = { sub: user.id, username: user.username, role: user.role };
    const accessToken = this.jwtService.sign(payload);
    const refreshToken = this.signRefresh(payload, longSession);

    await this.prisma.auditLog.create({
      data: { userId: user.id, entityType: 'AUTH', entityId: user.id, action },
    });

    return {
      accessToken,
      refreshToken,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        workRole: user.workRole ?? null,
        avatarUrl: user.avatarUrl,
        // Profesional de la agenda: la app le muestra solo sus turnos
        agendaStaffId: await agendaStaffIdOf(this.prisma, user),
      },
    };
  }

  /**
   * Refresh token. La app del dueño en el celular pide sesión larga (180 días, renovada
   * con cada uso) para no tener que poner el usuario y la contraseña a cada rato.
   */
  private signRefresh(payload: { sub: string; username: string; role: string }, longSession: boolean) {
    return this.jwtService.sign(longSession ? { ...payload, ls: 1 } : payload, {
      secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      expiresIn: longSession ? '180d' : this.config.get('JWT_REFRESH_EXPIRATION', '7d'),
    });
  }

  async refreshToken(token: string) {
    try {
      const payload = this.jwtService.verify(token, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
      if (!user || !user.isActive) throw new UnauthorizedException('Token inválido');

      const newPayload = { sub: user.id, username: user.username, role: user.role };
      return {
        accessToken: this.jwtService.sign(newPayload),
        // La sesión larga se mantiene al renovar, mientras siga siendo administrador
        refreshToken: this.signRefresh(newPayload, !!payload.ls && user.role === 'ADMIN'),
      };
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
  }

  async validateUser(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive) throw new UnauthorizedException('Usuario no encontrado o inactivo');
    return { id: user.id, username: user.username, fullName: user.fullName, role: user.role, workRole: user.workRole ?? null, avatarUrl: user.avatarUrl, agendaStaffId: await agendaStaffIdOf(this.prisma, user) };
  }

  async changePassword(userId: string, oldPassword: string, newPassword: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException('Usuario no válido');
    
    const passwordValid = await bcrypt.compare(oldPassword, user.passwordHash);
    if (!passwordValid) {
      throw new BadRequestException('La contraseña actual es incorrecta');
    }

    assertValidPassword(newPassword);

    const passwordHash = await bcrypt.hash(newPassword, 10);
    await this.prisma.user.update({
      where: { id: userId },
      data: { passwordHash, passwordChangedAt: new Date() },
    });
    await logPasswordChange(this.prisma, user, user.id, 'PROPIA');

    return { success: true };
  }

  async getInitStatus() {
    const userCount = await this.prisma.user.count();
    return { initialized: userCount > 0 };
  }

  /** Usuarios activos para las tarjetas del ingreso: los que entraron hace menos, primero */
  async getLoginUsers() {
    const users = await this.prisma.user.findMany({
      where: { isActive: true },
      select: { username: true, fullName: true, role: true, lastLogin: true },
    });
    return users
      .sort((a, b) => (b.lastLogin?.getTime() || 0) - (a.lastLogin?.getTime() || 0) || a.username.localeCompare(b.username))
      .map(({ username, fullName, role }) => ({ username, fullName, role }));
  }

  async registerFirstAdmin(username: string, password: string, fullName: string) {
    const userCount = await this.prisma.user.count();
    if (userCount > 0) {
      throw new BadRequestException('El sistema ya está inicializado');
    }
    const normUsername = username.toUpperCase();
    assertValidPassword(password);
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await this.prisma.user.create({
      data: {
        username: normUsername,
        passwordHash,
        passwordChangedAt: new Date(),
        fullName: fullName || normUsername,
        role: 'ADMIN',
      },
    });
    await logPasswordChange(this.prisma, user, user.id, 'PRIMER_ADMIN');
    return {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
    };
  }
}
