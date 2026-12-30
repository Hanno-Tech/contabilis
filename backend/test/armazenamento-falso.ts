import { createServer } from 'node:http';
import { createServer as createTcp, type AddressInfo } from 'node:net';

/** Servidor S3 mínimo, em memória: gravar sem sobrescrever, consultar, ler e apagar. */
export async function subirArmazenamento() {
  const objetos = new Map<string, Buffer>();
  const srv = createServer((req, res) => {
    const chave = new URL(req.url!, 'http://x').pathname;
    const partes: Buffer[] = [];
    req.on('data', (d) => partes.push(d));
    req.on('end', () => {
      const o = objetos.get(chave);
      if (req.method === 'PUT') {
        if (o && req.headers['if-none-match'] === '*') return res.writeHead(412).end();
        objetos.set(chave, Buffer.concat(partes));
        return res.writeHead(200).end();
      }
      if (req.method === 'DELETE') {
        objetos.delete(chave);
        return res.writeHead(204).end();
      }
      if (!o) return res.writeHead(404).end();
      const ate = /bytes=0-(\d+)/.exec(req.headers.range ?? '')?.[1];
      const corpo = ate ? o.subarray(0, Number(ate) + 1) : o;
      res.writeHead(ate ? 206 : 200, { 'content-length': corpo.length });
      res.end(req.method === 'HEAD' ? undefined : corpo);
    });
  }).listen(0, '127.0.0.1');
  await new Promise((ok) => srv.once('listening', ok));
  srv.unref(); // não segura o processo no fim dos testes
  srv.on('connection', (c) => c.unref());
  process.env.R2_ENDPOINT = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  process.env.R2_BUCKET = 'teste';
  process.env.R2_ACCESS_KEY_ID = 'x';
  process.env.R2_SECRET_ACCESS_KEY = 'y';
  return objetos;
}

/** clamd falso: acusa vírus quando o conteúdo tem a palavra VIRUS. */
export async function subirAntivirus() {
  const srv = createTcp((s) => {
    let tudo = Buffer.alloc(0);
    s.on('error', () => undefined);
    s.on('data', (d) => {
      tudo = Buffer.concat([tudo, d]);
      if (tudo.subarray(-4).equals(Buffer.alloc(4))) s.end(tudo.includes('VIRUS') ? 'stream: Teste FOUND\0' : 'stream: OK\0');
    });
  }).listen(0, '127.0.0.1');
  await new Promise((ok) => srv.once('listening', ok));
  srv.unref();
  return `127.0.0.1:${(srv.address() as AddressInfo).port}`;
}
