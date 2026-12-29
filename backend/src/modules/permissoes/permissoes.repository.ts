import { sql, type Transaction } from 'kysely';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { ACOES, aceitaAcao, ehModulo, type Acao, type Modulo } from './catalogo.js';

/** O que o usuário da sessão pode fazer. Lido do banco a cada requisição. */
export interface Acesso {
  isAdmin: boolean;
  /** Pares `modulo:acao` liberados. */
  permissoes: ReadonlySet<string>;
}

export interface UsuarioComAcesso {
  id: string;
  username: string;
  nome: string;
  acesso: Acesso;
}

export interface LinhaPermissao {
  modulo: string;
  ver: boolean;
  editar: boolean;
  excluir: boolean;
}

/** Administrador pode tudo; para os demais, sem linha no banco não há acesso. */
export const pode = (acesso: Acesso, modulo: Modulo, acao: Acao): boolean =>
  acesso.isAdmin || acesso.permissoes.has(`${modulo}:${acao}`);

/**
 * Lista `modulo:acao` das linhas do banco. Ignora módulo que saiu do catálogo e
 * ação que ele não aceita: uma linha antiga não libera nada por engano.
 */
export function paraPares(linhas: LinhaPermissao[]): string[] {
  const pares: string[] = [];
  for (const l of linhas) {
    if (!ehModulo(l.modulo) || !l.ver) continue;
    for (const acao of ACOES) if (l[acao] && aceitaAcao(l.modulo, acao)) pares.push(`${l.modulo}:${acao}`);
  }
  return pares;
}

/** Usuário ativo com o seu acesso, em uma consulta só. `undefined` = inexistente ou inativo. */
export async function carregarUsuarioAtivo(id: string): Promise<UsuarioComAcesso | undefined> {
  const row = await db
    .selectFrom('usuarios')
    .select([
      'id',
      'username',
      'nome',
      'is_admin',
      sql<LinhaPermissao[]>`coalesce(
        (select json_agg(p) from usuario_permissoes p where p.usuario_id = usuarios.id), '[]'::json
      )`.as('linhas'),
    ])
    .where('id', '=', id)
    .where('ativo', '=', true)
    .executeTakeFirst();
  if (!row) return undefined;
  return {
    id: row.id,
    username: row.username,
    nome: row.nome,
    acesso: { isAdmin: row.is_admin, permissoes: new Set(paraPares(row.linhas)) },
  };
}

/** Formato do usuário da sessão devolvido ao app (login e /auth/me). */
export const paraSessao = (u: UsuarioComAcesso) => ({
  id: u.id,
  username: u.username,
  name: u.nome,
  is_admin: u.acesso.isAdmin,
  permissoes: [...u.acesso.permissoes],
});

// ------------------------------------------------------- Último administrador

export class SemAdministrador extends Error {
  constructor() {
    super('O sistema ficaria sem nenhum administrador ativo.');
    this.name = 'SemAdministrador';
  }
}

/** Chave fixa da trava que põe em fila tudo que muda quem é administrador. */
const TRAVA_ADMIN = 7_240_019;

/**
 * Roda `fn` em uma transação que não pode deixar o sistema sem administrador:
 * se havia algum ativo antes e não há mais nenhum depois, tudo é desfeito. A
 * trava faz duas mudanças simultâneas passarem uma de cada vez — sem ela, dois
 * administradores poderiam rebaixar um ao outro ao mesmo tempo.
 */
export async function mudandoAdministradores<T>(fn: (trx: Transaction<Database>) => Promise<T>): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`select pg_advisory_xact_lock(${TRAVA_ADMIN})`.execute(trx);
    const antes = await contarAdmins(trx);
    const resultado = await fn(trx);
    if (antes > 0 && (await contarAdmins(trx)) === 0) throw new SemAdministrador();
    return resultado;
  });
}

export async function contarAdmins(trx: Transaction<Database> | typeof db = db): Promise<number> {
  const { n } = await trx
    .selectFrom('usuarios')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('is_admin', '=', true)
    .where('ativo', '=', true)
    .executeTakeFirstOrThrow();
  return n;
}

// ------------------------------------------------------------ Senhas reveladas

/**
 * Registra quem revelou uma senha — nunca o valor. Chame ANTES de revelar e
 * deixe o erro subir: sem registro, a senha não é mostrada.
 */
export async function registrarAcessoSenha(
  usuarioId: string,
  origem: 'cliente' | 'setor',
  registroId: string,
  rotulo: string,
): Promise<void> {
  await db
    .insertInto('acessos_senha')
    .values({ usuario_id: usuarioId, origem, registro_id: registroId, rotulo })
    .execute();
}
