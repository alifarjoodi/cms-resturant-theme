import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { renderMenu, loadMenu } from './menu.mjs';

const template = await readFile(new URL('./index.html', import.meta.url), 'utf8');
const { ESHOBE_CMS_URL: cms, ESHOBE_API_KEY: key, ESHOBE_REVALIDATE_SECRET: secret } = process.env;
const slot = /<!-- cms-menu:start -->[\s\S]*?<!-- cms-menu:end -->/;

async function read(path, params) {
  const url = new URL(`/api/${path}`, cms);
  url.search = new URLSearchParams(params);
  const response = await fetch(url, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
    redirect: 'error', signal: AbortSignal.timeout(5000), cache: 'no-store',
  });
  if (!response.ok) throw new Error(`CMS ${path}: HTTP ${response.status}`);
  return response.json();
}

createServer(async (req, res) => {
  const path = (req.url ?? '').split('?')[0];
  const send = (status, type, body) => res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' }).end(body);
  try {
    if (path === '/api/revalidate' && req.method === 'POST') {
      const signature = req.headers['x-eshobe-signature'];
      if (!secret || !/^sha256=[0-9a-f]{64}$/i.test(signature ?? '')) return send(401, 'text/plain', 'Unauthorized');
      const hmac = createHmac('sha256', secret);
      let size = 0;
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > 65536) return send(413, 'text/plain', 'Payload too large');
        hmac.update(chunk);
      }
      if (!timingSafeEqual(hmac.digest(), Buffer.from(signature.slice(7), 'hex'))) return send(401, 'text/plain', 'Unauthorized');
      // SSR reads fresh data on every request, so there is no cache to purge.
      return send(200, 'application/json', '{"ok":true}');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain', 'Method not allowed');
    if (path === '/api/health') return send(200, 'application/json', '{"ok":true}');
    if (path === '/' || path === '/index.html') {
      res.setHeader('Cache-Control', 'no-store');
      if (!cms) return send(200, 'text/html; charset=utf-8', template);
      try {
        const menu = await loadMenu(read);
        return send(200, 'text/html; charset=utf-8', template.replace(slot, () => renderMenu(menu)));
      } catch (error) {
        console.error('Menu unavailable:', error.message);
        return send(503, 'text/html; charset=utf-8', template.replace(slot, renderMenu({ error: true, locale: process.env.ESHOBE_DEFAULT_LOCALE })));
      }
    }
    const extension = path.match(/^\/(?:styles?\.css|images\/[\w-]+\.(?:png|jpg))$/)?.[0].split('.').at(-1);
    if (extension) {
      const asset = await readFile(new URL(`.${path}`, import.meta.url)).catch(() => null);
      if (asset) return send(200, { css: 'text/css', jpg: 'image/jpeg', png: 'image/png' }[extension], asset);
    }
    return send(404, 'text/plain', 'Not found');
  } catch {
    return send(500, 'text/plain', 'Server error');
  }
}).listen(Number(process.env.PORT || 3000), '0.0.0.0');
