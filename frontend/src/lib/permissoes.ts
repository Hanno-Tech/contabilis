/**
 * Módulos que as telas conhecem. A definição (rótulos e ações) vem da API, de
 * `backend/src/modules/permissoes/catalogo.ts`; um teste do backend confere que
 * as duas listas são iguais.
 */
export const MODULOS_APP = [
  'clientes',
  'pessoal.dashboard',
  'pessoal.informacoes',
  'pessoal.credenciais',
  'pessoal.ocorrencias',
  'pessoal.pendencias',
  'pessoal.eventos',
  'pessoal.senhas',
  'pessoal.entidades',
  'pessoal.relatorios',
  'pessoal.alteracoes',
  'contabil.informacoes',
  'contabil.ocorrencias',
  'contabil.pendencias',
  'contabil.eventos',
  'contabil.senhas',
  'contabil.relatorios',
  'contabil.alteracoes',
  'patrimonio.informacoes',
  'patrimonio.imoveis',
  'patrimonio.indices',
  'patrimonio.contabilizacao',
  'patrimonio.relatorios',
  'patrimonio.alteracoes',
  'irpf.painel',
  'irpf.declaracoes',
  'irpf.declaracoes_equipe',
  'irpf.contribuintes',
  'irpf.documentos',
  'irpf.documentos_sensiveis',
  'irpf.portal',
  'irpf.honorarios',
  'irpf.relatorios',
  'irpf.alteracoes',
  'irpf.configuracoes',
] as const;

export type Modulo = (typeof MODULOS_APP)[number];
export type AcaoPermissao = 'ver' | 'editar' | 'excluir';
export type Pode = (modulo: Modulo, acao: AcaoPermissao) => boolean;
