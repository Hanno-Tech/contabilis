import { db } from '../../db/index.js';
import { atualizarValorVenal, calcularIptu, chaveMunicipio } from './calculo.js';

export interface Exercicio {
  exercicio: number;
  valor_venal: number;
  aliquota: number | null;
  /** Preenchido só quando o IPTU difere de valor venal x alíquota. */
  valor_iptu_informado: number | null;
  valor_iptu: number | null;
  indice: number | null;
  origem: 'manual' | 'calculado';
}

const num = (v: string | null) => (v === null ? null : Number(v));

function montar(row: {
  exercicio: number;
  valor_venal: string;
  aliquota: string | null;
  valor_iptu: string | null;
  indice: string | null;
  origem: 'manual' | 'calculado';
}): Exercicio {
  const venal = Number(row.valor_venal);
  const aliquota = num(row.aliquota);
  const informado = num(row.valor_iptu);
  return {
    exercicio: row.exercicio,
    valor_venal: venal,
    aliquota,
    valor_iptu_informado: informado,
    valor_iptu: calcularIptu(venal, aliquota, informado),
    indice: num(row.indice),
    origem: row.origem,
  };
}

const COLUNAS = ['exercicio', 'valor_venal', 'aliquota', 'valor_iptu', 'indice', 'origem'] as const;

export async function listarDoImovel(imovelId: string): Promise<Exercicio[]> {
  const rows = await db
    .selectFrom('imovel_exercicios')
    .select(COLUNAS)
    .where('imovel_id', '=', imovelId)
    .orderBy('exercicio', 'desc')
    .execute();
  return rows.map(montar);
}

export async function obter(imovelId: string, exercicio: number): Promise<Exercicio | null> {
  const row = await db
    .selectFrom('imovel_exercicios')
    .select(COLUNAS)
    .where('imovel_id', '=', imovelId)
    .where('exercicio', '=', exercicio)
    .executeTakeFirst();
  return row ? montar(row) : null;
}

/** Exercício mais recente de cada imóvel. */
export async function ultimoPorImovel(): Promise<Map<string, Exercicio>> {
  const rows = await db
    .selectFrom('imovel_exercicios')
    .select(['imovel_id', ...COLUNAS])
    .orderBy('exercicio')
    .execute();
  return new Map(rows.map((r) => [r.imovel_id, montar(r)]));
}

export async function salvar(
  imovelId: string,
  exercicio: number,
  dados: {
    valor_venal: number;
    aliquota: number | null;
    valor_iptu: number | null;
    indice: number | null;
    origem: 'manual' | 'calculado';
  },
): Promise<void> {
  const valores = {
    valor_venal: String(dados.valor_venal),
    aliquota: dados.aliquota === null ? null : String(dados.aliquota),
    valor_iptu: dados.valor_iptu === null ? null : String(dados.valor_iptu),
    indice: dados.indice === null ? null : String(dados.indice),
    origem: dados.origem,
  };
  await db
    .insertInto('imovel_exercicios')
    .values({ imovel_id: imovelId, exercicio, ...valores })
    .onConflict((oc) => oc.columns(['imovel_id', 'exercicio']).doUpdateSet(valores))
    .execute();
}

export async function excluir(imovelId: string, exercicio: number): Promise<boolean> {
  const res = await db
    .deleteFrom('imovel_exercicios')
    .where('imovel_id', '=', imovelId)
    .where('exercicio', '=', exercicio)
    .executeTakeFirst();
  return Number(res.numDeletedRows) > 0;
}

export interface ResultadoCalculo {
  exercicio: number;
  calculados: number;
  /** Já estavam com o valor certo. */
  semAlteracao: number;
  ignorados: { imovel_id: string; descricao: string; motivo: string }[];
}

export interface Calculado {
  imovel_id: string;
  antes: Exercicio | null;
  depois: Exercicio;
}

/**
 * Calcula o valor venal do ano a partir do ano anterior e do índice do
 * município, para os imóveis ativos e não rurais de todos os clientes. Valor
 * digitado manualmente nunca é sobrescrito. `municipioChave` restringe a um
 * município (usado quando um índice é salvo).
 */
export async function calcularExercicio(
  exercicio: number,
  municipioChave?: string,
): Promise<{ resultado: ResultadoCalculo; alterados: Calculado[] }> {
  const imoveis = await db
    .selectFrom('imoveis')
    .innerJoin('clientes', 'clientes.id', 'imoveis.cliente_id')
    .select([
      'imoveis.id',
      'imoveis.numero_ordem',
      'imoveis.municipio',
      'imoveis.tipo',
      'clientes.nome as cliente_nome',
    ])
    .where('imoveis.situacao', '=', 'Ativo')
    .orderBy('clientes.nome')
    .orderBy('imoveis.numero_ordem')
    .execute();

  const indices = new Map(
    (
      await db
        .selectFrom('indices_municipais')
        .select(['municipio_chave', 'percentual'])
        .where('exercicio', '=', exercicio)
        .execute()
    ).map((i) => [i.municipio_chave, Number(i.percentual)]),
  );

  const resultado: ResultadoCalculo = { exercicio, calculados: 0, semAlteracao: 0, ignorados: [] };
  const alterados: Calculado[] = [];

  for (const im of imoveis) {
    if (im.tipo === 'Rural') continue;
    const chave = chaveMunicipio(im.municipio);
    if (municipioChave && chave !== municipioChave) continue;
    const ignorar = (motivo: string) =>
      resultado.ignorados.push({
        imovel_id: im.id,
        descricao: `${im.cliente_nome} — imóvel nº ${im.numero_ordem}`,
        motivo,
      });

    if (!chave) {
      ignorar('Sem município informado');
      continue;
    }
    const percentual = indices.get(chave);
    if (percentual === undefined) {
      ignorar(`Sem índice de ${exercicio} para ${im.municipio}`);
      continue;
    }
    const atual = await obter(im.id, exercicio);
    if (atual?.origem === 'manual') {
      ignorar(`Valor de ${exercicio} informado manualmente`);
      continue;
    }
    const anterior = await obter(im.id, exercicio - 1);
    if (!anterior) {
      ignorar(`Sem valor venal de ${exercicio - 1}`);
      continue;
    }

    const valorVenal = atualizarValorVenal(anterior.valor_venal, percentual);
    if (atual && atual.valor_venal === valorVenal && atual.indice === percentual) {
      resultado.semAlteracao += 1;
      continue;
    }
    await salvar(im.id, exercicio, {
      valor_venal: valorVenal,
      aliquota: atual?.aliquota ?? anterior.aliquota,
      valor_iptu: atual?.valor_iptu_informado ?? null,
      indice: percentual,
      origem: 'calculado',
    });
    alterados.push({ imovel_id: im.id, antes: atual, depois: (await obter(im.id, exercicio))! });
    resultado.calculados += 1;
  }
  return { resultado, alterados };
}
