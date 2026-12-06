/**
 * Librería pesada que se carga recién la primera vez que se usa.
 *
 * Excel, fotos, PDF y el Firebase viejo sumaban un tercio de la memoria de cada caja aunque la
 * mayoría no los toca en todo el día. En la nube cada caja es un proceso aparte, así que ahí es
 * plata (menos memoria por caja = más cajas por máquina); en la PC, un arranque más rápido.
 *
 *   const XLSX = lazyModule<typeof import('xlsx')>(() => require('xlsx'));
 *   XLSX.read(...)   // recién acá se carga
 *
 * El require va escrito entero en el lugar donde se usa (no por parámetro) para que ncc lo
 * encuentre al armar el instalador. Sirve para módulos, clases (new) y funciones.
 */
export function lazyModule<T extends object>(load: () => T): T {
  let mod: any;
  const get = () => (mod ??= load());
  return new Proxy(function () { /* se reemplaza por el módulo */ } as any, {
    get: (_t, key) => get()[key],
    has: (_t, key) => key in get(),
    set: (_t, key, value) => { get()[key] = value; return true; },
    apply: (_t, self, args) => Reflect.apply(get(), self, args),
    construct: (_t, args) => Reflect.construct(get(), args),
  }) as T;
}
