import { comando, migrar, subirApi, urlBanco } from './ambiente.js';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { before, beforeEach, test } from 'node:test';

const { db, pool } = await import('../src/db/index.js');
const { MODULOS, CATALOGO } = await import('../src/modules/permissoes/catalogo.js');
const { MODULOS_APP } = await import('../../frontend/src/lib/permissoes.js');
const { hashPassword } = await import('../src/modules/auth/usuarios.repository.js');
const { criarUsuario, criarRegistros, definirPermissoes } = await import('./dados.js');

let chamar: Awaited<ReturnType<typeof subirApi>>;
let r: Awaited<ReturnType<typeof criarRegistros>>;
let antigo: string;

before(async () => {
  // Usuário que já existia antes da migration de permissões.
  await migrar(urlBanco, '1700000000018_patrimonio');
  const res = await pool.query(
    `INSERT INTO usuarios (username, nome, senha_hash) VALUES ('antigo', 'Antigo', 'x') RETURNING id`,
  );
  antigo = res.rows[0].id;
  await migrar(urlBanco);
  chamar = await subirApi();
  r = await criarRegistros();
});

// Cada teste começa sem administradores, para os do "último administrador" serem exatos.
beforeEach(async () => {
  await db.updateTable('usuarios').set({ is_admin: false }).execute();
});

const TODOS = MODULOS.flatMap((m) => CATALOGO[m].acoes.map((a) => `${m}:${a}`)).sort();

/** Matriz completa com só estes pares. */
const matriz = (pares: string[]) =>
  MODULOS.map((modulo) => ({
    modulo,
    ver: pares.some((p) => p.startsWith(`${modulo}:`)),
    editar: pares.includes(`${modulo}:editar`),
    excluir: pares.includes(`${modulo}:excluir`),
  }));

const acesso = (version: number, is_admin: boolean, pares: string[] = []) => ({ version, is_admin, permissoes: matriz(pares) });

test('a migration mantém o acesso completo de quem já usava o sistema', async () => {
  const { corpo } = await chamar(antigo, 'GET', '/auth/me');
  // O Imposto de Renda veio depois e nasce fechado para todos.
  assert.deepEqual([...corpo.user.permissoes].sort(), TODOS.filter((p) => !p.startsWith('irpf.')));
  assert.equal(corpo.user.is_admin, false);
});

test('o app e a API conhecem os mesmos módulos', () => {
  assert.deepEqual([...MODULOS_APP].sort(), [...MODULOS].sort());
});

test('usuário novo começa sem acesso, e o acesso vale na requisição seguinte', async () => {
  const id = await criarUsuario();
  assert.deepEqual((await chamar(id, 'GET', '/auth/me')).corpo.user.permissoes, []);
  assert.equal((await chamar(id, 'GET', '/entidades')).status, 403);
  await definirPermissoes(id, ['pessoal.entidades:ver']);
  assert.equal((await chamar(id, 'GET', '/entidades')).status, 200);
  await definirPermissoes(id, []);
  assert.equal((await chamar(id, 'GET', '/entidades')).status, 403);
  await db.updateTable('usuarios').set({ ativo: false }).where('id', '=', id).execute();
  assert.equal((await chamar(id, 'GET', '/entidades')).status, 401);
});

test('login devolve o acesso; senha atual errada não encerra a sessão', async () => {
  const id = await criarUsuario(['clientes:ver']);
  await db.updateTable('usuarios').set({ username: 'maria', senha_hash: hashPassword('senha-de-teste') }).where('id', '=', id).execute();
  const ok = await chamar(null, 'POST', '/auth/login', { username: 'Maria', password: 'senha-de-teste' });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.corpo.user.permissoes, ['clientes:ver']);
  assert.equal(JSON.stringify(ok.corpo).includes('senha_hash'), false);
  const troca = await chamar(id, 'POST', '/auth/trocar-senha', { senha_atual: 'errada', nova_senha: 'outra-senha-longa' });
  assert.equal(troca.status, 400);
});

test('admin altera o acesso e a mudança fica no histórico', async () => {
  const admin = await criarUsuario([], { is_admin: true });
  const alvo = await criarUsuario(['clientes:ver']);
  const res = await chamar(admin, 'PUT', `/admin/usuarios/${alvo}/acesso`, acesso(1, false, ['clientes:editar', 'contabil.eventos:excluir']));
  assert.equal(res.status, 200);
  assert.equal(res.corpo.version, 2);
  assert.deepEqual((await chamar(alvo, 'GET', '/auth/me')).corpo.user.permissoes.sort(), [
    'clientes:editar',
    'clientes:ver',
    'contabil.eventos:excluir',
    'contabil.eventos:ver',
  ]);
  const hist = (await chamar(admin, 'GET', `/admin/alteracoes?usuario_id=${alvo}`)).corpo;
  assert.equal(hist.length, 1);
  assert.deepEqual(hist[0].alteracoes.map((a: { campo: string; de: string; para: string }) => [a.campo, a.de, a.para]), [
    ['clientes', 'Ver', 'Ver, Editar'],
    ['contabil.eventos', 'Sem acesso', 'Ver, Excluir'],
  ]);
  // Salvar igual não gera versão nem histórico; versão antiga é conflito.
  assert.equal((await chamar(admin, 'PUT', `/admin/usuarios/${alvo}/acesso`, acesso(2, false, ['clientes:editar', 'contabil.eventos:excluir']))).corpo.version, 2);
  const velho = await chamar(admin, 'PUT', `/admin/usuarios/${alvo}/acesso`, acesso(1, false));
  assert.deepEqual([velho.status, velho.corpo.error.code], [409, 'CONFLICT']);
  // A trilha dos setores não mostra mudanças de acesso.
  assert.ok(!(await chamar(admin, 'GET', '/alteracoes')).corpo.some((a: { entidade: string }) => a.entidade === 'usuario'));
});

test('matriz inválida é recusada', async () => {
  const admin = await criarUsuario([], { is_admin: true });
  const alvo = await criarUsuario();
  const base = matriz([]);
  const troca = (modulo: string, v: object) => base.map((p) => (p.modulo === modulo ? { ...p, ...v } : p));
  for (const permissoes of [
    [...base, { modulo: 'irpf.x', ver: true, editar: false, excluir: false }],
    [...base, base[0]],
    base.slice(1),
    troca('clientes', { ver: true, excluir: true }),
    troca('clientes', { editar: true }),
  ]) {
    const { status } = await chamar(admin, 'PUT', `/admin/usuarios/${alvo}/acesso`, { version: 1, is_admin: false, permissoes });
    assert.equal(status, 400);
  }
  assert.equal((await chamar(admin, 'PUT', '/admin/usuarios/00000000-0000-4000-8000-000000000000/acesso', acesso(1, false))).status, 404);
});

test('o último administrador ativo não pode ser rebaixado', async () => {
  const admin = await criarUsuario([], { is_admin: true });
  await criarUsuario([], { is_admin: true, ativo: false }); // inativo não conta
  const res = await chamar(admin, 'PUT', `/admin/usuarios/${admin}/acesso`, acesso(1, false));
  assert.deepEqual([res.status, res.corpo.error.code], [409, 'ULTIMO_ADMIN']);
  assert.equal((await chamar(admin, 'GET', '/admin/usuarios')).status, 200);
});

test('dois administradores rebaixando um ao outro ao mesmo tempo: sobra um', async () => {
  for (let i = 0; i < 5; i++) {
    await db.updateTable('usuarios').set({ is_admin: false }).execute();
    const a = await criarUsuario([], { is_admin: true });
    const b = await criarUsuario([], { is_admin: true });
    const res = await Promise.all([
      chamar(a, 'PUT', `/admin/usuarios/${b}/acesso`, acesso(1, false)),
      chamar(b, 'PUT', `/admin/usuarios/${a}/acesso`, acesso(1, false)),
    ]);
    assert.deepEqual(res.map((x) => x.status).sort(), [200, 403]);
    const admins = await db.selectFrom('usuarios').select('id').where('is_admin', '=', true).execute();
    assert.equal(admins.length, 1);
  }
});

test('credenciais: ocultas, preservadas e registradas ao revelar', async () => {
  const id = await criarUsuario(['pessoal.informacoes:editar', 'pessoal.relatorios:ver']);
  const ficha = await chamar(id, 'GET', `/clientes/${r.cliente}/ficha`);
  assert.deepEqual(ficha.corpo.credenciais, []);
  const version = ficha.corpo.folha.version;
  const contar = () => db.selectFrom('cliente_credenciais').selectAll().orderBy('id').execute();
  const antes = await contar();

  const tentativa = await chamar(id, 'PUT', `/clientes/${r.cliente}/folha`, { version, credenciais: { orgaos: [] } });
  assert.equal(tentativa.status, 403);
  const salvo = await chamar(id, 'PUT', `/clientes/${r.cliente}/folha`, { version, fator_r: 'Sim' });
  assert.equal(salvo.status, 200);
  assert.deepEqual(salvo.corpo.credenciais, []);
  assert.deepEqual(await contar(), antes);

  const rel = await chamar(id, 'GET', '/relatorios/fechamento-folha');
  assert.equal(rel.status, 200);
  assert.equal(JSON.stringify(rel.corpo).includes('login-domestico'), false);

  assert.equal((await chamar(id, 'GET', `/clientes/${r.cliente}/credenciais`)).status, 403);
  await definirPermissoes(id, ['pessoal.credenciais:ver', 'pessoal.informacoes:ver', 'pessoal.relatorios:ver', 'contabil.senhas:ver']);
  assert.ok(JSON.stringify((await chamar(id, 'GET', '/relatorios/fechamento-folha')).corpo).includes('login-domestico'));
  const reveladas = await chamar(id, 'GET', `/clientes/${r.cliente}/credenciais`);
  assert.ok(reveladas.corpo.some((c: { senha: string }) => c.senha === 'segredo-cliente'));
  assert.equal((await chamar(id, 'GET', `/senhas-setor/${r.contabil.senha}/senha`)).corpo.senha, 'segredo-contabil');
  const log = await db.selectFrom('acessos_senha').selectAll().where('usuario_id', '=', id).orderBy('id').execute();
  assert.deepEqual(log.map((l) => [l.origem, l.rotulo]), [['cliente', '100 — Empresa Teste'], ['setor', 'Portal contabil']]);
  assert.equal(JSON.stringify(log).includes('segredo'), false);
});

test('sem conseguir registrar, a senha não é revelada', async () => {
  const id = await criarUsuario(['pessoal.senhas:ver']);
  await pool.query('ALTER TABLE acessos_senha RENAME TO acessos_senha_x');
  try {
    const res = await chamar(id, 'GET', `/senhas-setor/${r.pessoal.senha}/senha`);
    assert.equal(res.status, 500);
    assert.equal(JSON.stringify(res.corpo).includes('segredo'), false);
  } finally {
    await pool.query('ALTER TABLE acessos_senha_x RENAME TO acessos_senha');
  }
});

test('alterações e painel mostram só o que o usuário vê nos módulos', async () => {
  const admin = await criarUsuario([], { is_admin: true });
  const novo = (setor: string) => ({ setor, cliente_id: r.cliente, data: '2026-02-02', ocorrencia: 'x' });
  await chamar(admin, 'POST', '/ocorrencias', novo('pessoal'));
  await chamar(admin, 'POST', '/clientes', { codigo: 200, nome: 'Outra', situacao: 'Ativa' });

  const id = await criarUsuario(['pessoal.alteracoes:ver', 'pessoal.dashboard:ver']);
  assert.deepEqual((await chamar(id, 'GET', '/alteracoes')).corpo, []);
  const vazio = (await chamar(id, 'GET', '/dashboard')).corpo;
  assert.deepEqual([vazio.kpis, vazio.vencimentos, vazio.composicao, vazio.incompletos, vazio.eventos], [null, null, null, null, null]);
  assert.deepEqual(vazio.atividade.recentes, []);

  await definirPermissoes(id, ['pessoal.alteracoes:ver', 'pessoal.dashboard:ver', 'pessoal.ocorrencias:ver']);
  const tipos = (lista: { entidade: string }[]) => [...new Set(lista.map((a) => a.entidade))];
  assert.deepEqual(tipos((await chamar(id, 'GET', '/alteracoes')).corpo), ['ocorrencia']);
  assert.deepEqual(tipos((await chamar(id, 'GET', '/dashboard')).corpo.atividade.recentes), ['ocorrencia']);
  await definirPermissoes(id, ['pessoal.alteracoes:ver', 'clientes:ver']);
  assert.deepEqual(tipos((await chamar(id, 'GET', '/alteracoes')).corpo), ['cliente']);
});

test('o menu de relatórios lista só os que abrem', async () => {
  const id = await criarUsuario(['pessoal.relatorios:ver', 'pessoal.pendencias:ver']);
  assert.deepEqual((await chamar(id, 'GET', '/relatorios')).corpo.map((x: { key: string }) => x.key), ['pendencias-abertas']);
});

test('entrada malformada responde 4xx, não 500', async () => {
  const admin = await criarUsuario([], { is_admin: true });
  assert.equal((await chamar(admin, 'POST', '/relatorios/personalizado', { campos: 'x' })).status, 400);
  const fk = await chamar(admin, 'POST', '/ocorrencias', { cliente_id: '00000000-0000-4000-8000-000000000000', data: '2026-01-01', ocorrencia: 'x' });
  assert.deepEqual([fk.status, fk.corpo.error.code], [409, 'FK_VIOLATION']);
  assert.equal((await chamar(admin, 'GET', '/relatorios/constructor')).status, 404);
});

// ------------------------------------------------------------------ Comandos

test('seed de permissões libera tudo para todos e pode repetir', async () => {
  const novo = await criarUsuario();
  const parcial = await criarUsuario(['clientes:ver']);
  let res = await comando('seed-permissoes');
  assert.equal(res.codigo, 0, res.saida);
  for (const id of [novo, parcial]) {
    const { user } = (await chamar(id, 'GET', '/auth/me')).corpo;
    assert.deepEqual([...user.permissoes].sort(), TODOS);
    assert.equal(user.is_admin, false);
  }
  res = await comando('seed-permissoes');
  assert.match(res.saida, /^0 usuário/m);
});

test('comandos: promover, seed e reset', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'contabilis-'));
  const lista = (usuarios: object[]) => {
    const arquivo = join(pasta, 'u.json');
    writeFileSync(arquivo, JSON.stringify(usuarios));
    return ['--file', arquivo];
  };
  const obter = (u: string) => db.selectFrom('usuarios').selectAll().where('username', '=', u).executeTakeFirst();
  try {
    let res = await comando('seed-usuarios', lista([{ username: 'chefe', nome: 'Chefe' }, { username: 'saiu', nome: 'Saiu', ativo: false }]));
    assert.equal(res.codigo, 0, res.saida);
    assert.match(res.saida, /Nenhum administrador ativo/);
    const chefe = (await obter('chefe'))!;
    assert.deepEqual((await chamar(chefe.id, 'GET', '/auth/me')).corpo.user.permissoes, []);

    assert.notEqual((await comando('promover-admin', ['ninguem'])).codigo, 0);
    assert.notEqual((await comando('promover-admin', ['saiu'])).codigo, 0);
    assert.equal((await comando('promover-admin', ['CHEFE'])).codigo, 0);
    assert.equal((await obter('chefe'))!.is_admin, true);

    // Omitir `ativo` não reativa ninguém.
    res = await comando('seed-usuarios', lista([{ username: 'saiu', nome: 'Saiu 2' }]));
    assert.equal(res.codigo, 0, res.saida);
    const saiu = (await obter('saiu'))!;
    assert.deepEqual([saiu.nome, saiu.ativo], ['Saiu 2', false]);

    // Desativar o último administrador é recusado e nada é gravado.
    res = await comando('seed-usuarios', [...lista([{ username: 'saiu', nome: 'Saiu 3' }]), '--desativar-ausentes']);
    assert.notEqual(res.codigo, 0);
    assert.equal((await obter('chefe'))!.ativo, true);
    assert.equal((await obter('saiu'))!.nome, 'Saiu 2');

    // Reset em banco remoto é recusado antes de conectar (host inexistente de propósito).
    res = await comando('reset', [], { DATABASE_URL: 'postgresql://a:b@banco.invalid/x' });
    assert.equal(res.codigo, 1);
    assert.match(res.saida, /Recusando reset/);
  } finally {
    rmSync(pasta, { recursive: true });
  }
});
