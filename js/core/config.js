/* App configuration. */

/* OAuth Client ID (Google Cloud → Google Auth Platform → Clients). Public by design:
 * it only works on the website addresses you allowed there (https://ops.filltheblankspace.com, plus http://localhost:8000 for testing). */
export const CLIENT_ID = '511436192430-hk277ji2j1r6skkipop55ecg8co00eui.apps.googleusercontent.com';
export const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
/* asked only when someone first adds a product image: Drive "files this app created", never any other Drive file */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
/* the sheet suggested on the sign-in page (the admin can paste another one) */
export const DEFAULT_SHEET = '1LnK6VHUF5ka1GKlLfDOqO9WUCtnSimMNd-6OtiA2Du4';

/* sheet tabs and the columns the app needs in each (matched by header text) */
export const T = { order: 'Order', voucher: 'Voucher', cust: 'Customer', prod: 'Product', price: 'Product Pricing', set: 'Setting' };
export const NEED = {
  'Order': ['ID', 'Date', 'Time', 'Platform', 'Customer ID', 'Product ID', 'Qty', 'Unit Price', 'Total Price',
            'Voucher Code', 'Discount Amount', 'Total Price After Discount', 'Note', 'E-Commerce Cut'],
  'Voucher': ['Code', 'Discount Type', 'Value', 'Status'],
  'Customer': ['ID', 'Name', 'Phone', 'Platform', 'Created Date'],
  'Product': ['ID', 'Name', 'COGS', 'Stock'],
  'Product Pricing': ['Product ID', 'Platform', 'Price', 'Status'],
  'Setting': ['Config', 'Value'],
};
/* number formats applied to cells the app writes */
export const FMT = {
  date: { type: 'DATE', pattern: 'dd/mm/yyyy' },
  time: { type: 'TIME', pattern: 'hh:mm' },
  rp: { type: 'CURRENCY', pattern: '"Rp"#,##0' },
};
export const LOW_STOCK = 20;

/* optional tab made by the Reports page: one row per month (figures, Open/Closed). Not required to use the app. */
export const REPORT_TAB = 'Report';
/* optional package tabs: a package = Package row + its contents (Product Package) + its price per platform (Package Pricing) */
export const PKG = { pkg: 'Package', items: 'Product Package', price: 'Package Pricing' };
/* optional tab of returns: one row per return (refund or replacement) of an order line, or of one product in a package line */
export const RET_TAB = 'Returned';
/* optional product content tabs (made by "Set up product content" on a product page):
 * Product Image: one row per image (Kind Hero / Detail; the file is in the Drive folder named in Setting → Product Image Folder)
 * Product Spec:  one row per specification (Name: Value) of a product
 * plus Description and Good For columns on Product (uses, comma separated, picked from Setting → Good For Options) */
export const CONTENT = { img: 'Product Image', spec: 'Product Spec' };
export const CONTENT_HEADS = {
  'Product Image': ['ID', 'Product ID', 'Kind', 'File ID', 'URL', 'Caption', 'Sort', 'Public'],
  'Product Spec': ['ID', 'Product ID', 'Name', 'Value', 'Sort'],
};
export const DESC_COL = 'Description', GOOD_FOR_COL = 'Good For', GOOD_FOR_KEY = 'Good For Options', IMG_FOLDER_KEY = 'Product Image Folder';
export const IMG_FOLDER_NAME = 'FTBS Product Images';
/* pricing columns on Product (added by "Set up pricing" on a product page). A Type "Collab" product costs its
 * Collab Fee per unit sold (the partner paid production), any other product its COGS. Target Pcs and Overhead Share
 * decide how much of Setting → Overhead Cost each unit carries; new products start with the defaults of their type. */
export const PRICING_COLS = { fee: 'Collab Fee', pcs: 'Target Pcs', share: 'Overhead Share' };
export const PRICING_DEFAULTS = { collab: { pcs: 120, share: 0.8 }, internal: { pcs: 90, share: 0.4 } };
export const COLLAB_TYPE = 'Collab';
/* shipping for WhatsApp orders (added by "Set up shipping" on the Settings page). Rates come from RajaOngkir (Komerce)
 * through a small proxy (worker/): the API key stays in the proxy, never in this page.
 * Order: Courier (e.g. "JNE REG"), Shipping Fee (what the customer pays), Shipping Cost (what you pay the courier),
 *   on the order's first line. Fee = Cost normally; Free shipping = Fee 0. Cost − Fee is the shipping subsidy (an expense).
 * Customer: the destination picked last time. Product: weight per unit in grams. */
export const SHIP_COLS = {
  order: { courier: 'Courier', fee: 'Shipping Fee', cost: 'Shipping Cost' },
  cust: { dest: 'Destination', destId: 'Destination ID' },
  prod: { weight: 'Weight (g)' },
};
export const SHIP_KEYS = { proxy: 'Shipping Proxy URL', origin: 'Shipping Origin ID', originLabel: 'Shipping Origin', couriers: 'Couriers',
  pack: 'Packaging Weight', footer: 'WhatsApp Message Footer' };
/* RajaOngkir's domestic couriers on the free (Starter) plan; "lion" needs Pro. Edit Setting → Couriers to change. */
export const DEFAULT_COURIERS = 'jne:jnt:sicepat:anteraja:pos:tiki:ninja:ide:sap:ncs:rex:rpx:sentral:star:wahana:dse:ray';
export const DEFAULT_PACK_G = 100;
export const SHIP_PLATFORM = 'WhatsApp';
/* optional daily log tabs (made by "Set up the daily log" on the Daily page):
 * Daily Highlight: one row per day, free text
 * Petty Cash:      one row per cash movement, Type Spend (an expense in the monthly report) or Top-up (cash put in) */
export const DAILY = { hl: 'Daily Highlight', cash: 'Petty Cash' };
export const DAILY_HEADS = {
  'Daily Highlight': ['Date', 'Highlight', 'Updated At'],
  'Petty Cash': ['ID', 'Date', 'Type', 'Description', 'Amount', 'Created At'],
};

/* every page: which nav item it highlights, whether it is behind the admin password, and its loading text */
export const PAGES = {
  index: { auth: false },
  dashboard: { nav: 'dashboard' },
  new: { nav: 'new' },
  daily: { nav: 'daily' },
  orders: { nav: 'orders' },
  edit: { nav: 'orders', loading: 'Opening order…' },
  returns: { nav: 'returns' },
  customers: { nav: 'customers' },
  customer: { nav: 'customers', loading: 'Opening customer…' },
  products: { nav: 'products', locked: true },
  product: { nav: 'products', locked: true },
  packages: { nav: 'packages', locked: true },
  vouchers: { nav: 'vouchers', locked: true },
  settings: { nav: 'settings', locked: true },
  report: { nav: 'report', locked: true, loading: 'Preparing the report…' },
};
export const NAV = [['dashboard', 'Dashboard'], ['new', 'New order'], ['daily', 'Daily'], ['orders', 'Orders'], ['returns', 'Returns'], ['customers', 'Customers']];
/* password-locked pages, grouped under the Admin menu */
export const ADMIN_NAV = [['products', 'Products'], ['packages', 'Packages'], ['vouchers', 'Vouchers'], ['report', 'Reports'], ['settings', 'Settings']];
