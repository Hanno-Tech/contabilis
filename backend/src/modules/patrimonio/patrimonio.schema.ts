import { z } from 'zod';

const texto = z
  .string()
  .trim()
  .nullable()
  .optional()
  .transform((v) => v || null);

export const CAMPOS_EMPRESA = {
  iptu_anual_debito: 'IPTU anual — conta débito',
  iptu_anual_credito: 'IPTU anual — conta crédito',
  iptu_anual_historico: 'IPTU anual — código do histórico',
  iptu_mensal_debito: 'Apropriação mensal — conta débito',
  iptu_mensal_credito: 'Apropriação mensal — conta crédito',
  iptu_mensal_historico: 'Apropriação mensal — código do histórico',
  codigo_filial: 'Código matriz/filial',
  centro_custo_debito: 'Centro de custo débito',
  centro_custo_credito: 'Centro de custo crédito',
  observacoes: 'Observações',
} as const;

export type CampoEmpresa = keyof typeof CAMPOS_EMPRESA;

export const empresaSchema = z.object({
  ...(Object.fromEntries(Object.keys(CAMPOS_EMPRESA).map((k) => [k, texto])) as Record<
    CampoEmpresa,
    typeof texto
  >),
  /** 0 = a empresa ainda não tinha dados salvos. */
  version: z.number().int().nonnegative(),
});

const ano = z.number().int().min(1900, 'Ano inválido').max(2200, 'Ano inválido');
const naoNegativo = z.number().nonnegative('Valor não pode ser negativo');

export const exercicioSchema = z.object({
  valor_venal: naoNegativo,
  aliquota: naoNegativo.max(100, 'Alíquota acima de 100%').nullable().optional(),
  valor_iptu: naoNegativo.nullable().optional(),
});

export const indiceSchema = z.object({
  municipio: z.string().trim().min(1, 'Informe o município'),
  exercicio: ano,
  percentual: z.number().gt(-100, 'Índice inválido').lt(1000, 'Índice inválido'),
});

export const calcularSchema = z.object({ exercicio: ano });
