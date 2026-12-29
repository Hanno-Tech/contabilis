/**
 * Libera TODOS os módulos, com todas as ações, para TODOS os usuários:
 * `npm run seed:permissoes`.
 *
 * É o ponto de partida enquanto os acessos não são definidos pessoa a pessoa.
 * Depois disso, não rode de novo: ele desfaz as restrições feitas na tela
 * Usuários e permissões. Não mexe em quem é administrador.
 */
import 'dotenv/config';
import { closeDb, db } from './index.js';
import { ACOES, aceitaAcao, MODULOS } from '../modules/permissoes/catalogo.js';
import { paraPares } from '../modules/permissoes/permissoes.repository.js';

const linhas = MODULOS.map((modulo) => ({
  modulo,
  ver: true,
  editar: aceitaAcao(modulo, 'editar'),
  excluir: aceitaAcao(modulo, 'excluir'),
}));
const total = MODULOS.reduce((n, m) => n + ACOES.filter((a) => aceitaAcao(m, a)).length, 0);

async function run() {
  const liberados = await db.transaction().execute(async (trx) => {
    const usuarios = await trx
      .selectFrom('usuarios')
      .select(['id', 'nome', 'username', 'version'])
      .orderBy('nome')
      .forUpdate()
      .execute();
    const nomes: string[] = [];
    for (const u of usuarios) {
      const atuais = await trx.selectFrom('usuario_permissoes').selectAll().where('usuario_id', '=', u.id).execute();
      if (paraPares(atuais).length === total) continue; // já tem tudo

      await trx.deleteFrom('usuario_permissoes').where('usuario_id', '=', u.id).where('modulo', 'in', MODULOS).execute();
      await trx.insertInto('usuario_permissoes').values(linhas.map((l) => ({ ...l, usuario_id: u.id }))).execute();
      await trx.updateTable('usuarios').set({ version: u.version + 1 }).where('id', '=', u.id).execute();
      await trx
        .insertInto('alteracoes')
        .values({
          entidade: 'usuario',
          entidade_id: u.id,
          entidade_label: `${u.nome} (@${u.username})`,
          acao: 'editou',
          usuario_id: null,
          usuario_nome: 'Linha de comando',
          alteracoes: JSON.stringify([
            { campo: 'permissoes', rotulo: 'Todos os módulos', de: 'Acesso parcial ou nenhum', para: 'Acesso total' },
          ]),
          setor: 'admin',
        })
        .execute();
      nomes.push(u.username);
    }
    return { nomes, usuarios: usuarios.length };
  });
  for (const nome of liberados.nomes) console.log(`+ acesso total: ${nome}`);
  console.log(`${liberados.nomes.length} usuário(s) alterado(s); os ${liberados.usuarios} têm acesso total.`);
}

run()
  .catch((err) => {
    console.error('Falha ao liberar os acessos (nada foi gravado):', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
