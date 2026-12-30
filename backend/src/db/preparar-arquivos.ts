/** Cria o bucket local de arquivos. Uso: `npm run arquivos:preparar` */
import 'dotenv/config';
import { prepararBucket } from '../lib/armazenamento.js';
import { ehBancoLocal } from '../lib/banco-local.js';

if (!ehBancoLocal(process.env.R2_ENDPOINT ?? '')) {
  console.error('R2_ENDPOINT não é desta máquina. No Cloudflare, crie o bucket pelo painel.');
  process.exit(1);
}
await prepararBucket();
console.log(`Bucket pronto: ${process.env.R2_BUCKET}`);
