/**
 * Confere se a CREDENTIALS_ENCRYPTION_KEY deste ambiente decifra as senhas
 * gravadas no banco — obrigatório depois de migrar o banco de servidor. Não
 * imprime nenhuma senha, só a contagem por coluna.
 *
 * Uso: `npm run verifica:chave`
 */
import 'dotenv/config';
import { decrypt } from '../lib/crypto.js';
import { closeDb, pool } from './index.js';

async function run() {
  const colunas = await pool.query<{ table_name: string; column_name: string }>(
    `SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND right(column_name, 7) = '_cipher'
      ORDER BY 1, 2`,
  );

  let total = 0;
  let falhas = 0;
  for (const { table_name: tabela, column_name: coluna } of colunas.rows) {
    const { rows } = await pool.query<{ valor: string }>(
      `SELECT "${coluna}" AS valor FROM "${tabela}" WHERE "${coluna}" <> ''`,
    );
    const ruins = rows.filter((r) => decrypt(r.valor) === null).length;
    console.log(`${tabela}.${coluna}: ${rows.length - ruins} de ${rows.length} legíveis`);
    total += rows.length;
    falhas += ruins;
  }

  if (falhas) {
    console.error(`\nFALHA: ${falhas} de ${total} senhas não abrem com esta chave.`);
    process.exitCode = 1;
  } else {
    console.log(`\nOK: as ${total} senhas gravadas abrem com esta chave.`);
  }
}

run()
  .catch((err) => {
    console.error('Falha na verificação:', err);
    process.exitCode = 1;
  })
  .finally(closeDb);
