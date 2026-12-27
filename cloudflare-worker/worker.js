const MAX_BYTES = 5 * 1024 * 1024;
const MIN_BYTES = 20;
const TTL_DAYS = 7;
const TTL_SEC = TTL_DAYS * 86400;
const ID_RE = /^[A-Za-z0-9_-]{6,16}$/;
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function isAllowedOrigin(origin) {
  if (!origin) return false;
  if (
    origin === 'https://sammkanser-ops.github.io' ||
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin === 'capacitor://localhost'
  ) {
    return true;
  }
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

function corsHeaders(origin, allowAnyGet = false) {
  const acao = allowAnyGet
    ? '*'
    : (isAllowedOrigin(origin) ? origin : 'https://sammkanser-ops.github.io');
  return {
    'Access-Control-Allow-Origin': acao,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function jsonResp(body, status, origin, allowAnyGet = false, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(origin, allowAnyGet),
      ...extra,
    },
  });
}

async function readBodyLim(stream, max) {
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        try { await reader.cancel(); } catch (_) {}
        throw new Error('TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch (_) {}
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

function genId(len = 8) {
  const limit = 256 - (256 % B62.length);
  let id = '';
  const buf = new Uint8Array(len * 2);
  while (id.length < len) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && id.length < len; i++) {
      if (buf[i] < limit) id += B62[buf[i] % B62.length];
    }
  }
  return id;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin, url.pathname.startsWith('/s/')) });
    }

    if (method === 'GET' && url.pathname === '/health') {
      return jsonResp({ ok: true, ttlDays: TTL_DAYS, maxBytes: MAX_BYTES }, 200, origin, true, { 'Cache-Control': 'no-store' });
    }

    if (method === 'POST' && url.pathname === '/s') {
      if (!isAllowedOrigin(origin)) {
        console.log(JSON.stringify({ event: 'share_reject_origin', origin }));
        return jsonResp({ error: 'Origen no permitido' }, 403, origin);
      }

      const cl = request.headers.get('Content-Length');
      if (cl && /^\d+$/.test(cl) && Number(cl) > MAX_BYTES) {
        return jsonResp({ error: 'El proyecto supera el límite de 5 MB' }, 413, origin);
      }

      let bytes;
      try {
        bytes = await readBodyLim(request.body, MAX_BYTES);
      } catch (e) {
        if (e && e.message === 'TOO_LARGE') {
          return jsonResp({ error: 'El proyecto supera el límite de 5 MB' }, 413, origin);
        }
        console.error(JSON.stringify({ event: 'share_read_error', error: String(e) }));
        return jsonResp({ error: 'No se pudo leer el archivo' }, 400, origin);
      }

      if (bytes.byteLength < MIN_BYTES || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
        return jsonResp({ error: 'Formato .knts comprimido inválido' }, 400, origin);
      }

      try {
        let id = '';
        for (let attempt = 0; attempt < 3; attempt++) {
          const cand = genId(8);
          const existing = await env.LINKS.get(cand);
          if (!existing) { id = cand; break; }
        }
        if (!id) return jsonResp({ error: 'Intenta de nuevo' }, 503, origin);

        await env.LINKS.put(id, bytes, { expirationTtl: TTL_SEC });
        console.log(JSON.stringify({ event: 'share_create', id, bytes: bytes.byteLength, ttlDays: TTL_DAYS }));
        return jsonResp({ id, ttlDays: TTL_DAYS }, 201, origin, false, { 'Cache-Control': 'no-store' });
      } catch (e) {
        console.error(JSON.stringify({ event: 'share_store_error', error: String(e) }));
        return jsonResp({ error: 'Error al guardar el link' }, 500, origin);
      }
    }

    if (method === 'GET' && url.pathname.startsWith('/s/')) {
      const id = url.pathname.slice(3);
      if (!ID_RE.test(id)) {
        return jsonResp({ error: 'Código inválido' }, 400, origin, true, { 'Cache-Control': 'no-store' });
      }
      try {
        const data = await env.LINKS.get(id, 'arrayBuffer');
        if (!data) {
          return jsonResp({ error: 'Link vencido o inexistente' }, 404, origin, true, { 'Cache-Control': 'no-store' });
        }
        return new Response(data, {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Cache-Control': 'public, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
            'Access-Control-Allow-Origin': '*',
          },
        });
      } catch (e) {
        console.error(JSON.stringify({ event: 'share_get_error', id, error: String(e) }));
        return jsonResp({ error: 'Error al leer el link' }, 500, origin, true, { 'Cache-Control': 'no-store' });
      }
    }

    return jsonResp({ error: 'No encontrado' }, 404, origin, true);
  },
};
