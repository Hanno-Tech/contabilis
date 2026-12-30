import { sql } from 'kysely';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { AppError, BadRequest, Conflict, NotFound } from '../../lib/errors.js';
import type { SessionUser } from '../../lib/jwt.js';
import { listarCartoes } from './declaracoes.repository.js';
import { CONFLITO, registrar, type Quem, type Trx } from './irpf.alcance.js';
import {
  cpfObrigatorio, dataOpcional, mascararCpf, MECANISMOS, PARENTESCOS, RELACOES_EMPRESA, SITUACOES_AUTORIZACAO,
  texto, textoObrigatorio, uuid, uuidOpcional, versao,
} from './irpf.dominio.js';

const MODULO = 'irpf.contribuintes' as const;

/** Tudo que altera um contribuinte: transação, trava nele e histórico juntos. */
async function alterar<T>(usuario: SessionUser, id: string, descricao: string, fn: (trx: Trx, versaoAtual: number) => Promise<T>): Promise<T> {
  return db.transaction().execute(async (trx) => {
    const c = await trx.selectFrom('irpf_contribuintes').select('version').where('id', '=', id).forUpdate().executeTakeFirst();
    if (!c) throw NotFound('Contribuinte não encontrado');
    const r = await fn(trx, c.version);
    await registrar(trx, usuario, { contribuinte_id: id, modulo: MODULO, descricao });
    return r;
  });
}

/** A busca vai no corpo da requisição: endereço fica em log, e aqui pode haver CPF. */
export const buscaSchema = z.object({ q: z.string().trim().max(200), inativos: z.boolean() });

export async function buscar({ q, inativos }: z.infer<typeof buscaSchema>, completo: boolean) {
  let query = db
    .selectFrom('irpf_contribuintes as c')
    .leftJoin('usuarios as u', 'u.id', 'c.responsavel_padrao_id')
    .select(['c.id', 'c.nome', 'c.cpf', 'c.telefone', 'c.email', 'c.ativo', 'c.responsavel_padrao_id', 'u.nome as responsavel_nome']);
  if (!inativos) query = query.where('c.ativo', '=', true);
  if (q) {
    const digitos = q.replace(/\D/g, '');
    query = query.where((eb) =>
      eb.or([eb('c.nome', 'ilike', `%${q}%`), ...(digitos.length >= 3 ? [eb('c.cpf', 'like', `%${digitos}%`)] : [])]),
    );
  }
  const linhas = await query.orderBy('c.nome').limit(1000).execute();
  return linhas.map(({ telefone, email, ...c }) => ({ ...c, cpf: mascararCpf(c.cpf), ...(completo ? { telefone, email } : {}) }));
}

export async function obter(quem: Quem, id: string) {
  const c = await db.selectFrom('irpf_contribuintes').selectAll().where('id', '=', id).executeTakeFirst();
  if (!c) throw NotFound('Contribuinte não encontrado');
  const [empresas, vinculos, autorizacoes, historico, declaracoes] = await Promise.all([
    db.selectFrom('irpf_contribuinte_empresas').select(['id', 'cliente_id', 'cliente_codigo', 'cliente_nome', 'relacao']).where('contribuinte_id', '=', id).orderBy('cliente_nome').execute(),
    // O vínculo é um só; visto do outro lado, filho vira pai/mãe e vice-versa.
    db
      .selectFrom('irpf_vinculos as v')
      .innerJoin('irpf_contribuintes as p', (j) => j.on(sql<boolean>`p.id = case when v.contribuinte_id = ${id} then v.parente_id else v.contribuinte_id end`))
      .select([
        'v.id', 'p.id as parente_id', 'p.nome',
        sql<string>`case when v.contribuinte_id = ${id} then v.parentesco
          when v.parentesco = 'filho' then 'pai_mae' when v.parentesco = 'pai_mae' then 'filho' else v.parentesco end`.as('parentesco'),
      ])
      .where((eb) => eb.or([eb('v.contribuinte_id', '=', id), eb('v.parente_id', '=', id)]))
      .orderBy('p.nome')
      .execute(),
    db
      .selectFrom('irpf_autorizacoes as a')
      .leftJoin('usuarios as u', 'u.id', 'a.profissional_id')
      .select(['a.id', 'a.mecanismo', 'a.autorizado', 'a.profissional_id', 'u.nome as profissional_nome', 'a.situacao', 'a.aceitar_ate', 'a.valida_ate', 'a.observacoes', 'a.version'])
      .where('a.contribuinte_id', '=', id)
      .orderBy('a.created_at', 'desc')
      .execute(),
    db.selectFrom('irpf_historico').select(['id', 'descricao', 'usuario_nome', 'created_at']).where('contribuinte_id', '=', id).orderBy('id', 'desc').limit(100).execute(),
    listarCartoes(quem, { contribuinte_id: id }),
  ]);
  const { created_at: _c, updated_at: _u, ...dados } = c;
  return { ...dados, empresas, vinculos, autorizacoes, historico, declaracoes };
}

const campos = {
  cpf: cpfObrigatorio,
  nome: textoObrigatorio('Informe o nome', 200),
  data_nascimento: dataOpcional,
  email: texto(200),
  telefone: texto(50),
  representante_nome: texto(200),
  representante_relacao: texto(100),
  representante_contato: texto(200),
  responsavel_padrao_id: uuidOpcional,
  observacoes: texto(5000),
  ativo: z.boolean(),
};
export const contribuinteSchema = z.object(campos);
export const contribuinteUpdateSchema = z.object({ ...campos, version: versao });

const CPF_REPETIDO = () => new AppError(409, 'Já existe um contribuinte com este CPF.', 'CPF_REPETIDO');
const seCpfRepetido = (err: unknown): never => {
  if ((err as { constraint?: string }).constraint === 'irpf_contribuintes_cpf_unico') throw CPF_REPETIDO();
  throw err;
};

export async function criar(usuario: SessionUser, input: z.infer<typeof contribuinteSchema>): Promise<string> {
  return db
    .transaction()
    .execute(async (trx) => {
      const { id } = await trx.insertInto('irpf_contribuintes').values(input).returning('id').executeTakeFirstOrThrow();
      await registrar(trx, usuario, { contribuinte_id: id, modulo: MODULO, descricao: 'Contribuinte cadastrado' });
      return id;
    })
    .catch(seCpfRepetido);
}

export async function atualizar(usuario: SessionUser, id: string, { version, ...input }: z.infer<typeof contribuinteUpdateSchema>) {
  await alterar(usuario, id, 'Cadastro alterado', async (trx, atual) => {
    if (atual !== version) throw Conflict(CONFLITO);
    await trx.updateTable('irpf_contribuintes').set({ ...input, version: version + 1 }).where('id', '=', id).execute();
  }).catch(seCpfRepetido);
}

/** Só sem declarações, contando as da lixeira. */
export async function excluir(usuario: SessionUser, id: string) {
  await db.transaction().execute(async (trx) => {
    const c = await trx.selectFrom('irpf_contribuintes').select('id').where('id', '=', id).forUpdate().executeTakeFirst();
    if (!c) throw NotFound('Contribuinte não encontrado');
    const d = await trx.selectFrom('irpf_declaracoes').select('id').where('contribuinte_id', '=', id).executeTakeFirst();
    if (d) throw BadRequest('Este contribuinte tem declarações (talvez na lixeira). Marque-o como inativo.');
    await trx.deleteFrom('irpf_contribuintes').where('id', '=', id).execute();
    await registrar(trx, usuario, { modulo: MODULO, descricao: 'Contribuinte excluído' });
  });
}

export const empresaSchema = z.object({ cliente_id: uuid, relacao: z.enum(RELACOES_EMPRESA) });

export async function ligarEmpresa(usuario: SessionUser, id: string, input: z.infer<typeof empresaSchema>) {
  await alterar(usuario, id, 'Empresa ligada ao contribuinte', async (trx) => {
    const e = await trx.selectFrom('clientes').select(['codigo', 'nome']).where('id', '=', input.cliente_id).executeTakeFirst();
    if (!e) throw BadRequest('Empresa não encontrada.');
    await trx
      .insertInto('irpf_contribuinte_empresas')
      .values({ ...input, contribuinte_id: id, cliente_codigo: e.codigo, cliente_nome: e.nome })
      .onConflict((oc) => oc.columns(['contribuinte_id', 'cliente_codigo']).doUpdateSet({ ...input, cliente_nome: e.nome }))
      .execute();
  });
}

export async function desligarEmpresa(usuario: SessionUser, id: string, ligacaoId: string) {
  await alterar(usuario, id, 'Empresa desligada do contribuinte', async (trx) => {
    const r = await trx.deleteFrom('irpf_contribuinte_empresas').where('id', '=', ligacaoId).where('contribuinte_id', '=', id).executeTakeFirst();
    if (!r.numDeletedRows) throw NotFound('Ligação não encontrada');
  });
}

export const vinculoSchema = z.object({ parente_id: uuid, parentesco: z.enum(PARENTESCOS) });

export async function vincular(usuario: SessionUser, id: string, input: z.infer<typeof vinculoSchema>) {
  if (input.parente_id === id) throw BadRequest('Escolha outra pessoa.');
  await alterar(usuario, id, 'Familiar vinculado', async (trx) => {
    const existe = await trx
      .selectFrom('irpf_vinculos')
      .select('id')
      .where((eb) =>
        eb.or([
          eb.and([eb('contribuinte_id', '=', id), eb('parente_id', '=', input.parente_id)]),
          eb.and([eb('contribuinte_id', '=', input.parente_id), eb('parente_id', '=', id)]),
        ]),
      )
      .executeTakeFirst();
    if (existe) throw BadRequest('Estas pessoas já estão vinculadas.');
    await trx.insertInto('irpf_vinculos').values({ ...input, contribuinte_id: id }).execute();
  });
}

export async function desvincular(usuario: SessionUser, id: string, vinculoId: string) {
  await alterar(usuario, id, 'Familiar desvinculado', async (trx) => {
    const r = await trx
      .deleteFrom('irpf_vinculos')
      .where('id', '=', vinculoId)
      .where((eb) => eb.or([eb('contribuinte_id', '=', id), eb('parente_id', '=', id)]))
      .executeTakeFirst();
    if (!r.numDeletedRows) throw NotFound('Vínculo não encontrado');
  });
}

const camposAutorizacao = z.object({
  mecanismo: z.enum(MECANISMOS),
  autorizado: z.enum(['cnpj_escritorio', 'cpf_profissional']),
  profissional_id: uuidOpcional,
  situacao: z.enum(SITUACOES_AUTORIZACAO),
  aceitar_ate: dataOpcional,
  valida_ate: dataOpcional,
  observacoes: texto(1000),
  /** 0 = nova. */
  version: z.number().int().min(0),
});
export const autorizacaoSchema = camposAutorizacao
  .refine((a) => a.autorizado !== 'cpf_profissional' || a.profissional_id, { path: ['profissional_id'], message: 'Escolha o profissional' })
  .refine((a) => a.situacao !== 'ativa' || a.mecanismo !== 'autorizacao_acesso' || a.valida_ate, {
    path: ['valida_ate'], message: 'Informe até quando a autorização vale',
  });

export async function salvarAutorizacao(usuario: SessionUser, id: string, autorizacaoId: string | null, { version, ...input }: z.infer<typeof autorizacaoSchema>) {
  const valores = { ...input, profissional_id: input.autorizado === 'cpf_profissional' ? input.profissional_id : null };
  await alterar(usuario, id, autorizacaoId ? 'Autorização de acesso alterada' : 'Autorização de acesso registrada', async (trx) => {
    if (!autorizacaoId) {
      await trx.insertInto('irpf_autorizacoes').values({ ...valores, contribuinte_id: id }).execute();
      return;
    }
    const a = await trx.selectFrom('irpf_autorizacoes').select('version').where('id', '=', autorizacaoId).where('contribuinte_id', '=', id).executeTakeFirst();
    if (!a) throw NotFound('Autorização não encontrada');
    if (a.version !== version) throw Conflict(CONFLITO);
    await trx.updateTable('irpf_autorizacoes').set({ ...valores, version: version + 1 }).where('id', '=', autorizacaoId).execute();
  });
}

export async function excluirAutorizacao(usuario: SessionUser, id: string, autorizacaoId: string) {
  await alterar(usuario, id, 'Autorização de acesso excluída', async (trx) => {
    const r = await trx.deleteFrom('irpf_autorizacoes').where('id', '=', autorizacaoId).where('contribuinte_id', '=', id).executeTakeFirst();
    if (!r.numDeletedRows) throw NotFound('Autorização não encontrada');
  });
}
