# Fill The Blankspace · Order Admin

A static admin app for entering FTBS orders into the **[2027] FTBS - Operations** Google Sheet,
so admins never have to open the sheet itself.

| File | Page |
|---|---|
| `index.html` | Sign in + connect the sheet |
| `dashboard.html` | Net sales, orders, units, gross profit, trend, platforms, top products/customers, low stock |
| `new.html` | New order: platform, customer (existing or new), several products, voucher, note; for **WhatsApp** orders a **Shipping** card (destination, weight, courier rates from RajaOngkir, free shipping) and **Copy for WhatsApp** |
| `daily.html` | The day's log, filled in every day: **highlight of the day** (free text) and **petty cash** (Spend / Top-up) with the cash in the box; last 14 days at a glance; `?date=2026-12-19` opens a day |
| `orders.html` | Orders by day/week/month/range, filter by platform, search, Edit links |
| `edit.html` | Edit or delete one order line (`?id=12`) |
| `customers.html` | Customer list with order count, spend, last order, WhatsApp button; tap a customer to open their page |
| `customer.html` | One customer (`?id=12`): spend, orders, average order, profit, monthly chart, favourite products, platforms, vouchers, and their full transaction log |
| `products.html` | Stock, unit cost (COGS, or the collab fee of a collab product) and the price per platform; tap a product to open it; **+ Add product** (name, category, type, COGS, starting stock, target margin; collab fee, target pcs and overhead share once pricing is set up); SKU, Price After Margin / Overhead and its Product Pricing rows (one per platform) get the sheet's formulas |
| `product.html` | One product (`?id=3`). **Sales & pricing**: edit category, type, stock and COGS per unit, and in the **Pricing** card the product's own target margin, collab fee (collab products), target pcs / month and overhead share (one Save); each platform's price (the sheet's formula by default, or a price set for that platform), with net, GP / GPM, NP / NPM and how much cheaper it is than Shopee (fee from Settings, voucher and fee simulation, break-even). **Content** (`#content`): hero image, detail images with captions, description, specification (Size: A5, Paper: 100gsm…) and what it is good for |
| `settings.html` | View and edit every row of the **Setting** tab (Value column), add new settings; **Shipping**: set up shipping, pick where parcels ship from, type each product's weight |
| `report.html` | Monthly report (Admin, password): Top Line, what to withdraw from each platform, Mid Line, OPEX & expenses, Production (typed in), Net Profit; **Compile & close** saves the month to the **Report** tab and locks its orders |
| `packages.html` | Packages (Admin, password): each package's contents, cost, prices per platform compared with buying the products separately, how many the stock can make and how many were sold; add, edit (name, target margin, status, products × qty), activate/deactivate, delete (only if never sold) |
| `returns.html` | Returns (refunds and replacements) in a period: totals (refunded, fees back, shipping paid, net cost), search, record / edit / delete a return; `?order=12` opens the form for order line #12 (also from **Record a return** on the edit page) |
| `vouchers.html` | Voucher list with usage (orders, customers, discount given, sales); edit type, value and status, activate/deactivate, add new |

Every page has the same header (logo, navigation, **Admin** menu) and footer (the connected sheet,
which opens it in Google Sheets; **Sign out**; the app version).

There is no server. The browser signs in with Google and reads/writes the sheet through
the Google Sheets API. Only Google accounts the sheet is shared with (as Editor) can use it.

## Setup (about 10 minutes)

### 1. Publish on GitHub Pages
1. Create a repository (e.g. `ftbs-admin`) and upload all these files to the root.
2. **Settings → Pages → Deploy from a branch → `main` / root → Save**.
3. Live at **`https://ops.filltheblankspace.com/`** (custom domain: the `CNAME` file in the repo root, plus a DNS
   CNAME record `ops` → `adjipramono.github.io`). Keep **Enforce HTTPS** on in Settings → Pages. The old
   `https://adjipramono.github.io/ftbs-admin/` address redirects there. Don't delete or rename `CNAME`: GitHub would drop
   the custom domain.

### 1b. Google sign-in for the domain
In **Google Cloud → Google Auth Platform → Clients → (the web client)**, **Authorized JavaScript origins** must list
`https://ops.filltheblankspace.com` (no path, no trailing slash); sign-in fails with "origin_mismatch" otherwise.
Under **Branding → Authorized domains**, add `filltheblankspace.com`. The browser keeps the connected sheet and sign-in
per address, so each admin signs in once again on the new domain (the default sheet is filled in for them).

### 2. Share the sheet
Sheet **Share → General access: Restricted**, add each admin as **Editor**.

### 3. Drive access for product images
Product images are uploaded to Google Drive with the `drive.file` permission: the app can only see the files and folder
it made, nothing else in anyone's Drive. In **Google Cloud → Google Auth Platform → Data access**, add the scope
`https://www.googleapis.com/auth/drive.file` next to the Sheets one. Sign-in still only asks for the sheet; each admin is
asked once for Drive the first time they add an image (**Allow Drive access** on a product's Content view).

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
- **Product prices** are by default the Product Pricing formula, the same for every product (from the pricing sheets'
  "MMI Calculator" and "Internal" tabs):
  - **Unit cost** = **Collab Fee** for a product whose Type is **Collab** (the partner pays production in full; the fee is
    what you pay them per unit sold), **COGS** for any other product.
  - **Overhead per piece** = Setting → **Overhead Cost** ÷ the product's **Target Pcs** × its **Overhead Share**.
  - **Price After Overhead** (Product tab) = (unit cost + overhead per piece) ÷ (1 − Target Margin): the price before the platform fee.
  - **Price** on a platform = ROUND(Price After Overhead ÷ (1 − platform cut), −3) − 100, so prices end in 900.
  - On each platform card: Net = price × (1 − cut), GP = Net − unit cost, NP = GP − overhead per piece, GPM / NPM over Net.

  **Set up pricing** (a card on any product page, once):
  - removes what only the old formula used: **Price After Margin** (Product and Package) and the **Monthly Qty Sold**
    row of Setting;
  - adds **Collab Fee**, **Target Pcs** and **Overhead Share** inside the Product table, just before Price After Overhead,
    and fills Target Pcs / Overhead Share where empty (120 pcs and 80% for collab products, 90 pcs and 40% for the
    others; new products start with the same defaults); adds an Overhead Cost row to Setting if there is none;
  - rewrites every formula cell of Product → Price After Overhead, Package → COGS / Price After Overhead and the Price
    column of Product Pricing / Package Pricing, rows prepared below the data included. Prices typed in (plain numbers)
    are kept. Product values are looked up by ID (not by column number), so the formulas survive columns being moved.

  The card shows again if something is left to do or a product's formulas are the old ones.
  Each product has its own **Target Margin**, set in the product page's Pricing card (or when adding the product).
  On the product page you change COGS or the Pricing card's values; while one is typed and not saved, each
  formula platform shows the price the formula will give, and after saving the sheet recalculates it.
  A price typed and saved on one platform is an **override**: a plain number in that Price cell (or a new Active row
  when the platform had none). The margin no longer moves it; the card shows "override · formula gives Rp…", and
  **Use formula** writes the Price formula back into the cell. A fee % typed on the product page is
  only a simulation; real fees are changed in Settings.
- **Cost of what is sold** (dashboard, customer page, product page, report) is qty × unit cost: COGS for your own products,
  the Collab Fee for collab products. The dashboard and customer page show COGS and **Collab fees** apart; the report's
  **Collab fee** line is what you owe partners for the month (restocked refunds of collab products come off it).
  Closed months keep the figures saved when they were closed.
- **Monthly periods** come from **Start Month** and **End Month** in Setting (days of the month). With 26 and 25,
  "December 2026" is 26 Nov – 25 Dec 2026 (a period is named after the month it ends in).
- **Monthly report**: OPEX amounts and rates are the `OPEX …` rows in Setting (added with the default amounts the first
  time the Reports page opens): MD salary and social media are the higher of their minimum or their % of gross profit.
  Margins are a % of net sales. COGS and collab fees use the Product tab's current values, so close a month before changing them.
  **Save draft** writes the month to the Report tab as Open; **Compile & close** is enabled once the period has ended,
  Books and Packaging are filled in (0 is fine), every product sold has a COGS (a collab product: a Collab Fee) and every platform has a fee.
  A closed month shows the figures saved then, and the app refuses to add, edit or delete orders dated in it
  (edits made directly in the sheet are not blocked). To reopen a month, change its Status in the Report tab to Open.
- **Category and Type** are dropdowns. If the Product tab's columns have a dropdown (Data → Data validation, a list or a range),
  the app offers exactly those options; otherwise it offers the values already used plus “+ New …”.
- **Formulas follow new rows.** Columns the app doesn't write (Order Status; Product SKU, Price After Margin, Price After Overhead;
  Package COGS…) get the formula of the last filled row copied into each new row, so they
  keep working below the end of a Sheets Table. A column filled by one ARRAYFORMULA at its top is left alone.
- **Order lines with returns**: their product/package can't be changed, their qty can't go below what was refunded, and they can't
  be deleted until their returns are deleted on the Returns page.
- **Packages** live in three tabs: **Package** (ID, Name, Target Margin, Status; COGS, Price After Margin and
  Price After Overhead are formulas), **Product Package** (Package ID, Product ID, Qty) and **Package Pricing**
  (Package ID, Platform, Price formula, Status). The app writes only the typed columns and the formulas: a new package
  gets its COGS / Price After Margin / Price After Overhead formulas and one Package Pricing row per platform with the
  Price formula (before pricing is set up, these are copied from an existing row as before). A package's **COGS** is
  Σ qty × each product's unit cost (the collab fee for a collab product); its overhead is Σ qty × each product's
  overhead per piece; the price is (COGS + overhead) ÷ (1 − the package's Target Margin) ÷ (1 − platform fee), ending in 900.
  The package list shows the sheet's figures and the editor previews the current rule; when the Package tab still has an
  older formula (overhead averaged), the Packages page says so and **Update formulas** rewrites them (and the column formats).
  A package that appears in an order (Item Type "Package") can't be deleted; set it Inactive instead.
- **Selling a package**: on New order, search the package by name (“Package: … #P1”, Active packages only) and add it like a product.
  It is saved as **one** Order row: Item Type `Package`, Package ID filled, Product ID empty, Unit Price from **Package Pricing**
  for that platform (typed over if needed). Single products are saved with Item Type `Single`. Stock: each product inside comes out
  (qty × its Qty in Product Package); editing or deleting the line puts them back. Cost of a package line (dashboard, customer,
  report) is the sum of its products' unit costs (COGS, or the collab fee). **Units** (dashboard, orders, customer, report) count the products inside: 2 packages of 2 products = 4 units; the Order tab's Qty stays the number of packages. Stock moves and COGS use the package's contents **as they are now**, so don't change the
  contents of a package that was already sold; make a new package instead.
- **Returns** go in the **Returned** tab, one row per return, dated when it was settled (that's the month it counts in;
  a closed month can't get new returns, but an order from a closed month can be returned). **Order ID** is the order line;
  **Product ID** is the product that came back (empty = the whole package for a package line). **Resolution** Refund: Refund Amount
  and Cut Refunded (the fee the platform gave back) are suggested from what the buyer paid and can be typed over; one product of a
  package gets its share of the package price by COGS. Replacement: a new unit is sent, no money moves. **Shipping Cost** is what you
  paid (0 when the customer paid). Stock: Restock Yes puts the returned units back; a replacement takes the new units out
  (replacement + restock = no change, replacement + write-off = −qty). Refunded units can't be returned again; replaced ones can.
  The Order tab's Status formula shows Refunded / Partly refunded / Replaced, and order cards show the same.
  Returns typed straight into the sheet don't change stock.
- **Returns in the monthly report** count in the period they are dated (even when the order was in an earlier month).
  Top Line: **Refunds** and **Fees refunded**; Net Sales = revenue − discount − cut − refunds + fees refunded.
  Accounts receivable: each platform's payout = sales − cut − refunds + fees refunded − return shipping.
  Mid Line: **COGS from returns**: a restocked refund takes its COGS back off, a written-off replacement adds the unit sent
  (refunds written off and restocked replacements change nothing). OPEX & expenses: **Return shipping** (what you paid).
- **Returns on the dashboard and customer page** follow the same rules: net sales / spend are after refunds (each refund in
  the period it is dated), Received adds the fees refunded and takes return shipping off, and gross profit matches the
  report's (COGS from returns included). Top products, platforms and customers are after refunds too. Order cards and the
  customer's transaction log still show what each order sold for, with its return status.
  The Report tab gets the columns Returns, Refunds, Cut Refunded, Returns COGS and Return Shipping (COGS saved is the total).
- **Product content** (product page → Content). The first time, **Set up product content** adds the tabs
  **Product Image** (ID, Product ID, Kind Hero/Detail, File ID, URL, Caption, Sort, Public) and **Product Spec**
  (ID, Product ID, Name, Value, Sort), and **Description** and **Good For** columns at the end of Product (extend the
  Product Table over them if you like). Nothing else changes. If a column is missing later, the same button adds just it.
  - Images: photos are made smaller (longest side 1600 px, JPEG) and uploaded to the Drive folder **FTBS Product Images**
    (its ID is kept in Setting → Product Image Folder; an admin who can't add to it gets their own folder). Each file is
    shared "anyone with the link can view" so a catalog can use the **URL** column (`https://lh3.googleusercontent.com/d/<File ID>`,
    add `=w800` for a width). If your Google Workspace blocks link sharing, Public is **No** and the app shows the image
    through Drive instead; ask the Workspace admin to allow it before building a public catalog.
    One hero per product (replacing it moves the old file to Drive's trash); detail images keep the order of Sort.
    Deleting an image removes its row and trashes its file (restorable in Drive for 30 days).
  - Description: free text (up to 3,000 characters, line breaks kept) in Product → Description.
  - Specification: one row per line, in order; lines can be added, removed and reordered, names are suggested from
    other products.
  - Good for: tags picked from Setting → **Good For Options** (comma separated, shared by all products); a use typed new
    on a product is added there when you save. Saved on the product as "Daily journaling, Mind refreshment".
    **Edit list** shows a ✕ on each use: deleting one takes it off the list and off every product that has it
    (after a confirmation that says how many products use it). Untick a use to take it off just this product.
- **Daily log** (Daily page). The first time, **Set up the daily log** adds the tabs **Daily Highlight** (Date, Highlight,
  Updated At: one row per day) and **Petty Cash** (ID, Date, Type, Description, Amount, Created At). Nothing else changes.
  - Highlight: free text (up to 3,000 characters, line breaks kept), one per day. Clearing it and saving removes the day's row.
    If another admin changed the same day meanwhile, the save stops and shows their text; saving again replaces it.
  - Petty cash: **Spend** is money paid out of the petty cash (bubble wrap, shipping…), **Top-up** is money put in. Amount is always
    positive. Cash in the box = all top-ups − all spends up to that day, so start with a Top-up of what is in the box.
  - Spends count in the monthly report as **Petty cash** under OPEX & expenses, in the period they are dated (Report tab column
    **Petty Cash**); top-ups don't. Petty cash dated in a closed month can't be added, changed or deleted in the app; highlights can.
    Don't also type petty cash spends into the report's Packaging cost, or they count twice.
- **Shipping** (WhatsApp orders). Rates come from RajaOngkir (Komerce) through a small Cloudflare Worker that keeps the API key
  (`worker/shipping-proxy.js`, deploy steps in `worker/README.md`). The Worker only answers this site, and only people whose
  Google account can open the Operations sheet.
  - The first time, Settings → **Set up shipping** adds **Courier**, **Shipping Fee** and **Shipping Cost** to Order (before Note),
    **Destination** and **Destination ID** to Customer (before Platform), **Weight (g)** to Product (before Stock), and the Setting rows
    **Shipping Proxy URL**, **Shipping Origin ID** / **Shipping Origin** (picked with Ship from), **Couriers** (codes joined with
    ":", all of RajaOngkir's free-plan couriers to start), **Packaging Weight** (100 g) and **WhatsApp Message Footer** (optional
    text at the end of Copy for WhatsApp, e.g. the bank account). Type each product's weight on the same card.
  - New order, platform WhatsApp: search the destination (a repeat customer's last one is filled in), the weight is the products'
    weights × qty + packaging (can be typed over), **Check rates** asks every courier at once (7 per RajaOngkir request, so 17
    couriers use 3 of the plan's daily requests; a search uses 1), cheapest first. Pick one, or type the shipping yourself.
    **Customer pays for shipping** starts at the courier cost; **Free shipping** makes it 0. Totals show Items + Shipping =
    **Total to collect**.
  - Saved on the order's first line: Courier (e.g. "JNE REG"), Shipping Fee (what the customer paid) and Shipping Cost (what the
    courier costs); the destination is saved on the customer. The edit page can change them.
  - Money: shipping passes through: it isn't a sale and pays no platform fee. Shipping Cost − Shipping Fee is the
    **Shipping subsidy**: an expense in the monthly report (Report tab column **Shipping Subsidy**), taken off the WhatsApp
    disbursement and shown on the dashboard.
- Columns are matched by **header name**. You can move columns, but don't rename the headers.
- Delete removes the row from the Order tab. Use the sheet's version history to recover it.

## Code structure
Plain HTML, CSS and native JavaScript modules: no build step, no dependencies.

```
*.html             one file per page: <body data-page="…">, the page's own markup, and two tags:
                   css/app.css and js/main.js
js/main.js         entry point of every page: mounts the shared components, checks sign-in
                   (and the admin password), loads the sheet, then runs js/pages/<page>.js
js/core/           no markup: config (tabs, pages, nav), format, dates, session, auth, sheets (API),
                   data (reads the tabs), orders and stock (writes), daily (highlight, petty cash), drive (product images),
                   shipping (RajaOngkir through the proxy, set up, weights, WhatsApp message),
                   content (images / specs / uses), page-lock, dom, ui
js/components/     reusable UI as plain functions: header, footer, shell (overlay, toast, sign-in bar),
                   title-bar, period-picker, segmented, kpi-tiles, bar-list, trend-chart, order-card,
                   lock-screen, datalists, icons
js/pages/          one module per page; may export init(), render() and refresh()
css/app.css        entry stylesheet: imports css/base, css/components and css/pages in cascade order
lock.js            made by scripts/make-lock.mjs from .env (admin password check)
worker/            the shipping proxy (Cloudflare Worker) and how to deploy it
```

- **Buttons** use `data-action="name"`; a page registers what each name does with `actions({ name: fn })`
  (`js/core/dom.js`). There are no inline `onclick` handlers.
- **Title rows** are declared in the markup and built by `js/components/title-bar.js`:
  `<div data-component="title-bar" data-title="Products" data-actions="refresh lock"></div>`.
- **New page**: add `foo.html` (copy one, set `data-page="foo"`), `js/pages/foo.js`, and an entry in
  `PAGES` (and `NAV` or `ADMIN_NAV`) in `js/core/config.js`.

### Running it locally
Modules don't load from `file://`. Serve the folder, e.g. `python3 -m http.server 8000`, and open
`http://localhost:8000/`. Google sign-in only works on origins allowed for the OAuth client
(add `http://localhost:8000` in Google Cloud if you need it).

## Publishing changes
Commit and push; GitHub Pages serves the new files within a minute or two. Files are not versioned, so a browser
may keep a cached copy for up to about 10 minutes (GitHub Pages' cache time). If a page looks old or broken
right after a push, reload it with a hard refresh (Ctrl/Cmd + Shift + R).
