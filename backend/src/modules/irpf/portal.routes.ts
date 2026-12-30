import { Router, type Request, type Response } from 'express';
import { asyncHandler, Unauthorized } from '../../lib/errors.js';
import { permissao } from '../../middleware/permissao.js';
import * as arquivos from './arquivos.repository.js';
import { corpo } from './irpf.alcance.js';
import * as portal from './portal.repository.js';

/**
 * Portal do cliente (`/api/portal`). É outra porta: a sessão da equipe não vale
 * aqui, e a daqui não vale no sistema. A sessão fica em cookie que o JavaScript
 * não lê e que só acompanha pedidos feitos pela própria página.
 */
export const portalRouter = Router();
portalRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Declaração da sessão do portal. */
      portalDeclaracao?: string;
    }
  }
}

const COOKIE = 'contabilis_portal';
const lerCookie = (req: Request) => /(?:^|;\s*)contabilis_portal=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
const opcoes = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/api/portal' } as const;

/** Entrada: quem tem o link se identifica pelo código. */
const comLink = permissao('link do cliente', () => true);
const comSessao = permissao('sessão do cliente', async (req) => {
  const sessao = lerCookie(req);
  if (!sessao) throw Unauthorized('Entre para continuar.');
  req.portalDeclaracao = await portal.declaracaoDaSessao(sessao);
  return true;
});

portalRouter.post('/identificar', comLink, corpo(portal.tokenSchema),
  asyncHandler(async (req, res) => {
    res.json(await portal.identificar(req.body.token));
  }));
portalRouter.post('/codigo', comLink, corpo(portal.tokenSchema),
  asyncHandler(async (req, res) => {
    await portal.enviarCodigo(req.body.token);
    res.json({ ok: true });
  }));
portalRouter.post('/sessao', comLink, corpo(portal.codigoSchema),
  asyncHandler(async (req, res) => {
    const sessao = await portal.abrirSessao(req.body.token, req.body.codigo);
    res.cookie(COOKIE, sessao, { ...opcoes, maxAge: portal.SESSAO_HORAS * 3_600_000 }).json({ ok: true });
  }));
portalRouter.delete('/sessao', comLink,
  asyncHandler(async (req, res) => {
    const sessao = lerCookie(req);
    if (sessao) await portal.encerrarSessao(sessao);
    res.clearCookie(COOKIE, opcoes).status(204).end();
  }));

const responder = async (req: Request, res: Response) => res.json(await portal.verDeclaracao(req.portalDeclaracao!));
/** Grava e devolve a página como ficou. */
const agir = (fn: (id: string, req: Request) => Promise<unknown>) =>
  asyncHandler(async (req, res) => {
    await fn(req.portalDeclaracao!, req);
    await responder(req, res);
  });
const doCliente = { origem: 'cliente' as const };

portalRouter.get('/declaracao', comSessao, asyncHandler(responder));
portalRouter.post('/termo', comSessao, corpo(portal.termoSchema), agir((id, req) => portal.aceitarTermo(id, req.body.versao, req.ip)));
portalRouter.post('/itens/:itemId', comSessao, corpo(portal.respostaItemSchema), agir((id, req) => portal.responderItem(id, req.params.itemId, req.body)));
portalRouter.post('/aprovacao', comSessao, corpo(portal.aprovarSchema), agir((id, req) => portal.aprovarEntrega(id, req.body.version)));

/** O cliente só envia documento do checklist (antes da entrega) e comprovante de pagamento. */
portalRouter.post('/arquivos', comSessao,
  corpo(arquivos.novoArquivoSchema.refine((a) => a.categoria === 'documento' || a.categoria === 'comprovante_honorario', 'Tipo de envio não permitido')),
  asyncHandler(async (req, res) => {
    const id = req.portalDeclaracao!;
    portal.exigirEnvioLiberado();
    await (req.body.categoria === 'documento' ? portal.exigirAberta(id) : portal.exigirTermo(id));
    res.status(201).json(await arquivos.iniciarEnvio(doCliente, id, req.body));
  }));
portalRouter.post('/arquivos/:arquivoId/concluir', comSessao, agir((id, req) => arquivos.concluirEnvio(doCliente, id, req.params.arquivoId)));
portalRouter.post('/arquivos/:arquivoId/link', comSessao,
  asyncHandler(async (req, res) => {
    await portal.exigirTermo(req.portalDeclaracao!);
    res.json(await arquivos.abrirArquivoDoCliente(req.portalDeclaracao!, req.params.arquivoId, req.ip));
  }));
