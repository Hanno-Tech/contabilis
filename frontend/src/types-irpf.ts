/** Tipos do setor de Imposto de Renda (espelham `backend/src/modules/irpf`). */
import type { MECANISMOS, SITUACAO_AUTORIZACAO } from './lib/irpf';
import type {
  ACAO_RECEITA, CATEGORIA_ARQUIVO, COMPLEXIDADE, ETAPA_CLIENTE, ENCERRAMENTO, FORMA_QUOTA, MODELO, NATUREZA, PARENTESCO, PRIORIDADE, RELACAO_EMPRESA,
  RESULTADO, SITUACAO_EXERCICIO, SITUACAO_HONORARIO, SITUACAO_ITEM, SITUACAO_QUOTA, SITUACAO_RECEITA, TIPO_ALERTA, TIPO_AVISO,
} from './lib/irpf';

export type Natureza = keyof typeof NATUREZA;
export type SituacaoItem = keyof typeof SITUACAO_ITEM;

export interface Coluna { id: string; nome: string; cor: string; ordem: number; transmitida: boolean; inicial: boolean; final: boolean; etapa_cliente: keyof typeof ETAPA_CLIENTE | null; version: number }
export interface PrazoExercicio { natureza: Natureza; prazo_final: string; fonte: string }
export interface Exercicio { ano: number; situacao: keyof typeof SITUACAO_EXERCICIO; version: number; prazos: PrazoExercicio[] }
export interface ItemModelo {
  id: string; titulo: string; orientacao: string | null; grupo: string; ordem: number; naturezas: Natureza[];
  aplicar_por_padrao: boolean; obrigatorio: boolean; sensivel: boolean; ativo: boolean; version: number;
}
export interface OpcoesIrpf { exercicios: Exercicio[]; colunas: Coluna[]; usuarios: { id: string; nome: string }[]; modelo: ItemModelo[] }
export interface ConfiguracoesIrpf {
  exercicios: Exercicio[]; modelo: ItemModelo[]; colunas: Coluna[];
  geral: { pix_chave: string | null; pix_nome: string | null; pix_cidade: string | null; avisos_automaticos: boolean; version: number };
  termo: { versao: number; texto: string; publicado_em: string } | null;
}

export interface Cartao {
  id: string; contribuinte_id: string; exercicio: number; natureza: Natureza; sequencia: number; coluna_id: string;
  responsavel_id: string | null; responsavel_nome: string | null; prioridade: keyof typeof PRIORIDADE;
  complexidade: keyof typeof COMPLEXIDADE | null; modelo: keyof typeof MODELO;
  resultado: keyof typeof RESULTADO | null; resultado_valor: number | null; proxima_cobranca: string | null;
  aprovada_cliente_em: string | null; transmitida_em: string | null; encerramento: keyof typeof ENCERRAMENTO | null;
  excluida_em: string | null; version: number; nome: string; cpf: string; representante_nome: string | null;
  receita_situacao: keyof typeof SITUACAO_RECEITA | null; prazo_efetivo: string | null; dias_na_etapa: number;
  na_etapa_final: boolean; na_etapa_transmitida: boolean; atrasada: boolean;
  itens_total: number; itens_prontos: number; obrigatorios_pendentes: number; arquivos_a_conferir: number;
  /** `null` = sem permissão para ver honorários. */
  honorario: { situacao: keyof typeof SITUACAO_HONORARIO; vencimento: string | null; valor: number | null; recebido: number } | null;
  pode: { editar: boolean; excluir: boolean };
}

export interface ItemChecklist {
  id: string; titulo: string; orientacao: string | null; grupo: string; obrigatorio: boolean; sensivel: boolean; arquivos: number; situacao: SituacaoItem;
  motivo: string | null; previsao: string | null; dispensa_motivo: string | null; conferido_em: string | null;
  conferido_por: string | null; digitado_em: string | null; digitado_por: string | null; version: number;
}
export interface Dependente { nome: string; cpf: string | null; relacao: string; em_conjunto: boolean }
export interface Quota { numero: number; vencimento: string; valor_base: number; forma: keyof typeof FORMA_QUOTA; situacao: keyof typeof SITUACAO_QUOTA }
export interface RegistroReceita {
  id: string; situacao: keyof typeof SITUACAO_RECEITA; detalhe: string | null; proxima_acao: keyof typeof ACAO_RECEITA | null;
  prazo_acao: string | null; proxima_consulta: string | null; created_at: string; registrada_por: string | null;
}
export interface Honorario {
  valor: number | null; isento: boolean; vencimento: string | null; observacao: string | null; version: number;
  recebido: number; saldo: number | null; situacao: keyof typeof SITUACAO_HONORARIO;
  recebimentos: {
    id: string; valor: number; recebido_em: string; forma: string | null; registrado_por: string;
    estornado_em: string | null; estorno_motivo: string | null;
  }[];
}
export interface Declaracao extends Cartao {
  prazo: string | null; nota_interna: string | null; recibo_anterior: string | null; motivo_retificacao: string | null;
  original_externa: boolean; retifica_id: string | null; aprovada_canal: string | null; encerrada_em: string | null;
  encerramento_motivo: string | null; itens: ItemChecklist[]; dependentes: Dependente[]; quotas: Quota[];
  receita: RegistroReceita[]; honorario_detalhe: Honorario | null; outras: { id: string; sequencia: number }[]; avisos: string[];
}
export interface RegistroHistorico { id: string; descricao: string; usuario_nome: string; created_at: string }

export type CategoriaArquivo = keyof typeof CATEGORIA_ARQUIVO;
export interface Arquivo {
  id: string; item_id: string | null; categoria: CategoriaArquivo; quota_numero: number | null; nome: string; tipo: string; tamanho: number;
  antivirus: 'nao_verificado' | 'limpo'; conferencia: 'aguardando' | 'aprovado' | 'recusado'; motivo_recusa: string | null;
  conferido_por: string | null; origem: 'equipe' | 'cliente'; enviado_por: string | null; substituido_em: string | null; created_at: string;
  /** Existe, mas a pessoa não pode abrir. */
  restrito: boolean;
}
export interface PortalDaDeclaracao {
  link: { criado_em: string; expira_em: string; ultimo_acesso: string | null } | null;
  email: string | null;
  aceite: { termo_versao: number; aceito_em: string } | null;
  emails: { id: string; tipo: keyof typeof TIPO_AVISO; situacao: 'enviado' | 'falhou'; enviado_por: string; created_at: string }[];
}
type Contagem = { label: string; total: number }[];
export interface PainelIrpf {
  total: number; transmitidas: number; atrasadas: number; encerradas: number; a_conferir: number; alertas: number;
  por_etapa: Contagem; por_responsavel: Contagem; por_resultado: Contagem;
  honorarios: { contratado: number; recebido: number; sem_valor: number } | null;
}
export interface AlteracaoIrpf {
  id: string; descricao: string; usuario_nome: string; created_at: string; declaracao_id: string | null; contribuinte_id: string | null;
  nome: string | null; exercicio: number | null; na_lixeira: boolean;
}
export interface ResultadoCarga {
  gravado: boolean; novos: number; atualizados: number; mantidos: number; erros: { linha: number; mensagem: string }[]; amostra: { nome: string; cpf: string }[];
}

export interface ContribuinteItem {
  id: string; nome: string; cpf: string; telefone?: string | null; email?: string | null; ativo: boolean;
  responsavel_padrao_id: string | null; responsavel_nome: string | null;
}
export interface Autorizacao {
  id: string; mecanismo: keyof typeof MECANISMOS; autorizado: 'cnpj_escritorio' | 'cpf_profissional';
  profissional_id: string | null; profissional_nome: string | null; situacao: keyof typeof SITUACAO_AUTORIZACAO;
  aceitar_ate: string | null; valida_ate: string | null; observacoes: string | null; version: number;
}
export interface Contribuinte {
  id: string; cpf: string; nome: string; data_nascimento: string | null; email: string | null; telefone: string | null;
  representante_nome: string | null; representante_relacao: string | null; representante_contato: string | null;
  responsavel_padrao_id: string | null; observacoes: string | null; ativo: boolean; version: number;
  empresas: { id: string; cliente_id: string | null; cliente_codigo: number; cliente_nome: string; relacao: keyof typeof RELACAO_EMPRESA }[];
  vinculos: { id: string; parente_id: string; nome: string; parentesco: keyof typeof PARENTESCO }[];
  autorizacoes: Autorizacao[]; historico: RegistroHistorico[]; declaracoes: Cartao[];
}
export interface Alerta {
  tipo: keyof typeof TIPO_ALERTA; titulo: string; nome: string; declaracao_id: string | null; contribuinte_id: string;
  exercicio: number | null; responsavel_nome: string | null; data: string | null; dias: number | null;
}
