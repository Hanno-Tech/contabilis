import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { db } from '../db/index.js';
import type { Setor, SetorApp } from '../db/types.js';
import { Forbidden, NotFound } from '../lib/errors.js';
import { setorAppDaQuery, setorDaQuery, SETORES } from '../lib/setor.js';
import type { Acao, Modulo } from '../modules/permissoes/catalogo.js';
import { pode } from '../modules/permissoes/permissoes.repository.js';

/**
 * Toda rota declara a permissão que exige com um destes middlewares, sempre
 * depois de `requireAuth`. A marca abaixo permite ao teste de cobertura
 * reprovar uma rota que não declare nenhuma.
 */
export const MARCA_PERMISSAO = Symbol('permissao');

type Regra = (req: Request) => boolean | Promise<boolean>;

/** Middleware a partir de uma regra qualquer. Prefira os atalhos abaixo. */
export function permissao(descricao: string, regra: Regra): RequestHandler {
  const handler = async (req: Request, _res: Response, next: NextFunction) => {
    try {
      next((await regra(req)) ? undefined : Forbidden());
    } catch (err) {
      next(err);
    }
  };
  return Object.assign(handler, { [MARCA_PERMISSAO]: descricao });
}

/** O usuário da sessão pode? Para decidir dentro de um handler. */
export const reqPode = (req: Request, modulo: Modulo, acao: Acao): boolean =>
  !!req.acesso && pode(req.acesso, modulo, acao);

export const exigir = (modulo: Modulo, acao: Acao) =>
  permissao(`${modulo}:${acao}`, (req) => reqPode(req, modulo, acao));

/** Basta ver um dos módulos — para dados de apoio usados por várias telas. */
export const exigirVerAlgum = (...modulos: Modulo[]) =>
  permissao(`ver um de: ${modulos.join(', ')}`, (req) => modulos.some((m) => reqPode(req, m, 'ver')));

export const exigirAdmin = permissao('administrador', (req) => !!req.acesso?.isAdmin);

/** Rota de qualquer usuário logado (dados e senha da própria pessoa). */
export const somenteSessao = permissao('sessão', (req) => !!req.user);

// ------------------------------------------- Telas que existem em mais de um setor

type RecursoSetor = 'ocorrencias' | 'pendencias' | 'eventos' | 'senhas';

export const moduloDoSetor = (setor: Setor, recurso: RecursoSetor): Modulo => `${setor}.${recurso}`;

/** Setor vindo de `?setor=`. */
export const exigirSetorQuery = (recurso: RecursoSetor, acao: Acao) =>
  permissao(`{setor}.${recurso}:${acao}`, (req) =>
    reqPode(req, moduloDoSetor(setorDaQuery(req.query.setor), recurso), acao),
  );

/** Setor vindo do corpo — use depois de `validateBody`, que já o conferiu. */
export const exigirSetorBody = (recurso: RecursoSetor, acao: Acao) =>
  permissao(`{setor}.${recurso}:${acao}`, (req) =>
    reqPode(req, moduloDoSetor((req.body as { setor: Setor }).setor, recurso), acao),
  );

export const exigirAlgumSetor = (recurso: RecursoSetor) =>
  exigirVerAlgum(...SETORES.map((s) => moduloDoSetor(s, recurso)));

/** Telas que o setor de imóveis também tem. */
export const exigirSetorApp = (recurso: 'relatorios' | 'alteracoes') =>
  permissao(`{setor}.${recurso}:ver`, (req) => {
    const setor: SetorApp = setorAppDaQuery(req.query.setor);
    return reqPode(req, `${setor}.${recurso}`, 'ver');
  });

const TABELA = {
  ocorrencias: 'ocorrencias',
  pendencias: 'pendencias',
  eventos: 'eventos_futuros',
  senhas: 'senhas_setor',
} as const;

/**
 * Rotas `/:id`: vale o setor gravado no registro, nunca o que a requisição
 * diz — senão bastaria trocar o parâmetro para mexer no outro setor.
 */
export const exigirSetorDoRegistro = (recurso: RecursoSetor, acao: Acao, naoEncontrado: string) =>
  permissao(`{setor do registro}.${recurso}:${acao}`, async (req) => {
    const row = await db
      .selectFrom(TABELA[recurso])
      .select('setor')
      .where('id', '=', req.params.id)
      .executeTakeFirst();
    if (!row) throw NotFound(naoEncontrado);
    return reqPode(req, moduloDoSetor(row.setor as Setor, recurso), acao);
  });
