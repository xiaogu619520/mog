const originalFetch = globalThis.fetch?.bind(globalThis);

function isObject(value) {
  return value !== null && typeof value === 'object';
}

function tryParseJson(value) {
  if (typeof value !== 'string') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function getUrlString(input) {
  if (typeof input === 'string') return input;
  if (input && typeof input.url === 'string') return input.url;
  return null;
}

function shouldPatchNai(urlString, body) {
  if (!urlString || !isObject(body)) return false;
  let host = '';
  let pathname = '';
  try {
    const u = new URL(urlString, globalThis.location?.href);
    host = u.hostname || '';
    pathname = u.pathname || '';
  } catch {
    return false;
  }
  const hostHit = host.includes('nai.yousebaby.com');
  const pathHit = pathname.endsWith('/v1/chat/completions') || pathname.endsWith('/generate');
  const model = typeof body.model === 'string' ? body.model : '';
  const modelHit = model.startsWith('nai-diffusion-') || model.startsWith('nai-');
  return (hostHit && pathHit) || (pathHit && modelHit);
}

function normalizeImageSize(body) {
  const allowed = new Set(['832:1216', '1216:832', '1024:1024']);
  const getDomSize = () => {
    if (typeof document === 'undefined') return null;
    const widthEl = document.querySelector('#other-width') ?? document.querySelector('.other-width');
    const heightEl = document.querySelector('#other-height') ?? document.querySelector('.other-height');
    const width = Number.parseInt(widthEl?.value ?? '', 10);
    const height = Number.parseInt(heightEl?.value ?? '', 10);
    if (!Number.isFinite(width) || !Number.isFinite(height)) return null;
    return `${width}:${height}`;
  };

  const normalizeSizeString = (value) => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    const match = trimmed.match(/^\s*(\d+)\s*([:*xX])\s*(\d+)\s*$/);
    if (match) return `${match[1]}:${match[3]}`;
    return trimmed;
  };

  const normalizedSize = normalizeSizeString(body.size) ?? normalizeSizeString(body.image_size);

  let size = normalizedSize ?? null;

  if (Number.isFinite(body.width) && Number.isFinite(body.height)) {
    size = `${Math.trunc(body.width)}:${Math.trunc(body.height)}`;
  }

  if (!size) size = getDomSize();

  if (!size) return body;

  if (!allowed.has(size)) {
    delete body.size;
    delete body.image_size;
    return body;
  }

  body.size = size;
  body.image_size = size;

  return body;
}

function normalizePromptInlineSize(body) {
  if (!Array.isArray(body.messages)) return body;
  for (let i = body.messages.length - 1; i >= 0; i--) {
    const m = body.messages[i];
    if (m && m.role === 'user' && typeof m.content === 'string') {
      m.content = m.content.replace(/(\b\d{2,5})\s*[xX]\s*(\d{2,5}\b)/g, '$1:$2');
      break;
    }
  }
  return body;
}

function normalizeNegativePrompt(body) {
  if (!Array.isArray(body.messages)) return body;

  const userMsgIndex = (() => {
    for (let i = body.messages.length - 1; i >= 0; i--) {
      const m = body.messages[i];
      if (m && m.role === 'user' && typeof m.content === 'string') return i;
    }
    return -1;
  })();
  if (userMsgIndex < 0) return body;

  const content = body.messages[userMsgIndex].content;
  const marker = ' --negative ';
  const markerNoSpace = '--negative';

  if (typeof body.negative_prompt === 'string' && body.negative_prompt.trim()) {
    if (content.includes(marker) || content.includes(markerNoSpace)) {
      body.messages[userMsgIndex].content = content
        .replace(marker, ' ')
        .replace(markerNoSpace, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }
    return body;
  }

  const idx = content.includes(marker) ? content.indexOf(marker) : content.indexOf(markerNoSpace);
  if (idx < 0) return body;

  const splitAt = content.includes(marker) ? idx + marker.length : idx + markerNoSpace.length;
  const positive = content.slice(0, idx).trim();
  const negative = content.slice(splitAt).trim();

  if (positive) body.messages[userMsgIndex].content = positive;
  if (negative) body.negative_prompt = negative;

  return body;
}

if (typeof originalFetch === 'function') {
  globalThis.fetch = async (input, init) => {
    try {
      const urlString = getUrlString(input);
      const body = tryParseJson(init?.body);
      if (shouldPatchNai(urlString, body)) {
        const u = new URL(urlString, globalThis.location?.href);
        if (u.pathname.endsWith('/generate')) {
          const updated = normalizeImageSize(normalizePromptInlineSize(normalizeNegativePrompt(body)));
          const lastUser = Array.isArray(updated.messages)
            ? [...updated.messages].reverse().find((m) => m && m.role === 'user' && typeof m.content === 'string')
            : null;
          const prompt = lastUser?.content ?? '';
          const parameters = {};
          if (typeof updated.size === 'string' && updated.size.trim()) parameters.image_size = updated.size.trim();
          if (typeof updated.image_size === 'string' && updated.image_size.trim()) parameters.image_size = updated.image_size.trim();
          if (typeof updated.negative_prompt === 'string' && updated.negative_prompt.trim())
            parameters.negative_prompt = updated.negative_prompt.trim();
          if (typeof updated.sampler === 'string' && updated.sampler.trim()) parameters.sampler = updated.sampler.trim();

          const generatePayload = {
            input: prompt,
            model: typeof updated.model === 'string' ? updated.model : undefined,
            action: 'generate',
            parameters,
          };

          const resp = await originalFetch(input, { ...init, body: JSON.stringify(generatePayload) });
          let json = null;
          try {
            json = await resp.clone().json();
          } catch {}
          const fullUrl = typeof json?.full_url === 'string' ? json.full_url : null;
          const relUrl = typeof json?.url === 'string' ? json.url : null;
          const resolvedUrl =
            fullUrl || (relUrl ? new URL(relUrl, `${u.origin}/`).toString() : null);
          if (resolvedUrl) {
            const wrapped = { data: [{ url: resolvedUrl }] };
            return new Response(JSON.stringify(wrapped), {
              status: resp.status,
              statusText: resp.statusText,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return resp;
        }

        const updated = normalizeImageSize(normalizePromptInlineSize(normalizeNegativePrompt(body)));
        return originalFetch(input, { ...init, body: JSON.stringify(updated) });
      }
    } catch {}
    return originalFetch(input, init);
  };
}
