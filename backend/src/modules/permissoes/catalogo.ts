/**
 * Catálogo dos módulos do sistema e das ações que cada um aceita.
 *
 * É a fonte única: a API valida contra ele, a tela de administração desenha a
 * matriz a partir dele e as rotas só conseguem exigir módulos que existem aqui.
 * Módulo novo nasce sem acesso para ninguém além do administrador — quem libera
 * é a tela de administração (ou uma migration, se for para todos).
 */
export const ACOES = ['ver', 'editar', 'excluir'] as const;
export type Acao = (typeof ACOES)[number];

const V = ['ver'] as const;
const VE = ['ver', 'editar'] as const;
const VEX = ACOES;

interface DefModulo {
  grupo: string;
  rotulo: string;
  acoes: readonly Acao[];
}

const GERAL = 'Geral';
const PESSOAL = 'Setor pessoal';
const CONTABIL = 'Setor contábil';
const PATRIMONIO = 'Setor de imóveis';

/** Os rótulos são os do menu, para o administrador reconhecer cada tela. */
export const CATALOGO = {
  clientes: { grupo: GERAL, rotulo: 'Clientes', acoes: VE },

  'pessoal.dashboard': { grupo: PESSOAL, rotulo: 'Dashboards', acoes: V },
  'pessoal.informacoes': { grupo: PESSOAL, rotulo: 'Informações Gerais', acoes: VE },
  'pessoal.credenciais': { grupo: PESSOAL, rotulo: 'Senhas dos clientes', acoes: VE },
  'pessoal.ocorrencias': { grupo: PESSOAL, rotulo: 'Ocorrências', acoes: VEX },
  'pessoal.pendencias': { grupo: PESSOAL, rotulo: 'Pendências', acoes: VEX },
  'pessoal.eventos': { grupo: PESSOAL, rotulo: 'Eventos futuros', acoes: VEX },
  'pessoal.senhas': { grupo: PESSOAL, rotulo: 'Senhas do setor', acoes: VEX },
  'pessoal.entidades': { grupo: PESSOAL, rotulo: 'Sindicatos e SST', acoes: VEX },
  'pessoal.relatorios': { grupo: PESSOAL, rotulo: 'Relatórios', acoes: V },
  'pessoal.alteracoes': { grupo: PESSOAL, rotulo: 'Alterações', acoes: V },

  'contabil.informacoes': { grupo: CONTABIL, rotulo: 'Informações Gerais', acoes: VE },
  'contabil.ocorrencias': { grupo: CONTABIL, rotulo: 'Ocorrências', acoes: VEX },
  'contabil.pendencias': { grupo: CONTABIL, rotulo: 'Pendências', acoes: VEX },
  'contabil.eventos': { grupo: CONTABIL, rotulo: 'Eventos futuros', acoes: VEX },
  'contabil.senhas': { grupo: CONTABIL, rotulo: 'Senhas do setor', acoes: VEX },
  'contabil.relatorios': { grupo: CONTABIL, rotulo: 'Relatórios', acoes: V },
  'contabil.alteracoes': { grupo: CONTABIL, rotulo: 'Alterações', acoes: V },

  'patrimonio.informacoes': { grupo: PATRIMONIO, rotulo: 'Informações Gerais', acoes: VE },
  'patrimonio.imoveis': { grupo: PATRIMONIO, rotulo: 'Imóveis', acoes: VEX },
  'patrimonio.indices': { grupo: PATRIMONIO, rotulo: 'Índices do valor venal', acoes: VEX },
  'patrimonio.contabilizacao': { grupo: PATRIMONIO, rotulo: 'Contabilização', acoes: V },
  'patrimonio.relatorios': { grupo: PATRIMONIO, rotulo: 'Relatórios', acoes: V },
  'patrimonio.alteracoes': { grupo: PATRIMONIO, rotulo: 'Alterações', acoes: V },
} as const satisfies Record<string, DefModulo>;

export type Modulo = keyof typeof CATALOGO;

export const MODULOS = Object.keys(CATALOGO) as Modulo[];

export const ehModulo = (v: string): v is Modulo => Object.hasOwn(CATALOGO, v);

export const aceitaAcao = (modulo: Modulo, acao: Acao): boolean =>
  (CATALOGO[modulo].acoes as readonly Acao[]).includes(acao);
