// SOLO DESARROLLO: muestra de las piezas comunes de Ventra (pulido visual,
// etapa 2), todas juntas, en claro y en oscuro, para revisarlas de un vistazo.
// Se abre con `npm run dev` en /muestra.html (no forma parte del build).
// Parámetros: ?tema=oscuro · ?ventana=1 (abre la ventana) · ?avisos=1 (muestra avisos fijos)
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../fonts';
import '../index.css';
import toast from 'react-hot-toast';
import { Download, Plus, Search, Pencil, Trash2, MoreHorizontal, Save, Moon, Sun, Truck, ChevronDown } from 'lucide-react';
import AppToaster from '../components/common/AppToaster';
import { PageHeader, StatCard, Panel, Segmented, ui } from '../components/ui/Page';
import { TrendingUp, ShoppingCart, DollarSign, AlertTriangle } from 'lucide-react';
import { Button, IconButton } from '../components/ui/Button';
import { Field, Input, Select, TextArea } from '../components/ui/Field';
import { Modal } from '../components/ui/Modal';
import { Table, Th, Tr, Td } from '../components/ui/Table';
import { StatusChip, Chip, ESTADOS, type Estado } from '../components/ui/StatusChip';
import { EmptyState } from '../components/ui/EmptyState';
import { Skeleton, SkeletonList, SkeletonTable, SkeletonCards } from '../components/ui/Skeleton';
import { Money } from '../components/ui/Money';
import { aviso } from '../components/ui/avisos';

const params = new URLSearchParams(window.location.search);

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
      <header className="mb-4">
        <h2 className="text-medio font-semibold text-slate-900 dark:text-white">{title}</h2>
        {hint && <p className="text-chico text-slate-500 dark:text-slate-400 mt-0.5">{hint}</p>}
      </header>
      {children}
    </section>
  );
}

const PRODUCTOS = [
  { id: 1, name: 'Coca-Cola 2,25 L', cat: 'Bebidas', stock: 136, price: 3100, estado: 'activo' as Estado },
  { id: 2, name: 'Fernet Branca 750 ml', cat: 'Bebidas', stock: 4, price: 11900, estado: 'pendiente' as Estado },
  { id: 3, name: 'Yerba mate 1 kg', cat: 'Almacén', stock: 0, price: 5100, estado: 'vencido' as Estado },
  { id: 4, name: 'Alfajor triple', cat: 'Golosinas', stock: 146, price: 1450, estado: 'promo' as Estado },
  { id: 5, name: 'Aceite girasol 900 ml', cat: 'Almacén', stock: 142, price: 3564.6, estado: 'borrador' as Estado },
];

function Muestra() {
  const [oscuro, setOscuro] = useState(params.get('tema') === 'oscuro');
  const [ventana, setVentana] = useState(params.get('ventana') === '1');
  const [guardando, setGuardando] = useState(false);
  const [elegida, setElegida] = useState(2);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', oscuro);
  }, [oscuro]);

  // Avisos fijos para revisarlos (no se van solos)
  useEffect(() => {
    if (params.get('avisos') !== '1') return;
    toast.success('Proveedor guardado', { duration: Infinity });
    toast('Quedan 3 productos sin precio', { icon: '⚠️', duration: Infinity });
    toast.error('No se pudo guardar: revisá la conexión', { duration: Infinity });
  }, []);

  const guardar = () => {
    setGuardando(true);
    setTimeout(() => { setGuardando(false); setVentana(false); aviso.listo('Proveedor guardado'); }, 900);
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950">
      <div className="sticky top-0 z-10 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1240px] mx-auto px-6 h-14 flex items-center justify-between gap-4">
          <div>
            <p className="text-medio font-bold text-slate-900 dark:text-white">Muestra de piezas de Ventra</p>
            <p className="text-chico text-slate-500 dark:text-slate-400">Solo desarrollo · pulido visual, etapa 2</p>
          </div>
          <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800">
            {[{ v: false, label: 'Claro', icon: Sun }, { v: true, label: 'Oscuro', icon: Moon }].map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => setOscuro(o.v)}
                className={`h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-cuerpo font-semibold cursor-pointer transition-colors duration-fast ${
                  oscuro === o.v ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <o.icon className="size-4" /> {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <main className="max-w-[1240px] mx-auto px-6 py-6 space-y-5">
        <Section title="Encabezado de pantalla" hint="Título, descripción corta y acciones a la derecha. La palabra verde de arriba es opcional.">
          <PageHeader
            eyebrow="Stock"
            title="Proveedores"
            description="Los que te venden mercadería y lo que les debés."
            actions={<>
              <Button icon={Download}>Exportar</Button>
              <Button variant="principal" icon={Plus}>Nuevo proveedor</Button>
            </>}
          />
        </Section>

        <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-5">
          <Section title="Botones" hint="Principal, secundario, peligro, discreto y cobrar. Normal (36 px) y grande (44 px). Al apretar se achican.">
            <div className="space-y-3">
              {([
                ['principal', 'Guardar', Save],
                ['secundario', 'Exportar', Download],
                ['peligro', 'Borrar', Trash2],
                ['discreto', 'Editar', Pencil],
                ['cobrar', 'Cobrar', undefined],
              ] as const).map(([v, label, icon]) => (
                <div key={v} className="flex flex-wrap items-center gap-2">
                  <span className="w-[72px] text-chico text-slate-500 dark:text-slate-400">{v}</span>
                  <Button variant={v} icon={icon}>{label}</Button>
                  <Button variant={v} size="grande" icon={icon}>{label}</Button>
                  <Button variant={v} loading>{label}</Button>
                  <Button variant={v} disabled>Apagado</Button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="w-[72px] text-chico text-slate-500 dark:text-slate-400">con atajo</span>
                <Button variant="cobrar" size="grande" atajo="Enter">Confirmar venta</Button>
                <Button atajo="F4">Reimprimir</Button>
                <IconButton icon={Pencil} label="Editar" />
                <IconButton icon={MoreHorizontal} label="Más opciones" variant="secundario" />
                <IconButton icon={Trash2} label="Borrar" variant="peligro" />
              </div>
            </div>
          </Section>

          <Section title="Campos y selectores" hint="Una sola altura (40 px), foco verde, etiqueta arriba y error abajo en rojo.">
            <div className="grid grid-cols-2 gap-4">
              <Field label="Nombre del proveedor"><Input placeholder="Distribuidora Norte" defaultValue="Distribuidora Norte" /></Field>
              <Field label="CUIT" error="El CUIT tiene 11 números"><Input defaultValue="20-1234" /></Field>
              <Field label="Buscar"><Input icon={Search} placeholder="Buscá por nombre o código" /></Field>
              <Field label="Categoría">
                <Select defaultValue="Bebidas"><option>Bebidas</option><option>Almacén</option><option>Golosinas</option></Select>
              </Field>
              <Field label="Precio de venta"><Input prefix="$" defaultValue="3.100" inputMode="decimal" /></Field>
              <Field label="Margen" help="Sobre el costo"><Input suffix="%" defaultValue="34,7" inputMode="decimal" /></Field>
              <Field label="Notas" optional className="col-span-2"><TextArea placeholder="Días de entrega, contacto…" rows={2} /></Field>
            </div>
          </Section>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-[1fr_1fr] gap-5">
          <Section title="Chips de estado" hint="Cada estado, siempre con el mismo texto y el mismo color.">
            <div className="flex flex-wrap gap-2">
              {(Object.keys(ESTADOS) as Estado[]).map((e) => <StatusChip key={e} estado={e} />)}
              <Chip tono="dorado">3 sin revisar</Chip>
              <Chip tono="gris" dot={false}>Sin punto</Chip>
            </div>
            <p className="text-chico text-slate-500 mt-4 mb-2">Medios de pago (Historial de ventas)</p>
            <div className="flex flex-wrap gap-2">
              <Chip tono="esmeralda">Efectivo</Chip><Chip tono="azul">Mercado Pago</Chip><Chip tono="violeta">Tarjeta</Chip><Chip tono="dorado">Cta. cte.</Chip><Chip tono="gris">Mixto</Chip>
            </div>
            <p className="text-chico text-slate-500 mt-4 mb-2">Stock y margen (Productos), sin punto</p>
            <div className="flex flex-wrap gap-2">
              <Chip dot={false} tono="esmeralda">136</Chip><Chip dot={false} tono="dorado">Quedan 4</Chip><Chip dot={false} tono="rojo">Sin stock</Chip><Chip dot={false} tono="gris">12 alcanzan</Chip>
            </div>
          </Section>

          <Section title="La plata" hint='Números de ancho fijo, "$" y centavos más chicos, negativos en rojo y totales con la letra de títulos.'>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {[
                ['Precio en una lista', <Money key="a" value={1350} className="text-grande font-bold text-slate-900 dark:text-white" />],
                ['Con centavos', <Money key="b" value={3564.6} className="text-grande font-bold text-slate-900 dark:text-white" />],
                ['Plata que entra', <Money key="c" value={2618100} conSigno className="text-grande font-bold text-emerald-600 dark:text-emerald-400" />],
                ['Plata que sale', <Money key="d" value={-2300} className="text-grande font-bold" />],
                ['Total', <Money key="e" value={18500} total className="text-total font-bold text-slate-900 dark:text-white" />],
              ].map(([label, money]) => (
                <div key={label as string} className="flex items-baseline justify-between py-2">
                  <span className="text-cuerpo text-slate-500 dark:text-slate-400">{label}</span>
                  {money}
                </div>
              ))}
            </div>
          </Section>
        </div>

        <Section title="Tarjetas y paneles" hint="Las del Dashboard: cifra grande, comparación chica abajo y el selector de períodos.">
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <Segmented options={[{ id: 'mes', label: 'Mes' }, { id: 'dia', label: 'Día' }, { id: 'rango', label: 'Rango' }]} value="mes" onChange={() => {}} />
            <select className={ui.field}><option>Noviembre</option></select>
            <button className={`${ui.btn} ${ui.btnSecondary}`}><Download className="size-4" /> Excel</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Ventas del mes" value={<Money value={4239600} />} hint={<><Chip dot={false} tono="esmeralda" className="mr-1.5">▲ 12%</Chip>vs. octubre</>} icon={TrendingUp} tone="brand" />
            <StatCard label="Transacciones" value="589" hint="Promedio $ 7.198" icon={ShoppingCart} tone="info" />
            <StatCard label="Ganancia neta" value={<Money value={1354850} />} hint="Rendimiento 32%" icon={DollarSign} tone="success" />
            <StatCard label="Alertas de stock" value="4" valueTone="warning" hint="Tocá para ver y reponer" icon={AlertTriangle} tone="warning" />
          </div>
          <Panel className="mt-4" title="Un panel con título" action={<button className="text-chico font-semibold text-rose-700">Ver todos →</button>}>
            <p className="text-cuerpo text-slate-500">El contenido va acá: una lista, un gráfico o un resumen.</p>
          </Panel>
        </Section>

        <Section title="Tabla" hint="Encabezado fijo en letra chica gris, la fila se marca al pasar el mouse, números a la derecha. Abajo, la versión compacta.">
          <Table maxHeight={260}>
            <thead>
              <tr><Th>Producto</Th><Th>Categoría</Th><Th align="right">Stock</Th><Th align="right">Precio</Th><Th>Estado</Th><Th align="right"><span className="sr-only">Acciones</span></Th></tr>
            </thead>
            <tbody>
              {PRODUCTOS.map((p) => (
                <Tr key={p.id} selected={elegida === p.id} onClick={() => setElegida(p.id)}>
                  <Td className="font-semibold text-slate-900 dark:text-white">{p.name}</Td>
                  <Td>{p.cat}</Td>
                  <Td align="right" className={p.stock === 0 ? 'text-red-600 dark:text-red-400 font-semibold' : ''}>{p.stock}</Td>
                  <Td align="right"><Money value={p.price} className="font-semibold text-slate-900 dark:text-white" /></Td>
                  <Td><StatusChip estado={p.estado} /></Td>
                  <Td align="right"><IconButton icon={Pencil} label="Editar" /></Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div className="mt-4">
            <Table compacta>
              <thead><tr><Th>Fecha</Th><Th>Detalle</Th><Th align="right">Importe</Th></tr></thead>
              <tbody>
                <Tr><Td>15/11 09:12</Td><Td>Venta · efectivo</Td><Td align="right"><Money value={18500} className="font-semibold" /></Td></Tr>
                <Tr><Td>15/11 10:40</Td><Td>Pago a Distribuidora Norte</Td><Td align="right"><Money value={-42000} className="font-semibold" /></Td></Tr>
                <Tr><Td>15/11 11:05</Td><Td>Venta · Mercado Pago</Td><Td align="right"><Money value={3564.6} className="font-semibold" /></Td></Tr>
              </tbody>
            </Table>
          </div>
        </Section>

        <Section title="Pantallas vacías" hint="Un dibujo simple, una frase y el botón que lo resuelve.">
          <div className="grid grid-cols-3 gap-4">
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
              <EmptyState dibujo="proveedores" title="Todavía no cargaste proveedores" description="Cargalos para anotar compras y ver cuánto les debés." actionLabel="Agregar proveedor" actionIcon={Plus} onAction={() => aviso.info('Agregar proveedor')} />
            </div>
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
              <EmptyState dibujo="productos" title="Todavía no hay productos" description="Cargalos de a uno o importá tu lista de precios." actionLabel="Cargar producto" actionIcon={Plus} onAction={() => aviso.info('Cargar producto')} />
            </div>
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
              <EmptyState dibujo="busqueda" title="No encontramos «fernet 1 L»" description="Probá con otra palabra o con el código de barras." />
            </div>
          </div>
          <div className="grid grid-cols-4 gap-4 mt-4">
            {([['clientes', 'Sin clientes con deuda'], ['plata', 'Sin gastos este mes'], ['lista', 'No hay encargos para entregar'], ['calendario', 'Sin turnos para hoy']] as const).map(([d, t]) => (
              <div key={d} className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-800"><EmptyState compacto dibujo={d} title={t} /></div>
            ))}
          </div>
        </Section>

        <Section title="Esqueletos de carga" hint="La forma de lo que va a aparecer, en lugar de la rueda. Solo parpadeo de opacidad.">
          <SkeletonCards />
          <div className="grid grid-cols-2 gap-4 mt-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 px-4"><SkeletonList rows={4} /></div>
            <SkeletonTable rows={4} cols={4} />
          </div>
          <div className="flex items-center gap-3 mt-4">
            <Skeleton className="size-9 rounded-full" />
            <Skeleton className="h-3.5 w-48" />
          </div>
        </Section>

        <div className="grid grid-cols-1 xl:grid-cols-[1fr_1fr] gap-5 pb-24">
          <Section title="Avisos" hint="Siempre abajo al centro (arriba en el celular), con ícono y barrita verde, roja o dorada.">
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => aviso.listo('Proveedor guardado')}>Listo</Button>
              <Button onClick={() => aviso.atencion('Quedan 3 productos sin precio')}>Atención</Button>
              <Button onClick={() => aviso.error('No se pudo guardar: revisá la conexión')}>Error</Button>
              <Button onClick={() => aviso.conDeshacer('Producto borrado', () => aviso.info('Volvió el producto'))}>Con «Deshacer»</Button>
            </div>
          </Section>
          <Section title="Ventana" hint="Título y X arriba, acciones abajo a la derecha. Esc cierra y Enter confirma.">
            <div className="flex flex-wrap gap-2">
              <Button variant="principal" icon={Truck} onClick={() => setVentana(true)}>Abrir ventana</Button>
              <Button iconRight={ChevronDown}>Con desplegable</Button>
            </div>
          </Section>
        </div>
      </main>

      <Modal
        open={ventana}
        onClose={() => setVentana(false)}
        title="Nuevo proveedor"
        description="Con el nombre alcanza; lo demás se completa después."
        icon={Truck}
        confirmLabel="Guardar proveedor"
        onConfirm={guardar}
        confirmLoading={guardando}
      >
        <div className="grid grid-cols-2 gap-4">
          <Field label="Nombre" className="col-span-2"><Input autoFocus placeholder="Distribuidora Norte" /></Field>
          <Field label="Teléfono" optional><Input placeholder="11 5555-1234" inputMode="tel" /></Field>
          <Field label="Plazo de pago"><Select defaultValue="30"><option value="0">Contado</option><option value="15">15 días</option><option value="30">30 días</option></Select></Field>
        </div>
      </Modal>
      <AppToaster />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Muestra />
  </StrictMode>,
);
