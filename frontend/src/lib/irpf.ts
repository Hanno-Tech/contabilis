/** Rótulos do setor de Imposto de Renda. As chaves são os valores da API. */
export const NATUREZA = {
  ajuste_anual: 'Ajuste anual',
  espolio_inicial_intermediaria: 'Espólio (inicial ou intermediária)',
  espolio_final: 'Espólio final',
  saida_definitiva: 'Saída definitiva do país',
} as const;
export const PRIORIDADE = { baixa: 'Baixa', media: 'Média', alta: 'Alta' } as const;
export const COMPLEXIDADE = { simples: 'Simples', intermediaria: 'Intermediária', complexa: 'Complexa' } as const;
export const MODELO = { a_definir: 'A definir', completa: 'Completa', simplificada: 'Simplificada' } as const;
export const RESULTADO = { restituir: 'A restituir', pagar: 'A pagar', zerado: 'Sem imposto' } as const;
export const ENCERRAMENTO = {
  nao_obrigado: 'Não é obrigado a declarar',
  desistiu: 'Cliente desistiu',
  outro_contador: 'Fez com outro contador',
  dependente_em_outra: 'Entrou como dependente em outra',
  obito: 'Falecimento',
  outro: 'Outro motivo',
} as const;
export const SITUACAO_ITEM = {
  pendente: 'Pendente',
  recebido: 'Recebido',
  aprovado: 'Aprovado',
  recusado: 'Recusado',
  nao_se_aplica: 'Não se aplica',
  indisponivel: 'Ainda não disponível',
} as const;
export const FORMA_QUOTA = { darf: 'DARF', debito_automatico: 'Débito automático' } as const;
export const SITUACAO_QUOTA = { a_enviar: 'A enviar', enviada: 'Enviada ao cliente', paga_informada: 'Paga (cliente informou)', cancelada: 'Cancelada' } as const;
export const SITUACAO_RECEITA = {
  em_processamento: 'Em processamento',
  fila_restituicao: 'Na fila da restituição',
  restituicao_creditada: 'Restituição creditada',
  processada: 'Processada',
  com_pendencia: 'Com pendência (malha)',
  intimacao: 'Intimação',
  outra: 'Outra',
} as const;
export const ACAO_RECEITA = {
  verificar_motivo: 'Verificar o motivo',
  aguardar: 'Aguardar',
  reunir_documentos: 'Reunir documentos',
  retificar: 'Retificar',
  responder_intimacao: 'Responder à intimação',
} as const;
export const SITUACAO_HONORARIO = { nao_definido: 'Não definido', isento: 'Isento', pendente: 'Pendente', parcial: 'Parcial', em_conferencia: 'Cliente avisou que pagou', pago: 'Pago' } as const;
export const SITUACAO_EXERCICIO = { preparacao: 'Em preparação', aberto: 'Aberto', encerrado: 'Encerrado' } as const;
export const RELACAO_EMPRESA = { proprio: 'É o próprio', socio: 'Sócio', administrador: 'Administrador', outro: 'Outra' } as const;
export const PARENTESCO = { conjuge: 'Cônjuge', filho: 'Filho(a)', pai_mae: 'Pai ou mãe', irmao: 'Irmão ou irmã', outro: 'Outro' } as const;
export const MECANISMOS = {
  autorizacao_acesso: 'Autorização de Acesso (gov.br)',
  meu_imposto_renda: 'Meu Imposto de Renda',
  procuracao_rfb: 'Procuração da Receita',
} as const;
export const SITUACAO_AUTORIZACAO = {
  a_solicitar: 'A solicitar ao cliente',
  aguardando_aceite: 'Aguardando o escritório aceitar',
  ativa: 'Ativa',
  recusada: 'Recusada',
  expirada: 'Expirada',
  revogada: 'Revogada',
} as const;
export const TIPO_ALERTA = {
  intimacao: 'Intimações',
  malha: 'Pendências na Receita',
  atrasada: 'Entregas atrasadas',
  quota: 'Quotas do imposto',
  prazo: 'Prazos próximos',
  conferir: 'Documentos a conferir',
  pagamento: 'Pagamentos a confirmar',
  autorizacao: 'Autorizações de acesso',
  cobranca: 'Cobrar documentos',
  consulta: 'Consultar de novo',
  honorario: 'Honorários vencidos',
  parada: 'Paradas na etapa',
} as const;

export const ETAPA_CLIENTE = {
  documentos: 'Envio dos documentos',
  analise: 'Conferência',
  preenchimento: 'Preenchimento',
  aprovacao: 'Sua aprovação',
  transmitida: 'Entregue',
} as const;
export const CATEGORIA_ARQUIVO = {
  documento: 'Documento',
  recibo: 'Recibo de entrega',
  declaracao: 'Declaração entregue',
  copia_seguranca: 'Cópia de segurança',
  darf: 'Guia do imposto',
  comprovante_honorario: 'Comprovante de honorário',
  interno: 'Arquivo interno',
} as const;
export const TIPO_AVISO = {
  acesso: 'Link de acesso',
  pendencias: 'Faltam documentos',
  aprovacao: 'Conferir e aprovar',
  transmitida: 'Declaração entregue',
  honorario: 'Pagamento dos honorários',
} as const;

type Tom = 'default' | 'success' | 'warning' | 'error' | 'info';
/** Cor do chip. O texto sempre acompanha: cor nunca é o único sinal. */
export const TOM_ITEM: Record<keyof typeof SITUACAO_ITEM, Tom> = {
  pendente: 'default', recebido: 'info', aprovado: 'success', recusado: 'error', nao_se_aplica: 'default', indisponivel: 'warning',
};
export const TOM_HONORARIO: Record<keyof typeof SITUACAO_HONORARIO, Tom> = {
  nao_definido: 'default', isento: 'default', pendente: 'warning', parcial: 'info', em_conferencia: 'info', pago: 'success',
};

export const nomeDeclaracao = (sequencia: number) => (sequencia === 0 ? 'Original' : `Retificadora ${sequencia}`);

export const formatarCpf = (cpf: string) => cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');

/** Máscara enquanto digita. */
export function mascaraCpf(texto: string): string {
  const d = texto.replace(/\D/g, '').slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2');
}
