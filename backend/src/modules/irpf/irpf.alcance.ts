import { type ExpressionBuilder, type Transaction } from 'kysely';
import type { Request, RequestHandler } from 'express';
import type { z } from 'zod';
import { db } from '../../db/index.js';
import type { Database } from '../../db/types.js';
import { Conflict, NotFound } from '../../lib/errors.js';
import type { SessionUser } from '../../lib/jwt.js';
import { permissao, reqPode } from '../../middleware/permissao.js';
import { validateBody } from '../../middleware/validate.js';
import type { Acao, Modulo } from '../permissoes/catalogo.js';
import { pode, type Acesso } from '../permissoes/permissoes.repository.js';

export type Trx = Transaction<Database>;

/** Quem fez, no histórico. `id` nulo = o cliente, pelo portal. */
export type Autor = { id: string | null; name: string };
export const CLIENTE: Autor = { id: null, name: 'Cliente (portal)' };

/** Quem está pedindo, para as consultas que dependem do alcance. */
export interface Quem {
  usuario: SessionUser;
  acesso: Acesso;
}
export const quemPede = (req: Request): Quem => ({ usuario: req.user!, acesso: req.acesso! });

/**
 * Pode na declaração = `declaracoes[ação]` E (é o responsável OU
 * `declaracoes_equipe[ação]`). Declaração sem responsável é "da equipe".
 */
export const podeNaDeclaracao = ({ usuario, acesso }: Quem, responsavelId: string | null, acao: Acao): boolean =>
  pode(acesso, 'irpf.declaracoes', acao) &&
  (responsavelId === usuario.id || pode(acesso, 'irpf.declaracoes_equipe', acao));

/**
 * O mesmo, como filtro da consulta (alias `d`). Aplique em toda lista e em todo
 * total: contar antes de filtrar revelaria o que a pessoa não pode ver.
 */
export const dentroDoAlcance =
  ({ usuario, acesso }: Quem) =>
  (eb: ExpressionBuilder<Database & { d: Database['irpf_declaracoes'] }, 'd'>) => {
    if (!pode(acesso, 'irpf.declaracoes', 'ver')) return eb.val(false);
    if (pode(acesso, 'irpf.declaracoes_equipe', 'ver')) return eb.val(true);
    return eb('d.responsavel_id', '=', usuario.id);
  };

/**
 * Rotas `/declaracoes/:id/...`. Fora do alcance responde 404, para não revelar
 * que a declaração existe; dentro dele, mas sem a ação, 403.
 */
export const exigirDeclaracao = (acao: Acao, { naLixeira = false } = {}): RequestHandler =>
  permissao(`irpf.declaracoes:${acao} no alcance`, async (req) => {
    if (!reqPode(req, 'irpf.declaracoes', acao)) return false;
    const d = await db
      .selectFrom('irpf_declaracoes')
      .select('responsavel_id')
      .where('id', '=', req.params.id)
      .where('excluida_em', naLixeira ? 'is not' : 'is', null)
      .executeTakeFirst();
    if (!d || !podeNaDeclaracao(quemPede(req), d.responsavel_id, 'ver')) throw NotFound('Declaração não encontrada');
    return podeNaDeclaracao(quemPede(req), d.responsavel_id, acao);
  });

/** `validateBody` para schemas que transformam ou têm padrão. */
export const corpo = <S extends z.ZodTypeAny>(schema: S) => validateBody(schema as unknown as z.ZodType<z.infer<S>>);

export const CONFLITO = 'Este registro foi alterado por outro usuário. Recarregue e tente novamente.';

/**
 * Altera a declaração em uma transação, com ela travada: confere a versão
 * (quando a tela a enviou), executa `fn` e grava o histórico. Se o histórico
 * falhar, a alteração também falha.
 */
export async function alterarDeclaracao<T>(
  usuario: Autor,
  id: string,
  version: number | null,
  fn: (trx: Trx, d: Awaited<ReturnType<typeof travar>>) => Promise<{ historico: string | string[]; modulo?: Modulo; retorno?: T }>,
): Promise<T | undefined> {
  return db.transaction().execute(async (trx) => {
    const d = await travar(trx, id);
    if (version !== null && d.version !== version) throw Conflict(CONFLITO);
    const { historico, modulo, retorno } = await fn(trx, d);
    for (const descricao of [historico].flat()) {
      await registrar(trx, usuario, { declaracao_id: id, modulo: modulo ?? 'irpf.declaracoes', descricao });
    }
    return retorno;
  });
}

async function travar(trx: Trx, id: string) {
  const d = await trx.selectFrom('irpf_declaracoes').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
  if (!d) throw NotFound('Declaração não encontrada');
  return d;
}

/** Histórico: diz o que mudou, nunca valores, CPF ou renda. */
export async function registrar(
  trx: Trx,
  usuario: Autor,
  h: { declaracao_id?: string; contribuinte_id?: string; modulo: Modulo; descricao: string },
): Promise<void> {
  await trx.insertInto('irpf_historico').values({ ...h, usuario_id: usuario.id, usuario_nome: usuario.name }).execute();
}
