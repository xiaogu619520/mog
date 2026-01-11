globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input.url;
  console.log('stubFetch url=', url);
  console.log('stubFetch body=', init?.body);
  return new Response(JSON.stringify({ status: 'success', full_url: 'http://example.com/x.png' }), {
    headers: { 'Content-Type': 'application/json' },
  });
};

await import('../patches/nai-yousebaby-other-api.js');

const req1 = {
  model: 'nai-diffusion-4-5-full',
  messages: [{ role: 'user', content: 'girl 832x1216 --negative lowres' }],
  stream: false,
  size: '832x1216',
};
await fetch('https://nai.yousebaby.com/v1/chat/completions', { method: 'POST', body: JSON.stringify(req1) });

const req2 = {
  model: 'nai-diffusion-4-5-full',
  messages: [{ role: 'user', content: 'girl 832x1216 --negative lowres' }],
  stream: false,
  width: 832,
  height: 1216,
};
await fetch('https://nai.yousebaby.com/generate', { method: 'POST', body: JSON.stringify(req2) });

