const assert = require('assert');
const { createServer } = require('../index');

(async () => {
  const server = await createServer();
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const response = await fetch(`${baseUrl}/`);
  const html = await response.text();

  assert.strictEqual(response.status, 200);
  assert.ok(html.includes('Nova Store'));

  server.close();
  console.log('Basic app smoke test passed.');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
