import { Router, type Request } from 'express';
import type { SetorApp } from '../../db/types.js';
import { asyncHandler, NotFound } from '../../lib/errors.js';
import { setorAppDaQuery } from '../../lib/setor.js';
import { requireAuth } from '../../middleware/auth.js';
import { exigir, exigirSetorApp, permissao, reqPode } from '../../middleware/permissao.js';
import { validateBody } from '../../middleware/validate.js';
import type { Modulo } from '../permissoes/catalogo.js';
import * as repo from './relatorios.repository.js';
import * as contabil from './relatorios.contabil.js';
import * as personalizado from './relatorios.personalizado.js';
import { z } from 'zod';
import { BadRequest } from '../../lib/errors.js';

export const relatoriosRouter = Router();
relatoriosRouter.use(requireAuth);

/**
 * Relatórios disponíveis (chave → setor, gerador e metadados para o menu).
 * `origem` é o módulo de onde saem os dados: ver o relatório exige vê-lo também,
 * senão o relatório seria um atalho para o que a tela não mostra.
 */
const RELATORIOS: Record<
  string,
  { setor: SetorApp; origem: Modulo; titulo: string; descricao: string; gerar: () => Promise<repo.Relatorio> }
> = {
  // ------------------------------------------------------------ Setor pessoal
  'fechamento-folha': {
    setor: 'pessoal',
    origem: 'pessoal.informacoes',
    titulo: 'Fechamento da folha',
    descricao: 'Clientes com folha, nas colunas da planilha do setor.',
    gerar: repo.relFechamentoFolha,
  },
  'clientes-por-situacao': {
    setor: 'pessoal',
    origem: 'pessoal.informacoes',
    titulo: 'Clientes por situação',
    descricao: 'Código, nome, situação e data da situação.',
    gerar: repo.relClientesPorSituacao,
  },
  'procuracoes-vencidas': {
    setor: 'pessoal',
    origem: 'pessoal.informacoes',
    titulo: 'Procurações vencidas',
    descricao: 'Procurações ativas com data de vencimento no passado.',
    gerar: repo.relProcuracoesVencidas,
  },
  'vencimento-procuracoes': {
    setor: 'pessoal',
    origem: 'pessoal.informacoes',
    titulo: 'Vencimento de procurações',
    descricao: 'Situação e vencimento das procurações e-Consignado e DET/FGTS e e-mails do DET.',
    gerar: repo.relVencimentoProcuracoes,
  },
  'laudos-vencidos': {
    setor: 'pessoal',
    origem: 'pessoal.informacoes',
    titulo: 'Laudos de SST vencidos',
    descricao: 'Empresas com laudo atrasado, o vencimento e a empresa responsável pelo laudo.',
    gerar: repo.relLaudosVencidos,
  },
  'campos-nao-preenchidos': {
    setor: 'pessoal',
    origem: 'pessoal.informacoes',
    titulo: 'Campos não preenchidos',
    descricao: 'Clientes com campos essenciais em branco.',
    gerar: repo.relCamposNaoPreenchidos,
  },
  'clientes-por-regime': {
    setor: 'pessoal',
    origem: 'pessoal.informacoes',
    titulo: 'Clientes por regime de tributação',
    descricao: 'Código, nome e regime de tributação.',
    gerar: repo.relClientesPorRegime,
  },
  'pendencias-abertas': {
    setor: 'pessoal',
    origem: 'pessoal.pendencias',
    titulo: 'Pendências em aberto',
    descricao: 'Apenas pendências com situação em aberto.',
    gerar: () => repo.relPendenciasAbertas('pessoal'),
  },
  'eventos-a-lancar': {
    setor: 'pessoal',
    origem: 'pessoal.eventos',
    titulo: 'Eventos futuros a lançar',
    descricao: 'Eventos futuros ainda não lançados.',
    gerar: () => repo.relEventosALancar('pessoal'),
  },
  // ----------------------------------------------------------- Setor contábil
  'contabil-informacoes-gerais': {
    setor: 'contabil',
    origem: 'contabil.informacoes',
    titulo: 'Informações gerais',
    descricao: 'Ficha contábil de todos os clientes, nas colunas da planilha do setor.',
    gerar: contabil.relInformacoesGeraisContabil,
  },
  'contabil-por-responsavel': {
    setor: 'contabil',
    origem: 'contabil.informacoes',
    titulo: 'Clientes por responsável',
    descricao: 'Carteira de cada responsável, com prioridade, grupo e regime.',
    gerar: contabil.relClientesPorResponsavelContabil,
  },
  'patrimonio-imoveis': {
    setor: 'patrimonio',
    origem: 'patrimonio.imoveis',
    titulo: 'Controle de imóveis',
    descricao: 'Imóveis dos clientes, nas colunas da planilha FRSoc-019.',
    gerar: contabil.relControleImoveis,
  },
  'patrimonio-integralizacoes': {
    setor: 'patrimonio',
    origem: 'patrimonio.imoveis',
    titulo: 'Integralizações em andamento',
    descricao: 'Imóveis em integralização ainda não finalizada e as etapas pendentes.',
    gerar: contabil.relIntegralizacoesAndamento,
  },
  'contabil-clientes-por-regime': {
    setor: 'contabil',
    origem: 'contabil.informacoes',
    titulo: 'Clientes por regime de tributação',
    descricao: 'Código, nome e regime de tributação.',
    gerar: repo.relClientesPorRegime,
  },
  'contabil-pendencias-abertas': {
    setor: 'contabil',
    origem: 'contabil.pendencias',
    titulo: 'Pendências em aberto',
    descricao: 'Apenas pendências com situação em aberto.',
    gerar: () => repo.relPendenciasAbertas('contabil'),
  },
  'contabil-eventos-a-lancar': {
    setor: 'contabil',
    origem: 'contabil.eventos',
    titulo: 'Eventos futuros a lançar',
    descricao: 'Eventos futuros ainda não lançados.',
    gerar: () => repo.relEventosALancar('contabil'),
  },
};

const podeVer = (req: Request, rel: { setor: SetorApp; origem: Modulo }) =>
  reqPode(req, `${rel.setor}.relatorios`, 'ver') && reqPode(req, rel.origem, 'ver');

// Catálogo dos relatórios do setor (para montar o menu)
relatoriosRouter.get(
  '/',
  exigirSetorApp('relatorios'),
  asyncHandler(async (req, res) => {
    const setor = setorAppDaQuery(req.query.setor);
    res.json(
      Object.entries(RELATORIOS)
        .filter(([, r]) => r.setor === setor && podeVer(req, r))
        .map(([key, r]) => ({ key, titulo: r.titulo, descricao: r.descricao })),
    );
  }),
);

// Relatório personalizado: catálogo de campos escolhíveis e geração
const exigirPersonalizado = [exigir('pessoal.relatorios', 'ver'), exigir('pessoal.informacoes', 'ver')];

relatoriosRouter.get('/personalizado/campos', ...exigirPersonalizado, (_req, res) => {
  res.json(personalizado.catalogoPersonalizado());
});

const personalizadoSchema = z.object({
  campos: z.array(z.string()).min(1, 'Escolha ao menos um campo'),
  situacao: z.enum(['ativos', 'todos']).default('ativos'),
});

relatoriosRouter.post(
  '/personalizado',
  ...exigirPersonalizado,
  validateBody(personalizadoSchema as z.ZodType<z.infer<typeof personalizadoSchema>>),
  asyncHandler(async (req, res) => {
    const input = req.body as z.infer<typeof personalizadoSchema>;
    try {
      res.json(await personalizado.relPersonalizado(input));
    } catch (err) {
      if (err instanceof personalizado.CamposInvalidos) throw BadRequest(err.message);
      throw err;
    }
  }),
);

function obterRelatorio(key: string) {
  if (!Object.hasOwn(RELATORIOS, key)) throw NotFound('Relatório não encontrado');
  return RELATORIOS[key];
}

// Dados de um relatório específico
relatoriosRouter.get(
  '/:key',
  permissao('{setor}.relatorios:ver + origem:ver', (req) => podeVer(req, obterRelatorio(req.params.key))),
  asyncHandler(async (req, res) => {
    const relatorio = await obterRelatorio(req.params.key).gerar();
    res.json(reqPode(req, 'pessoal.credenciais', 'ver') ? relatorio : repo.semCredenciais(relatorio));
  }),
);
