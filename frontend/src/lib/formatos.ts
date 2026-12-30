/** 1234.5 -> 'R$ 1.234,50' ('—' se vazio). */
export const moeda = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === ''
    ? '—'
    : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** 0.5 -> '0,5%' ('—' se vazio). */
export const percentual = (v: number | null | undefined) =>
  v === null || v === undefined ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 6 })}%`;

/** 1200.5 -> '1200,50', para preencher um campo de valor ('' se vazio). */
export const paraCampo = (v: number | null | undefined) => (v === null || v === undefined ? '' : v.toFixed(2).replace('.', ','));

/** Texto digitado ('1.234,56' ou '1234.56') -> número; null se vazio; NaN se inválido. */
export function lerDecimal(texto: string): number | null {
  let s = texto.replace(/R\$|%|\s/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return Number(s);
}
