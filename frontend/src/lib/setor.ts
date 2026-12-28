/**
 * Setores do escritório. Ocorrências, pendências, eventos futuros, senhas,
 * relatórios e alterações são as mesmas telas nos dois — o que muda é a
 * carteira de registros e o prefixo das rotas.
 */
export type Setor = 'pessoal' | 'contabil';

/** Inclui o patrimônio, que tem relatórios e alterações mas não os demais registros. */
export type SetorApp = Setor | 'patrimonio';

const BASE: Record<SetorApp, string> = {
  pessoal: '',
  contabil: '/contabil',
  patrimonio: '/patrimonio',
};

/** Rota de uma tela dentro do setor: `rota('contabil', '/ocorrencias')` → `/contabil/ocorrencias`. */
export const rota = (setor: SetorApp, path: string) => `${BASE[setor]}${path}`;
