/**
 * Ambiente dos testes. Importe ANTES de qualquer módulo de `src/`: é aqui que o
 * DATABASE_URL passa a apontar para um banco descartável.
 *
 * Cada arquivo de teste cria um banco próprio e o apaga no fim. O servidor vem
 * de TEST_DATABASE_URL e precisa ser desta máquina — nunca o do `.env`.
 */
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after } from 'node:test';
import pg from 'pg';
import { ehBancoLocal } from '../src/lib/banco-local.js';
import { migrar } from '../src/db/migrador.js';

const servidor = process.env.TEST_DATABASE_URL;
if (!servidor) throw new Error('Defina TEST_DATABASE_URL (veja "Testes" no README).');
if (!ehBancoLocal(servidor)) throw new Error('TEST_DATABASE_URL precisa ser um banco desta máquina.');

const nome = `contabilis_teste_${randomBytes(6).toString('hex')}`;
const url = new URL(servidor);
url.pathname = `/${nome}`;
export const urlBanco = url.toString();

process.env.DATABASE_URL = urlBanco;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'segredo-de-teste';
delete process.env.DATABASE_SSL;
// Nada de fora: e-mail fica em memória e arquivos só existem para quem os configurar no teste.
process.env.SMTP_URL = 'teste';
process.env.EMAIL_REMETENTE = 'teste@exemplo.com';
process.env.APP_URL = 'https://app.exemplo';
for (const k of ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'CLAMAV_HOST', 'PORTAL_SEM_ANTIVIRUS']) process.env[k] = '';

async function noServidor(comando: string) {
  const cliente = new pg.Client({ connectionString: servidor });
  await cliente.connect();
  await cliente.query(comando);
  await cliente.end();
}

await noServidor(`CREATE DATABASE ${nome}`);

let http: Server | undefined;
after(async () => {
  http?.closeAllConnections();
  http?.close();
  const { closeDb } = await import('../src/db/index.js');
  await closeDb();
  await noServidor(`DROP DATABASE ${nome} WITH (FORCE)`);
});

export { migrar };

/** Sobe a API em uma porta livre e devolve um cliente HTTP com sessão. */
export async function subirApi() {
  const { createApp } = await import('../src/app.js');
  const { signToken } = await import('../src/lib/jwt.js');
  http = createApp().listen(0, '127.0.0.1');
  await new Promise((ok) => http!.once('listening', ok));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api`;

  return Object.assign(chamar, { base });

  async function chamar(usuarioId: string | null, metodo: string, rota: string, corpo?: unknown) {
    const res = await fetch(base + rota, {
      method: metodo,
      headers: {
        ...(usuarioId ? { Authorization: `Bearer ${signToken({ id: usuarioId, username: 'x', name: 'x' })}` } : {}),
        ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const texto = await res.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, corpo: (texto ? JSON.parse(texto) : null) as any };
  };
}

/** Roda um comando de `src/db/` no banco de teste. */
export function comando(script: string, args: string[] = [], env: NodeJS.ProcessEnv = {}) {
  return new Promise<{ codigo: number; saida: string }>((ok) => {
    execFile(
      process.execPath,
      ['--import', 'tsx', `src/db/${script}.ts`, ...args],
      { env: { ...process.env, ...env } },
      (err, stdout, stderr) => ok({ codigo: err ? Number(err.code) || 1 : 0, saida: stdout + stderr }),
    );
  });
}
