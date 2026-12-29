import type { AcaoPermissao } from './lib/permissoes';

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  is_admin: boolean;
  /** Pares `modulo:acao` liberados. */
  permissoes: string[];
}

// ------------------------------------------------------------- Administração
export interface ModuloAdmin {
  modulo: string;
  grupo: string;
  rotulo: string;
  acoes: AcaoPermissao[];
}

export interface PermissaoModulo {
  modulo: string;
  ver: boolean;
  editar: boolean;
  excluir: boolean;
}

export interface UsuarioAdmin {
  id: string;
  username: string;
  nome: string;
  ativo: boolean;
  is_admin: boolean;
  version: number;
  ultimo_acesso: string | null;
  permissoes: PermissaoModulo[];
}

export interface AlteracaoAcesso {
  id: string;
  entidade_id: string;
  entidade_label: string | null;
  usuario_nome: string | null;
  alteracoes: FieldChange[];
  created_at: string;
}

export interface FieldChange {
  campo: string;
  rotulo: string;
  de: string | null;
  para: string | null;
}

export interface Vencimento {
  categoria: 'procuracao' | 'laudo';
  tipo: string;
  data: string;
  dias: number;
  registro_id: string;
  registro_codigo: number | null;
  registro_nome: string;
  destino: 'cliente';
}

export interface ClienteIncompleto {
  id: string;
  codigo: number;
  nome: string;
  faltantes: number;
}

export interface EventoProximo {
  id: string;
  cliente_id: string;
  codigo: number;
  nome: string;
  colaborador: string | null;
  descricao: string | null;
  competencia: string;
  meses: number;
}

/** Bloco `null` = o usuário não vê o módulo de onde ele sai. */
export interface Dashboard {
  kpis: {
    clientes_total: number;
    clientes_ativos: number;
    vencimentos_vencidos: number | null;
    vencimentos_30: number | null;
  } | null;
  vencimentos: Vencimento[] | null;
  composicao: {
    por_responsavel: { label: string; total: number }[];
    por_regime: { label: string; total: number }[];
    por_situacao: { label: string; total: number }[];
  } | null;
  atividade: {
    ultimos_7: number;
    ultimos_30: number;
    recentes: Alteracao[];
  } | null;
  incompletos: ClienteIncompleto[] | null;
  eventos: EventoProximo[] | null;
}

export type Entidade = 'cliente' | 'ocorrencia' | 'pendencia' | 'evento' | 'imovel' | 'indice';

export interface Alteracao {
  id: string;
  entidade: Entidade;
  entidade_id: string;
  entidade_label: string | null;
  acao: 'criou' | 'editou' | 'excluiu';
  usuario_id: string | null;
  usuario_nome: string | null;
  alteracoes: FieldChange[];
  /** null = cadastro geral do cliente (vale para os dois setores). */
  setor: 'pessoal' | 'contabil' | 'patrimonio' | null;
  created_at: string;
}

export interface ClienteListItem {
  id: string;
  codigo: number;
  nome: string;
  cnpj: string | null;
  tipo_cliente: string | null;
  situacao: string;
  data_evento_situacao: string | null;
  responsavel: string | null;
  regime_tributacao: string | null;
  convencao_nome: string | null;
}

export interface CredencialMascarada {
  id: string;
  tipo: string;
  link: string | null;
  usuario: string | null;
  email: string | null;
  tem_senha: boolean;
  tem_email_senha: boolean;
}

export interface CredencialRevelada {
  id: string;
  tipo: string;
  link: string | null;
  usuario: string | null;
  email: string | null;
  senha: string | null;
  email_senha: string | null;
}

export interface ClienteSindicato {
  id?: string;
  sindicato: string | null;
  /** Removida do formulário; mantida no tipo para não perder o que já foi gravado. */
  convencao_aplicavel_nome?: string | null;
  recolhe_contribuicao: string | null;
  ordem?: number;
}

/** Clientes do cliente (tabela `clientes`). */
export interface Cliente {
  id: string;
  codigo: number;
  nome: string;
  cnpj: string | null;
  tipo_cliente: string | null;
  regime_tributacao: string | null;
  situacao: string;
  data_evento_situacao: string | null;
  responsavel: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

/** Dados de folha em diante (tabela `cliente_folha`). */
export interface ClienteFolha {
  possui_folha: string | null;
  forma_pagamento_salarios: string | null;
  apura_ponto_escritorio: string | null;
  realiza_lancamentos: string | null;
  concede_plano_saude: string | null;
  plano_operadora: string | null;
  plano_beneficiarios: string | null;
  fator_r: string | null;
  atividade_concomitante: string | null;
  construcao_civil: string | null;
  cprb: string | null;
  encargos_recolhidos_escritorio: string | null;
  observacoes_folha: string | null;
  prazo_envio_folhas: string | null;
  inss_retido_nf: string | null;
  folha_rotina_automatica: string | null;
  responsavel_fechamento_folha: string | null;
  codigo_rotina_automatica: string | null;
  data_meta_entrega_folha: string | null;
  prazo_contrato_experiencia: string | null;
  lancamentos_fixos: string | null;
  particularidades_cliente: string | null;
  relatorios_admissao: string | null;
  cargos_insalubres_perigosos: string | null;
  envio_meio: string | null;
  envio_documento: string | null;
  envio_contato: string | null;
  envio_observacoes: string | null;
  sindicato: string | null;
  convencao_aplicavel_nome: string | null;
  possui_laudos_sst: string | null;
  empresa_responsavel_sst: string | null;
  data_vencimento_laudo: string | null;
  data_vencimento_laudo_situacao: string | null;
  termo_ciencia_sst: string | null;
  venc_procuracao_rfb: string | null;
  venc_procuracao_rfb_situacao: string | null;
  venc_procuracao_det_fgts: string | null;
  venc_procuracao_det_fgts_situacao: string | null;
  venc_procuracao_econsignado_situacao: string | null;
  venc_procuracao_det: string | null;
  venc_procuracao_fgts: string | null;
  venc_procuracao_econsignado: string | null;
  emails_notificacao_det: string | null;
  inss_tipo_segurado: string | null;
  inss_nit: string | null;
  inss_codigo_recolhimento: string | null;
  inss_opcao_recolhimento: string | null;
  inss_salario_contribuicao: string | null;
  inss_aliquota: string | null;
  version: number;
}

/** Ficha completa (geral + folha + sindicatos + credenciais) — tela "Visão geral". */
export interface ClienteFicha extends Cliente {
  folha: ClienteFolha | null;
  sindicatos: ClienteSindicato[];
  credenciais: CredencialMascarada[];
}

export interface Filtros {
  situacoes: string[];
  responsaveis: string[];
  regimes: string[];
}

/**
 * Estrutura da ficha vinda do backend (`ficha.rules.ts`) — quadros, campos e o
 * que é exigido. Uma definição só para o formulário e para o cálculo de
 * completude do dashboard.
 */
export type Obrigatoriedade =
  | { tipo: 'obrigatorio' }
  | { tipo: 'opcional' }
  | { tipo: 'condicional'; dependeDe: string; valores: string[] };

export interface CampoFicha {
  campo: string;
  rotulo: string;
  origem: 'cliente' | 'folha';
  obrigatoriedade: Obrigatoriedade;
}

export interface EstruturaFicha {
  quadros: { titulo: string; campos: CampoFicha[] }[];
  quadrosPorTipo: Record<string, string[]>;
}

export interface Usuario {
  id: string;
  nome: string;
}

export interface OcorrenciaOpcoes {
  usuarios: Usuario[];
  situacoes: string[];
}

export interface Ocorrencia {
  id: string;
  cliente_id: string;
  data: string;
  ocorrencia: string;
  porque: string | null;
  resolucao: string | null;
  situacao: string;
  responsavel_id: string | null;
  responsavel_nome: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  cliente_codigo: number;
  cliente_nome: string;
}

export interface StatusOpcoes {
  usuarios: Usuario[];
  situacoes: string[];
}

export interface Pendencia {
  id: string;
  cliente_id: string;
  data: string;
  descricao: string;
  situacao: string;
  usuario_cadastro_id: string | null;
  usuario_cadastro_nome: string | null;
  usuario_solucao_id: string | null;
  usuario_solucao_nome: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  cliente_codigo: number;
  cliente_nome: string;
}

export interface EventoFuturo {
  id: string;
  cliente_id: string;
  competencia: string;
  colaborador_nome: string | null;
  descricao: string | null;
  situacao: string;
  usuario_id: string | null;
  usuario_nome: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  cliente_codigo: number;
  cliente_nome: string;
}

export interface SenhaSetor {
  id: string;
  nome: string;
  link: string | null;
  usuario: string | null;
  observacoes: string | null;
  tem_senha: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SenhaSetorRevelada {
  senha: string | null;
}

export interface RelatorioResumo {
  key: string;
  titulo: string;
  descricao: string;
}

export interface RelatorioColuna {
  key: string;
  label: string;
  /** Cabeçalho que agrupa colunas vizinhas (como as células mescladas da planilha). */
  grupo?: string;
}

export interface Relatorio {
  titulo: string;
  colunas: RelatorioColuna[];
  linhas: Record<string, string | number | null>[];
}



/**
 * Cadastro de sindicatos e empresas de SST (tabela `entidades`).
 * Não confundir com o tipo `Entidade` acima, que é o alvo de uma alteração na
 * trilha de auditoria.
 */
export interface EntidadeCadastro {
  id: string;
  tipo: string;
  codigo: string | null;
  nome: string;
  cnpj: string | null;
  contato: string | null;
  ativo: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

// ------------------------------------------------------------ Setor contábil

export interface ClienteContabilListItem {
  id: string;
  codigo: number;
  nome: string;
  cnpj: string | null;
  situacao: string;
  regime_tributacao: string | null;
  grupo_empresarial: string | null;
  ramo_atividade: string | null;
  responsavel: string | null;
  prioridade: string | null;
}

export interface FiltrosContabil {
  responsaveis: string[];
  prioridades: string[];
  grupos: string[];
}

/** Cadastro geral do cliente + ficha contábil (`cliente_contabil`). */
export interface FichaContabil {
  id: string;
  codigo: number;
  nome: string;
  cnpj: string | null;
  tipo_cliente: string | null;
  regime_tributacao: string | null;
  situacao: string;
  data_evento_situacao: string | null;
  /** null enquanto o cliente não tem a linha contábil (ficha vazia, versão 1). */
  contabil: (Record<string, string | null> & { version: number }) | null;
}

/** Imóvel de um cliente (planilha "Controle de imóveis"). Campos livres em texto. */
export interface Imovel extends Record<string, string | number | null> {
  id: string;
  cliente_id: string;
  numero_ordem: number;
  situacao: string;
  version: number;
  created_at: string;
  updated_at: string;
  cliente_codigo: number;
  cliente_nome: string;
}

/** Catálogo do relatório personalizado: campos da ficha agrupados por quadro. */
export interface QuadroCamposRelatorio {
  quadro: string;
  campos: Array<{ chave: string; rotulo: string }>;
}

// ------------------------------------------------------------ Setor patrimônio
export interface EmpresaPatrimonioItem {
  cliente_id: string;
  codigo: number;
  nome: string;
  cnpj: string | null;
  situacao: string;
  imoveis: number;
  contas_configuradas: boolean;
}

export interface EmpresaPatrimonio {
  cliente: { id: string; codigo: number; nome: string; cnpj: string | null };
  dados: Record<string, string | number | null> | null;
}

/** Valor venal / IPTU de um imóvel em um ano. */
export interface Exercicio {
  exercicio: number;
  valor_venal: number;
  aliquota: number | null;
  valor_iptu_informado: number | null;
  valor_iptu: number | null;
  indice: number | null;
  origem: 'manual' | 'calculado';
}

export interface IndiceMunicipal {
  id: string;
  municipio: string;
  exercicio: number;
  percentual: number;
}

export interface ResultadoCalculo {
  exercicio: number;
  calculados: number;
  semAlteracao: number;
  ignorados: { imovel_id: string; descricao: string; motivo: string }[];
}

export interface Lancamento {
  data: string;
  conta_debito: string;
  conta_credito: string;
  valor: number;
  codigo_historico: string;
  complemento: string;
  codigo_filial: string;
  centro_custo_debito: string;
  centro_custo_credito: string;
}

export interface Contabilizacao {
  cliente: { codigo: number; nome: string };
  exercicio: number;
  faltando: string[];
  incluidos: { imovel_id: string; numero_ordem: number; matricula: string; municipio: string | null; valor_iptu: number }[];
  ignorados: { imovel_id: string; numero_ordem: number; motivo: string }[];
  lancamentos: Lancamento[];
}
