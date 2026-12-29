import { Router } from 'express';
import { asyncHandler, Conflict, NotFound } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { exigirSetorBody, exigirSetorDoRegistro, exigirSetorQuery } from '../../middleware/permissao.js';
import { validateBody } from '../../middleware/validate.js';
import { setorDaQuery } from '../../lib/setor.js';
import {
  senhaSetorInputSchema,
  senhaSetorUpdateSchema,
  type SenhaSetorUpdate,
} from './senhas-setor.schema.js';
import { registrarAcessoSenha } from '../permissoes/permissoes.repository.js';
import * as repo from './senhas-setor.repository.js';

export const senhasSetorRouter = Router();
senhasSetorRouter.use(requireAuth);

// Listar com busca
senhasSetorRouter.get(
  '/',
  exigirSetorQuery('senhas', 'ver'),
  asyncHandler(async (req, res) => {
    const { q, setor } = req.query;
    res.json(
      await repo.listSenhasSetor(setorDaQuery(setor), typeof q === 'string' ? q : undefined),
    );
  }),
);

// Revelar a senha descriptografada (antes de '/:id')
senhasSetorRouter.get(
  '/:id/senha',
  exigirSetorDoRegistro('senhas', 'ver', 'Senha não encontrada'),
  asyncHandler(async (req, res) => {
    const registro = await repo.getSenhaSetor(req.params.id);
    if (!registro) throw NotFound('Senha não encontrada');
    // Sem registro de quem abriu, a senha não é revelada.
    await registrarAcessoSenha(req.user!.id, 'setor', registro.id, registro.nome);
    const revelada = await repo.revelarSenhaSetor(req.params.id);
    if (!revelada) throw NotFound('Senha não encontrada');
    res.json(revelada);
  }),
);

senhasSetorRouter.get(
  '/:id',
  exigirSetorDoRegistro('senhas', 'ver', 'Senha não encontrada'),
  asyncHandler(async (req, res) => {
    const senha = await repo.getSenhaSetor(req.params.id);
    if (!senha) throw NotFound('Senha não encontrada');
    res.json(senha);
  }),
);

// Cadastrar
senhasSetorRouter.post(
  '/',
  validateBody(senhaSetorInputSchema),
  exigirSetorBody('senhas', 'editar'),
  asyncHandler(async (req, res) => {
    const id = await repo.createSenhaSetor(req.body);
    res.status(201).json(await repo.getSenhaSetor(id));
  }),
);

// Editar (locking otimista)
senhasSetorRouter.put(
  '/:id',
  exigirSetorDoRegistro('senhas', 'editar', 'Senha não encontrada'),
  validateBody(senhaSetorUpdateSchema),
  asyncHandler(async (req, res) => {
    const { version, ...input } = req.body as SenhaSetorUpdate;
    const before = await repo.getSenhaSetor(req.params.id);
    if (!before) throw NotFound('Senha não encontrada');
    const newVersion = await repo.updateSenhaSetor(req.params.id, version, input);
    if (newVersion === null) {
      throw Conflict('Esta senha foi alterada por outro usuário. Recarregue e tente novamente.');
    }
    res.json(await repo.getSenhaSetor(req.params.id));
  }),
);

// Excluir
senhasSetorRouter.delete(
  '/:id',
  exigirSetorDoRegistro('senhas', 'excluir', 'Senha não encontrada'),
  asyncHandler(async (req, res) => {
    const before = await repo.getSenhaSetor(req.params.id);
    if (!before) throw NotFound('Senha não encontrada');
    await repo.deleteSenhaSetor(req.params.id);
    res.status(204).end();
  }),
);
