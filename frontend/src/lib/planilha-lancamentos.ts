import * as XLSX from 'xlsx';
import type { Lancamento } from '../types';

/** Cabeçalho do modelo de importação de lançamentos contábeis. */
const CABECALHO = [
  'Data',
  'Cód. Conta Debito',
  'Cód. Conta Credito',
  'Valor',
  'Cód. Histórico',
  'Complemento Histórico',
  'Inicia Lote',
  'Código Matriz/Filial',
  'Centro de Custo Débito',
  'Centro de Custo Crédito',
];

/** Número de série do Excel: sem objetos Date, o fuso não muda o dia. */
const serialExcel = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number);
  return (Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000;
};

/** Código só com dígitos vai como número (a não ser que perca zeros à esquerda). */
const codigo = (v: string) => (/^[1-9]\d{0,14}$/.test(v) ? Number(v) : v);

export function montarPlanilhaLancamentos(lancamentos: Lancamento[]): XLSX.WorkBook {
  const ws = XLSX.utils.aoa_to_sheet([
    CABECALHO,
    ...lancamentos.map((l) => [
      serialExcel(l.data),
      codigo(l.conta_debito),
      codigo(l.conta_credito),
      l.valor,
      codigo(l.codigo_historico),
      l.complemento,
      '',
      codigo(l.codigo_filial),
      codigo(l.centro_custo_debito),
      codigo(l.centro_custo_credito),
    ]),
  ]);
  lancamentos.forEach((_, i) => {
    ws[XLSX.utils.encode_cell({ r: i + 1, c: 0 })].z = 'dd/mm/yyyy';
    ws[XLSX.utils.encode_cell({ r: i + 1, c: 3 })].z = '#,##0.00';
  });
  ws['!cols'] = CABECALHO.map((h, i) => ({ wch: i === 5 ? 28 : Math.max(12, h.length + 2) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Planilha1');
  return wb;
}

export function baixarPlanilhaLancamentos(lancamentos: Lancamento[], nomeArquivo: string): void {
  XLSX.writeFile(montarPlanilhaLancamentos(lancamentos), nomeArquivo);
}
