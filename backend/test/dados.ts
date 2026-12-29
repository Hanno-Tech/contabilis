import { db } from '../src/db/index.js';
import { encrypt } from '../src/lib/crypto.js';
import { ACOES, type Modulo } from '../src/modules/permissoes/catalogo.js';

let n = 0;

/** Usuário com as permissões dadas, no formato `modulo:acao` (editar/excluir incluem ver). */
export async function criarUsuario(pares: string[] = [], extra: { is_admin?: boolean; ativo?: boolean } = {}) {
  n++;
  const { id } = await db
    .insertInto('usuarios')
    .values({ username: `u${n}`, nome: `Usuário ${n}`, email: null, senha_hash: 'x', ultimo_acesso: null, ...extra })
    .returning('id')
    .executeTakeFirstOrThrow();
  await definirPermissoes(id, pares);
  return id;
}

export async function definirPermissoes(id: string, pares: string[]) {
  await db.deleteFrom('usuario_permissoes').where('usuario_id', '=', id).execute();
  const porModulo = new Map<string, Set<string>>();
  for (const par of pares) {
    const [modulo, acao] = par.split(':');
    if (!porModulo.has(modulo)) porModulo.set(modulo, new Set(['ver']));
    porModulo.get(modulo)!.add(acao);
  }
  for (const [modulo, acoes] of porModulo) {
    await db
      .insertInto('usuario_permissoes')
      .values({ usuario_id: id, modulo: modulo as Modulo, ...Object.fromEntries(ACOES.map((a) => [a, acoes.has(a)])) })
      .execute();
  }
}

/** Um registro de cada tipo, com senhas cadastradas. */
export async function criarRegistros() {
  const { id: cliente } = await db
    .insertInto('clientes')
    .values({ codigo: 100, nome: 'Empresa Teste', situacao: 'Ativa' } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('cliente_folha')
    .values({ cliente_id: cliente, possui_folha: 'Sim' } as never)
    .execute();
  await db.insertInto('cliente_contabil').values({ cliente_id: cliente } as never).onConflict((c) => c.doNothing()).execute();
  await db
    .insertInto('cliente_credenciais')
    .values([
      { cliente_id: cliente, tipo: 'Prefeitura', usuario: 'login-prefeitura', senha_cipher: encrypt('segredo-cliente') },
      { cliente_id: cliente, tipo: 'empregado_domestico', usuario: 'login-domestico', senha_cipher: encrypt('outro') },
    ] as never)
    .execute();

  const porSetor = async (setor: 'pessoal' | 'contabil') => {
    const inserir = async (tabela: string, valores: object) =>
      (await db.insertInto(tabela as never).values({ setor, ...valores } as never).returning('id' as never).executeTakeFirstOrThrow() as { id: string }).id;
    return {
      ocorrencia: await inserir('ocorrencias', { cliente_id: cliente, data: '2026-01-10', ocorrencia: `ocorrência ${setor}` }),
      pendencia: await inserir('pendencias', { cliente_id: cliente, data: '2026-01-10', descricao: `pendência ${setor}` }),
      evento: await inserir('eventos_futuros', { cliente_id: cliente, competencia: '2026-01-01' }),
      senha: await inserir('senhas_setor', { nome: `Portal ${setor}`, senha_cipher: encrypt(`segredo-${setor}`) }),
    };
  };
  const pessoal = await porSetor('pessoal');
  const contabil = await porSetor('contabil');
  const { id: imovel } = await db
    .insertInto('imoveis')
    .values({ cliente_id: cliente, numero_ordem: 1, tipo: 'Urbano' } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  return { cliente, pessoal, contabil, imovel };
}
