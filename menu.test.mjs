import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMenu, renderMenu } from './menu.mjs';

test('a published bound café page loads paginated, POS-ordered categories and products', async () => {
  const menu = await loadMenu(async (path, params) => {
    if (path === 'site') return { type: 'store', defaultLocale: 'en', store: { currency: 'USD' }, themeRuntime: { bindings: { home: { id: 'home-id' } } } };
    if (path === 'pages') {
      assert.equal(params['where[id][equals]'], 'home-id');
      assert.equal(params['where[_status][equals]'], 'published');
      return { docs: [{ layout: [{ blockType: 'productGrid', mode: 'cafe' }] }] };
    }
    if (path === 'taxonomy-definitions') return { docs: [{ id: 'cafe-tax' }] };
    if (path === 'taxonomy-terms') {
      assert.equal(params['where[taxonomy][equals]'], 'cafe-tax');
      return { docs: [{ id: 'b', name: 'Mains', menuOrder: 2 }, { id: 'a', name: 'Drinks', menuOrder: 1 }] };
    }
    assert.equal(path, 'products');
    assert.equal(params['where[_status][equals]'], 'published');
    assert.equal(params['where[menuSourceSystem][equals]'], 'biza_miz');
    return params.page === 1
      ? { docs: [{ title: 'Soda', menuOrder: 2, terms: ['a'] }, { title: 'Rice', terms: ['b'] }], hasNextPage: true }
      : { docs: [{ title: '<Tea>', price: 1250, menuOrder: 1, terms: [{ id: 'a' }], trackInventory: true, inventory: 0 }] };
  });
  assert.deepEqual(menu.groups.map(({ name, items }) => [name, ...items.map(({ title }) => title)]), [['Drinks', '<Tea>', 'Soda'], ['Mains', 'Rice']]);
  const html = renderMenu(menu);
  assert.match(html, /&lt;Tea&gt;/);
  assert.match(html, /\$12\.50/);
  assert.match(html, /Sold out/);
  assert.equal((html.match(/class="menu-grid-row"/g) ?? []).length, 1);
});

test('a bound page without a café grid does not fall back to other products', async () => {
  const menu = await loadMenu(async (path) => {
    if (path === 'site') return { type: 'store', defaultLocale: 'fa', store: { currency: 'IRT' }, themeRuntime: { bindings: { home: { id: '1' } } } };
    assert.equal(path, 'pages');
    return { docs: [{ layout: [] }] };
  });
  assert.deepEqual(menu.groups, []);
  assert.match(renderMenu(menu), /هنوز منویی منتشر نشده است/);
});
