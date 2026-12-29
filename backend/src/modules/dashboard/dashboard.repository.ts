import { sql } from 'kysely';
import { db } from '../../db/index.js';
import { alteracoesVisiveis } from '../audit/audit.repository.js';
import { pode, type Acesso } from '../permissoes/permissoes.repository.js';
import { PROCURACAO_ATIVA, TODOS_CAMPOS, camposFaltantes } from '../clientes/ficha.rules.js';

/**
 * Métricas da tela inicial (dashboard). Tudo derivado dos dados já existentes:
 * clientes, convenções e a trilha de auditoria.
 */

const n = (v: unknown): number => Number(v ?? 0);

/** Dias entre hoje (00:00) e uma data 'YYYY-MM-DD'. Negativo = já venceu. */
function diasAte(dateStr: string): number {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const due = new Date(y, m - 1, d);
  return Math.round((due.getTime() - hoje.getTime()) / 86_400_000);
}

export interface Vencimento {
  categoria: 'procuracao' | 'laudo';
  tipo: string; // ex.: 'Procuração e-Consignado', 'Laudo SST'
  data: string; // YYYY-MM-DD
  dias: number; // dias até o vencimento (negativo = vencido)
  registro_id: string; // cliente_id
  registro_codigo: number | null;
  registro_nome: string;
  destino: 'cliente';
}

/** Considera vencimentos já vencidos ou que vencem nos próximos 90 dias. */
const dentroDaJanela = (dias: number) => dias <= 90;

async function getVencimentos(): Promise<Vencimento[]> {
  const itens: Vencimento[] = [];

  // ----- Procurações + laudo SST (por cliente; dados em cliente_folha) -----
  const clientes = await db
    .selectFrom('clientes')
    .innerJoin('cliente_folha', 'cliente_folha.cliente_id', 'clientes.id')
    .select([
      'clientes.id',
      'clientes.codigo',
      'clientes.nome',
      'cliente_folha.venc_procuracao_det_fgts',
      'cliente_folha.venc_procuracao_det_fgts_situacao',
      'cliente_folha.venc_procuracao_econsignado',
      'cliente_folha.venc_procuracao_econsignado_situacao',
      'cliente_folha.data_vencimento_laudo',
    ])
    .where((eb) =>
      eb.or([
        eb('cliente_folha.venc_procuracao_det_fgts', 'is not', null),
        eb('cliente_folha.venc_procuracao_econsignado', 'is not', null),
        eb('cliente_folha.data_vencimento_laudo', 'is not', null),
      ]),
    )
    .execute();

  // Só procuração "Ativa" tem vencimento a acompanhar; nas demais situações a
  // data (se existir) é resquício e não deve gerar alerta.
  const procFields: Array<[keyof (typeof clientes)[number], keyof (typeof clientes)[number], string]> = [
    ['venc_procuracao_econsignado', 'venc_procuracao_econsignado_situacao', 'Procuração e-Consignado'],
    ['venc_procuracao_det_fgts', 'venc_procuracao_det_fgts_situacao', 'Procuração DET e FGTS'],
  ];

  for (const c of clientes) {
    for (const [field, situacao, tipo] of procFields) {
      const data = c[field] as string | null;
      if (!data || c[situacao] !== PROCURACAO_ATIVA) continue;
      const dias = diasAte(data);
      if (!dentroDaJanela(dias)) continue;
      itens.push({
        categoria: 'procuracao',
        tipo,
        data,
        dias,
        registro_id: c.id,
        registro_codigo: c.codigo,
        registro_nome: c.nome,
        destino: 'cliente',
      });
    }
    if (c.data_vencimento_laudo) {
      const dias = diasAte(c.data_vencimento_laudo);
      if (dentroDaJanela(dias)) {
        itens.push({
          categoria: 'laudo',
          tipo: 'Laudo SST',
          data: c.data_vencimento_laudo,
          dias,
          registro_id: c.id,
          registro_codigo: c.codigo,
          registro_nome: c.nome,
          destino: 'cliente',
        });
      }
    }
  }

  // Mais urgentes primeiro (menor nº de dias).
  return itens.sort((a, b) => a.dias - b.dias);
}

async function getKpis(vencimentos: Vencimento[] | null) {
  const clientes = await db
    .selectFrom('clientes')
    .select((eb) => [
      eb.fn.countAll().as('total'),
      eb.fn
        .sum(sql<number>`case when clientes.situacao ilike 'ativ%' then 1 else 0 end`)
        .as('ativos'),
    ])
    .executeTakeFirst();

  return {
    clientes_total: n(clientes?.total),
    clientes_ativos: n(clientes?.ativos),
    // Urgência derivada do bloco de vencimentos.
    vencimentos_vencidos: vencimentos && vencimentos.filter((v) => v.dias < 0).length,
    vencimentos_30: vencimentos && vencimentos.filter((v) => v.dias >= 0 && v.dias <= 30).length,
  };
}

async function getComposicao() {
  const porColuna = async (col: 'responsavel' | 'regime_tributacao' | 'situacao') => {
    const rows = await db
      .selectFrom('clientes')
      .select((eb) => [col, eb.fn.countAll().as('total')])
      .where(col, 'is not', null)
      .where(col, '!=', '')
      .groupBy(col)
      .orderBy('total', 'desc')
      .execute();
    return rows.map((r) => ({ label: String(r[col]), total: n(r.total) }));
  };

  const [por_responsavel, por_regime, por_situacao] = await Promise.all([
    porColuna('responsavel'),
    porColuna('regime_tributacao'),
    porColuna('situacao'),
  ]);

  return { por_responsavel, por_regime, por_situacao };
}

/**
 * O dashboard é do setor pessoal: entram as alterações dele e as do cadastro
 * geral do cliente (setor NULL) — só as dos módulos que o usuário vê.
 */
async function getAtividade(acesso: Acesso) {
  const doSetorPessoal = alteracoesVisiveis('pessoal', acesso);
  const desde = async (dias: number) => {
    const corte = new Date(Date.now() - dias * 86_400_000);
    const row = await db
      .selectFrom('alteracoes')
      .select((eb) => eb.fn.countAll().as('total'))
      .where(sql<boolean>`created_at >= ${corte}`)
      .where(doSetorPessoal)
      .executeTakeFirst();
    return n(row?.total);
  };

  const [ultimos_7, ultimos_30, recentes] = await Promise.all([
    desde(7),
    desde(30),
    db
      .selectFrom('alteracoes')
      .select([
        'id',
        'entidade',
        'entidade_id',
        'entidade_label',
        'acao',
        'usuario_nome',
        'alteracoes',
        'created_at',
      ])
      .where(doSetorPessoal)
      .orderBy('created_at', 'desc')
      .limit(6)
      .execute(),
  ]);

  return { ultimos_7, ultimos_30, recentes };
}

export interface ClienteIncompleto {
  id: string;
  codigo: number;
  nome: string;
  faltantes: number; // quantidade de campos em branco na Visão geral
}

/**
 * Empresas com a Visão geral incompleta.
 *
 * A regra de o que é exigível vive em `ficha.rules.ts` (fonte única, também
 * consumida pelo formulário): um campo só conta quando o quadro dele aparece
 * para o tipo daquele cliente, quando é obrigatório de fato, e — nos
 * condicionais — quando a dependência está satisfeita. Sem isso o painel
 * cobrava, por exemplo, "operadora do plano" de quem não concede plano.
 */
async function getIncompletos(): Promise<ClienteIncompleto[]> {
  const camposCliente = [
    ...new Set(TODOS_CAMPOS.filter((c) => c.origem === 'cliente').map((c) => c.campo)),
  ];
  const camposFolha = [
    ...new Set(TODOS_CAMPOS.filter((c) => c.origem === 'folha').map((c) => c.campo)),
  ];

  const rows = await db
    .selectFrom('clientes')
    .leftJoin('cliente_folha', 'cliente_folha.cliente_id', 'clientes.id')
    .select([
      'clientes.id',
      'clientes.codigo',
      'clientes.nome',
      ...camposCliente.map((c) => `clientes.${c}` as never),
      ...camposFolha.map((c) => `cliente_folha.${c}` as never),
    ])
    .orderBy('clientes.nome')
    .execute();

  return rows
    .map((r) => {
      const faltantes = camposFaltantes(r as unknown as Record<string, unknown>);
      return {
        id: (r as { id: string }).id,
        codigo: (r as { codigo: number }).codigo,
        nome: (r as { nome: string }).nome,
        faltantes: faltantes.length,
      };
    })
    .filter((r) => r.faltantes > 0);
}

export interface EventoProximo {
  id: string;
  cliente_id: string;
  codigo: number;
  nome: string;
  colaborador: string | null;
  descricao: string | null;
  competencia: string;
  meses: number; // diferença em meses até a competência (0 = mês atual, <0 = passado)
}

/** Diferença em meses entre a competência 'YYYY-MM-DD' e o mês atual. */
function mesesAte(competencia: string): number {
  const hoje = new Date();
  const [y, m] = competencia.slice(0, 10).split('-').map(Number);
  return (y - hoje.getFullYear()) * 12 + (m - 1 - hoje.getMonth());
}

/**
 * Eventos futuros "a lançar" cuja competência é o mês atual, já passou (atrasado)
 * ou está próxima (até 2 meses à frente). A competência é um mês de referência,
 * então a proximidade é medida em meses, não em dias.
 */
async function getEventosProximos(): Promise<EventoProximo[]> {
  const rows = await db
    .selectFrom('eventos_futuros')
    .innerJoin('clientes', 'clientes.id', 'eventos_futuros.cliente_id')
    .select([
      'eventos_futuros.id',
      'eventos_futuros.cliente_id',
      'clientes.codigo',
      'clientes.nome',
      'eventos_futuros.colaborador_nome',
      'eventos_futuros.descricao',
      'eventos_futuros.competencia',
    ])
    .where('eventos_futuros.situacao', '=', 'A lançar')
    .where('eventos_futuros.setor', '=', 'pessoal')
    .execute();

  return rows
    .map((r) => ({
      id: r.id,
      cliente_id: r.cliente_id,
      codigo: r.codigo,
      nome: r.nome,
      colaborador: r.colaborador_nome,
      descricao: r.descricao,
      competencia: r.competencia,
      meses: mesesAte(r.competencia),
    }))
    .filter((e) => e.meses <= 2)
    .sort((a, b) => a.meses - b.meses);
}

/** Blocos do painel. `null` = o usuário não vê o módulo de onde o bloco sai. */
export async function getDashboard(acesso: Acesso) {
  const ficha = pode(acesso, 'pessoal.informacoes', 'ver');
  const carteira = ficha || pode(acesso, 'clientes', 'ver');
  const vencimentos = ficha ? await getVencimentos() : null;
  const [kpis, composicao, atividade, incompletos, eventos] = await Promise.all([
    carteira ? getKpis(vencimentos) : null,
    carteira ? getComposicao() : null,
    pode(acesso, 'pessoal.alteracoes', 'ver') ? getAtividade(acesso) : null,
    ficha ? getIncompletos() : null,
    pode(acesso, 'pessoal.eventos', 'ver') ? getEventosProximos() : null,
  ]);
  return { kpis, vencimentos, composicao, atividade, incompletos, eventos };
}
