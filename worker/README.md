# Shipping proxy (Cloudflare Worker)

The Order Admin checks courier rates for WhatsApp orders with RajaOngkir (Komerce). The app is a public page with no server, so the RajaOngkir API key can't be in it. This small Worker keeps the key and passes on two kinds of request: a destination search and a domestic rate check.

It answers only:
- pages served from the addresses in `ALLOWED_ORIGINS` (default `https://ops.filltheblankspace.com`), and
- people signed in to the app with a Google account that can open the Operations sheet. The Worker asks Google with the user's sign-in token, so access follows the sheet's sharing.

Each rate check sends the couriers in batches of 7, so 17 couriers use 3 RajaOngkir requests. A destination search uses 1. The free Starter plan allows 100 requests a day.

## Deploy (about 10 minutes, in the browser)

1. Sign in at https://dash.cloudflare.com, open **Workers & Pages**, then **Create** → **Create Worker**. Name it e.g. `ftbs-shipping` and press **Deploy**.
2. Press **Edit code**, delete the sample code, paste the whole of `shipping-proxy.js`, and press **Deploy**.
3. Go back to the Worker, then **Settings** → **Variables and Secrets** → **Add**:
   - `RAJAONGKIR_KEY`, type **Secret**: your Shipping Cost API key (RajaOngkir/Komerce dashboard → Profile → API Key).
   - `SHEET_ID`, type **Text**: `1LnK6VHUF5ka1GKlLfDOqO9WUCtnSimMNd-6OtiA2Du4` (the Operations sheet).
   - `ALLOWED_ORIGINS`, type **Text** (optional): `https://ops.filltheblankspace.com`. To test locally, add `,http://localhost:8000`.

   Press **Deploy** after adding them.
4. Copy the Worker's address shown on its page, e.g. `https://ftbs-shipping.<your-name>.workers.dev`.
5. In the app, open **Admin → Settings**, paste the address into **Shipping Proxy URL** and save. Then in the **Shipping** card, search your kelurahan under **Ship from** and pick it.

## Updating

Paste the new `shipping-proxy.js` in **Edit code** and press **Deploy**. The variables stay.

## If something goes wrong

- **"Sign in again: your Google sign-in could not be checked"**: the account can't open the Operations sheet, or `SHEET_ID` is wrong.
- **"This address may not use the shipping proxy"**: the page's address isn't in `ALLOWED_ORIGINS`.
- **"RajaOngkir refused the API key"**: check `RAJAONGKIR_KEY`.
- **"RajaOngkir daily limit reached"**: the plan's daily requests are used up. Try again tomorrow, upgrade the plan, or check fewer couriers (Setting → Couriers).
