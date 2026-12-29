/** Aplica as migrations pendentes no banco de `DATABASE_URL`. Uso: `npm run db:migrate` */
import 'dotenv/config';
import { migrar } from './migrador.js';

async function run() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definido (verifique o .env).');
  await migrar(url);
}

run().catch((err) => {
  console.error('Falha nas migrations:', err);
  process.exitCode = 1;
});
