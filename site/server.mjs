import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/index.html', 'text/html; charset=utf-8'],
  ['/style.css', 'text/css; charset=utf-8'],
  ['/modelo.js', 'text/javascript; charset=utf-8'],
  ['/esp-serial.js', 'text/javascript; charset=utf-8'],
  ['/apresentacao.html', 'text/html; charset=utf-8'],
  ['/styles.css', 'text/css; charset=utf-8'],
  ['/app.js', 'text/javascript; charset=utf-8'],
  ['/simulador.js', 'text/javascript; charset=utf-8'],
  ['/serial.js', 'text/javascript; charset=utf-8'],
  ['/fotos/frente.jpeg', 'image/jpeg'],
  ['/fotos/perspectiva.jpeg', 'image/jpeg'],
  ['/fotos/ventilacao.jpeg', 'image/jpeg'],
  ['/fotos/traseira.jpeg', 'image/jpeg'],
]);
const port = Number(process.env.AIRSENSE_PORT ?? 4173);

createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const path = request.url.split('?')[0];
  const file = path === '/' ? '/index.html' : path;
  const contentType = files.get(file);
  if (!contentType) {
    response.writeHead(404).end();
    return;
  }

  try {
    const content = await readFile(new URL(`.${file}`, import.meta.url));
    response.writeHead(200, { 'Content-Type': contentType, 'Content-Length': content.length });
    response.end(request.method === 'GET' ? content : undefined);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`AirSense aberto em http://localhost:${port}`);
});
