import type { ExpressionBuilder } from 'kysely';
import { db } from '../../db/index.js';
import { logErro } from '../../lib/log.js';
import type { Acesso } from '../permissoes/permissoes.repository.js';
import { pode } from '../permissoes/permissoes.repository.js';
import type { Modulo } from '../permissoes/catalogo.js';
import type { Database, FieldChange, Setor, SetorApp } from '../../db/types.js';
import { CAMPOS_EMPRESA } from '../patrimonio/patrimonio.schema.js';
import type { Exercicio } from '../patrimonio/exercicios.repository.js';
import type { SessionUser } from '../../lib/jwt.js';
import {
  CLIENTE_FOLHA_LABELS,
  CLIENTE_GERAL_LABELS,
  EVENTO_LABELS,
  OCORRENCIA_LABELS,
  PENDENCIA_LABELS,
} from './audit.labels.js';
import { CAMPOS_CONTABIL, CAMPOS_IMOVEL, rotulos } from '../contabil/contabil.campos.js';

export type Entidade = 'cliente' | 'ocorrencia' | 'pendencia' | 'evento' | 'imovel' | 'indice';
export type Acao = 'criou' | 'editou' | 'excluiu';

/** Normaliza um valor de campo para string comparável (vazio → null). */
function normalize(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s === '' ? null : s;
}

/** Diferença campo-a-campo entre dois registros, segundo um mapa de rótulos. */
export function diffRegistro(
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
  labels: Record<string, string>,
): FieldChange[] {
  const changes: FieldChange[] = [];
  for (const [campo, rotulo] of Object.entries(labels)) {
    const de = normalize(before?.[campo]);
    const para = normalize(after[campo]);
    if (de !== para) changes.push({ campo, rotulo, de, para });
  }
  return changes;
}

interface WriteArgs {
  entidade: Entidade;
  entidade_id: string;
  entidade_label: string | null;
  acao: Acao;
  usuario: SessionUser;
  alteracoes: FieldChange[];
  /** null = cadastro geral do cliente, que interessa aos dois setores. */
  setor: SetorApp | null;
}

/** Grava um evento de auditoria. Nunca lança — auditoria não pode quebrar o fluxo. */
export async function writeAudit(args: WriteArgs): Promise<void> {
  try {
    await db
      .insertInto('alteracoes')
      .values({
        entidade: args.entidade,
        entidade_id: args.entidade_id,
        entidade_label: args.entidade_label,
        acao: args.acao,
        usuario_id: args.usuario.id,
        usuario_nome: args.usuario.name,
        alteracoes: JSON.stringify(args.alteracoes),
        setor: args.setor,
      })
      .execute();
  } catch (err) {
    logErro('[auditoria] falha ao registrar evento', err);
  }
}

// --------------------------------------------------------------------- Cliente

type CredResumo = Array<{ tipo: string; link?: string | null; usuario: string | null; email: string | null; tem_senha: boolean; tem_email_senha: boolean }>;
type SindicatoResumo = Array<{ sindicato?: string | null; convencao_aplicavel_nome?: string | null; recolhe_contribuicao?: string | null }>;

interface ClienteSnapshot {
  id: string;
  codigo: number;
  nome: string;
  [key: string]: unknown;
}

interface FichaSnapshot extends ClienteSnapshot {
  folha: Record<string, unknown> | null;
  credenciais?: CredResumo;
  sindicatos?: SindicatoResumo;
}

/** Resumo comparável das credenciais mascaradas (sem expor segredos). */
function credResumo(snap: { credenciais?: CredResumo } | null): string {
  if (!snap?.credenciais) return '';
  return [...snap.credenciais]
    .sort((a, b) => a.tipo.localeCompare(b.tipo))
    .map((c) => `${c.tipo}:${c.link ?? ''}:${c.usuario ?? ''}:${c.email ?? ''}:${c.tem_senha}:${c.tem_email_senha}`)
    .join('|');
}

/** Resumo comparável da lista de sindicatos/convenções. */
function sindicatosResumo(snap: { sindicatos?: SindicatoResumo } | null): string {
  if (!snap?.sindicatos) return '';
  return snap.sindicatos
    .map((s) => `${s.sindicato ?? ''}:${s.convencao_aplicavel_nome ?? ''}:${s.recolhe_contribuicao ?? ''}`)
    .join('|');
}

/** Auditoria das informações gerais (tabela `clientes`). */
export async function registrarCliente(
  usuario: SessionUser,
  acao: Acao,
  before: ClienteSnapshot | null,
  after: ClienteSnapshot,
): Promise<void> {
  let alteracoes: FieldChange[] = [];
  if (acao === 'editou') {
    alteracoes = diffRegistro(before, after, CLIENTE_GERAL_LABELS);
    if (alteracoes.length === 0) return; // edição sem mudança real — não registra
  }
  await writeAudit({
    entidade: 'cliente',
    entidade_id: after.id,
    entidade_label: `${after.codigo} — ${after.nome}`,
    acao,
    usuario,
    alteracoes,
    setor: null,
  });
}

/** Auditoria dos dados de folha em diante (tabela `cliente_folha`). */
export async function registrarClienteFolha(
  usuario: SessionUser,
  before: FichaSnapshot,
  after: FichaSnapshot,
): Promise<void> {
  const alteracoes = diffRegistro(before.folha, after.folha ?? {}, CLIENTE_FOLHA_LABELS);
  if (sindicatosResumo(before) !== sindicatosResumo(after)) {
    alteracoes.push({
      campo: 'sindicatos',
      rotulo: 'Informações sindicais',
      de: `${before.sindicatos?.length ?? 0} item(ns)`,
      para: `${after.sindicatos?.length ?? 0} item(ns)`,
    });
  }
  // Credenciais sensíveis: registramos só que mudaram, nunca os valores.
  if (credResumo(before) !== credResumo(after)) {
    alteracoes.push({
      campo: 'credenciais',
      rotulo: 'Senhas / credenciais de acesso',
      de: null,
      para: 'atualizadas',
    });
  }
  if (alteracoes.length === 0) return;
  await writeAudit({
    entidade: 'cliente',
    entidade_id: after.id,
    entidade_label: `${after.codigo} — ${after.nome}`,
    acao: 'editou',
    usuario,
    alteracoes,
    setor: 'pessoal',
  });
}

/** Auditoria da ficha contábil (tabela `cliente_contabil`). */
export async function registrarClienteContabil(
  usuario: SessionUser,
  before: ClienteSnapshot & { contabil: Record<string, unknown> | null },
  after: ClienteSnapshot & { contabil: Record<string, unknown> | null },
): Promise<void> {
  const alteracoes = diffRegistro(before.contabil, after.contabil ?? {}, LABELS_CONTABIL);
  if (alteracoes.length === 0) return;
  await writeAudit({
    entidade: 'cliente',
    entidade_id: after.id,
    entidade_label: `${after.codigo} — ${after.nome}`,
    acao: 'editou',
    usuario,
    alteracoes,
    setor: 'contabil',
  });
}

// ------------------------------------------------------------------ Ocorrência

interface OcorrenciaSnapshot {
  id: string;
  setor: Setor;
  data: string;
  cliente_nome: string;
  situacao: string;
  [key: string]: unknown;
}

/** 'YYYY-MM-DD' -> 'DD/MM/AAAA' para o rótulo do evento. */
function formatData(data: string): string {
  const [y, m, d] = data.slice(0, 10).split('-');
  return y && m && d ? `${d}/${m}/${y}` : data;
}

export async function registrarOcorrencia(
  usuario: SessionUser,
  acao: Acao,
  before: OcorrenciaSnapshot | null,
  after: OcorrenciaSnapshot | null,
): Promise<void> {
  const snap = after ?? before;
  if (!snap) return;
  let alteracoes: FieldChange[] = [];
  if (acao === 'editou') {
    alteracoes = diffRegistro(before, after!, OCORRENCIA_LABELS);
    if (alteracoes.length === 0) return; // edição sem mudança real — não registra
  }
  await writeAudit({
    entidade: 'ocorrencia',
    entidade_id: snap.id,
    entidade_label: `${snap.cliente_nome} — ${formatData(snap.data)}`,
    acao,
    usuario,
    alteracoes,
    setor: snap.setor,
  });
}

// ------------------------------------------------------------------ Pendência

interface PendenciaSnapshot {
  id: string;
  setor: Setor;
  data: string;
  cliente_nome: string;
  situacao: string;
  [key: string]: unknown;
}

export async function registrarPendencia(
  usuario: SessionUser,
  acao: Acao,
  before: PendenciaSnapshot | null,
  after: PendenciaSnapshot | null,
): Promise<void> {
  const snap = after ?? before;
  if (!snap) return;
  let alteracoes: FieldChange[] = [];
  if (acao === 'editou') {
    alteracoes = diffRegistro(before, after!, PENDENCIA_LABELS);
    if (alteracoes.length === 0) return; // edição sem mudança real — não registra
  }
  await writeAudit({
    entidade: 'pendencia',
    entidade_id: snap.id,
    entidade_label: `${snap.cliente_nome} — ${formatData(snap.data)}`,
    acao,
    usuario,
    alteracoes,
    setor: snap.setor,
  });
}

// --------------------------------------------------------------- Evento futuro

interface EventoSnapshot {
  id: string;
  setor: Setor;
  competencia: string;
  cliente_nome: string;
  situacao: string;
  [key: string]: unknown;
}

/** 'YYYY-MM-DD' -> 'MM/AAAA' para o rótulo do evento. */
function formatCompetencia(competencia: string): string {
  const [y, m] = competencia.slice(0, 10).split('-');
  return y && m ? `${m}/${y}` : competencia;
}

export async function registrarEvento(
  usuario: SessionUser,
  acao: Acao,
  before: EventoSnapshot | null,
  after: EventoSnapshot | null,
): Promise<void> {
  const snap = after ?? before;
  if (!snap) return;
  let alteracoes: FieldChange[] = [];
  if (acao === 'editou') {
    alteracoes = diffRegistro(before, after!, EVENTO_LABELS);
    if (alteracoes.length === 0) return; // edição sem mudança real — não registra
  }
  await writeAudit({
    entidade: 'evento',
    entidade_id: snap.id,
    entidade_label: `${snap.cliente_nome} — ${formatCompetencia(snap.competencia)}`,
    acao,
    usuario,
    alteracoes,
    setor: snap.setor,
  });
}

// ---------------------------------------------------------------------- Imóvel

const LABELS_CONTABIL = rotulos(CAMPOS_CONTABIL);
const LABELS_IMOVEL = { cliente_nome: 'Cliente', numero_ordem: 'Número de ordem', ...rotulos(CAMPOS_IMOVEL) };

interface ImovelSnapshot {
  id: string;
  numero_ordem: number;
  cliente_nome: string;
  [key: string]: unknown;
}

export async function registrarImovel(
  usuario: SessionUser,
  acao: Acao,
  before: ImovelSnapshot | null,
  after: ImovelSnapshot | null,
): Promise<void> {
  const snap = after ?? before;
  if (!snap) return;
  let alteracoes: FieldChange[] = [];
  if (acao === 'editou') {
    alteracoes = diffRegistro(before, after!, LABELS_IMOVEL);
    if (alteracoes.length === 0) return; // edição sem mudança real — não registra
  }
  await writeAudit({
    entidade: 'imovel',
    entidade_id: snap.id,
    entidade_label: `${snap.cliente_nome} — imóvel nº ${snap.numero_ordem}`,
    acao,
    usuario,
    alteracoes,
    setor: 'patrimonio',
  });
}

// ----------------------------------------------------------------- Patrimônio

export async function registrarEmpresaPatrimonio(
  usuario: SessionUser,
  cliente: { id: string; codigo: number; nome: string },
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
): Promise<void> {
  const alteracoes = diffRegistro(before, after, CAMPOS_EMPRESA);
  if (alteracoes.length === 0) return;
  await writeAudit({
    entidade: 'cliente',
    entidade_id: cliente.id,
    entidade_label: `${cliente.codigo} — ${cliente.nome}`,
    acao: 'editou',
    usuario,
    alteracoes,
    setor: 'patrimonio',
  });
}

/** Valor venal / IPTU de um ano: entra na trilha como edição do imóvel. */
export async function registrarExercicio(
  usuario: SessionUser,
  imovel: ImovelSnapshot,
  ano: number,
  before: Exercicio | null,
  after: Exercicio | null,
): Promise<void> {
  const rotulosAno = {
    valor_venal: `Valor venal ${ano}`,
    aliquota: `Alíquota do IPTU ${ano} (%)`,
    valor_iptu: `Valor do IPTU ${ano}`,
  };
  const alteracoes = diffRegistro(before as never, (after ?? {}) as never, rotulosAno);
  if (alteracoes.length === 0) return;
  await writeAudit({
    entidade: 'imovel',
    entidade_id: imovel.id,
    entidade_label: `${imovel.cliente_nome} — imóvel nº ${imovel.numero_ordem}`,
    acao: 'editou',
    usuario,
    alteracoes,
    setor: 'patrimonio',
  });
}

export async function registrarIndice(
  usuario: SessionUser,
  id: string,
  municipio: string,
  ano: number,
  de: number | null,
  para: number | null,
): Promise<void> {
  if (de === para) return;
  await writeAudit({
    entidade: 'indice',
    entidade_id: id,
    entidade_label: `${municipio} — ${ano}`,
    acao: de === null ? 'criou' : para === null ? 'excluiu' : 'editou',
    usuario,
    alteracoes: [{ campo: 'percentual', rotulo: 'Índice (%)', de: normalize(de), para: normalize(para) }],
    setor: 'patrimonio',
  });
}

// ---------------------------------------------------------------------- Listar

/** De que módulo é cada evento da trilha: só o vê quem vê o módulo. */
const ORIGENS: Array<{ entidade: Entidade; setor: SetorApp | null; modulo: Modulo }> = [
  { entidade: 'cliente', setor: null, modulo: 'clientes' },
  { entidade: 'cliente', setor: 'pessoal', modulo: 'pessoal.informacoes' },
  { entidade: 'cliente', setor: 'contabil', modulo: 'contabil.informacoes' },
  { entidade: 'cliente', setor: 'patrimonio', modulo: 'patrimonio.informacoes' },
  { entidade: 'ocorrencia', setor: 'pessoal', modulo: 'pessoal.ocorrencias' },
  { entidade: 'ocorrencia', setor: 'contabil', modulo: 'contabil.ocorrencias' },
  { entidade: 'pendencia', setor: 'pessoal', modulo: 'pessoal.pendencias' },
  { entidade: 'pendencia', setor: 'contabil', modulo: 'contabil.pendencias' },
  { entidade: 'evento', setor: 'pessoal', modulo: 'pessoal.eventos' },
  { entidade: 'evento', setor: 'contabil', modulo: 'contabil.eventos' },
  { entidade: 'imovel', setor: 'patrimonio', modulo: 'patrimonio.imoveis' },
  { entidade: 'indice', setor: 'patrimonio', modulo: 'patrimonio.indices' },
];

/** Condição SQL: eventos do setor (e do cadastro geral) que este acesso pode ver. */
export const alteracoesVisiveis =
  (setor: SetorApp, acesso: Acesso) => (eb: ExpressionBuilder<Database, 'alteracoes'>) => {
    const doSetor = eb.or([eb('setor', '=', setor), eb('setor', 'is', null)]);
    if (acesso.isAdmin) return doSetor;
    return eb.or(
      ORIGENS.filter((o) => (o.setor === setor || o.setor === null) && pode(acesso, o.modulo, 'ver')).map((o) =>
        eb.and([
          eb('entidade', '=', o.entidade),
          o.setor === null ? eb('setor', 'is', null) : eb('setor', '=', o.setor),
        ]),
      ),
    );
  };

export interface AlteracaoFilters {
  /** Registros do setor e os do cadastro geral (setor NULL). */
  setor: SetorApp;
  acesso: Acesso;
  entidade?: Entidade;
  entidade_id?: string;
  q?: string;
  limit?: number;
}

export async function listAlteracoes(filters: AlteracaoFilters) {
  let query = db
    .selectFrom('alteracoes')
    .select([
      'id',
      'entidade',
      'entidade_id',
      'entidade_label',
      'acao',
      'usuario_id',
      'usuario_nome',
      'alteracoes',
      'setor',
      'created_at',
    ])
    .where(alteracoesVisiveis(filters.setor, filters.acesso));

  if (filters.entidade) query = query.where('entidade', '=', filters.entidade);
  if (filters.entidade_id) query = query.where('entidade_id', '=', filters.entidade_id);
  if (filters.q) {
    const term = `%${filters.q.trim()}%`;
    query = query.where((eb) =>
      eb.or([eb('entidade_label', 'ilike', term), eb('usuario_nome', 'ilike', term)]),
    );
  }

  return query
    .orderBy('created_at', 'desc')
    .limit(Math.min(filters.limit ?? 200, 500))
    .execute();
}
