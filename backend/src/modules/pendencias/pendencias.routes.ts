import { Router } from 'express';
import { asyncHandler, Conflict, NotFound } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { exigirAlgumSetor, exigirSetorBody, exigirSetorDoRegistro, exigirSetorQuery } from '../../middleware/permissao.js';
import { validateBody } from '../../middleware/validate.js';
import { setorDaQuery } from '../../lib/setor.js';
import { listSelectableUsers } from '../auth/usuarios.repository.js';
import {
  pendenciaInputSchema,
  pendenciaUpdateSchema,
  SITUACOES_PENDENCIA,
  type PendenciaUpdate,
} from './pendencias.schema.js';
import * as repo from './pendencias.repository.js';
import * as audit from '../audit/audit.repository.js';

export const pendenciasRouter = Router();
pendenciasRouter.use(requireAuth);

/**
 * Dia do cadastro (YYYY-MM-DD) no fuso de São Paulo. O servidor roda em UTC, e
 * `toISOString` viraria o dia às 21h, gravando a pendência com a data de amanhã.
 */
const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

// Opções para selects/filtros (antes de '/:id')
pendenciasRouter.get(
  '/opcoes',
  exigirAlgumSetor('pendencias'),
  asyncHandler(async (_req, res) => {
    res.json({ usuarios: await listSelectableUsers(), situacoes: [...SITUACOES_PENDENCIA] });
  }),
);

// Listar com busca e filtros
pendenciasRouter.get(
  '/',
  exigirSetorQuery('pendencias', 'ver'),
  asyncHandler(async (req, res) => {
    const { setor, q, cliente_id, situacao, solucao_id, data_de, data_ate } = req.query;
    res.json(
      await repo.listPendencias({
        setor: setorDaQuery(setor),
        q: typeof q === 'string' ? q : undefined,
        cliente_id: typeof cliente_id === 'string' ? cliente_id : undefined,
        situacao: typeof situacao === 'string' ? situacao : undefined,
        solucao_id: typeof solucao_id === 'string' ? solucao_id : undefined,
        data_de: typeof data_de === 'string' ? data_de : undefined,
        data_ate: typeof data_ate === 'string' ? data_ate : undefined,
      }),
    );
  }),
);

pendenciasRouter.get(
  '/:id',
  exigirSetorDoRegistro('pendencias', 'ver', 'Pendência não encontrada'),
  asyncHandler(async (req, res) => {
    const pendencia = await repo.getPendencia(req.params.id);
    if (!pendencia) throw NotFound('Pendência não encontrada');
    res.json(pendencia);
  }),
);

// Cadastrar — data e usuário que cadastrou são gravados pelo servidor
pendenciasRouter.post(
  '/',
  validateBody(pendenciaInputSchema),
  exigirSetorBody('pendencias', 'editar'),
  asyncHandler(async (req, res) => {
    const id = await repo.createPendencia(
      req.body,
      { id: req.user!.id, nome: req.user!.name },
      hoje(),
    );
    const pendencia = await repo.getPendencia(id);
    if (pendencia) await audit.registrarPendencia(req.user!, 'criou', null, pendencia);
    res.status(201).json(pendencia);
  }),
);

// Editar / alterar situação (locking otimista)
pendenciasRouter.put(
  '/:id',
  exigirSetorDoRegistro('pendencias', 'editar', 'Pendência não encontrada'),
  validateBody(pendenciaUpdateSchema),
  asyncHandler(async (req, res) => {
    const { version, ...input } = req.body as PendenciaUpdate;
    const before = await repo.getPendencia(req.params.id);
    if (!before) throw NotFound('Pendência não encontrada');
    const newVersion = await repo.updatePendencia(req.params.id, version, input);
    if (newVersion === null) {
      throw Conflict('Esta pendência foi alterada por outro usuário. Recarregue e tente novamente.');
    }
    const after = await repo.getPendencia(req.params.id);
    if (after) await audit.registrarPendencia(req.user!, 'editou', before, after);
    res.json(after);
  }),
);

// Excluir
pendenciasRouter.delete(
  '/:id',
  exigirSetorDoRegistro('pendencias', 'excluir', 'Pendência não encontrada'),
  asyncHandler(async (req, res) => {
    const before = await repo.getPendencia(req.params.id);
    if (!before) throw NotFound('Pendência não encontrada');
    await repo.deletePendencia(req.params.id);
    await audit.registrarPendencia(req.user!, 'excluiu', before, null);
    res.status(204).end();
  }),
);
