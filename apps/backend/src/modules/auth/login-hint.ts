/**
 * Qué decirle a quien no pudo entrar. Antes era siempre "Credenciales inválidas" y el dueño no
 * sabía si estaba mal el usuario o la clave (Limpissimo, 11/12: escribía BRIAN con la clave de
 * la web y su administrador en esa PC se llamaba de otra forma).
 *
 * Solo se nombra a otro usuario cuando la clave escrita es la de un administrador: quien la sabe
 * ya puede entrar como administrador con el candado, así que no se le cuenta nada nuevo.
 */
export interface LoginHintDeps {
  /** Usuario activo con rol ADMIN cuya clave es la que se escribió (distinto del escrito), o null */
  adminWithPassword: () => Promise<string | null>;
  /** Usuarios que empiezan con "<escrito> (": los que el sync renombró por estar repetidos */
  renamedLike: () => Promise<string[]>;
}

export async function loginFailureMessage(typed: string, found: { isActive: boolean; role?: string } | null, deps: LoginHintDeps): Promise<string> {
  const name = typed.trim().toUpperCase();
  if (found && !found.isActive) return `El usuario ${name} está dado de baja. Pedile al administrador que lo vuelva a activar.`;

  const admin = await deps.adminWithPassword();
  if (admin) return `Esa es la contraseña del administrador, pero su usuario en esta caja es ${admin}. Entrá con ${admin}.`;

  if (!found) {
    const similar = await deps.renamedLike();
    if (similar.length) return `No hay ningún usuario ${name}. Hay uno parecido: ${similar[0]}. Probá con ese.`;
    return `No hay ningún usuario ${name} en esta caja. Revisá cómo está escrito (el administrador los ve en Usuarios).`;
  }
  // El dueño entra a la web con Google y nunca escribe esta clave: es la que puso al crear el
  // administrador, y es fácil no acordársela (Limpissimo, 11/12)
  if (found.role === 'ADMIN') return `La contraseña de ${name} no es correcta. En la web el administrador entra con Google, sin esta clave. Si no te la acordás, tocá "¿Olvidaste la contraseña del administrador?".`;
  return `La contraseña de ${name} no es correcta.`;
}
