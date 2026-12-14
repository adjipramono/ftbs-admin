# Fill The Blankspace · Order Admin

A static admin app for entering FTBS orders into the **[2027] FTBS - Operations** Google Sheet,
so admins never have to open the sheet itself.

| File | Page |
|---|---|
| `index.html` | Sign in + connect the sheet |
| `dashboard.html` | Net sales, orders, units, gross profit, trend, platforms, top products/customers, low stock |
| `new.html` | New order: platform, customer (existing or new), several products, voucher, note |
| `orders.html` | Orders by day/week/month/range, filter by platform, search, Edit links |
| `edit.html` | Edit or delete one order line (`?id=12`) |
| `customers.html` | Customer list with order count, spend, last order, WhatsApp button |
| `products.html` | Stock, COGS and the price per platform (read-only) |
| `app.js`, `app.css` | Shared code and styles |

There is no server. The browser signs in with Google and reads/writes the sheet through
the Google Sheets API. Only Google accounts the sheet is shared with (as Editor) can use it.

## Setup (about 10 minutes)

### 1. OAuth Client ID
`app.js` already has the Client ID of your Scooter Jam Admin project. It works for any page on
`https://adjipramono.github.io`, so if you host this there you can skip this step. The only
thing you'll notice is that Google's sign-in screen says "Scooter Jam Admin".

For a separate FTBS app name, do this in https://console.cloud.google.com:
1. Create a project (e.g. `FTBS Admin`) → **APIs & Services → Library** → enable **Google Sheets API**.
2. **Google Auth Platform**: Branding (app name `FTBS Admin`), Audience **External / Testing**,
   add every admin's Gmail under **Test users**, Data access scope `https://www.googleapis.com/auth/spreadsheets`.
3. **Clients → Create client → Web application**, Authorized JavaScript origin `https://adjipramono.github.io`.
4. Paste the Client ID into `app.js` (`const CLIENT_ID = '...'`).

Either way, each admin's Gmail must be listed under **Test users** of the project you use.

### 2. Publish on GitHub Pages
1. Create a repository (e.g. `ftbs-admin`) and upload all these files to the root.
2. **Settings → Pages → Deploy from a branch → `main` / root → Save**.
3. Live at `https://adjipramono.github.io/ftbs-admin/`.

### 3. Share the sheet
Sheet **Share → General access: Restricted**, add each admin as **Editor**.

## How saving works
- One row in the **Order** tab per product. An order with 2 products = 2 rows with the same
  date, time, platform and customer; the app shows them together as one order.
- **Unit Price** comes from **Product Pricing** for that product + platform (Status Active).
  The admin can type another price (e.g. a marketplace promo).
- **Voucher**: percentage vouchers take that % off each line; amount vouchers are split over the lines in
  proportion to their totals. Only Active vouchers appear.
- **E-Commerce Cut** = Total After Discount × the platform's `… Cut` in **Setting**.
  Platforms are read from Setting, so adding `Lazada Cut | 18%` adds a Lazada button
  (also add Lazada prices in Product Pricing).
- **Total Price** and **Total Price After Discount** are written as formulas.
- New customers go to the **Customer** tab, with the phone stored as text so the leading 0 is kept.
- Stock is **not** changed by the app yet. Low stock is read from the Product tab.
- Columns are matched by **header name**. You can move columns, but don't rename the headers.
- Delete removes the row from the Order tab. Use the sheet's version history to recover it.
