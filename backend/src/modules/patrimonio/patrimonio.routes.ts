import { Router } from 'express';
import { sql } from 'kysely';
import { db } from '../../db/index.js';
import { asyncHandler, BadRequest, Conflict, NotFound } from '../../lib/errors.js';
import type { SessionUser } from '../../lib/jwt.js';
import { requireAuth } from '../../middleware/auth.js';
import { exigir } from '../../middleware/permissao.js';
import { validateBody } from '../../middleware/validate.js';
import * as audit from '../audit/audit.repository.js';
import { getImovel } from '../imoveis/imoveis.repository.js';
import { chaveMunicipio } from './calculo.js';
import { contabilizarIptu } from './contabilizacao.js';
import * as exercicios from './exercicios.repository.js';
import { calcularSchema, empresaSchema, exercicioSchema, indiceSchema } from './patrimonio.schema.js';

/** Setor de imóveis: dados por empresa, valor venal, índices e contabilização. */
export const patrimonioRouter = Router();
patrimonioRouter.use(requireAuth);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function lerAno(v: unknown): number {
  const ano = Number(v);
  if (!Number.isInteger(ano) || ano < 1900 || ano > 2200) throw BadRequest('Ano inválido');
  return ano;
}

// ------------------------------------------------------------------ Empresas

patrimonioRouter.get(
  '/empresas',
  exigir('patrimonio.informacoes', 'ver'),
  asyncHandler(async (_req, res) => {
    const rows = await db
      .selectFrom('clientes')
      .leftJoin('patrimonio_empresa as p', 'p.cliente_id', 'clientes.id')
      .leftJoin('imoveis', 'imoveis.cliente_id', 'clientes.id')
      .select([
        'clientes.id as cliente_id',
        'clientes.codigo',
        'clientes.nome',
        'clientes.cnpj',
        'clientes.situacao',
        sql<number>`count(imoveis.id)::int`.as('imoveis'),
        sql<boolean>`bool_and(
          coalesce(p.iptu_anual_debito, '') <> '' and coalesce(p.iptu_anual_credito, '') <> ''
          and coalesce(p.iptu_anual_historico, '') <> '' and coalesce(p.iptu_mensal_debito, '') <> ''
          and coalesce(p.iptu_mensal_credito, '') <> '' and coalesce(p.iptu_mensal_historico, '') <> ''
        )`.as('contas_configuradas'),
      ])
      .groupBy('clientes.id')
      .orderBy('clientes.nome')
      .execute();
    res.json(rows);
  }),
);

async function obterEmpresa(clienteId: string) {
  if (!UUID.test(clienteId)) throw NotFound('Cliente não encontrado');
  const cliente = await db
    .selectFrom('clientes')
    .select(['id', 'codigo', 'nome', 'cnpj'])
    .where('id', '=', clienteId)
    .executeTakeFirst();
  if (!cliente) throw NotFound('Cliente não encontrado');
  const dados = await db
    .selectFrom('patrimonio_empresa')
    .selectAll()
    .where('cliente_id', '=', clienteId)
    .executeTakeFirst();
  return { cliente, dados: dados ?? null };
}

patrimonioRouter.get(
  '/empresas/:clienteId',
  exigir('patrimonio.informacoes', 'ver'),
  asyncHandler(async (req, res) => {
    res.json(await obterEmpresa(req.params.clienteId));
  }),
);

patrimonioRouter.put(
  '/empresas/:clienteId',
  exigir('patrimonio.informacoes', 'editar'),
  validateBody(empresaSchema),
  asyncHandler(async (req, res) => {
    const { clienteId } = req.params;
    const before = await obterEmpresa(clienteId);
    const { version, ...campos } = req.body;
    const salvo = before.dados
      ? await db
          .updateTable('patrimonio_empresa')
          .set({ ...campos, version: version + 1 })
          .where('cliente_id', '=', clienteId)
          .where('version', '=', version)
          .returning('id')
          .executeTakeFirst()
      : await db
          .insertInto('patrimonio_empresa')
          .values({ ...campos, cliente_id: clienteId })
          .onConflict((oc) => oc.column('cliente_id').doNothing())
          .returning('id')
          .executeTakeFirst();
    if (!salvo) throw Conflict('Estes dados foram alterados por outro usuário. Recarregue e tente novamente.');
    const after = await obterEmpresa(clienteId);
    await audit.registrarEmpresaPatrimonio(req.user!, before.cliente, before.dados, after.dados!);
    res.json(after);
  }),
);

// ----------------------------------------------- Valor venal (histórico anual)

async function imovelOu404(id: string) {
  const imovel = UUID.test(id) ? await getImovel(id) : undefined;
  if (!imovel) throw NotFound('Imóvel não encontrado');
  return imovel;
}

patrimonioRouter.get(
  '/imoveis/:id/exercicios',
  exigir('patrimonio.imoveis', 'ver'),
  asyncHandler(async (req, res) => {
    await imovelOu404(req.params.id);
    res.json(await exercicios.listarDoImovel(req.params.id));
  }),
);

patrimonioRouter.put(
  '/imoveis/:id/exercicios/:ano',
  exigir('patrimonio.imoveis', 'editar'),
  validateBody(exercicioSchema),
  asyncHandler(async (req, res) => {
    const imovel = await imovelOu404(req.params.id);
    const ano = lerAno(req.params.ano);
    const antes = await exercicios.obter(imovel.id, ano);
    const { valor_venal, aliquota = null, valor_iptu = null } = req.body;
    // Mudar só a alíquota ou o IPTU não transforma um valor calculado em manual.
    const mesmoVenal = antes?.valor_venal === valor_venal;
    await exercicios.salvar(imovel.id, ano, {
      valor_venal,
      aliquota,
      valor_iptu,
      indice: mesmoVenal ? antes!.indice : null,
      origem: mesmoVenal ? antes!.origem : 'manual',
    });
    const depois = (await exercicios.obter(imovel.id, ano))!;
    await audit.registrarExercicio(req.user!, imovel, ano, antes, depois);
    res.json(depois);
  }),
);

patrimonioRouter.delete(
  '/imoveis/:id/exercicios/:ano',
  exigir('patrimonio.imoveis', 'excluir'),
  asyncHandler(async (req, res) => {
    const imovel = await imovelOu404(req.params.id);
    const ano = lerAno(req.params.ano);
    const antes = await exercicios.obter(imovel.id, ano);
    if (!antes || !(await exercicios.excluir(imovel.id, ano))) throw NotFound('Exercício não encontrado');
    await audit.registrarExercicio(req.user!, imovel, ano, antes, null);
    res.status(204).end();
  }),
);

// ------------------------------------------------------- Índices por município

patrimonioRouter.get(
  '/indices',
  exigir('patrimonio.indices', 'ver'),
  asyncHandler(async (_req, res) => {
    const indices = await db
      .selectFrom('indices_municipais')
      .select(['id', 'municipio', 'exercicio', 'percentual'])
      .orderBy('exercicio', 'desc')
      .orderBy('municipio')
      .execute();
    const imoveis = await db.selectFrom('imoveis').select('municipio').distinct().execute();
    const municipios = new Map<string, string>();
    for (const { municipio } of [...indices, ...imoveis]) {
      const chave = chaveMunicipio(municipio);
      if (chave && !municipios.has(chave)) municipios.set(chave, municipio!.trim());
    }
    res.json({
      indices: indices.map((i) => ({ ...i, percentual: Number(i.percentual) })),
      municipios: [...municipios.values()].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    });
  }),
);

/** Recalcula e registra na trilha de alterações cada imóvel que mudou. */
async function calcular(usuario: SessionUser, exercicio: number, municipioChave?: string) {
  const { resultado, alterados } = await exercicios.calcularExercicio(exercicio, municipioChave);
  for (const a of alterados) {
    const imovel = await getImovel(a.imovel_id);
    if (imovel) await audit.registrarExercicio(usuario, imovel, exercicio, a.antes, a.depois);
  }
  return resultado;
}

// Salvar um índice já calcula o município naquele ano e nos seguintes que tiverem índice.
patrimonioRouter.put(
  '/indices',
  exigir('patrimonio.indices', 'editar'),
  validateBody(indiceSchema),
  asyncHandler(async (req, res) => {
    const { municipio, exercicio, percentual } = req.body;
    const chave = chaveMunicipio(municipio);
    const antes = await db
      .selectFrom('indices_municipais')
      .select('percentual')
      .where('municipio_chave', '=', chave)
      .where('exercicio', '=', exercicio)
      .executeTakeFirst();
    const { id } = await db
      .insertInto('indices_municipais')
      .values({ municipio, municipio_chave: chave, exercicio, percentual: String(percentual) })
      .onConflict((oc) =>
        oc.columns(['municipio_chave', 'exercicio']).doUpdateSet({ percentual: String(percentual) }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
    await audit.registrarIndice(req.user!, id, municipio, exercicio, antes ? Number(antes.percentual) : null, percentual);

    const calculos = [await calcular(req.user!, exercicio, chave)];
    const seguintes = await db
      .selectFrom('indices_municipais')
      .select('exercicio')
      .where('municipio_chave', '=', chave)
      .where('exercicio', '>', exercicio)
      .orderBy('exercicio')
      .execute();
    for (const s of seguintes) calculos.push(await calcular(req.user!, s.exercicio, chave));
    res.json({ calculos });
  }),
);

patrimonioRouter.post(
  '/indices/calcular',
  exigir('patrimonio.indices', 'editar'),
  validateBody(calcularSchema),
  asyncHandler(async (req, res) => {
    res.json(await calcular(req.user!, req.body.exercicio));
  }),
);

patrimonioRouter.delete(
  '/indices/:id',
  exigir('patrimonio.indices', 'excluir'),
  asyncHandler(async (req, res) => {
    const indice = UUID.test(req.params.id)
      ? await db
          .deleteFrom('indices_municipais')
          .where('id', '=', req.params.id)
          .returning(['id', 'municipio', 'exercicio', 'percentual'])
          .executeTakeFirst()
      : undefined;
    if (!indice) throw NotFound('Índice não encontrado');
    await audit.registrarIndice(req.user!, indice.id, indice.municipio, indice.exercicio, Number(indice.percentual), null);
    res.status(204).end();
  }),
);

// ------------------------------------------------------------- Contabilização

patrimonioRouter.get(
  '/contabilizacao',
  exigir('patrimonio.contabilizacao', 'ver'),
  asyncHandler(async (req, res) => {
    const clienteId = String(req.query.cliente_id ?? '');
    if (!UUID.test(clienteId)) throw BadRequest('Selecione a empresa');
    res.json(await contabilizarIptu(clienteId, lerAno(req.query.exercicio)));
  }),
);
