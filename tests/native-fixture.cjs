const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const outputPath = process.argv[2];
const configPath = path.join(process.env.LOCALAPPDATA, 'FastDownload', 'native-host.json');
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => { body += chunk; });
  request.on('end', () => {
    const authorized = request.headers.authorization === `Bearer ${config.bridgeToken}`;
    if (request.url === '/health') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ ok: authorized }));
      return;
    }
    if (request.url === '/tasks' && request.method === 'POST' && authorized) {
      fs.writeFileSync(outputPath, JSON.stringify({ body: JSON.parse(body), argv: process.argv }, null, 2));
      response.writeHead(201, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ ok: true, task: { id: 'native-fixture', filename: 'native-test.bin', status: 'queued' } }));
      setTimeout(() => { server.close(() => process.exit(0)); }, 150);
      return;
    }
    response.writeHead(401, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ ok: false }));
  });
});
server.listen(config.bridgePort, '127.0.0.1');
