/**
 * Torna um usuário administrador: `npm run admin:promover -- <usuario>`.
 *
 * É como se cria o primeiro administrador (a tela de administração só abre para
 * quem já é um). Daí em diante, use a própria tela.
 */
import 'dotenv/config';
import { closeDb } from './index.js';
import { mudandoAdministradores } from '../modules/permissoes/permissoes.repository.js';

async function run() {
  const username = process.argv[2]?.trim();
  if (!username) throw new Error('Informe o usuário: npm run admin:promover -- <usuario>');

  const mensagem = await mudandoAdministradores(async (trx) => {
    const usuario = await trx
      .selectFrom('usuarios')
      .select(['id', 'nome', 'username', 'ativo', 'is_admin', 'version'])
      .where(({ eb, fn, val }) => eb(fn('lower', ['username']), '=', val(username.toLowerCase())))
      .forUpdate()
      .executeTakeFirst();
    if (!usuario) throw new Error(`Usuário não encontrado: ${username}`);
    if (!usuario.ativo) throw new Error(`O usuário ${usuario.username} está inativo.`);
    if (usuario.is_admin) return `${usuario.nome} (@${usuario.username}) já é administrador(a).`;

    await trx
      .updateTable('usuarios')
      .set({ is_admin: true, version: usuario.version + 1 })
      .where('id', '=', usuario.id)
      .execute();
    await trx
      .insertInto('alteracoes')
      .values({
        entidade: 'usuario',
        entidade_id: usuario.id,
        entidade_label: `${usuario.nome} (@${usuario.username})`,
        acao: 'editou',
        usuario_id: null,
        usuario_nome: 'Linha de comando',
        alteracoes: JSON.stringify([{ campo: 'is_admin', rotulo: 'Administrador', de: 'Não', para: 'Sim' }]),
        setor: 'admin',
      })
      .execute();
    return `✔ ${usuario.nome} (@${usuario.username}) agora é administrador(a).`;
  });
  console.log(mensagem);
}

run()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
