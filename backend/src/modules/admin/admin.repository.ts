import { sql } from 'kysely';
import { z } from 'zod';
import { db } from '../../db/index.js';
import type { FieldChange } from '../../db/types.js';
import { AppError, BadRequest, Conflict, Forbidden, NotFound } from '../../lib/errors.js';
import type { SessionUser } from '../../lib/jwt.js';
import { ACOES, aceitaAcao, CATALOGO, ehModulo, MODULOS, type Modulo } from '../permissoes/catalogo.js';
import { mudandoAdministradores, SemAdministrador, type LinhaPermissao } from '../permissoes/permissoes.repository.js';

const ROTULO_ACAO = { ver: 'Ver', editar: 'Editar', excluir: 'Excluir' } as const;

export const listarModulos = () =>
  MODULOS.map((modulo) => ({ modulo, ...CATALOGO[modulo], acoes: [...CATALOGO[modulo].acoes] }));

const consultaUsuarios = () =>
  db
    .selectFrom('usuarios')
    .select([
      'id',
      'username',
      'nome',
      'ativo',
      'is_admin',
      'version',
      'ultimo_acesso',
      sql<LinhaPermissao[]>`coalesce(
        (select json_agg(json_build_object('modulo', p.modulo, 'ver', p.ver, 'editar', p.editar, 'excluir', p.excluir))
           from usuario_permissoes p where p.usuario_id = usuarios.id), '[]'::json
      )`.as('linhas'),
    ]);

type Linha = Awaited<ReturnType<ReturnType<typeof consultaUsuarios>['execute']>>[number];

/** Uma linha por módulo do catálogo, na ordem dele, inclusive as sem acesso. */
function matriz(linhas: LinhaPermissao[]) {
  const porModulo = new Map(linhas.map((l) => [l.modulo, l]));
  return MODULOS.map((modulo) => {
    const l = porModulo.get(modulo);
    return { modulo, ver: !!l?.ver, editar: !!l?.editar, excluir: !!l?.excluir };
  });
}

const paraTela = ({ linhas, ...u }: Linha) => ({ ...u, permissoes: matriz(linhas) });

export async function listarUsuarios() {
  return (await consultaUsuarios().orderBy('nome').execute()).map(paraTela);
}

export async function obterUsuario(id: string) {
  const row = await consultaUsuarios().where('id', '=', id).executeTakeFirst();
  if (!row) throw NotFound('Usuário não encontrado');
  return paraTela(row);
}

// ------------------------------------------------------------- Alterar acesso

/**
 * A tela manda a matriz inteira. Módulo faltando é recusado em vez de lido como
 * "sem acesso": uma aba aberta antes de um módulo novo o apagaria sem querer.
 */
export const acessoSchema = z
  .object({
    version: z.number().int().positive(),
    is_admin: z.boolean(),
    permissoes: z.array(
      z.object({ modulo: z.string(), ver: z.boolean(), editar: z.boolean(), excluir: z.boolean() }).strict(),
    ),
  })
  .strict()
  .superRefine(({ permissoes }, ctx) => {
    const erro = (message: string) => ctx.addIssue({ code: 'custom', path: ['permissoes'], message });
    const vistos = new Set<string>();
    for (const p of permissoes) {
      if (!ehModulo(p.modulo)) {
        erro(`módulo desconhecido: ${p.modulo}`);
        continue;
      }
      if (vistos.has(p.modulo)) erro(`módulo repetido: ${p.modulo}`);
      vistos.add(p.modulo);
      for (const acao of ACOES) {
        if (p[acao] && !aceitaAcao(p.modulo, acao)) erro(`${p.modulo} não tem a ação ${acao}`);
      }
      if (!p.ver && (p.editar || p.excluir)) erro(`${p.modulo}: editar e excluir exigem ver`);
    }
    const faltando = MODULOS.filter((m) => !vistos.has(m));
    if (faltando.length) erro(`faltam módulos (${faltando.join(', ')}) — recarregue a página`);
  });

export type AcessoInput = z.infer<typeof acessoSchema>;

const descrever = (p: Omit<LinhaPermissao, 'modulo'>): string | null =>
  ACOES.filter((a) => p[a]).map((a) => ROTULO_ACAO[a]).join(', ') || null;

const rotuloModulo = (m: Modulo) => `${CATALOGO[m].grupo} › ${CATALOGO[m].rotulo}`;

/** Grava administrador + matriz e a trilha da mudança, tudo na mesma transação. */
export async function alterarAcesso(autor: SessionUser, id: string, input: AcessoInput) {
  try {
    await mudandoAdministradores(async (trx) => {
      // Já com a trava: quem está mudando ainda é administrador?
      const quem = await trx
        .selectFrom('usuarios')
        .select('id')
        .where('id', '=', autor.id)
        .where('is_admin', '=', true)
        .where('ativo', '=', true)
        .executeTakeFirst();
      if (!quem) throw Forbidden();

      const alvo = await trx
        .selectFrom('usuarios')
        .select(['id', 'nome', 'username', 'is_admin', 'version'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!alvo) throw NotFound('Usuário não encontrado');
      if (alvo.version !== input.version) {
        throw Conflict('O acesso deste usuário foi alterado por outra pessoa. Recarregue e tente novamente.');
      }

      const antes = matriz(
        await trx
          .selectFrom('usuario_permissoes')
          .select(['modulo', 'ver', 'editar', 'excluir'])
          .where('usuario_id', '=', id)
          .execute(),
      );
      const nova = new Map(input.permissoes.map((p) => [p.modulo, p]));

      const mudancas: FieldChange[] = [];
      if (alvo.is_admin !== input.is_admin) {
        const texto = (v: boolean) => (v ? 'Sim' : 'Não');
        mudancas.push({ campo: 'is_admin', rotulo: 'Administrador', de: texto(alvo.is_admin), para: texto(input.is_admin) });
      }
      for (const a of antes) {
        const de = descrever(a);
        const para = descrever(nova.get(a.modulo)!);
        if (de !== para) {
          mudancas.push({ campo: a.modulo, rotulo: rotuloModulo(a.modulo), de: de ?? 'Sem acesso', para: para ?? 'Sem acesso' });
        }
      }
      if (mudancas.length === 0) return;

      await trx
        .updateTable('usuarios')
        .set({ is_admin: input.is_admin, version: alvo.version + 1 })
        .where('id', '=', id)
        .execute();
      // Só os módulos do catálogo: linha de um módulo desconhecido desta versão fica como está.
      await trx.deleteFrom('usuario_permissoes').where('usuario_id', '=', id).where('modulo', 'in', MODULOS).execute();
      const comAcesso = input.permissoes.filter((p) => p.ver);
      if (comAcesso.length) {
        await trx
          .insertInto('usuario_permissoes')
          .values(comAcesso.map((p) => ({ ...p, usuario_id: id })))
          .execute();
      }
      await trx
        .insertInto('alteracoes')
        .values({
          entidade: 'usuario',
          entidade_id: id,
          entidade_label: `${alvo.nome} (@${alvo.username})`,
          acao: 'editou',
          usuario_id: autor.id,
          usuario_nome: autor.name,
          alteracoes: JSON.stringify(mudancas),
          setor: 'admin',
        })
        .execute();
    });
  } catch (err) {
    if (err instanceof SemAdministrador) {
      throw new AppError(409, 'Este é o último administrador ativo. Torne outra pessoa administradora antes.', 'ULTIMO_ADMIN');
    }
    throw err;
  }
  return obterUsuario(id);
}

/** Histórico das mudanças de acesso, de todos ou de um usuário. */
export async function listarAlteracoesAcesso(usuarioId?: string) {
  if (usuarioId && !z.string().uuid().safeParse(usuarioId).success) throw BadRequest('Usuário inválido');
  let query = db
    .selectFrom('alteracoes')
    .select(['id', 'entidade_id', 'entidade_label', 'usuario_nome', 'alteracoes', 'created_at'])
    .where('setor', '=', 'admin');
  if (usuarioId) query = query.where('entidade_id', '=', usuarioId);
  return query.orderBy('created_at', 'desc').limit(200).execute();
}
