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
| `customers.html` | Customer list with order count, spend, last order, WhatsApp button; tap a customer to open their page |
| `customer.html` | One customer (`?id=12`): spend, orders, average order, profit, monthly chart, favourite products, platforms, vouchers, and their full transaction log |
| `products.html` | Stock, COGS and the price per platform; tap a product to open it |
| `product.html` | One product (`?id=3`): edit stock, and set each platform's price with a calculator (fee from Settings, voucher and fee simulation, target margin, break-even) |
| `settings.html` | View and edit every row of the **Setting** tab (Value column), add new settings |
| `vouchers.html` | Voucher list with usage (orders, customers, discount given, sales); edit type, value and status, activate/deactivate, add new |
| `app.js`, `app.css` | Shared code and styles |

There is no server. The browser signs in with Google and reads/writes the sheet through
the Google Sheets API. Only Google accounts the sheet is shared with (as Editor) can use it.

## Setup (about 10 minutes)

### 1. Publish on GitHub Pages
1. Create a repository (e.g. `ftbs-admin`) and upload all these files to the root.
2. **Settings → Pages → Deploy from a branch → `main` / root → Save**.
3. Live at `https://adjipramono.github.io/ftbs-admin/`.

### 2. Share the sheet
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
- **Stock follows orders.** Saving an order takes each line's Qty out of that product's Stock in the Product tab.
  Editing a line puts the old Qty back and takes the new Qty out (also when the product is changed);
  deleting a line puts its Qty back. Orders saved before this feature did not change stock.
  Stock can also be set by hand on the product page.
- Product prices saved on the product page update the Active row for that product + platform in **Product Pricing**,
  or add one if there is none. A fee % typed on the product page is only a simulation; real fees are changed in Settings.
- Columns are matched by **header name**. You can move columns, but don't rename the headers.
- Delete removes the row from the Order tab. Use the sheet's version history to recover it.

## Publishing changes
After changing `app.js`, `app.css` or `lock.js`, run `node scripts/bump-version.mjs` before committing.
It updates the `?v=` on those files in every page, so browsers load the new version instead of a cached copy.
