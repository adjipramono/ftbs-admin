/* FTBS shipping proxy (Cloudflare Worker). The Order Admin asks it for RajaOngkir (Komerce) destinations and rates,
 * so the RajaOngkir API key never reaches the browser. Deploy steps: worker/README.md.
 *
 * Variables (Worker → Settings → Variables and Secrets):
 *   RAJAONGKIR_KEY   (Secret) the Shipping Cost API key from the RajaOngkir/Komerce dashboard
 *   SHEET_ID         the ID of the FTBS Operations Google Sheet; only people who can open it may use this proxy
 *   ALLOWED_ORIGINS  optional, comma separated; default https://ops.filltheblankspace.com
 *
 * Endpoints (each needs "Authorization: Bearer <Google access token>" from the app's sign-in):
 *   GET  /search?q=gunung putri          → { data: [{ id, label, ... }] }
 *   POST /cost { origin, destination, weight (g), couriers: ['jne', 'sicepat', …] }
 *                                        → { data: [{ name, code, service, description, cost, etd }], invalid: [codes] } */
const API = 'https://rajaongkir.komerce.id/api/v1';
const CHUNK = 7;                       /* couriers per RajaOngkir request */
const okTokens = new Map();            /* token → time it was checked (kept 5 minutes in this Worker instance) */

export default {
  async fetch(req, env) {
    const origins = String(env.ALLOWED_ORIGINS || 'https://ops.filltheblankspace.com').split(',').map(s => s.trim()).filter(Boolean);
    const origin = req.headers.get('Origin') || '';
    const cors = origins.includes(origin) ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400' } : {};
    const out = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });
    if (req.method === 'OPTIONS') return new Response(null, { status: cors['Access-Control-Allow-Origin'] ? 204 : 403, headers: cors });
    if (!cors['Access-Control-Allow-Origin']) return out({ error: 'This address may not use the shipping proxy.' }, 403);
    if (!env.RAJAONGKIR_KEY || !env.SHEET_ID) return out({ error: 'The shipping proxy is missing RAJAONGKIR_KEY or SHEET_ID.' }, 500);

    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token || !(await canOpenSheet(token, env.SHEET_ID))) return out({ error: 'Sign in again: your Google sign-in could not be checked.' }, 401);

    const url = new URL(req.url);
    try {
      if (req.method === 'GET' && url.pathname === '/search') {
        const q = (url.searchParams.get('q') || '').trim().slice(0, 60);
        if (q.length < 3) return out({ error: 'Type at least 3 letters.' }, 400);
        const j = await ro(env, `/destination/domestic-destination?search=${encodeURIComponent(q)}&limit=15&offset=0`);
        return out({ data: j.code === 200 ? j.data || [] : [] });
      }
      if (req.method === 'POST' && url.pathname === '/cost') {
        const b = await req.json().catch(() => ({}));
        const origin2 = String(b.origin || ''), dest = String(b.destination || ''), weight = Math.round(Number(b.weight));
        const couriers = [...new Set((b.couriers || []).map(c => String(c).toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean))].slice(0, 30);
        if (!/^\d+$/.test(origin2) || !/^\d+$/.test(dest)) return out({ error: 'Pick the origin and the destination from the search.' }, 400);
        if (!(weight >= 1 && weight <= 100000)) return out({ error: 'The weight must be 1 to 100,000 grams.' }, 400);
        if (!couriers.length) return out({ error: 'No couriers to check.' }, 400);
        const data = [], invalid = [];
        const chunks = []; for (let i = 0; i < couriers.length; i += CHUNK) chunks.push(couriers.slice(i, i + CHUNK));
        await Promise.all(chunks.map(async list => {
          const j = await cost(env, origin2, dest, weight, list);
          if (j.code === 200) return data.push(...(j.data || []));
          if (j.code !== 422) return;                         /* 400: none of these couriers serves this route */
          /* a code RajaOngkir doesn't know spoils its whole request: ask one by one to find it */
          await Promise.all(list.map(async c => { const k = await cost(env, origin2, dest, weight, [c]);
            if (k.code === 200) data.push(...(k.data || [])); else if (k.code === 422) invalid.push(c); }));
        }));
        return out({ data, invalid });
      }
      return out({ error: 'Not found.' }, 404);
    } catch (e) { return out({ error: e.message || 'RajaOngkir did not answer.' }, 502); }
  },
};

/* the token belongs to someone who can open the Operations sheet */
async function canOpenSheet(token, sheetId) {
  const t = okTokens.get(token);
  if (t && Date.now() - t < 5 * 60e3) return true;
  const r = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}?fields=spreadsheetId`, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) return false;
  if (okTokens.size > 500) okTokens.clear();
  okTokens.set(token, Date.now());
  return true;
}
/* a RajaOngkir call → { code, message, data }; quota and server errors are thrown with RajaOngkir's message */
async function ro(env, path, init = {}) {
  const r = await fetch(API + path, Object.assign({}, init, { headers: Object.assign({ key: env.RAJAONGKIR_KEY, Accept: 'application/json' }, init.headers || {}) }));
  const j = await r.json().catch(() => ({}));
  const code = Number((j.meta || {}).code || r.status), message = String((j.meta || {}).message || r.statusText || '');
  if (code === 401 || code === 403) throw new Error('RajaOngkir refused the API key: check RAJAONGKIR_KEY in the Worker. (' + message + ')');
  if (code === 429 || /limit/i.test(message)) throw new Error('RajaOngkir daily limit reached: ' + message);
  if (code >= 500) throw new Error('RajaOngkir error: ' + message);
  return { code, message, data: j.data };
}
const cost = (env, origin, destination, weight, couriers) => ro(env, '/calculate/domestic-cost', {
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ origin, destination, weight: String(weight), courier: couriers.join(':') }).toString(),
});
