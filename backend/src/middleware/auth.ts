import type { NextFunction, Request, Response } from 'express';
import { Unauthorized } from '../lib/errors.js';
import { verifyToken, type SessionUser } from '../lib/jwt.js';
import { carregarUsuarioAtivo, type Acesso } from '../modules/permissoes/permissoes.repository.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      /** Permissões do usuário, lidas do banco nesta requisição. */
      acesso?: Acesso;
    }
  }
}

/**
 * Exige um JWT válido no header Authorization: Bearer <token> (RF-03).
 *
 * Além de conferir a assinatura, confirma no banco que o usuário continua
 * ativo e carrega as permissões dele — sem isso, desativar alguém ou tirar um
 * acesso só teria efeito quando o token expirasse (até 8h depois). É uma
 * consulta por chave primária, de custo desprezível.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return next(Unauthorized());
  }

  let user: SessionUser;
  try {
    user = verifyToken(header.slice('Bearer '.length));
  } catch {
    return next(Unauthorized('Sessão inválida ou expirada'));
  }

  try {
    const atual = await carregarUsuarioAtivo(user.id);
    if (!atual) return next(Unauthorized('Acesso revogado'));
    req.user = { id: atual.id, username: atual.username, name: atual.nome };
    req.acesso = atual.acesso;
  } catch (err) {
    return next(err as Error);
  }

  next();
}
