import { db } from '../../db/index.js';
import { NotFound } from '../../lib/errors.js';
import { lancamentosIptu } from './calculo.js';
import { obter } from './exercicios.repository.js';
import { CAMPOS_EMPRESA, type CampoEmpresa } from './patrimonio.schema.js';

/** Uma linha da planilha de importação de lançamentos contábeis. */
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

const OBRIGATORIOS: CampoEmpresa[] = [
  'iptu_anual_debito',
  'iptu_anual_credito',
  'iptu_anual_historico',
  'iptu_mensal_debito',
  'iptu_mensal_credito',
  'iptu_mensal_historico',
];

/** Lançamentos de IPTU de todos os imóveis de uma empresa em um exercício. */
export async function contabilizarIptu(clienteId: string, exercicio: number) {
  const cliente = await db
    .selectFrom('clientes')
    .select(['codigo', 'nome'])
    .where('id', '=', clienteId)
    .executeTakeFirst();
  if (!cliente) throw NotFound('Cliente não encontrado');

  const empresa = await db
    .selectFrom('patrimonio_empresa')
    .selectAll()
    .where('cliente_id', '=', clienteId)
    .executeTakeFirst();
  const faltando = OBRIGATORIOS.filter((k) => !empresa?.[k]).map((k) => CAMPOS_EMPRESA[k]);

  const imoveis = await db
    .selectFrom('imoveis')
    .select(['id', 'numero_ordem', 'tipo', 'matricula', 'municipio', 'situacao'])
    .where('cliente_id', '=', clienteId)
    .orderBy('numero_ordem')
    .execute();

  const incluidos: { imovel_id: string; numero_ordem: number; matricula: string; municipio: string | null; valor_iptu: number }[] = [];
  const ignorados: { imovel_id: string; numero_ordem: number; motivo: string }[] = [];
  const lancamentos: Lancamento[] = [];

  for (const im of imoveis) {
    const ignorar = (motivo: string) =>
      ignorados.push({ imovel_id: im.id, numero_ordem: im.numero_ordem, motivo });
    if (im.situacao !== 'Ativo') {
      ignorar(`Situação: ${im.situacao}`);
      continue;
    }
    if (im.tipo === 'Rural') {
      ignorar('Imóvel rural não tem IPTU');
      continue;
    }
    if (im.tipo !== 'Urbano') {
      ignorar('Tipo do imóvel não informado');
      continue;
    }
    if (!im.matricula?.trim()) {
      ignorar('Sem matrícula');
      continue;
    }
    const dados = await obter(im.id, exercicio);
    if (!dados) {
      ignorar(`Sem valor venal de ${exercicio}`);
      continue;
    }
    if (dados.valor_iptu === null) {
      ignorar(`Sem alíquota em ${exercicio}`);
      continue;
    }
    if (dados.valor_iptu === 0) {
      ignorar('IPTU zerado');
      continue;
    }

    incluidos.push({
      imovel_id: im.id,
      numero_ordem: im.numero_ordem,
      matricula: im.matricula,
      municipio: im.municipio,
      valor_iptu: dados.valor_iptu,
    });
    if (!empresa || faltando.length) continue;
    for (const p of lancamentosIptu(dados.valor_iptu, exercicio)) {
      lancamentos.push({
        data: p.data,
        conta_debito: empresa[`iptu_${p.tipo}_debito`]!,
        conta_credito: empresa[`iptu_${p.tipo}_credito`]!,
        valor: p.valor,
        codigo_historico: empresa[`iptu_${p.tipo}_historico`]!,
        complemento: `Matrícula ${im.matricula.trim()}`,
        codigo_filial: empresa.codigo_filial ?? '',
        centro_custo_debito: empresa.centro_custo_debito ?? '',
        centro_custo_credito: empresa.centro_custo_credito ?? '',
      });
    }
  }

  return { cliente, exercicio, faltando, incluidos, ignorados, lancamentos };
}
