/**
 * Prueba del "plan de suscripción" de Mercado Pago, para ver si se puede sacar el correo de MP de /empezar.
 * Con un plan, quien paga entra con la cuenta de MP que quiera (no hay que adivinar su correo). Lo que no
 * dicen los documentos y hay que ver con un pago real: qué datos trae la suscripción que se crea
 * (external_reference, preapproval_plan_id, correo) y si llega el aviso al webhook.
 *
 *   node scripts/probar-plan-mp.js crear            → crea un plan de $100 con 7 días gratis y da el link
 *   node scripts/probar-plan-mp.js ver <planId>     → muestra las suscripciones que salieron de ese plan
 *   node scripts/probar-plan-mp.js cancelar <planId> → las da de baja y apaga el plan
 *
 * El webhook ignora estas suscripciones de prueba: no tienen el uid de ninguna cuenta de Ventra.
 */
const { execSync } = require("child_process");

const TOKEN = (process.env.VENTRA_MP_ACCESS_TOKEN
  || execSync("firebase functions:secrets:access VENTRA_MP_ACCESS_TOKEN", { cwd: __dirname + "/../..", encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().split(/\r?\n/).pop()).trim();

async function mp(method, path, body) {
  const r = await fetch(`https://api.mercadopago.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(data)}`);
  return data;
}

const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));

async function main() {
  const [cmd, planId] = process.argv.slice(2);
  if (cmd === "crear") {
    const ref = `prueba-plan-${Date.now()}`;
    const plan = await mp("POST", "/preapproval_plan", {
      reason: "Ventra Prueba (plan, 7 días gratis)",
      external_reference: ref, // no figura en los documentos: se ve si lo acepta y si pasa a la suscripción
      back_url: "https://ventra.store/cuenta.html",
      auto_recurring: { frequency: 1, frequency_type: "months", transaction_amount: 100, currency_id: "ARS", free_trial: { frequency: 7, frequency_type: "days" } },
    });
    console.log(JSON.stringify(pick(plan, ["id", "status", "external_reference", "init_point", "auto_recurring"]), null, 2));
    return;
  }
  if (!planId) throw new Error("Falta el id del plan");
  const found = await mp("GET", `/preapproval/search?preapproval_plan_id=${encodeURIComponent(planId)}`);
  const subs = found.results || [];
  if (cmd === "ver") {
    console.log(`${subs.length} suscripción(es) de este plan`);
    for (const s of subs) {
      console.log(JSON.stringify(pick(s, ["id", "status", "external_reference", "preapproval_plan_id", "payer_id", "payer_email", "next_payment_date", "date_created", "reason"]), null, 2));
    }
    return;
  }
  if (cmd === "cancelar") {
    for (const s of subs) {
      if (s.status === "cancelled") continue;
      await mp("PUT", `/preapproval/${s.id}`, { status: "cancelled" });
      console.log(`Suscripción ${s.id} dada de baja`);
    }
    await mp("PUT", `/preapproval_plan/${planId}`, { status: "cancelled" }).then(() => console.log("Plan apagado")).catch((e) => console.log(`El plan no se pudo apagar: ${e.message}`));
    return;
  }
  throw new Error("Usá: crear | ver <planId> | cancelar <planId>");
}

main().catch((e) => { console.error(e.message); process.exit(1); });
