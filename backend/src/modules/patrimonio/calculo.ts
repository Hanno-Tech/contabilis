/**
 * Regras de cálculo do patrimônio (funções puras). As contas são feitas em
 * centavos para não acumular erro de ponto flutuante.
 */

const centavos = (v: number) => Math.round(v * 100 + 1e-7);

/** Valor venal do ano = valor do ano anterior corrigido pelo índice (%). */
export function atualizarValorVenal(anterior: number, percentual: number): number {
  return centavos(anterior * (1 + percentual / 100)) / 100;
}

/** IPTU do exercício: o valor informado ou valor venal x alíquota (%). */
export function calcularIptu(
  valorVenal: number,
  aliquota: number | null,
  informado: number | null,
): number | null {
  if (informado !== null) return informado;
  if (aliquota === null) return null;
  return centavos((valorVenal * aliquota) / 100) / 100;
}

export interface ParcelaIptu {
  /** 'anual' = lançamento do valor cheio em 01/01; 'mensal' = apropriação. */
  tipo: 'anual' | 'mensal';
  data: string; // AAAA-MM-DD
  valor: number;
}

/**
 * Lançamentos do IPTU de um imóvel no ano: o valor cheio em 1º de janeiro e
 * doze apropriações no último dia de cada mês, proporcionais aos dias. O mês de
 * dezembro leva a diferença de arredondamento, para a soma fechar.
 */
export function lancamentosIptu(valorAnual: number, ano: number): ParcelaIptu[] {
  const total = centavos(valorAnual);
  const diasNoAno = new Date(Date.UTC(ano, 1, 29)).getUTCMonth() === 1 ? 366 : 365;
  const parcelas: ParcelaIptu[] = [{ tipo: 'anual', data: `${ano}-01-01`, valor: total / 100 }];
  let apropriado = 0;
  for (let mes = 1; mes <= 12; mes++) {
    const dias = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    const valor = mes === 12 ? total - apropriado : Math.round((total * dias) / diasNoAno);
    apropriado += valor;
    const mm = String(mes).padStart(2, '0');
    parcelas.push({ tipo: 'mensal', data: `${ano}-${mm}-${dias}`, valor: valor / 100 });
  }
  return parcelas;
}

/** Chave de comparação de município: sem acento, minúsculas e espaços simples. */
export function chaveMunicipio(nome: string | null | undefined): string {
  return (nome ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
