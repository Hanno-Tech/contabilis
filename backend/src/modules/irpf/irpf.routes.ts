import { Router, type Request } from 'express';
import { asyncHandler, BadRequest } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { exigir, exigirVerAlgum, permissao, reqPode } from '../../middleware/permissao.js';
import { listSelectableUsers } from '../auth/usuarios.repository.js';
import { listarAlertas } from './alertas.repository.js';
import * as config from './configuracoes.repository.js';
import * as contrib from './contribuintes.repository.js';
import * as decl from './declaracoes.repository.js';
import * as arquivos from './arquivos.repository.js';
import * as avisos from './avisos.repository.js';
import * as gestao from './gestao.repository.js';
import { corpo, exigirDeclaracao, quemPede } from './irpf.alcance.js';

/** Setor de Imposto de Renda. As regras de alcance estão em `irpf.alcance.ts`. */
export const irpfRouter = Router();
irpfRouter.use(requireAuth);

function lerAno(v: unknown): number {
  const ano = Number(v);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2200) throw BadRequest('Exercício inválido');
  return ano;
}

// Dados de apoio das telas
irpfRouter.get(
  '/opcoes',
  exigirVerAlgum('irpf.declaracoes', 'irpf.contribuintes', 'irpf.painel', 'irpf.relatorios', 'irpf.configuracoes'),
  asyncHandler(async (_req, res) => {
    const [exercicios, colunas, usuarios, modelo] = await Promise.all([
      config.listarExercicios(),
      decl.listarColunas(),
      listSelectableUsers(),
      config.listarModelo(true),
    ]);
    res.json({ exercicios, colunas, usuarios, modelo });
  }),
);

irpfRouter.get(
  '/alertas',
  exigir('irpf.painel', 'ver'),
  asyncHandler(async (req, res) => {
    res.json(await listarAlertas(quemPede(req)));
  }),
);

irpfRouter.get(
  '/painel',
  exigir('irpf.painel', 'ver'),
  asyncHandler(async (req, res) => {
    res.json(await gestao.painel(quemPede(req), lerAno(req.query.exercicio)));
  }),
);

irpfRouter.get('/relatorios', exigir('irpf.relatorios', 'ver'), (req, res) => {
  res.json(gestao.listarRelatorios(quemPede(req)));
});

irpfRouter.get(
  '/relatorios/:chave',
  exigir('irpf.relatorios', 'ver'),
  asyncHandler(async (req, res) => {
    res.json(await gestao.gerarRelatorio(quemPede(req), req.params.chave, lerAno(req.query.exercicio)));
  }),
);

irpfRouter.get(
  '/alteracoes',
  exigir('irpf.alteracoes', 'ver'),
  asyncHandler(async (req, res) => {
    const { q } = req.query;
    res.json(await gestao.listarAlteracoes(quemPede(req), typeof q === 'string' && q.trim() ? q.trim() : undefined));
  }),
);

// -------------------------------------------------------------- Contribuintes

const verContribuintes = exigir('irpf.contribuintes', 'ver');
const editarContribuintes = exigir('irpf.contribuintes', 'editar');
const excluirContribuintes = exigir('irpf.contribuintes', 'excluir');

// Quem só abre declarações também busca, mas sem os contatos.
irpfRouter.post(
  '/contribuintes/busca',
  permissao(
    'irpf.contribuintes:ver ou irpf.declaracoes:editar',
    (req) => reqPode(req, 'irpf.contribuintes', 'ver') || reqPode(req, 'irpf.declaracoes', 'editar'),
  ),
  corpo(contrib.buscaSchema),
  asyncHandler(async (req, res) => {
    res.json(await contrib.buscar(req.body, reqPode(req, 'irpf.contribuintes', 'ver')));
  }),
);

irpfRouter.post(
  '/contribuintes/importar',
  editarContribuintes,
  corpo(gestao.importarSchema),
  asyncHandler(async (req, res) => {
    res.json(await gestao.importar(req.user!, req.body));
  }),
);

irpfRouter.get(
  '/contribuintes/:id',
  verContribuintes,
  asyncHandler(async (req, res) => {
    res.json(await contrib.obter(quemPede(req), req.params.id));
  }),
);

irpfRouter.post(
  '/contribuintes',
  editarContribuintes,
  corpo(contrib.contribuinteSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json({ id: await contrib.criar(req.user!, req.body) });
  }),
);

/** Altera e devolve o contribuinte como ficou. */
const noContribuinte = (fn: (req: Request) => Promise<unknown>) =>
  asyncHandler(async (req, res) => {
    await fn(req);
    res.json(await contrib.obter(quemPede(req), req.params.id));
  });

irpfRouter.put('/contribuintes/:id', editarContribuintes, corpo(contrib.contribuinteUpdateSchema),
  noContribuinte((req) => contrib.atualizar(req.user!, req.params.id, req.body)));
irpfRouter.delete('/contribuintes/:id', excluirContribuintes,
  asyncHandler(async (req, res) => {
    await contrib.excluir(req.user!, req.params.id);
    res.status(204).end();
  }));
irpfRouter.post('/contribuintes/:id/empresas', editarContribuintes, corpo(contrib.empresaSchema),
  noContribuinte((req) => contrib.ligarEmpresa(req.user!, req.params.id, req.body)));
irpfRouter.delete('/contribuintes/:id/empresas/:ligacaoId', editarContribuintes,
  noContribuinte((req) => contrib.desligarEmpresa(req.user!, req.params.id, req.params.ligacaoId)));
irpfRouter.post('/contribuintes/:id/vinculos', editarContribuintes, corpo(contrib.vinculoSchema),
  noContribuinte((req) => contrib.vincular(req.user!, req.params.id, req.body)));
irpfRouter.delete('/contribuintes/:id/vinculos/:vinculoId', editarContribuintes,
  noContribuinte((req) => contrib.desvincular(req.user!, req.params.id, req.params.vinculoId)));
irpfRouter.post('/contribuintes/:id/autorizacoes', editarContribuintes, corpo(contrib.autorizacaoSchema),
  noContribuinte((req) => contrib.salvarAutorizacao(req.user!, req.params.id, null, req.body)));
irpfRouter.put('/contribuintes/:id/autorizacoes/:autorizacaoId', editarContribuintes, corpo(contrib.autorizacaoSchema),
  noContribuinte((req) => contrib.salvarAutorizacao(req.user!, req.params.id, req.params.autorizacaoId, req.body)));
irpfRouter.delete('/contribuintes/:id/autorizacoes/:autorizacaoId', excluirContribuintes,
  noContribuinte((req) => contrib.excluirAutorizacao(req.user!, req.params.id, req.params.autorizacaoId)));

// ---------------------------------------------------------------- Declarações

irpfRouter.get(
  '/quadro',
  exigir('irpf.declaracoes', 'ver'),
  asyncHandler(async (req, res) => {
    res.json(await decl.listarCartoes(quemPede(req), { exercicio: lerAno(req.query.exercicio) }));
  }),
);

irpfRouter.get(
  '/lixeira',
  exigir('irpf.declaracoes', 'excluir'),
  asyncHandler(async (req, res) => {
    res.json(await decl.listarLixeira(quemPede(req)));
  }),
);

irpfRouter.post(
  '/declaracoes',
  exigir('irpf.declaracoes', 'editar'),
  corpo(decl.novaDeclaracaoSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json({ id: await decl.criarDeclaracao(quemPede(req), req.body) });
  }),
);

irpfRouter.post(
  '/declaracoes/lote',
  exigir('irpf.declaracoes', 'editar'),
  exigir('irpf.declaracoes_equipe', 'editar'),
  corpo(decl.loteSchema),
  asyncHandler(async (req, res) => {
    res.json(await decl.criarEmLote(quemPede(req), req.body));
  }),
);

irpfRouter.get(
  '/declaracoes/:id',
  exigirDeclaracao('ver'),
  asyncHandler(async (req, res) => {
    res.json(await decl.obterDeclaracao(quemPede(req), req.params.id));
  }),
);

irpfRouter.get(
  '/declaracoes/:id/historico',
  exigirDeclaracao('ver'),
  asyncHandler(async (req, res) => {
    res.json(await decl.listarHistorico(quemPede(req), req.params.id));
  }),
);

/** Altera e devolve a declaração como ficou. */
const naDeclaracao = (fn: (req: Request) => Promise<unknown>) =>
  asyncHandler(async (req, res) => {
    await fn(req);
    res.json(await decl.obterDeclaracao(quemPede(req), req.params.id));
  });
const editar = exigirDeclaracao('editar');

irpfRouter.put('/declaracoes/:id', editar, corpo(decl.declaracaoUpdateSchema),
  naDeclaracao((req) => decl.atualizarDeclaracao(quemPede(req), req.params.id, req.body)));
irpfRouter.post('/declaracoes/:id/mover', editar, corpo(decl.moverSchema),
  naDeclaracao(async (req) => {
    const { antes, depois } = await decl.mover(quemPede(req), req.params.id, req.body);
    await avisos.avisarMudancaDeEtapa(req.params.id, antes, depois);
  }));
irpfRouter.post('/declaracoes/:id/encerrar', editar, corpo(decl.encerrarSchema),
  naDeclaracao((req) => decl.encerrar(quemPede(req), req.params.id, req.body)));
irpfRouter.post('/declaracoes/:id/reabrir', editar, corpo(decl.soVersaoSchema),
  naDeclaracao((req) => decl.reabrir(quemPede(req), req.params.id, req.body.version)));
irpfRouter.post('/declaracoes/:id/aprovacao', editar, corpo(decl.aprovacaoSchema),
  naDeclaracao((req) => decl.registrarAprovacao(quemPede(req), req.params.id, req.body)));
irpfRouter.post('/declaracoes/:id/cobrancas', editar, corpo(decl.cobrancaSchema),
  naDeclaracao((req) => decl.registrarCobranca(quemPede(req), req.params.id, req.body)));
irpfRouter.put('/declaracoes/:id/dependentes', editar, corpo(decl.dependentesSchema),
  naDeclaracao((req) => decl.salvarDependentes(quemPede(req), req.params.id, req.body)));
irpfRouter.put('/declaracoes/:id/quotas', editar, corpo(decl.quotasSchema),
  naDeclaracao((req) => decl.salvarQuotas(quemPede(req), req.params.id, req.body)));
irpfRouter.post('/declaracoes/:id/situacoes-receita', editar, corpo(decl.receitaSchema),
  naDeclaracao((req) => decl.registrarReceita(quemPede(req), req.params.id, req.body)));
irpfRouter.post('/declaracoes/:id/itens', editar, corpo(decl.novoItemSchema),
  naDeclaracao((req) => decl.criarItem(quemPede(req), req.params.id, req.body)));
irpfRouter.patch('/declaracoes/:id/itens/:itemId', editar, corpo(decl.itemUpdateSchema),
  naDeclaracao((req) => decl.atualizarItem(quemPede(req), req.params.id, req.params.itemId, req.body)));
irpfRouter.delete('/declaracoes/:id/itens/:itemId', editar,
  naDeclaracao((req) => decl.excluirItem(quemPede(req), req.params.id, req.params.itemId)));

irpfRouter.post('/declaracoes/:id/retificadora', editar, corpo(decl.retificadoraSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json({ id: await decl.abrirRetificadora(quemPede(req), req.params.id, req.body) });
  }));
irpfRouter.delete('/declaracoes/:id', exigirDeclaracao('excluir'),
  asyncHandler(async (req, res) => {
    await decl.excluir(quemPede(req), req.params.id);
    res.status(204).end();
  }));
irpfRouter.post('/declaracoes/:id/restaurar', exigirDeclaracao('excluir', { naLixeira: true }),
  asyncHandler(async (req, res) => {
    await decl.restaurar(quemPede(req), req.params.id);
    res.status(204).end();
  }));

// Honorários: além de ver a declaração, exigem o módulo próprio
const ver = exigirDeclaracao('ver');
irpfRouter.put('/declaracoes/:id/honorario', exigir('irpf.honorarios', 'editar'), ver, corpo(decl.honorarioSchema),
  naDeclaracao((req) => decl.salvarHonorario(quemPede(req), req.params.id, req.body)));
irpfRouter.post('/declaracoes/:id/recebimentos', exigir('irpf.honorarios', 'editar'), ver, corpo(decl.recebimentoSchema),
  naDeclaracao((req) => decl.registrarRecebimento(quemPede(req), req.params.id, req.body)));
irpfRouter.post('/declaracoes/:id/recebimentos/:recebimentoId/estornar', exigir('irpf.honorarios', 'excluir'), ver, corpo(decl.estornoSchema),
  naDeclaracao((req) => decl.estornar(quemPede(req), req.params.id, req.params.recebimentoId, req.body.motivo)));

// ------------------------------------------------- Arquivos (o módulo de cada um é conferido lá)

const verArquivos = permissao(
  'irpf.documentos:ver ou irpf.honorarios:ver',
  (req) => reqPode(req, 'irpf.documentos', 'ver') || reqPode(req, 'irpf.honorarios', 'ver'),
);
/** O comprovante de honorário segue os honorários; o resto, os documentos. */
const enviarArquivo = permissao('irpf.documentos:editar (comprovante: irpf.honorarios:editar)', (req) =>
  reqPode(req, req.body?.categoria === 'comprovante_honorario' ? 'irpf.honorarios' : 'irpf.documentos', 'editar'),
);
const daEquipe = (req: Request) => ({ origem: 'equipe' as const, usuario: req.user! });

irpfRouter.get('/declaracoes/:id/arquivos', verArquivos, ver,
  asyncHandler(async (req, res) => {
    res.json(await arquivos.listarArquivos(quemPede(req), req.params.id));
  }));
irpfRouter.post('/declaracoes/:id/arquivos', enviarArquivo, ver, corpo(arquivos.novoArquivoSchema),
  asyncHandler(async (req, res) => {
    res.status(201).json(await arquivos.iniciarEnvio(daEquipe(req), req.params.id, req.body));
  }));
// Só conclui quem iniciou — e iniciar já exigiu a permissão.
irpfRouter.post('/declaracoes/:id/arquivos/:arquivoId/concluir', verArquivos, ver,
  naDeclaracao((req) => arquivos.concluirEnvio(daEquipe(req), req.params.id, req.params.arquivoId)));
irpfRouter.post('/declaracoes/:id/arquivos/:arquivoId/link', verArquivos, ver,
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await arquivos.abrirArquivo(quemPede(req), req.params.id, req.params.arquivoId, req.ip));
  }));
irpfRouter.post('/declaracoes/:id/arquivos/:arquivoId/conferencia', exigir('irpf.documentos', 'editar'), ver, corpo(arquivos.conferenciaSchema),
  naDeclaracao((req) => arquivos.conferir(quemPede(req), req.params.id, req.params.arquivoId, req.body)));
irpfRouter.delete('/declaracoes/:id/arquivos/:arquivoId', verArquivos, ver,
  naDeclaracao((req) => arquivos.excluirArquivo(quemPede(req), req.params.id, req.params.arquivoId)));

// ---------------------------------------------------- Acesso do cliente e avisos

const editarPortal = exigir('irpf.portal', 'editar');
const comPortal = (fn: (req: Request) => Promise<unknown>) =>
  asyncHandler(async (req, res) => {
    await fn(req);
    res.json(await avisos.situacaoDoPortal(req.params.id));
  });

irpfRouter.get('/declaracoes/:id/portal', exigir('irpf.portal', 'ver'), ver, comPortal(async () => undefined));
irpfRouter.post('/declaracoes/:id/portal', editarPortal, ver, comPortal((req) => avisos.criarLink(req.user!, req.params.id)));
irpfRouter.delete('/declaracoes/:id/portal', editarPortal, ver, comPortal((req) => avisos.revogarLink(req.user!, req.params.id)));
irpfRouter.post('/declaracoes/:id/portal/endereco', editarPortal, ver,
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ url: await avisos.obterEndereco(req.params.id) });
  }));
irpfRouter.post('/declaracoes/:id/avisos', editarPortal, ver, corpo(avisos.avisoSchema), comPortal((req) => avisos.enviarAviso(req.user!, req.params.id, req.body.tipo)));

// -------------------------------------------------------------- Configurações

const verConfig = exigir('irpf.configuracoes', 'ver');
const editarConfig = exigir('irpf.configuracoes', 'editar');
const naConfig = (fn: (req: Request) => Promise<unknown>) =>
  asyncHandler(async (req, res) => {
    await fn(req);
    res.json({ exercicios: await config.listarExercicios(), modelo: await config.listarModelo(false), colunas: await decl.listarColunas(), ...(await config.obterGeral()) });
  });

irpfRouter.get('/configuracoes', verConfig, naConfig(async () => undefined));
irpfRouter.put('/configuracoes/exercicios/:ano', editarConfig, corpo(config.exercicioSchema),
  naConfig((req) => config.salvarExercicio(req.user!, lerAno(req.params.ano), req.body)));
irpfRouter.post('/configuracoes/checklist', editarConfig, corpo(config.modeloSchema),
  naConfig((req) => config.salvarModelo(req.user!, null, req.body)));
irpfRouter.put('/configuracoes/checklist/:id', editarConfig, corpo(config.modeloSchema),
  naConfig((req) => config.salvarModelo(req.user!, req.params.id, req.body)));
irpfRouter.put('/configuracoes/geral', editarConfig, corpo(config.geralSchema), naConfig((req) => config.salvarGeral(req.user!, req.body)));
irpfRouter.post('/configuracoes/termo', editarConfig, corpo(config.termoSchema), naConfig((req) => config.publicarTermo(req.user!, req.body)));
irpfRouter.post('/configuracoes/colunas', editarConfig, corpo(config.colunaSchema), naConfig((req) => config.salvarColuna(req.user!, null, req.body)));
irpfRouter.put('/configuracoes/colunas/ordem', editarConfig, corpo(config.ordemSchema), naConfig((req) => config.ordenarColunas(req.user!, req.body)));
irpfRouter.put('/configuracoes/colunas/:id', editarConfig, corpo(config.colunaSchema), naConfig((req) => config.salvarColuna(req.user!, req.params.id, req.body)));
irpfRouter.delete('/configuracoes/colunas/:id', editarConfig, naConfig((req) => config.excluirColuna(req.user!, req.params.id)));
