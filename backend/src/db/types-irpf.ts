import type { ColumnType, Generated } from 'kysely';
import type {
  Autorizacao, CategoriaArquivo, Encerramento, EtapaCliente, FormaQuota, MotivoAcao, Natureza, Parentesco, RelacaoEmpresa,
  SituacaoAutorizacao, SituacaoExercicio, SituacaoItem, SituacaoQuota, SituacaoReceita, TipoAviso,
} from '../modules/irpf/irpf.dominio.js';

/** Tabelas do setor de Imposto de Renda (migration 1700000000020). */
type Padrao<T> = Generated<T>;
type Instante = ColumnType<Date, Date | string | undefined, Date | string>;
type InstanteNulo = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
type Numerico = ColumnType<string, string | number, string | number>;
type NumericoNulo = ColumnType<string | null, string | number | null | undefined, string | number | null>;
/** Coluna opcional: pode ficar fora do insert. */
type Opc<T> = ColumnType<T | null, T | null | undefined, T | null>;

export interface IrpfDatabase {
  irpf_contribuintes: {
    id: Padrao<string>; cpf: string; nome: string; data_nascimento: Opc<string>;
    email: Opc<string>; telefone: Opc<string>;
    representante_nome: Opc<string>; representante_relacao: Opc<string>; representante_contato: Opc<string>;
    responsavel_padrao_id: Opc<string>; observacoes: Opc<string>;
    ativo: Padrao<boolean>; version: Padrao<number>; created_at: Instante; updated_at: Instante;
  };
  irpf_contribuinte_empresas: {
    id: Padrao<string>; contribuinte_id: string; cliente_id: string | null;
    cliente_codigo: number; cliente_nome: string; relacao: RelacaoEmpresa;
  };
  irpf_vinculos: { id: Padrao<string>; contribuinte_id: string; parente_id: string; parentesco: Parentesco };
  irpf_autorizacoes: {
    id: Padrao<string>; contribuinte_id: string; mecanismo: Autorizacao; autorizado: 'cnpj_escritorio' | 'cpf_profissional';
    profissional_id: Opc<string>; situacao: SituacaoAutorizacao; aceitar_ate: Opc<string>; valida_ate: Opc<string>;
    observacoes: Opc<string>; version: Padrao<number>; created_at: Instante; updated_at: Instante;
  };
  irpf_exercicios: { ano: number; situacao: Padrao<SituacaoExercicio>; version: Padrao<number> };
  irpf_exercicio_prazos: { exercicio: number; natureza: Natureza; prazo_final: string; fonte: string };
  irpf_colunas: {
    id: Padrao<string>; nome: string; cor: string; ordem: number;
    transmitida: Padrao<boolean>; inicial: Padrao<boolean>; final: Padrao<boolean>;
    etapa_cliente: Opc<EtapaCliente>; version: Padrao<number>;
  };
  irpf_declaracoes: {
    id: Padrao<string>; contribuinte_id: string; exercicio: number; natureza: Padrao<Natureza>;
    sequencia: Padrao<number>; retifica_id: Opc<string>; original_externa: Padrao<boolean>;
    recibo_anterior: Opc<string>; motivo_retificacao: Opc<string>;
    coluna_id: string; coluna_desde: Instante; responsavel_id: Opc<string>;
    prioridade: Padrao<'baixa' | 'media' | 'alta'>; complexidade: Opc<'simples' | 'intermediaria' | 'complexa'>;
    modelo: Padrao<'a_definir' | 'completa' | 'simplificada'>; prazo: Opc<string>;
    resultado: Opc<'restituir' | 'pagar' | 'zerado'>; resultado_valor: NumericoNulo; nota_interna: Opc<string>;
    proxima_cobranca: Opc<string>; aprovada_cliente_em: Opc<string>; aprovada_canal: Opc<string>;
    transmitida_em: Opc<string>; encerramento: Opc<Encerramento>; encerrada_em: InstanteNulo;
    encerramento_motivo: Opc<string>; excluida_em: InstanteNulo; excluida_por: Opc<string>;
    version: Padrao<number>; created_at: Instante; updated_at: Instante;
  };
  irpf_dependentes: {
    id: Padrao<string>; declaracao_id: string; nome: string; cpf: string | null; relacao: string; em_conjunto: Padrao<boolean>;
  };
  irpf_checklist_modelo: {
    id: Padrao<string>; titulo: string; orientacao: Opc<string>; grupo: string; ordem: number;
    naturezas: Padrao<string[]>; aplicar_por_padrao: Padrao<boolean>; obrigatorio: Padrao<boolean>;
    ativo: Padrao<boolean>; sensivel: Padrao<boolean>; version: Padrao<number>;
  };
  irpf_checklist_itens: {
    id: Padrao<string>; declaracao_id: string; titulo: string; orientacao: Opc<string>; grupo: string; ordem: number;
    obrigatorio: boolean; sensivel: Padrao<boolean>; situacao: Padrao<SituacaoItem>; motivo: Opc<string>; previsao: Opc<string>;
    dispensa_motivo: Opc<string>; conferido_por: Opc<string>; conferido_em: InstanteNulo;
    digitado_por: Opc<string>; digitado_em: InstanteNulo; version: Padrao<number>;
  };
  irpf_quotas: {
    declaracao_id: string; numero: number; vencimento: string; valor_base: Numerico;
    forma: FormaQuota; situacao: Padrao<SituacaoQuota>;
  };
  irpf_honorarios: {
    declaracao_id: string; valor: Numerico; isento: Padrao<boolean>; vencimento: Opc<string>;
    observacao: Opc<string>; cliente_avisou_em: InstanteNulo; version: Padrao<number>;
  };
  irpf_honorario_recebimentos: {
    id: Padrao<string>; declaracao_id: string; valor: Numerico; recebido_em: string; forma: Opc<string>;
    registrado_por: string; estornado_em: InstanteNulo; estornado_por: Opc<string>; estorno_motivo: Opc<string>;
    created_at: Instante;
  };
  irpf_situacoes_receita: {
    id: Padrao<string>; declaracao_id: string; situacao: SituacaoReceita; detalhe: Opc<string>;
    proxima_acao: Opc<MotivoAcao>; prazo_acao: Opc<string>; proxima_consulta: Opc<string>;
    registrada_por: Opc<string>; created_at: Instante;
  };
  irpf_historico: {
    id: Padrao<string>; declaracao_id: Opc<string>; contribuinte_id: Opc<string>; modulo: string;
    descricao: string; usuario_id: Opc<string>; usuario_nome: string; created_at: Instante;
  };
  irpf_arquivos: {
    id: Padrao<string>; declaracao_id: string; item_id: Opc<string>; categoria: CategoriaArquivo; quota_numero: Opc<number>;
    chave: string; nome: string; tipo: string; tamanho: number;
    situacao: Padrao<'aguardando_envio' | 'disponivel' | 'bloqueado'>; antivirus: Padrao<'nao_verificado' | 'limpo'>;
    conferencia: Padrao<'aguardando' | 'aprovado' | 'recusado'>; motivo_recusa: Opc<string>;
    conferido_por: Opc<string>; conferido_em: InstanteNulo; sensivel: Padrao<boolean>; origem: 'equipe' | 'cliente';
    enviado_por: Opc<string>; substitui_id: Opc<string>; substituido_em: InstanteNulo;
    excluido_em: InstanteNulo; excluido_por: Opc<string>; created_at: Instante;
  };
  irpf_acessos: {
    id: Padrao<string>; arquivo_id: string; ator: 'usuario' | 'cliente'; usuario_id: Opc<string>; ip: Opc<string>; created_at: Instante;
  };
  irpf_configuracao: {
    id: Padrao<boolean>; pix_chave: Opc<string>; pix_nome: Opc<string>; pix_cidade: Opc<string>;
    avisos_automaticos: Padrao<boolean>; version: Padrao<number>;
  };
  irpf_portal_links: {
    id: Padrao<string>; declaracao_id: string; token_hash: string; token_cifrado: string; criado_por: Opc<string>;
    created_at: Instante; expira_em: Instante; revogado_em: InstanteNulo; ultimo_acesso: InstanteNulo;
  };
  irpf_portal_codigos: {
    id: Padrao<string>; link_id: string; codigo_hash: string; tentativas: Padrao<number>; usado_em: InstanteNulo;
    expira_em: Instante; created_at: Instante;
  };
  irpf_portal_sessoes: { token_hash: string; link_id: string; expira_em: Instante; created_at: Instante };
  irpf_termos: { versao: Padrao<number>; texto: string; publicado_por: Opc<string>; publicado_em: Instante };
  irpf_termo_aceites: { declaracao_id: string; termo_versao: number; ip: Opc<string>; aceito_em: Instante };
  irpf_emails: {
    id: Padrao<string>; declaracao_id: string; tipo: TipoAviso; situacao: 'enviado' | 'falhou'; enviado_por: string; created_at: Instante;
  };
}
