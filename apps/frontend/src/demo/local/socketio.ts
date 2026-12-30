// DEMO EN EL NAVEGADOR: reemplaza a socket.io-client (ver vite.demo-local.config.ts).
// No hay servidor: el "socket" existe, acepta oyentes y nunca se conecta.
export type Socket = any;
export function io(): any {
  const noop = () => sock;
  const sock: any = { connected: false, active: false, on: noop, off: noop, once: noop, emit: noop, connect: noop, disconnect: noop, close: noop, removeAllListeners: noop, io: { on: noop, off: noop } };
  return sock;
}
export default io;
