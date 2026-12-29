import { Router } from 'express';
import { asyncHandler } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { exigirAdmin } from '../../middleware/permissao.js';
import { validateBody } from '../../middleware/validate.js';
import * as repo from './admin.repository.js';

/** Administração: quem é administrador e o que cada usuário pode em cada módulo. */
export const adminRouter = Router();
adminRouter.use(requireAuth);

adminRouter.get('/modulos', exigirAdmin, (_req, res) => {
  res.json(repo.listarModulos());
});

adminRouter.get(
  '/usuarios',
  exigirAdmin,
  asyncHandler(async (_req, res) => {
    res.json(await repo.listarUsuarios());
  }),
);

adminRouter.get(
  '/usuarios/:id',
  exigirAdmin,
  asyncHandler(async (req, res) => {
    res.json(await repo.obterUsuario(req.params.id));
  }),
);

adminRouter.put(
  '/usuarios/:id/acesso',
  exigirAdmin,
  validateBody(repo.acessoSchema),
  asyncHandler(async (req, res) => {
    res.json(await repo.alterarAcesso(req.user!, req.params.id, req.body as repo.AcessoInput));
  }),
);

// Histórico das mudanças de acesso (?usuario_id= para o de uma pessoa)
adminRouter.get(
  '/alteracoes',
  exigirAdmin,
  asyncHandler(async (req, res) => {
    const { usuario_id } = req.query;
    res.json(await repo.listarAlteracoesAcesso(typeof usuario_id === 'string' ? usuario_id : undefined));
  }),
);
