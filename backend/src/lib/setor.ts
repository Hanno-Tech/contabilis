import { z } from 'zod';
import type { Setor, SetorApp } from '../db/types.js';
import { BadRequest } from './errors.js';

/**
 * Setores do escritório. Ocorrências, pendências, eventos futuros, senhas e
 * relatórios existem nos dois, com o mesmo fluxo — cada registro pertence a um.
 */
export const SETORES = ['pessoal', 'contabil'] as const satisfies readonly Setor[];

export const setorSchema = z.enum(SETORES).default('pessoal');

/**
 * Setor pedido na query string. Sem `?setor=`, vale o pessoal: era o único
 * setor quando as rotas foram criadas, e quem as chama sem o parâmetro espera
 * só os registros dele. Um valor desconhecido é recusado — tratá-lo como
 * pessoal mostraria os dados de um setor a quem pediu outro.
 */
export function setorDaQuery(value: unknown): Setor {
  if (value === undefined) return 'pessoal';
  if (value === 'pessoal' || value === 'contabil') return value;
  throw BadRequest('Setor inválido');
}

/** Como `setorDaQuery`, para as telas que o patrimônio também tem (relatórios e alterações). */
export function setorAppDaQuery(value: unknown): SetorApp {
  return value === 'patrimonio' ? 'patrimonio' : setorDaQuery(value);
}
