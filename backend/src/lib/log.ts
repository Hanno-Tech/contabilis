/**
 * Registra um erro sem levar dado de cliente para o log. As mensagens e os
 * detalhes do Postgres repetem o valor recusado (CNPJ, nome, senha cifrada),
 * então deles ficam só o código, o objeto envolvido e a pilha de chamadas.
 */
export function logErro(contexto: string, err: unknown): void {
  if (!(err instanceof Error)) {
    console.error(contexto, typeof err);
    return;
  }
  const pg = err as Error & { severity?: string; code?: string; table?: string; column?: string; constraint?: string };
  if (pg.severity) {
    const { code, table, column, constraint } = pg;
    const pilha = (err.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
    console.error(contexto, { code, table, column, constraint }, `\n${pilha}`);
    return;
  }
  console.error(contexto, err.stack ?? err.message);
}
