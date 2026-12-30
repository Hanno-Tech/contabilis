import { z } from 'zod';

/** Valores aceitos, dados básicos e validações do setor de Imposto de Renda. */
const lista = <const T extends readonly [string, ...string[]]>(...v: T) => v;

export const NATUREZAS = lista('ajuste_anual', 'espolio_inicial_intermediaria', 'espolio_final', 'saida_definitiva');
export const RELACOES_EMPRESA = lista('proprio', 'socio', 'administrador', 'outro');
export const PARENTESCOS = lista('conjuge', 'filho', 'pai_mae', 'irmao', 'outro');
export const MECANISMOS = lista('autorizacao_acesso', 'meu_imposto_renda', 'procuracao_rfb');
export const SITUACOES_AUTORIZACAO = lista('a_solicitar', 'aguardando_aceite', 'ativa', 'recusada', 'expirada', 'revogada');
export const SITUACOES_EXERCICIO = lista('preparacao', 'aberto', 'encerrado');
export const ENCERRAMENTOS = lista('nao_obrigado', 'desistiu', 'outro_contador', 'dependente_em_outra', 'obito', 'outro');
export const SITUACOES_ITEM = lista('pendente', 'recebido', 'aprovado', 'recusado', 'nao_se_aplica', 'indisponivel');
export const FORMAS_QUOTA = lista('darf', 'debito_automatico');
export const SITUACOES_QUOTA = lista('a_enviar', 'enviada', 'paga_informada', 'cancelada');
export const SITUACOES_RECEITA = lista(
  'em_processamento', 'fila_restituicao', 'restituicao_creditada', 'processada', 'com_pendencia', 'intimacao', 'outra',
);
export const ACOES_RECEITA = lista('verificar_motivo', 'aguardar', 'reunir_documentos', 'retificar', 'responder_intimacao');

export const ETAPAS_CLIENTE = lista('documentos', 'analise', 'preenchimento', 'aprovacao', 'transmitida');
export const CATEGORIAS_ARQUIVO = lista(
  'documento', 'interno', 'recibo', 'declaracao', 'copia_seguranca', 'darf', 'comprovante_honorario',
);
export const TIPOS_AVISO = lista('acesso', 'pendencias', 'aprovacao', 'transmitida', 'honorario');

export type EtapaCliente = (typeof ETAPAS_CLIENTE)[number];
export type CategoriaArquivo = (typeof CATEGORIAS_ARQUIVO)[number];
export type TipoAviso = (typeof TIPOS_AVISO)[number];
export type Natureza = (typeof NATUREZAS)[number];
export type RelacaoEmpresa = (typeof RELACOES_EMPRESA)[number];
export type Parentesco = (typeof PARENTESCOS)[number];
export type Autorizacao = (typeof MECANISMOS)[number];
export type SituacaoAutorizacao = (typeof SITUACOES_AUTORIZACAO)[number];
export type SituacaoExercicio = (typeof SITUACOES_EXERCICIO)[number];
export type Encerramento = (typeof ENCERRAMENTOS)[number];
export type SituacaoItem = (typeof SITUACOES_ITEM)[number];
export type FormaQuota = (typeof FORMAS_QUOTA)[number];
export type SituacaoQuota = (typeof SITUACOES_QUOTA)[number];
export type SituacaoReceita = (typeof SITUACOES_RECEITA)[number];
export type MotivoAcao = (typeof ACOES_RECEITA)[number];

/** Naturezas que só aceitam o imposto em quota única. */
export const QUOTA_UNICA: readonly Natureza[] = ['espolio_final', 'saida_definitiva'];

// ------------------------------------------------------------------------ CPF

/** Só dígitos, com os verificadores conferidos. `null` = inválido. */
export function lerCpf(texto: string): string | null {
  const cpf = texto.replace(/\D/g, '');
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return null;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(cpf[i]) * (n + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(cpf[n])) return null;
  }
  return cpf;
}

/** Para listas: '12345678909' -> '***.456.789-**'. */
export const mascararCpf = (cpf: string) => `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;

// ------------------------------------------------------------ Peças dos schemas

export const texto = (max = 500) =>
  z.string().trim().max(max).nullish().transform((v) => v || null);

export const textoObrigatorio = (mensagem: string, max = 500) => z.string().trim().min(1, mensagem).max(max);

const existe = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};
export const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida').refine(existe, 'Data inválida');
export const dataOpcional = data.nullish().transform((v) => v ?? null);

export const cpfObrigatorio = z.string().transform((v, ctx) => {
  const cpf = lerCpf(v);
  if (!cpf) ctx.addIssue({ code: 'custom', message: 'CPF inválido' });
  return cpf ?? '';
});

export const dinheiro = z.number().finite().min(0).max(999_999_999_999)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-4, 'Use no máximo duas casas decimais');

export const uuid = z.string().uuid();
export const uuidOpcional = uuid.nullish().transform((v) => v ?? null);
export const versao = z.number().int().min(1);
