import toast from 'react-hot-toast';
import api from '../services/api';
import { forgetStoreSettings, setStoreSetting } from '../services/storeSettings';
import { usePOSStore } from '../stores/posStore';
import { rubrosTitle, useBusinessStore, PROFILE_FEATURES, ALL_INTENTS, type BusinessProfile } from '../stores/businessStore';
import { markDemoLinkUsed, type DemoLink } from './link';

/**
 * SOLO DEMO PÚBLICA. Cada visitante tiene su propia base en el servidor (ver
 * apps/backend/src/modules/system/demo-visitors.ts), identificada por una cookie.
 */

/** Antes de entrar: sigue con la demo de este navegador o arranca una nueva desde cero. */
export async function startDemo() {
  const { data } = await api.post('/demo/start');
  if (data?.created) {
    // Demo nueva: lo que se eligió en una demo anterior (rubro, nombre, bienvenida) no sigue
    forgetStoreSettings();
    usePOSStore.getState().clearCart();
  }
}

/** Link del bot de Instagram, ya adentro: el nombre del negocio y los ejemplos de su rubro, sin la bienvenida. */
export function applyDemoLink(link: DemoLink): string {
  const onlyTurnos = link.plan.startsWith('agenda');
  setStoreSetting('store_name', link.name);
  setStoreSetting('onboarding_done', '1');
  const store = useBusinessStore.getState();
  store.setIntents(onlyTurnos ? ['turnos'] : ALL_INTENTS);
  markDemoLinkUsed();
  if (onlyTurnos) return '/agenda';
  // Si el rubro no es el de fábrica, carga sus ejemplos y la app se vuelve a abrir (loadDemoRubro)
  const profile = (PROFILE_FEATURES[link.profile as BusinessProfile] ? link.profile : 'KIOSKO') as BusinessProfile;
  const same = store.profiles.join() === profile;
  store.setProfile(profile);
  // El mismo rubro que recuerda el navegador: en el servidor puede haber quedado otro
  if (same) loadDemoRubro([profile]);
  return profile === 'NUTRICION' ? '/pacientes' : window.innerWidth < 768 ? '/inicio' : '/pos';
}

/** Al elegir rubros: el servidor carga sus productos y ejemplos, y la app se vuelve a abrir con ellos. */
export async function loadDemoRubro(profiles: BusinessProfile[]) {
  const id = toast.loading(`Armando la demo de ${rubrosTitle(profiles)}…`);
  try {
    // `profile` sigue para un servidor de demo que todavía no conoce varios rubros
    await api.post('/demo/rubro', { profile: profiles[0], profiles });
    // Un momento para que el rubro elegido termine de guardarse (ver setStoreSetting)
    setTimeout(() => window.location.reload(), 700);
  } catch (err: any) {
    toast.error(err?.response?.data?.message || 'No se pudieron cargar los ejemplos del rubro', { id });
  }
}
