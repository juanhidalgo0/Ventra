/**
 * Promociones y Combos de la caja → tienda de GO.
 *
 *   Combo fijo       un producto-combo en GO (ventraId "promo:<id>"), con lo que incluye y su precio
 *   2x1 y % menos    una oferta de GO sobre esos productos
 *
 * Solo va lo que GO puede cobrar igual que la caja: un combo con productos a elegir o un 3x2 no
 * tienen cómo, y se informa el motivo. Todo lo que incluye un combo tiene que estar publicado.
 */
export const PROMO_PREFIX = 'promo:';

export type GoCombo = { id: string; name: string; price: number; regular: number; stock: number; /** Veces que se vendió en la caja: GO muestra primero los más vendidos */ sold: number; items: { ventraId: string; qty: number; name: string; price: number }[] };
export type GoOffer = { id: string; name: string; type: '2x1' | 'percentage'; value: number | null; ventraIds: string[] };
export type GoPromoState = { id: string; name: string; inGo: boolean; reason: string };
type Row = { id: string; name: string; sale_price: any; stock: any; unlimited_stock: any; published: boolean };

const num = (v: any) => Number(v) || 0;

export function promosForGo(promos: any[], rows: Row[], now = Date.now()) {
  const byId = new Map(rows.map((r) => [String(r.id), r]));
  const combos: GoCombo[] = [];
  const offers: GoOffer[] = [];
  const states: GoPromoState[] = [];
  for (const pr of [...(promos || [])].sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))) {
    if (!pr || pr.isActive === false) continue;
    const state: GoPromoState = { id: String(pr.id), name: String(pr.name || 'Promoción'), inGo: false, reason: '' };
    states.push(state);
    if (pr.startDate && new Date(pr.startDate).getTime() > now) { state.reason = 'Todavía no empezó'; continue; }
    if (pr.endDate && new Date(pr.endDate).getTime() < now) { state.reason = 'Ya venció'; continue; }
    const left = pr.limitType === 'STOCK' && pr.limitStock != null ? Math.max(0, num(pr.limitStock) - num(pr.soldStock)) : Infinity;
    if (left <= 0) { state.reason = 'Se agotó el cupo de la promo'; continue; }
    const list: any[] = Array.isArray(pr.products) ? pr.products : [];

    if (pr.type === 'FIXED_COMBO') {
      const price = num(pr.fixedPrice);
      if (!(price > 0)) { state.reason = 'Sin precio'; continue; }
      const perGroup = new Map<string, number>();
      const qty = new Map<string, number>();
      list.forEach((pp, i) => {
        const g = pp.groupId || `single_${pp.productId}_${i}`;
        perGroup.set(g, (perGroup.get(g) || 0) + 1);
        const id = String(pp.productId);
        qty.set(id, (qty.get(id) || 0) + Math.max(1, Math.round(num(pp.quantity) || 1)));
      });
      if (!qty.size) { state.reason = 'No tiene productos'; continue; }
      if ([...perGroup.values()].some((n) => n > 1)) { state.reason = 'Tiene productos a elegir: GO todavía no lo permite'; continue; }
      const parts = [...qty].map(([id, q]) => ({ id, q, r: byId.get(id) }));
      const out = parts.find((p) => !p.r || !p.r.published);
      if (out) { state.reason = out.r ? `${out.r.name} no está publicado en GO` : 'Un producto ya no existe en la caja'; continue; }
      const units = parts.reduce((s, p) => s + p.q, 0);
      const times = Math.min(Math.floor(left / units), ...parts.map((p) => (Number(p.r!.unlimited_stock) ? 9999 : Math.max(0, Math.floor(num(p.r!.stock) / p.q)))));
      if (Math.floor(left / units) <= 0) { state.reason = 'Se agotó el cupo de la promo'; continue; }
      combos.push({
        id: PROMO_PREFIX + pr.id, name: state.name, price, stock: times,
        // La caja cuenta las unidades vendidas con la promo (3 por cada Fernet + 2 Cocas)
        sold: Math.round(num(pr.soldStock) / units),
        regular: parts.reduce((s, p) => s + num(p.r!.sale_price) * p.q, 0),
        items: parts.map((p) => ({ ventraId: p.id, qty: p.q, name: p.r!.name, price: num(p.r!.sale_price) })),
      });
      state.inGo = true;
      continue;
    }

    const ids = [...new Set(list.map((pp) => String(pp.productId)))].filter((id) => byId.get(id)?.published).sort();
    let type: GoOffer['type'] | null = null;
    let value: number | null = null;
    if (pr.type === 'NX_M') {
      if (Number(pr.nValue) === 2 && Number(pr.mValue) === 1) type = '2x1';
      else { state.reason = `GO tiene 2x1, pero no ${pr.nValue}x${pr.mValue}`; continue; }
    } else if (pr.type === 'DISCOUNT_PERCENT') {
      value = num(pr.discountPercentage);
      if (!(value > 0 && value < 100)) { state.reason = 'Sin porcentaje'; continue; }
      type = 'percentage';
    }
    if (!type) { state.reason = 'Este tipo de promo no se ve en GO'; continue; }
    if (!ids.length) { state.reason = 'Sus productos no están publicados en GO'; continue; }
    offers.push({ id: String(pr.id), name: state.name, type, value, ventraIds: ids.slice(0, 400) });
    state.inGo = true;
  }
  return { combos, offers, states };
}
