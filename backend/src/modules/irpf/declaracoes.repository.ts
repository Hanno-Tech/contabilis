import { sql } from 'kysely';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { AppError, BadRequest, Conflict, Forbidden, NotFound } from '../../lib/errors.js';
import { diasEntre, hoje } from '../../lib/hoje.js';
import type { Modulo } from '../permissoes/catalogo.js';
import { pode } from '../permissoes/permissoes.repository.js';
import { alterarDeclaracao, CONFLITO, dentroDoAlcance, podeNaDeclaracao, registrar, type Quem, type Trx } from './irpf.alcance.js';
import {
  ACOES_RECEITA, cpfObrigatorio, data, dataOpcional, dinheiro, ENCERRAMENTOS, FORMAS_QUOTA, mascararCpf, NATUREZAS,
  QUOTA_UNICA, SITUACOES_ITEM, SITUACOES_QUOTA, SITUACOES_RECEITA, texto, textoObrigatorio, uuid, uuidOpcional, versao,
  type Natureza,
} from './irpf.dominio.js';

// ------------------------------------------------------------------- Consultas

const numero = (v: string | null) => (v === null ? null : Number(v));

/** Prazo que vale: o próprio; sem ele, o oficial do exercício — só para a original. */
const PRAZO = sql<string | null>`coalesce(d.prazo, case when d.sequencia = 0 then ep.prazo_final end)`;

const cartoes = (quem: Quem) =>
  db
    .selectFrom('irpf_declaracoes as d')
    .innerJoin('irpf_contribuintes as c', 'c.id', 'd.contribuinte_id')
    .innerJoin('irpf_colunas as k', 'k.id', 'd.coluna_id')
    .leftJoin('usuarios as u', 'u.id', 'd.responsavel_id')
    .leftJoin('irpf_exercicio_prazos as ep', (j) =>
      j.onRef('ep.exercicio', '=', 'd.exercicio').onRef('ep.natureza', '=', 'd.natureza'),
    )
    .leftJoin('irpf_honorarios as h', 'h.declaracao_id', 'd.id')
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('irpf_situacoes_receita as sr')
          .select(['sr.situacao', 'sr.proxima_acao', 'sr.prazo_acao', 'sr.proxima_consulta'])
          .whereRef('sr.declaracao_id', '=', 'd.id')
          .orderBy('sr.id', 'desc')
          .limit(1)
          .as('r'),
      (j) => j.onTrue(),
    )
    .select([
      'd.id', 'd.contribuinte_id', 'd.exercicio', 'd.natureza', 'd.sequencia', 'd.coluna_id', 'd.coluna_desde',
      'd.responsavel_id', 'd.prioridade', 'd.complexidade', 'd.modelo', 'd.resultado', 'd.resultado_valor',
      'd.proxima_cobranca', 'd.aprovada_cliente_em', 'd.transmitida_em', 'd.encerramento', 'd.excluida_em', 'd.version',
      'c.nome', 'c.cpf', 'c.representante_nome', 'u.nome as responsavel_nome', 'k.transmitida as coluna_transmitida', 'k.final as coluna_final',
      'h.valor as honorario_valor', 'h.isento as honorario_isento', 'h.vencimento as honorario_vencimento', 'h.cliente_avisou_em as honorario_avisou',
      'r.situacao as receita_situacao', 'r.proxima_acao as receita_acao', 'r.prazo_acao as receita_prazo',
      'r.proxima_consulta as receita_consulta',
      PRAZO.as('prazo_efetivo'),
      sql<string>`coalesce((select sum(x.valor) from irpf_honorario_recebimentos x
        where x.declaracao_id = d.id and x.estornado_em is null), 0)`.as('honorario_recebido'),
      sql<number>`(select count(*)::int from irpf_checklist_itens i where i.declaracao_id = d.id)`.as('itens_total'),
      sql<number>`(select count(*)::int from irpf_checklist_itens i where i.declaracao_id = d.id
        and i.situacao in ('aprovado', 'nao_se_aplica'))`.as('itens_prontos'),
      sql<number>`(select count(*)::int from irpf_checklist_itens i where i.declaracao_id = d.id and i.obrigatorio
        and i.dispensa_motivo is null and i.situacao not in ('aprovado', 'nao_se_aplica'))`.as('obrigatorios_pendentes'),
      sql<number>`(select count(*)::int from irpf_arquivos a where a.declaracao_id = d.id and a.categoria = 'documento'
        and a.situacao = 'disponivel' and a.excluido_em is null and a.substituido_em is null
        and a.conferencia = 'aguardando')`.as('arquivos_a_conferir'),
    ])
    .where((eb) => dentroDoAlcance(quem)(eb as never) as never);

type LinhaCartao = Awaited<ReturnType<ReturnType<typeof cartoes>['execute']>>[number];

export type SituacaoHonorario = 'nao_definido' | 'isento' | 'pendente' | 'parcial' | 'em_conferencia' | 'pago';

/** `avisou`: o cliente disse no portal que pagou, e ninguém confirmou ainda. */
export function situacaoHonorario(valor: number | null, isento: boolean | null, recebido: number, avisou: boolean): SituacaoHonorario {
  if (valor === null) return 'nao_definido';
  if (isento) return 'isento';
  if (recebido >= valor) return 'pago';
  if (avisou) return 'em_conferencia';
  return recebido > 0 ? 'parcial' : 'pendente';
}

/** Linha da consulta no formato da tela. Honorário só vai para quem pode ver. */
function paraCartao(quem: Quem, l: LinhaCartao) {
  const { cpf, honorario_valor, honorario_isento, honorario_recebido, honorario_vencimento, honorario_avisou, coluna_transmitida, coluna_final, ...d } = l;
  const verHonorario = pode(quem.acesso, 'irpf.honorarios', 'ver');
  const dia = hoje();
  return {
    ...d,
    resultado_valor: numero(d.resultado_valor),
    cpf: mascararCpf(cpf),
    dias_na_etapa: diasEntre(d.coluna_desde.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }), dia),
    na_etapa_final: coluna_final,
    na_etapa_transmitida: coluna_transmitida,
    atrasada: !d.encerramento && !d.transmitida_em && !!d.prazo_efetivo && d.prazo_efetivo < dia,
    honorario: verHonorario
      ? {
          situacao: situacaoHonorario(numero(honorario_valor), honorario_isento, Number(honorario_recebido), !!honorario_avisou),
          vencimento: honorario_vencimento,
          valor: numero(honorario_valor),
          recebido: Number(honorario_recebido),
        }
      : null,
    pode: {
      editar: podeNaDeclaracao(quem, d.responsavel_id, 'editar'),
      excluir: podeNaDeclaracao(quem, d.responsavel_id, 'excluir'),
    },
  };
}
export type Cartao = ReturnType<typeof paraCartao>;

export async function listarCartoes(quem: Quem, filtro: { exercicio?: number; contribuinte_id?: string } = {}) {
  let q = cartoes(quem).where('d.excluida_em', 'is', null);
  if (filtro.exercicio) q = q.where('d.exercicio', '=', filtro.exercicio);
  if (filtro.contribuinte_id) q = q.where('d.contribuinte_id', '=', filtro.contribuinte_id);
  return (await q.orderBy('d.exercicio', 'desc').orderBy('c.nome').orderBy('d.sequencia').execute()).map((l) => paraCartao(quem, l));
}

export async function listarLixeira(quem: Quem) {
  const linhas = await cartoes(quem).where('d.excluida_em', 'is not', null).orderBy('d.excluida_em', 'desc').execute();
  return linhas.map((l) => paraCartao(quem, l)).filter((c) => c.pode.excluir);
}

export const listarColunas = () =>
  db.selectFrom('irpf_colunas').selectAll().orderBy('ordem').execute();

/** Detalhe completo. A permissão de ver já foi conferida pelo middleware. */
export async function obterDeclaracao(quem: Quem, id: string) {
  const linha = await cartoes(quem).where('d.id', '=', id).executeTakeFirst();
  if (!linha) throw NotFound('Declaração não encontrada');
  const cartao = paraCartao(quem, linha);
  const [extra, itens, dependentes, quotas, receita, honorario, outras] = await Promise.all([
    db
      .selectFrom('irpf_declaracoes')
      .select(['prazo', 'nota_interna', 'recibo_anterior', 'motivo_retificacao', 'original_externa', 'retifica_id',
        'aprovada_canal', 'encerrada_em', 'encerramento_motivo'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('irpf_checklist_itens as i')
      .leftJoin('usuarios as uc', 'uc.id', 'i.conferido_por')
      .leftJoin('usuarios as ud', 'ud.id', 'i.digitado_por')
      .select(['i.id', 'i.titulo', 'i.orientacao', 'i.grupo', 'i.obrigatorio', 'i.sensivel',
        sql<number>`(select count(*)::int from irpf_arquivos a where a.item_id = i.id and a.situacao = 'disponivel'
          and a.excluido_em is null and a.substituido_em is null)`.as('arquivos'), 'i.situacao', 'i.motivo', 'i.previsao',
        'i.dispensa_motivo', 'i.conferido_em', 'uc.nome as conferido_por', 'i.digitado_em', 'ud.nome as digitado_por', 'i.version'])
      .where('i.declaracao_id', '=', id)
      .orderBy('i.ordem')
      .orderBy('i.titulo')
      .execute(),
    db.selectFrom('irpf_dependentes').select(['nome', 'cpf', 'relacao', 'em_conjunto']).where('declaracao_id', '=', id).orderBy('nome').execute(),
    db.selectFrom('irpf_quotas').select(['numero', 'vencimento', 'valor_base', 'forma', 'situacao']).where('declaracao_id', '=', id).orderBy('numero').execute(),
    db
      .selectFrom('irpf_situacoes_receita as r')
      .leftJoin('usuarios as u', 'u.id', 'r.registrada_por')
      .select(['r.id', 'r.situacao', 'r.detalhe', 'r.proxima_acao', 'r.prazo_acao', 'r.proxima_consulta', 'r.created_at', 'u.nome as registrada_por'])
      .where('r.declaracao_id', '=', id)
      .orderBy('r.id', 'desc')
      .execute(),
    pode(quem.acesso, 'irpf.honorarios', 'ver') ? obterHonorario(id) : null,
    listarCartoes(quem, { exercicio: linha.exercicio, contribuinte_id: linha.contribuinte_id }),
  ]);
  return {
    ...cartao,
    ...extra,
    itens,
    dependentes,
    quotas: quotas.map((q) => ({ ...q, valor_base: Number(q.valor_base) })),
    receita,
    honorario_detalhe: honorario,
    outras: outras.filter((o) => o.id !== id).map((o) => ({ id: o.id, sequencia: o.sequencia })),
    avisos: await cpfsRepetidos(id, linha.exercicio, linha.cpf, dependentes),
  };
}

/** Avisa CPF que aparece em outra declaração do ano — sem dizer de quem, que pode estar fora do alcance. */
async function cpfsRepetidos(id: string, exercicio: number, titular: string, dependentes: { nome: string; cpf: string | null }[]) {
  const cpfs = dependentes.flatMap((d) => (d.cpf ? [d.cpf] : []));
  const { rows } = await sql<{ cpf: string; papel: 'titular' | 'dependente' }>`
    select distinct x.cpf, 'dependente' as papel from irpf_dependentes x join irpf_declaracoes d on d.id = x.declaracao_id
     where d.exercicio = ${exercicio} and d.excluida_em is null and d.encerramento is null
       and d.contribuinte_id <> (select contribuinte_id from irpf_declaracoes where id = ${id})
       and x.cpf = any(${[titular, ...cpfs]}::text[])
    union
    select distinct c.cpf, 'titular' from irpf_contribuintes c join irpf_declaracoes d on d.contribuinte_id = c.id
     where d.exercicio = ${exercicio} and d.excluida_em is null and d.encerramento is null and c.cpf = any(${cpfs}::text[])
  `.execute(db);
  return rows.map(({ cpf, papel }) => {
    const nome = cpf === titular ? 'O titular' : (dependentes.find((d) => d.cpf === cpf)?.nome ?? 'Um dependente');
    return `${nome} também consta como ${papel} em outra declaração de ${exercicio}. Confira se está correto.`;
  });
}

export async function listarHistorico(quem: Quem, id: string) {
  const linhas = await db
    .selectFrom('irpf_historico')
    .select(['id', 'modulo', 'descricao', 'usuario_nome', 'created_at'])
    .where('declaracao_id', '=', id)
    .orderBy('id', 'desc')
    .limit(300)
    .execute();
  return linhas.filter((l) => l.modulo === 'irpf.declaracoes' || pode(quem.acesso, l.modulo as Modulo, 'ver'));
}

// ------------------------------------------------------------------- Checklist

const comAno = (t: string | null, exercicio: number) =>
  t && t.replaceAll('{exercicio}', String(exercicio)).replaceAll('{ano_calendario}', String(exercicio - 1));

/** Copia itens do modelo. Sem escolha explícita, entram os padrões da natureza. */
async function copiarModelo(trx: Trx, id: string, exercicio: number, natureza: Natureza, escolhidos?: string[]) {
  const modelo = await trx.selectFrom('irpf_checklist_modelo').selectAll().where('ativo', '=', true).execute();
  const itens = modelo.filter((m) =>
    escolhidos
      ? escolhidos.includes(m.id)
      : m.aplicar_por_padrao && (m.naturezas.length === 0 || m.naturezas.includes(natureza)),
  );
  if (escolhidos && itens.length !== new Set(escolhidos).size) {
    throw BadRequest('Um item do checklist não existe mais. Recarregue a página.');
  }
  if (itens.length === 0) return;
  await trx
    .insertInto('irpf_checklist_itens')
    .values(
      itens.map((m) => ({
        declaracao_id: id, titulo: comAno(m.titulo, exercicio)!, orientacao: comAno(m.orientacao, exercicio),
        grupo: m.grupo, ordem: m.ordem, obrigatorio: m.obrigatorio, sensivel: m.sensivel,
      })),
    )
    .execute();
}

// ------------------------------------------------------------- Abrir declaração

const honorarioCampos = {
  valor: dinheiro,
  isento: z.boolean(),
  vencimento: dataOpcional,
  observacao: texto(),
};
const honorarioCoerente = (h: { valor: number; isento: boolean }) => h.isento === (h.valor === 0);
const ERRO_HONORARIO = 'Informe o valor do honorário ou marque como isento';

export const novaDeclaracaoSchema = z
  .object({
    contribuinte_id: uuid,
    exercicio: z.number().int(),
    natureza: z.enum(NATUREZAS),
    responsavel_id: uuidOpcional,
    prazo: dataOpcional,
    prioridade: z.enum(['baixa', 'media', 'alta']),
    /** Retificadora de declaração entregue por outro contador. */
    original_externa: z.boolean(),
    motivo_retificacao: texto(),
    recibo_anterior: texto(50),
    itens: z.array(uuid).optional(),
    honorario: z.object(honorarioCampos).refine(honorarioCoerente, ERRO_HONORARIO).nullable(),
  })
  .refine((d) => !d.original_externa || d.motivo_retificacao, { path: ['motivo_retificacao'], message: 'Informe o motivo da retificação' });

/** Quem não edita as dos colegas só cria para si e não passa adiante. */
function conferirResponsavel(quem: Quem, responsavelId: string | null) {
  if (!podeNaDeclaracao(quem, responsavelId, 'editar')) {
    throw Forbidden('Você só pode ter declarações sob a sua própria responsabilidade.');
  }
}

async function conferirUsuarioAtivo(trx: Trx, id: string | null) {
  if (!id) return;
  const u = await trx.selectFrom('usuarios').select('id').where('id', '=', id).where('ativo', '=', true).executeTakeFirst();
  if (!u) throw BadRequest('O responsável escolhido não está ativo.');
}

const colunaInicial = async (trx: Trx) =>
  (await trx.selectFrom('irpf_colunas').select('id').where('inicial', '=', true).executeTakeFirstOrThrow()).id;

const JA_EXISTE = () =>
  new AppError(409, 'Este contribuinte já tem uma declaração neste exercício. Para corrigir uma já entregue, abra a retificadora dela.', 'JA_EXISTE');

export const loteSchema = z.object({
  contribuinte_ids: z.array(uuid).min(1).max(50),
  exercicio: z.number().int(),
  /** Cada uma vai para o responsável padrão da pessoa; sem ele, para este (ou para ninguém). */
  responsavel_id: uuidOpcional,
  honorario: z.object(honorarioCampos).refine(honorarioCoerente, ERRO_HONORARIO).nullable(),
});

/** Abre várias de uma vez. O que não puder ser aberto volta com o motivo, sem impedir as demais. */
export async function criarEmLote(quem: Quem, input: z.infer<typeof loteSchema>) {
  const pessoas = await db.selectFrom('irpf_contribuintes').select(['id', 'nome', 'responsavel_padrao_id']).where('id', 'in', input.contribuinte_ids).orderBy('nome').execute();
  const ativos = new Set((await db.selectFrom('usuarios').select('id').where('ativo', '=', true).execute()).map((u) => u.id));
  let criadas = 0;
  const ignoradas: { nome: string; motivo: string }[] = [];
  for (const p of pessoas) {
    try {
      const padrao = p.responsavel_padrao_id && ativos.has(p.responsavel_padrao_id) ? p.responsavel_padrao_id : null;
      await criarDeclaracao(quem, {
        contribuinte_id: p.id, exercicio: input.exercicio, natureza: 'ajuste_anual', responsavel_id: padrao ?? input.responsavel_id, prazo: null,
        prioridade: 'media', original_externa: false, motivo_retificacao: null, recibo_anterior: null, honorario: input.honorario,
      });
      criadas++;
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      ignoradas.push({ nome: p.nome, motivo: err.message });
    }
  }
  return { criadas, ignoradas };
}

/** Cria declaração, checklist e honorário de uma vez: ou grava tudo, ou nada. */
export async function criarDeclaracao(quem: Quem, input: z.infer<typeof novaDeclaracaoSchema>): Promise<string> {
  conferirResponsavel(quem, input.responsavel_id);
  if (input.honorario && !pode(quem.acesso, 'irpf.honorarios', 'editar')) throw Forbidden('Você não pode definir honorários.');
  return db.transaction().execute(async (trx) => {
    await conferirUsuarioAtivo(trx, input.responsavel_id);
    const c = await trx.selectFrom('irpf_contribuintes').select(['id', 'ativo']).where('id', '=', input.contribuinte_id).forUpdate().executeTakeFirst();
    if (!c) throw BadRequest('Contribuinte não encontrado.');
    if (!c.ativo) throw BadRequest('Este contribuinte está inativo.');
    const ex = await trx.selectFrom('irpf_exercicios').select('situacao').where('ano', '=', input.exercicio).executeTakeFirst();
    if (!ex) throw BadRequest('Exercício não cadastrado.');
    if (ex.situacao === 'encerrado') throw BadRequest('Este exercício está encerrado.');

    const existente = await trx
      .selectFrom('irpf_declaracoes')
      .select('id')
      .where('contribuinte_id', '=', c.id)
      .where('exercicio', '=', input.exercicio)
      .where('excluida_em', 'is', null)
      .executeTakeFirst();
    if (existente) throw JA_EXISTE();

    const { id } = await trx
      .insertInto('irpf_declaracoes')
      .values({
        contribuinte_id: c.id, exercicio: input.exercicio, natureza: input.natureza,
        sequencia: input.original_externa ? 1 : 0, original_externa: input.original_externa,
        motivo_retificacao: input.original_externa ? input.motivo_retificacao : null,
        recibo_anterior: input.recibo_anterior,
        coluna_id: await colunaInicial(trx), responsavel_id: input.responsavel_id,
        prazo: input.prazo, prioridade: input.prioridade,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await copiarModelo(trx, id, input.exercicio, input.natureza, input.itens);
    await registrar(trx, quem.usuario, { declaracao_id: id, modulo: 'irpf.declaracoes', descricao: 'Declaração aberta' });
    if (input.honorario) {
      await trx.insertInto('irpf_honorarios').values({ ...input.honorario, declaracao_id: id }).execute();
      await registrar(trx, quem.usuario, { declaracao_id: id, modulo: 'irpf.honorarios', descricao: 'Honorário definido' });
    }
    return id;
  });
}

export const retificadoraSchema = z.object({
  motivo: textoObrigatorio('Informe o motivo da retificação'),
  recibo_anterior: texto(50),
  /** Leva o checklist como está (o que já foi conferido continua conferido). */
  aproveitar_checklist: z.boolean(),
});

export async function abrirRetificadora(quem: Quem, id: string, input: z.infer<typeof retificadoraSchema>): Promise<string> {
  return (await alterarDeclaracao<string>(quem.usuario, id, null, async (trx, d) => {
    if (!d.transmitida_em) throw BadRequest('Só se retifica declaração já transmitida.');
    // Com o contribuinte travado, duas retificadoras não nascem ao mesmo tempo.
    await trx.selectFrom('irpf_contribuintes').select('id').where('id', '=', d.contribuinte_id).forUpdate().execute();
    const doAno = await trx
      .selectFrom('irpf_declaracoes')
      .select(['sequencia', 'excluida_em'])
      .where('contribuinte_id', '=', d.contribuinte_id)
      .where('exercicio', '=', d.exercicio)
      .execute();
    if (doAno.some((x) => !x.excluida_em && x.sequencia > d.sequencia)) {
      throw BadRequest('Já existe uma retificadora mais nova. Abra a partir da última.');
    }
    const { id: nova } = await trx
      .insertInto('irpf_declaracoes')
      .values({
        contribuinte_id: d.contribuinte_id, exercicio: d.exercicio, natureza: d.natureza,
        sequencia: Math.max(...doAno.map((x) => x.sequencia)) + 1, retifica_id: d.id,
        motivo_retificacao: input.motivo, recibo_anterior: input.recibo_anterior,
        coluna_id: await colunaInicial(trx), responsavel_id: d.responsavel_id, modelo: d.modelo, complexidade: d.complexidade,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    if (input.aproveitar_checklist) {
      const itens = await trx
        .selectFrom('irpf_checklist_itens')
        .select(['titulo', 'orientacao', 'grupo', 'ordem', 'obrigatorio', 'sensivel', 'situacao', 'motivo', 'previsao', 'dispensa_motivo', 'conferido_por', 'conferido_em'])
        .where('declaracao_id', '=', id)
        .execute();
      if (itens.length) await trx.insertInto('irpf_checklist_itens').values(itens.map((i) => ({ ...i, declaracao_id: nova }))).execute();
    } else {
      await copiarModelo(trx, nova, d.exercicio, d.natureza);
    }
    await trx
      .insertInto('irpf_dependentes')
      .columns(['declaracao_id', 'nome', 'cpf', 'relacao', 'em_conjunto'])
      .expression((eb) =>
        eb.selectFrom('irpf_dependentes').select([sql<string>`${nova}::uuid`.as('x'), 'nome', 'cpf', 'relacao', 'em_conjunto']).where('declaracao_id', '=', id),
      )
      .execute();
    await registrar(trx, quem.usuario, { declaracao_id: nova, modulo: 'irpf.declaracoes', descricao: 'Retificadora aberta' });
    return { historico: 'Aberta uma retificadora desta declaração', retorno: nova };
  }))!;
}

// ------------------------------------------------------------ Alterar declaração

export const declaracaoUpdateSchema = z.object({
  version: versao,
  natureza: z.enum(NATUREZAS),
  responsavel_id: uuidOpcional,
  prioridade: z.enum(['baixa', 'media', 'alta']),
  complexidade: z.enum(['simples', 'intermediaria', 'complexa']).nullable(),
  modelo: z.enum(['a_definir', 'completa', 'simplificada']),
  prazo: dataOpcional,
  resultado: z.enum(['restituir', 'pagar', 'zerado']).nullable(),
  resultado_valor: dinheiro.nullable(),
  recibo_anterior: texto(50),
  nota_interna: texto(5000),
});

const CAMPOS = {
  natureza: 'tipo', responsavel_id: 'responsável', prioridade: 'prioridade', complexidade: 'complexidade', modelo: 'modelo',
  prazo: 'prazo', resultado: 'resultado', resultado_valor: 'valor do resultado', recibo_anterior: 'recibo anterior', nota_interna: 'nota interna',
} as const;

export async function atualizarDeclaracao(quem: Quem, id: string, { version, ...input }: z.infer<typeof declaracaoUpdateSchema>) {
  await alterarDeclaracao(quem.usuario, id, version, async (trx, d) => {
    if (input.resultado === null || input.resultado === 'zerado') input.resultado_valor = null;
    if (input.responsavel_id !== d.responsavel_id) {
      conferirResponsavel(quem, input.responsavel_id);
      await conferirUsuarioAtivo(trx, input.responsavel_id);
    }
    const quotas = await trx.selectFrom('irpf_quotas').select('numero').where('declaracao_id', '=', id).execute();
    if (quotas.length && input.resultado !== 'pagar') throw BadRequest('Apague as quotas antes de mudar o resultado.');
    if (quotas.length > 1 && QUOTA_UNICA.includes(input.natureza)) throw BadRequest('Este tipo de declaração só aceita quota única.');

    const antes: Record<string, unknown> = { ...d, resultado_valor: numero(d.resultado_valor) };
    const mudou = (Object.keys(CAMPOS) as (keyof typeof CAMPOS)[]).filter((k) => antes[k] !== input[k]);
    if (mudou.length === 0) return { historico: [] };
    // O cliente aprovou outro resultado: precisa aprovar de novo.
    const refazerAprovacao = !!d.aprovada_cliente_em && !d.transmitida_em && mudou.some((k) => k === 'resultado' || k === 'resultado_valor' || k === 'modelo');
    await trx
      .updateTable('irpf_declaracoes')
      .set({ ...input, version: d.version + 1, ...(refazerAprovacao ? { aprovada_cliente_em: null, aprovada_canal: null } : {}) })
      .where('id', '=', id)
      .execute();
    return {
      historico: [`Alterado: ${mudou.map((k) => CAMPOS[k]).join(', ')}`, ...(refazerAprovacao ? ['Aprovação do cliente desfeita: o resultado mudou'] : [])],
    };
  });
}

export const moverSchema = z.object({ version: versao, coluna_id: uuid, transmitida_em: dataOpcional });

/** Devolve a etapa de antes e a de depois, para o aviso ao cliente. */
export async function mover(quem: Quem, id: string, input: z.infer<typeof moverSchema>) {
  return (await alterarDeclaracao<{ antes: string; depois: string }>(quem.usuario, id, input.version, async (trx, d) => {
    if (d.encerramento) throw BadRequest('Reabra a declaração antes de mudar a etapa.');
    const coluna = await trx.selectFrom('irpf_colunas').selectAll().where('id', '=', input.coluna_id).executeTakeFirst();
    if (!coluna) throw BadRequest('Etapa não encontrada.');
    const retorno = { antes: d.coluna_id, depois: coluna.id };
    if (coluna.id === d.coluna_id) return { historico: [], retorno };
    let transmitida_em: string | null = null;
    if (coluna.transmitida) {
      transmitida_em = d.transmitida_em ?? input.transmitida_em;
      if (!transmitida_em) throw BadRequest('Informe a data da transmissão.');
      if (transmitida_em > hoje()) throw BadRequest('A data da transmissão não pode ser futura.');
    }
    await trx
      .updateTable('irpf_declaracoes')
      .set({ coluna_id: coluna.id, coluna_desde: new Date(), transmitida_em, version: d.version + 1 })
      .where('id', '=', id)
      .execute();
    return { historico: `Movida para ${coluna.nome}`, retorno };
  }))!;
}

export const encerrarSchema = z
  .object({ version: versao, encerramento: z.enum(ENCERRAMENTOS), motivo: texto() })
  .refine((e) => e.encerramento !== 'outro' || e.motivo, { path: ['motivo'], message: 'Descreva o motivo' });

export async function encerrar(quem: Quem, id: string, input: z.infer<typeof encerrarSchema>) {
  await alterarDeclaracao(quem.usuario, id, input.version, async (trx, d) => {
    if (d.encerramento) throw BadRequest('Esta declaração já está encerrada.');
    if (d.transmitida_em) throw BadRequest('Declaração transmitida não se encerra sem entrega. Mova para a etapa final.');
    await trx
      .updateTable('irpf_declaracoes')
      .set({ encerramento: input.encerramento, encerramento_motivo: input.motivo, encerrada_em: new Date(), version: d.version + 1 })
      .where('id', '=', id)
      .execute();
    return { historico: 'Encerrada sem entrega' };
  });
}

export const soVersaoSchema = z.object({ version: versao });

export async function reabrir(quem: Quem, id: string, version: number) {
  await alterarDeclaracao(quem.usuario, id, version, async (trx, d) => {
    if (!d.encerramento) throw BadRequest('Esta declaração não está encerrada.');
    await trx
      .updateTable('irpf_declaracoes')
      .set({ encerramento: null, encerramento_motivo: null, encerrada_em: null, version: d.version + 1 })
      .where('id', '=', id)
      .execute();
    return { historico: 'Reaberta' };
  });
}

/** `data: null` desfaz a aprovação. */
export const aprovacaoSchema = z.object({ version: versao, data: dataOpcional, canal: texto(100) });

export async function registrarAprovacao(quem: Quem, id: string, input: z.infer<typeof aprovacaoSchema>) {
  await alterarDeclaracao(quem.usuario, id, input.version, async (trx, d) => {
    if (input.data && input.data > hoje()) throw BadRequest('A data da aprovação não pode ser futura.');
    await trx
      .updateTable('irpf_declaracoes')
      .set({ aprovada_cliente_em: input.data, aprovada_canal: input.data ? input.canal : null, version: d.version + 1 })
      .where('id', '=', id)
      .execute();
    return { historico: input.data ? 'Registrada a aprovação do cliente' : 'Desfeita a aprovação do cliente' };
  });
}

/** Cobrança de documentos feita fora do sistema: fica registrada, com a data da próxima. */
export const cobrancaSchema = z.object({ canal: textoObrigatorio('Informe por onde cobrou', 100), proxima_cobranca: dataOpcional });

export async function registrarCobranca(quem: Quem, id: string, input: z.infer<typeof cobrancaSchema>) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx, d) => {
    await trx.updateTable('irpf_declaracoes').set({ proxima_cobranca: input.proxima_cobranca, version: d.version + 1 }).where('id', '=', id).execute();
    return { historico: `Cliente cobrado por ${input.canal}` };
  });
}

export async function excluir(quem: Quem, id: string) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx, d) => {
    if (!pode(quem.acesso, 'irpf.documentos', 'excluir')) {
      const arquivo = await trx.selectFrom('irpf_arquivos').select('id').where('declaracao_id', '=', id).where('situacao', '=', 'disponivel').where('excluido_em', 'is', null).executeTakeFirst();
      if (arquivo) throw Forbidden('Esta declaração tem documentos, e você não pode excluí-los.');
    }
    const depois = await trx.selectFrom('irpf_declaracoes').select('id').where('retifica_id', '=', id).where('excluida_em', 'is', null).executeTakeFirst();
    if (depois) throw BadRequest('Exclua antes a retificadora desta declaração.');
    await trx
      .updateTable('irpf_declaracoes')
      .set({ excluida_em: new Date(), excluida_por: quem.usuario.id, version: d.version + 1 })
      .where('id', '=', id)
      .execute();
    return { historico: 'Enviada para a lixeira' };
  });
}

export async function restaurar(quem: Quem, id: string) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx, d) => {
    await trx.selectFrom('irpf_contribuintes').select('id').where('id', '=', d.contribuinte_id).forUpdate().execute();
    const ocupado = await trx
      .selectFrom('irpf_declaracoes')
      .select('id')
      .where('contribuinte_id', '=', d.contribuinte_id)
      .where('exercicio', '=', d.exercicio)
      .where('sequencia', '=', d.sequencia)
      .where('excluida_em', 'is', null)
      .executeTakeFirst();
    if (ocupado) throw new AppError(409, 'Já existe outra declaração deste contribuinte no lugar desta.', 'JA_EXISTE');
    if (d.retifica_id) {
      const original = await trx.selectFrom('irpf_declaracoes').select('excluida_em').where('id', '=', d.retifica_id).executeTakeFirst();
      if (original?.excluida_em) throw BadRequest('Restaure antes a declaração que esta retifica.');
    }
    await trx.updateTable('irpf_declaracoes').set({ excluida_em: null, excluida_por: null, version: d.version + 1 }).where('id', '=', id).execute();
    return { historico: 'Restaurada da lixeira' };
  });
}

export const dependentesSchema = z.object({
  version: versao,
  dependentes: z
    .array(
      z.object({
        nome: textoObrigatorio('Informe o nome do dependente', 200),
        cpf: cpfObrigatorio.nullable(),
        relacao: textoObrigatorio('Informe a relação', 100),
        em_conjunto: z.boolean(),
      }),
    )
    .max(30)
    .refine((l) => new Set(l.filter((d) => d.cpf).map((d) => d.cpf)).size === l.filter((d) => d.cpf).length, 'CPF repetido na lista'),
});

export async function salvarDependentes(quem: Quem, id: string, input: z.infer<typeof dependentesSchema>) {
  await alterarDeclaracao(quem.usuario, id, input.version, async (trx, d) => {
    const { cpf } = await trx.selectFrom('irpf_contribuintes').select('cpf').where('id', '=', d.contribuinte_id).executeTakeFirstOrThrow();
    if (input.dependentes.some((x) => x.cpf === cpf)) throw BadRequest('O titular não pode ser dependente na própria declaração.');
    await trx.deleteFrom('irpf_dependentes').where('declaracao_id', '=', id).execute();
    if (input.dependentes.length) {
      await trx.insertInto('irpf_dependentes').values(input.dependentes.map((x) => ({ ...x, declaracao_id: id }))).execute();
    }
    await trx.updateTable('irpf_declaracoes').set({ version: d.version + 1 }).where('id', '=', id).execute();
    return { historico: 'Dependentes alterados' };
  });
}

// ------------------------------------------------------------------- Itens

export const novoItemSchema = z.object({
  titulo: textoObrigatorio('Informe o documento', 200),
  grupo: textoObrigatorio('Informe o grupo', 100),
  orientacao: texto(),
  obrigatorio: z.boolean(),
  sensivel: z.boolean(),
});

export async function criarItem(quem: Quem, id: string, input: z.infer<typeof novoItemSchema>) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx) => {
    const { ordem } = await trx
      .selectFrom('irpf_checklist_itens')
      .select(sql<number>`coalesce(max(ordem) filter (where grupo = ${input.grupo}), max(ordem), 0)::int`.as('ordem'))
      .where('declaracao_id', '=', id)
      .executeTakeFirstOrThrow();
    await trx.insertInto('irpf_checklist_itens').values({ ...input, declaracao_id: id, ordem }).execute();
    return { historico: 'Item incluído no checklist' };
  });
}

export const itemUpdateSchema = z
  .object({
    version: versao,
    situacao: z.enum(SITUACOES_ITEM).optional(),
    motivo: texto(),
    previsao: dataOpcional,
    digitado: z.boolean().optional(),
    /** Seguir sem um item obrigatório; `null` desfaz. */
    dispensa_motivo: z.string().trim().min(1, 'Informe o motivo da dispensa').max(500).nullable().optional(),
  })
  .refine((i) => (i.situacao !== 'recusado' && i.situacao !== 'indisponivel') || i.motivo, {
    path: ['motivo'],
    message: 'Informe o motivo',
  });

async function temArquivo(trx: Trx, itemId: string) {
  return !!(await trx
    .selectFrom('irpf_arquivos')
    .select('id')
    .where('item_id', '=', itemId)
    .where('situacao', '=', 'disponivel')
    .where('excluido_em', 'is', null)
    .where('substituido_em', 'is', null)
    .executeTakeFirst());
}

const DESCRICAO_ITEM = {
  pendente: 'voltou a pendente', recebido: 'recebido', aprovado: 'aprovado', recusado: 'recusado',
  nao_se_aplica: 'não se aplica', indisponivel: 'ainda não disponível',
} as const;

export async function atualizarItem(quem: Quem, id: string, itemId: string, input: z.infer<typeof itemUpdateSchema>) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx) => {
    const item = await trx.selectFrom('irpf_checklist_itens').selectAll().where('id', '=', itemId).where('declaracao_id', '=', id).executeTakeFirst();
    if (!item) throw NotFound('Item não encontrado');
    if (item.version !== input.version) throw Conflict(CONFLITO);
    const agora = new Date();
    const historico: string[] = [];
    const set: Record<string, unknown> = {};
    if (input.situacao) {
      if (await temArquivo(trx, itemId)) throw BadRequest('Este item tem arquivos: a situação vem da conferência deles.');
      const conferido = input.situacao === 'aprovado' || input.situacao === 'recusado';
      const comMotivo = input.situacao === 'recusado' || input.situacao === 'indisponivel';
      Object.assign(set, {
        situacao: input.situacao,
        motivo: comMotivo ? input.motivo : null,
        previsao: input.situacao === 'indisponivel' ? input.previsao : null,
        conferido_por: conferido ? quem.usuario.id : null,
        conferido_em: conferido ? agora : null,
      });
      historico.push(`Documento do checklist: ${DESCRICAO_ITEM[input.situacao]}`);
    }
    if (input.digitado !== undefined) {
      Object.assign(set, { digitado_por: input.digitado ? quem.usuario.id : null, digitado_em: input.digitado ? agora : null });
      historico.push(input.digitado ? 'Documento marcado como digitado' : 'Documento desmarcado como digitado');
    }
    if (input.dispensa_motivo !== undefined) {
      set.dispensa_motivo = input.dispensa_motivo;
      historico.push(input.dispensa_motivo ? 'Item obrigatório dispensado' : 'Dispensa de item desfeita');
    }
    await trx.updateTable('irpf_checklist_itens').set({ ...set, version: item.version + 1 }).where('id', '=', itemId).execute();
    return { historico };
  });
}

export async function excluirItem(quem: Quem, id: string, itemId: string) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx) => {
    const arquivo = await trx.selectFrom('irpf_arquivos').select('id').where('item_id', '=', itemId).executeTakeFirst();
    if (arquivo) throw BadRequest('Este item já recebeu arquivos e não pode ser retirado. Marque como "não se aplica" ou dispense.');
    const r = await trx.deleteFrom('irpf_checklist_itens').where('id', '=', itemId).where('declaracao_id', '=', id).executeTakeFirst();
    if (!r.numDeletedRows) throw NotFound('Item não encontrado');
    return { historico: 'Item retirado do checklist' };
  });
}

// ------------------------------------------------------------------ Quotas

export const quotasSchema = z.object({
  version: versao,
  quotas: z
    .array(
      z.object({
        vencimento: data,
        valor_base: dinheiro.refine((v) => v > 0, 'Informe o valor da quota'),
        forma: z.enum(FORMAS_QUOTA),
        situacao: z.enum(SITUACOES_QUOTA),
      }),
    )
    .max(12),
});

export async function salvarQuotas(quem: Quem, id: string, input: z.infer<typeof quotasSchema>) {
  await alterarDeclaracao(quem.usuario, id, input.version, async (trx, d) => {
    if (input.quotas.length && d.resultado !== 'pagar') throw BadRequest('Só há quotas quando o resultado é imposto a pagar.');
    if (input.quotas.length > 1 && QUOTA_UNICA.includes(d.natureza)) throw BadRequest('Este tipo de declaração só aceita quota única.');
    await trx.deleteFrom('irpf_quotas').where('declaracao_id', '=', id).execute();
    if (input.quotas.length) {
      await trx.insertInto('irpf_quotas').values(input.quotas.map((q, i) => ({ ...q, numero: i + 1, declaracao_id: id }))).execute();
    }
    await trx.updateTable('irpf_declaracoes').set({ version: d.version + 1 }).where('id', '=', id).execute();
    return { historico: 'Quotas do imposto alteradas' };
  });
}

// ----------------------------------------------------------------- Receita

export const receitaSchema = z
  .object({
    situacao: z.enum(SITUACOES_RECEITA),
    detalhe: texto(2000),
    proxima_acao: z.enum(ACOES_RECEITA).nullable(),
    prazo_acao: dataOpcional,
    proxima_consulta: dataOpcional,
  })
  .refine((r) => !['com_pendencia', 'intimacao'].includes(r.situacao) || r.proxima_acao, {
    path: ['proxima_acao'], message: 'Informe a próxima ação',
  })
  .refine((r) => r.situacao !== 'intimacao' || r.prazo_acao, { path: ['prazo_acao'], message: 'Informe o prazo da intimação' });

export async function registrarReceita(quem: Quem, id: string, input: z.infer<typeof receitaSchema>) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx, d) => {
    if (!d.transmitida_em) throw BadRequest('Registre a transmissão antes da situação na Receita.');
    await trx.insertInto('irpf_situacoes_receita').values({ ...input, declaracao_id: id, registrada_por: quem.usuario.id }).execute();
    return { historico: 'Situação na Receita registrada' };
  });
}

// -------------------------------------------------------------- Honorários

async function obterHonorario(id: string) {
  const [h, recebimentos] = await Promise.all([
    db.selectFrom('irpf_honorarios').selectAll().where('declaracao_id', '=', id).executeTakeFirst(),
    db
      .selectFrom('irpf_honorario_recebimentos as r')
      .innerJoin('usuarios as u', 'u.id', 'r.registrado_por')
      .select(['r.id', 'r.valor', 'r.recebido_em', 'r.forma', 'r.estornado_em', 'r.estorno_motivo', 'u.nome as registrado_por'])
      .where('r.declaracao_id', '=', id)
      .orderBy('r.recebido_em')
      .orderBy('r.created_at')
      .execute(),
  ]);
  const lista = recebimentos.map((r) => ({ ...r, valor: Number(r.valor) }));
  const recebido = Math.round(lista.filter((r) => !r.estornado_em).reduce((s, r) => s + r.valor * 100, 0)) / 100;
  const valor = h ? Number(h.valor) : null;
  return {
    valor, isento: h?.isento ?? false, vencimento: h?.vencimento ?? null, observacao: h?.observacao ?? null,
    version: h?.version ?? 0, recebido, saldo: valor === null ? null : Math.round((valor - recebido) * 100) / 100,
    situacao: situacaoHonorario(valor, h?.isento ?? null, recebido, !!h?.cliente_avisou_em), recebimentos: lista,
  };
}

const totalRecebido = async (trx: Trx, id: string) =>
  Number(
    (
      await trx
        .selectFrom('irpf_honorario_recebimentos')
        .select(sql<string>`coalesce(sum(valor), 0)`.as('total'))
        .where('declaracao_id', '=', id)
        .where('estornado_em', 'is', null)
        .executeTakeFirstOrThrow()
    ).total,
  );

/** `version: 0` = ainda não havia honorário. */
export const honorarioSchema = z.object({ ...honorarioCampos, version: z.number().int().min(0) }).refine(honorarioCoerente, ERRO_HONORARIO);

export async function salvarHonorario(quem: Quem, id: string, { version, ...input }: z.infer<typeof honorarioSchema>) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx) => {
    const atual = await trx.selectFrom('irpf_honorarios').select('version').where('declaracao_id', '=', id).executeTakeFirst();
    if ((atual?.version ?? 0) !== version) throw Conflict(CONFLITO);
    if ((await totalRecebido(trx, id)) > input.valor) throw BadRequest('O valor não pode ficar abaixo do que já foi recebido.');
    if (atual) await trx.updateTable('irpf_honorarios').set({ ...input, version: version + 1 }).where('declaracao_id', '=', id).execute();
    else await trx.insertInto('irpf_honorarios').values({ ...input, declaracao_id: id }).execute();
    return { historico: atual ? 'Honorário alterado' : 'Honorário definido', modulo: 'irpf.honorarios' };
  });
}

export const recebimentoSchema = z.object({
  valor: dinheiro.refine((v) => v > 0, 'Informe o valor recebido'),
  recebido_em: data,
  forma: texto(100),
});

export async function registrarRecebimento(quem: Quem, id: string, input: z.infer<typeof recebimentoSchema>) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx) => {
    if (input.recebido_em > hoje()) throw BadRequest('A data do recebimento não pode ser futura.');
    const h = await trx.selectFrom('irpf_honorarios').select(['valor', 'isento']).where('declaracao_id', '=', id).executeTakeFirst();
    if (!h || h.isento) throw BadRequest('Defina o valor do honorário antes de registrar recebimentos.');
    if (Math.round((await totalRecebido(trx, id)) * 100 + input.valor * 100) > Math.round(Number(h.valor) * 100)) {
      throw BadRequest('O recebimento é maior que o saldo em aberto.');
    }
    await trx.insertInto('irpf_honorario_recebimentos').values({ ...input, declaracao_id: id, registrado_por: quem.usuario.id }).execute();
    // O aviso do cliente foi atendido.
    await trx.updateTable('irpf_honorarios').set({ cliente_avisou_em: null }).where('declaracao_id', '=', id).execute();
    return { historico: 'Recebimento de honorário registrado', modulo: 'irpf.honorarios' };
  });
}

export const estornoSchema = z.object({ motivo: textoObrigatorio('Informe o motivo do estorno') });

export async function estornar(quem: Quem, id: string, recebimentoId: string, motivo: string) {
  await alterarDeclaracao(quem.usuario, id, null, async (trx) => {
    const r = await trx
      .updateTable('irpf_honorario_recebimentos')
      .set({ estornado_em: new Date(), estornado_por: quem.usuario.id, estorno_motivo: motivo })
      .where('id', '=', recebimentoId)
      .where('declaracao_id', '=', id)
      .where('estornado_em', 'is', null)
      .executeTakeFirst();
    if (!r.numUpdatedRows) throw NotFound('Recebimento não encontrado ou já estornado');
    return { historico: 'Recebimento de honorário estornado', modulo: 'irpf.honorarios' };
  });
}
