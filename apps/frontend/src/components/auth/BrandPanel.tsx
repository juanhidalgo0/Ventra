import { useEffect, useId, useState } from 'react';
import { MangoLogo } from '../common/MangoLogo';
import { APP_VERSION } from '../../appVersion';
import { greeting, isLight, type StoreBrand } from '../../utils/storeBrand';

/**
 * El costado del comercio en las pantallas de entrada: su color (o la foto del local), el toldo,
 * el logo, el nombre y la hora. Lo usan la carga, el ingreso y la vista previa de Configuración.
 * En pantallas angostas es una franja arriba. La primera carga de la app de escritorio (#boot en
 * index.html) dibuja lo mismo sin React: si cambia una medida acá, cambiarla allá.
 */
export default function BrandPanel({ brand, animate = false, fixed = false }: {
  brand: StoreBrand;
  /** Baja el toldo (una sola vez por apertura) */
  animate?: boolean;
  /** Vista previa: siempre de costado, sin mirar el ancho de la pantalla */
  fixed?: boolean;
}) {
  const side = `entry-side${fixed ? ' entry-fixed' : ''}${!brand.photo && isLight(brand.color) ? ' entry-light' : ''}`;
  return (
    <aside className={side} style={{ backgroundColor: brand.color }}>
      {brand.photo && <><img src={brand.photo} alt="" className="entry-photo" /><span className="entry-shade" /></>}
      <Awning color={brand.color} animate={animate} />
      <div className="entry-who">
        {brand.logo
          ? <span className="entry-logo"><img src={brand.logo} alt="" /></span>
          : <span className="entry-mark"><MangoLogo className="w-full h-full" /></span>}
        <div className="min-w-0">
          <h1>{brand.name || 'Ventra'}</h1>
          {brand.name ? <Clock part="greeting" /> : <p className="entry-hello">El sistema para tu negocio</p>}
        </div>
      </div>
      <div className="entry-foot">
        <Clock part="time" />
        <span className="entry-version">{APP_VERSION ? `Ventra · Versión ${APP_VERSION}` : 'Ventra'}</span>
      </div>
    </aside>
  );
}

/** Toldo de kiosco: rayas del color del comercio y blanco, con el borde en ondas */
function Awning({ color, animate }: { color: string; animate: boolean }) {
  const id = `toldo${useId().replace(/\W/g, '')}`;
  return (
    <svg className={`entry-awning ${animate ? 'anim-awning' : ''}`} width="100%" height="100%" aria-hidden="true">
      <defs>
        <pattern id={id} width="96" height="140" patternUnits="userSpaceOnUse">
          <path d="M0 0h48v80a24 24 0 0 1-48 0z" fill="#fff" />
          <path d="M48 0h48v80a24 24 0 0 1-48 0z" fill={color} />
          <path d="M48 0h48v80a24 24 0 0 1-48 0z" fill="#000" fillOpacity=".24" />
          <path d="M0 80h96" stroke="#000" strokeOpacity=".1" strokeWidth="1.5" />
        </pattern>
      </defs>
      <rect width="100%" height="104" fill={`url(#${id})`} />
    </svg>
  );
}

function Clock({ part }: { part: 'greeting' | 'time' }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 10000);
    return () => window.clearInterval(id);
  }, []);
  if (part === 'greeting') return <p className="entry-hello">{greeting(now)}</p>;
  return (
    <div>
      <p className="entry-time">{now.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}</p>
      <p className="entry-date">{now.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')}</p>
    </div>
  );
}
