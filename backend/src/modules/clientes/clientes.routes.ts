import { Router, type Request } from 'express';
import { asyncHandler, Conflict, Forbidden, NotFound } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { exigir, exigirVerAlgum, reqPode } from '../../middleware/permissao.js';
import { validateBody } from '../../middleware/validate.js';
import {
  clienteInputSchema,
  clienteUpdateSchema,
  folhaUpdateSchema,
  type ClienteUpdate,
  type FolhaUpdate,
} from './clientes.schema.js';
import { QUADROS, QUADROS_POR_TIPO } from './ficha.rules.js';
import { registrarAcessoSenha } from '../permissoes/permissoes.repository.js';
import * as repo from './clientes.repository.js';
import * as audit from '../audit/audit.repository.js';

export const clientesRouter = Router();
clientesRouter.use(requireAuth);

/**
 * As credenciais (logins e e-mails dos portais) vêm mascaradas na ficha, mas
 * são de um módulo próprio: quem não o vê recebe a lista vazia.
 */
const semCredenciais = <T extends { credenciais: unknown[] }>(req: Request, ficha: T): T =>
  reqPode(req, 'pessoal.credenciais', 'ver') ? ficha : { ...ficha, credenciais: [] };

// Só id, código e nome — para os seletores de cliente das outras telas.
clientesRouter.get(
  '/opcoes',
  exigirVerAlgum(
    'clientes',
    'pessoal.informacoes',
    'pessoal.ocorrencias',
    'pessoal.pendencias',
    'pessoal.eventos',
    'contabil.informacoes',
    'contabil.ocorrencias',
    'contabil.pendencias',
    'contabil.eventos',
    'patrimonio.informacoes',
    'patrimonio.imoveis',
    'patrimonio.contabilizacao',
    'irpf.contribuintes',
  ),
  asyncHandler(async (_req, res) => {
    res.json(await repo.listOpcoes());
  }),
);

// Valores distintos para os filtros (precisa vir antes de '/:id')
clientesRouter.get(
  '/filtros',
  exigirVerAlgum('clientes', 'pessoal.informacoes', 'contabil.informacoes'),
  asyncHandler(async (_req, res) => {
    res.json(await repo.listFiltros());
  }),
);

/**
 * Estrutura da ficha: quadros, campos e o que é exigido de cada tipo de
 * cliente. O formulário consome isto para decidir que quadros mostrar, e o
 * dashboard usa as mesmas regras para calcular a completude — uma definição só,
 * em `ficha.rules.ts`.
 */
clientesRouter.get('/estrutura-ficha', exigir('pessoal.informacoes', 'ver'), (_req, res) => {
  res.json({ quadros: QUADROS, quadrosPorTipo: QUADROS_POR_TIPO });
});

// Listar com busca e filtros
clientesRouter.get(
  '/',
  exigirVerAlgum('clientes', 'pessoal.informacoes'),
  asyncHandler(async (req, res) => {
    const { q, situacao, responsavel, regime } = req.query;
    res.json(
      await repo.listClientes({
        q: typeof q === 'string' ? q : undefined,
        situacao: typeof situacao === 'string' ? situacao : undefined,
        responsavel: typeof responsavel === 'string' ? responsavel : undefined,
        regime: typeof regime === 'string' ? regime : undefined,
      }),
    );
  }),
);

// Ficha completa (informações gerais + folha + credenciais) — tela "Informações Gerais"
clientesRouter.get(
  '/:id/ficha',
  exigir('pessoal.informacoes', 'ver'),
  asyncHandler(async (req, res) => {
    const ficha = await repo.getFicha(req.params.id);
    if (!ficha) throw NotFound('Cliente não encontrado');
    res.json(semCredenciais(req, ficha));
  }),
);

// Revelar credenciais descriptografadas (RNF-02)
clientesRouter.get(
  '/:id/credenciais',
  exigir('pessoal.credenciais', 'ver'),
  asyncHandler(async (req, res) => {
    const cliente = await repo.getCliente(req.params.id);
    if (!cliente) throw NotFound('Cliente não encontrado');
    // Sem registro de quem abriu, as senhas não são reveladas.
    await registrarAcessoSenha(req.user!.id, 'cliente', cliente.id, `${cliente.codigo} — ${cliente.nome}`);
    res.json(await repo.revelarCredenciais(req.params.id));
  }),
);

// Clientes do cliente — tela "Clientes"
clientesRouter.get(
  '/:id',
  exigir('clientes', 'ver'),
  asyncHandler(async (req, res) => {
    const cliente = await repo.getCliente(req.params.id);
    if (!cliente) throw NotFound('Cliente não encontrado');
    res.json(cliente);
  }),
);

// Cadastrar (informações gerais)
clientesRouter.post(
  '/',
  exigir('clientes', 'editar'),
  validateBody(clienteInputSchema),
  asyncHandler(async (req, res) => {
    const id = await repo.createCliente(req.body);
    const cliente = await repo.getCliente(id);
    if (cliente) await audit.registrarCliente(req.user!, 'criou', null, cliente);
    res.status(201).json(cliente);
  }),
);

// Editar informações gerais (locking otimista — RNF-01)
clientesRouter.put(
  '/:id',
  exigir('clientes', 'editar'),
  validateBody(clienteUpdateSchema),
  asyncHandler(async (req, res) => {
    const { version, ...input } = req.body as ClienteUpdate;
    const before = await repo.getCliente(req.params.id);
    if (!before) throw NotFound('Cliente não encontrado');
    const newVersion = await repo.updateCliente(req.params.id, version, input);
    if (newVersion === null) {
      throw Conflict('Este cliente foi alterado por outro usuário. Recarregue e tente novamente.');
    }
    const after = await repo.getCliente(req.params.id);
    if (after) await audit.registrarCliente(req.user!, 'editou', before, after);
    res.json(after);
  }),
);

// Editar dados de folha em diante (locking otimista)
clientesRouter.put(
  '/:id/folha',
  exigir('pessoal.informacoes', 'editar'),
  validateBody(folhaUpdateSchema),
  asyncHandler(async (req, res) => {
    const { version, ...input } = req.body as FolhaUpdate;
    // Sem `credenciais` no corpo, as que existem ficam como estão.
    if (input.credenciais && !reqPode(req, 'pessoal.credenciais', 'editar')) {
      throw Forbidden('Você não tem permissão para alterar as senhas do cliente.');
    }
    const before = await repo.getFicha(req.params.id);
    if (!before) throw NotFound('Cliente não encontrado');
    const newVersion = await repo.updateFolha(req.params.id, version, input);
    if (newVersion === null) {
      throw Conflict('Estes dados foram alterados por outro usuário. Recarregue e tente novamente.');
    }
    const after = await repo.getFicha(req.params.id);
    if (after) await audit.registrarClienteFolha(req.user!, before, after);
    res.json(after && semCredenciais(req, after));
  }),
);
