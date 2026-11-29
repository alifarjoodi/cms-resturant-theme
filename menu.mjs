const published = { 'where[_status][equals]': 'published' };
const order = (a, b) => {
  const delta = (a.menuOrder ?? 0) - (b.menuOrder ?? 0);
  const left = String(a.menuSourceId ?? a.id), right = String(b.menuSourceId ?? b.id);
  return delta || (left < right ? -1 : left > right ? 1 : 0);
};
const idOf = (value) => String(value?.id ?? value ?? '');

async function list(read, path, query) {
  const docs = [];
  for (let page = 1; ; page++) {
    const result = await read(path, { limit: 100, ...query, page });
    docs.push(...result.docs);
    if (!result.hasNextPage) return docs;
  }
}

export async function loadMenu(read) {
  const site = await read('site');
  if (site.type !== 'store' || !site.store?.currency) throw new Error('The CMS site must be a store with a currency');
  const locale = site.defaultLocale;
  const result = { locale, currency: site.store.currency, groups: [] };
  const home = site.themeRuntime?.bindings?.home?.id;
  let cafe = false;
  if (home) {
    const [page] = (await read('pages', {
      'where[id][equals]': home, ...published, locale, fallbackLocale: false, depth: 1, limit: 1,
    })).docs;
    if (!page?.layout?.some((block) => block.blockType === 'productGrid' && block.mode === 'cafe')) return result;
    cafe = true;
  }
  const [products, definitions] = await Promise.all([
    list(read, 'products', { ...published, locale, depth: 1, sort: 'id', ...(cafe && { 'where[menuSourceSystem][equals]': 'biza_miz' }) }),
    read('taxonomy-definitions', { 'where[key][equals]': 'cafe_menu_category', locale, depth: 0, limit: 1 }),
  ]);
  const taxonomy = definitions.docs[0];
  const terms = taxonomy ? await list(read, 'taxonomy-terms', { 'where[taxonomy][equals]': taxonomy.id, locale, depth: 0, sort: 'id' }) : [];
  const categories = new Map(terms.sort(order).map((term) => [idOf(term), { name: term.name, items: [] }]));
  const other = { name: locale === 'fa' ? 'منو' : 'Menu', items: [] };
  for (const product of products.sort(order)) {
    const ids = new Set((product.terms ?? []).map(idOf).filter((id) => categories.has(id)));
    if (!ids.size) other.items.push(product);
    for (const id of ids) categories.get(id).items.push(product);
  }
  result.groups = [...categories.values(), other].filter(({ items }) => items.length);
  return result;
}

const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function formatPrice(price, currency, locale) {
  if (!Number.isSafeInteger(price)) return '';
  const fa = locale === 'fa';
  const units = { IRT: ['Toman', 'تومان', 0], IRR: ['IRR', 'ریال', 0], USD: ['$', 'دلار', 2], EUR: ['€', 'یورو', 2] };
  if (!Object.hasOwn(units, currency)) throw new Error('Unsupported store currency');
  const [en, persian, digits] = units[currency];
  const amount = new Intl.NumberFormat(fa ? 'fa-IR' : 'en', { minimumFractionDigits: digits }).format(price / 10 ** digits);
  return !fa && digits ? `${en}${amount}` : `${amount} ${fa ? persian : en}`;
}

function availability(product, fa) {
  const { menuAvailability: state, trackInventory, inventory } = product;
  if (state === 'sold_out') return fa ? 'ناموجود' : 'Sold out';
  if ((state && state !== 'available') || (trackInventory && (!Number.isSafeInteger(inventory) || inventory < 0))) return fa ? 'غیرقابل عرضه' : 'Unavailable';
  if (trackInventory && inventory === 0) return fa ? 'ناموجود' : 'Sold out';
  return '';
}

export function renderMenu({ groups = [], locale, currency, error }) {
  const fa = locale === 'fa';
  if (!groups.length) {
    const message = error ? (fa ? 'در حال حاضر منو در دسترس نیست.' : 'The menu is temporarily unavailable.') : (fa ? 'هنوز منویی منتشر نشده است.' : 'No menu is published yet.');
    return `<p class="menu-item-desc" lang="${fa ? 'fa' : 'en'}" dir="auto">${message}</p>`;
  }
  const columns = groups.map(({ name, items }) => `<div class="menu-category" lang="${fa ? 'fa' : 'en'}">
    <div class="menu-category-header"><div class="section-badge">${fa ? 'منوی' : 'Restaurant'} <span>${fa ? 'رستوران' : 'Menu'}</span></div>
    <h2 class="menu-category-title" dir="auto">${escape(name)}</h2></div>
    <ul class="menu-list">${items.map((product) => {
      const details = [product.summary, availability(product, fa)].filter(Boolean).join(' · ');
      return `<li class="menu-item"><div class="menu-item-top"><h3 class="menu-item-name" dir="auto">${escape(product.title)}</h3>
      <span class="menu-item-price" dir="auto">${escape(formatPrice(product.price, currency, locale))}</span></div>
      <p class="menu-item-desc" dir="auto">${escape(details)}</p></li>`;
    }).join('')}</ul></div>`);
  const rows = [];
  for (let i = 0; i < columns.length; i += 2) rows.push(`<div class="menu-grid-row">${columns.slice(i, i + 2).join('')}</div>`);
  return rows.join('\n');
}
