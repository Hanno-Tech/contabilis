import type { Lancamento } from '../types';

/**
 * Arquivo do leiaute "Lançamentos Contábeis (Partida Simples/Múltiplas)" do
 * Domínio. Apesar de o modelo ser uma planilha, o importador lê texto: uma
 * linha por lançamento, campos separados por ";", sem cabeçalho, em ANSI.
 * Um .xlsx é lido como lixo binário e rejeitado linha a linha.
 *
 * Colunas, na ordem do modelo: Data; Conta Débito; Conta Crédito; Valor;
 * Cód. Histórico; Complemento; Inicia Lote; Matriz/Filial; CC Débito; CC Crédito.
 */
export function montarArquivoLancamentos(lancamentos: Lancamento[]): string {
  return lancamentos
    .map((l) =>
      [
        l.data.split('-').reverse().join('/'),
        l.conta_debito,
        l.conta_credito,
        l.valor.toFixed(2).replace('.', ','),
        l.codigo_historico,
        l.complemento,
        '',
        l.codigo_filial,
        l.centro_custo_debito,
        l.centro_custo_credito,
      ]
        // Um ";" ou quebra de linha digitado no cadastro deslocaria as colunas.
        .map((campo) => campo.replace(/[;\r\n\t]+/g, ' ').trim())
        .join(';'),
    )
    .map((linha) => `${linha}\r\n`)
    .join('');
}

/** Um byte por caractere (ANSI); o que não existe nessa tabela vira "?". */
export function codificarAnsi(texto: string) {
  return new Uint8Array(
    Array.from(texto.normalize('NFC'), (c) => {
      const codigo = c.codePointAt(0)!;
      return codigo <= 0xff ? codigo : 63;
    }),
  );
}

export function baixarArquivoLancamentos(lancamentos: Lancamento[], nomeArquivo: string): void {
  const bytes = codificarAnsi(montarArquivoLancamentos(lancamentos));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/csv;charset=windows-1252' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nomeArquivo;
  link.click();
  URL.revokeObjectURL(url);
}
