// PROTOTYPE check for `@placeholder` on the server. Reads a streamed page and
// prints, per piece, when it came and what is in it.
//   node wire.mjs http://localhost:4391/placeholder
// The `accept` header matters: without it the Node dev plugin serves index.html.
const url = process.argv[2];
const start = Date.now();
const response = await fetch(url, { headers: { accept: 'text/html' } });
const reader = response.body.getReader();
const decoder = new TextDecoder();
let n = 0;
for (;;) {
  const { done, value } = await reader.read();
  if (done) break;
  const text = decoder.decode(value, { stream: true });
  const at = ((Date.now() - start) / 1000).toFixed(2);
  const loading = [...text.matchAll(/Loading (\w+)…/g)].map((m) => m[1]);
  const content = [...text.matchAll(/(\w+): (dry|here)/g)].map((m) => m[1]);
  const blocks = [...text.matchAll(/<template data-ngs="(d\d+)"/g)].map((m) => m[1]);
  console.log(
    `#${n++} +${at}s ${text.length}b  placeholders=[${loading.join(',')}] content=[${[...new Set(content)].join(',')}] templates=[${blocks.join(',')}]${text.includes('"done":true') ? ' done' : ''}`,
  );
  if (process.env.DUMP) console.log(text);
}
