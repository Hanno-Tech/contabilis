import { migrar, subirApi, urlBanco } from './ambiente.js';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

const { apiRouter } = await import('../src/routes.js');
const { MARCA_PERMISSAO } = await import('../src/middleware/permissao.js');
const { MODULOS, CATALOGO } = await import('../src/modules/permissoes/catalogo.js');
const { criarUsuario, criarRegistros, definirPermissoes } = await import('./dados.js');

let chamar: Awaited<ReturnType<typeof subirApi>>;
let r: Awaited<ReturnType<typeof criarRegistros>>;

before(async () => {
  await migrar(urlBanco);
  chamar = await subirApi();
  r = await criarRegistros();
});

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Todas as rotas registradas no Express, com os middlewares de cada uma. */
function rotas(router: any, prefixo = ''): Array<{ nome: string; handlers: any[] }> {
  return router.stack.flatMap((camada: any) => {
    if (camada.route) {
      return Object.keys(camada.route.methods).map((m) => ({
        nome: `${m.toUpperCase()} ${prefixo}${camada.route.path}`,
        handlers: camada.route.stack.map((s: any) => s.handle),
      }));
    }
    if (!camada.handle?.stack) return [];
    const base = /^\/\^\\\/([\w-]+)/.exec(String(camada.regexp))?.[1] ?? '?';
    return rotas(camada.handle, `${prefixo}/${base}`);
  });
}

const PUBLICAS = ['GET /health', 'POST /auth/login'];

test('toda rota declara a permissão que exige', () => {
  const todas = rotas(apiRouter);
  assert.ok(todas.length > 60, `só achou ${todas.length} rotas`);
  const semPermissao = todas
    .filter((x) => !PUBLICAS.includes(x.nome) && !x.handlers.some((h) => h[MARCA_PERMISSAO]))
    .map((x) => x.nome);
  assert.deepEqual(semPermissao, []);
});

// Cada caso: rota, corpo e o conjunto de alternativas que liberam (cada uma, um grupo de pares).
type Caso = [metodo: string, rota: string, exige: string[][], corpo?: unknown];

const X = '00000000-0000-4000-8000-000000000000';
const verAlgum = (...m: string[]) => m.map((x) => [`${x}:ver`]);

function casos(): Caso[] {
  const lista: Caso[] = [
    ['GET', '/dashboard', [['pessoal.dashboard:ver']]],
    ['GET', '/clientes', verAlgum('clientes', 'pessoal.informacoes')],
    ['GET', '/clientes/filtros', verAlgum('clientes', 'pessoal.informacoes', 'contabil.informacoes')],
    ['GET', '/clientes/opcoes', verAlgum(...MODULOS.filter((m) => m === 'clientes' || /\.(informacoes|ocorrencias|pendencias|eventos|imoveis|contabilizacao|contribuintes)$/.test(m)))],
    ['GET', '/clientes/estrutura-ficha', [['pessoal.informacoes:ver']]],
    ['GET', `/clientes/${r.cliente}`, [['clientes:ver']]],
    ['GET', `/clientes/${r.cliente}/ficha`, [['pessoal.informacoes:ver']]],
    ['GET', `/clientes/${r.cliente}/credenciais`, [['pessoal.credenciais:ver']]],
    ['POST', '/clientes', [['clientes:editar']], {}],
    ['PUT', `/clientes/${r.cliente}`, [['clientes:editar']], {}],
    ['PUT', `/clientes/${r.cliente}/folha`, [['pessoal.informacoes:editar']], {}],
    ['GET', '/entidades', [['pessoal.entidades:ver']]],
    ['GET', '/entidades/tipos', [['pessoal.entidades:ver']]],
    ['GET', `/entidades/${X}`, [['pessoal.entidades:ver']]],
    ['POST', '/entidades', [['pessoal.entidades:editar']], {}],
    ['PUT', `/entidades/${X}`, [['pessoal.entidades:editar']], {}],
    ['DELETE', `/entidades/${X}`, [['pessoal.entidades:excluir']]],
    ['GET', '/contabil/clientes', [['contabil.informacoes:ver']]],
    ['GET', '/contabil/clientes/filtros', [['contabil.informacoes:ver']]],
    ['GET', `/contabil/clientes/${r.cliente}`, [['contabil.informacoes:ver']]],
    ['PUT', `/contabil/clientes/${r.cliente}`, [['contabil.informacoes:editar']], {}],
    ['GET', '/imoveis', [['patrimonio.imoveis:ver']]],
    ['GET', `/imoveis/${r.imovel}`, [['patrimonio.imoveis:ver']]],
    ['POST', '/imoveis', [['patrimonio.imoveis:editar']], {}],
    ['POST', '/imoveis/importar', [['patrimonio.imoveis:editar']], {}],
    ['PUT', `/imoveis/${r.imovel}`, [['patrimonio.imoveis:editar']], {}],
    ['DELETE', `/imoveis/${X}`, [['patrimonio.imoveis:excluir']]],
    ['GET', '/patrimonio/empresas', [['patrimonio.informacoes:ver']]],
    ['GET', `/patrimonio/empresas/${r.cliente}`, [['patrimonio.informacoes:ver']]],
    ['PUT', `/patrimonio/empresas/${r.cliente}`, [['patrimonio.informacoes:editar']], {}],
    ['GET', `/patrimonio/imoveis/${r.imovel}/exercicios`, [['patrimonio.imoveis:ver']]],
    ['PUT', `/patrimonio/imoveis/${r.imovel}/exercicios/2026`, [['patrimonio.imoveis:editar']], {}],
    ['DELETE', `/patrimonio/imoveis/${r.imovel}/exercicios/2026`, [['patrimonio.imoveis:excluir']]],
    ['GET', '/patrimonio/indices', [['patrimonio.indices:ver']]],
    ['PUT', '/patrimonio/indices', [['patrimonio.indices:editar']], {}],
    ['POST', '/patrimonio/indices/calcular', [['patrimonio.indices:editar']], {}],
    ['DELETE', `/patrimonio/indices/${X}`, [['patrimonio.indices:excluir']]],
    ['GET', `/patrimonio/contabilizacao?cliente_id=${r.cliente}&exercicio=2026`, [['patrimonio.contabilizacao:ver']]],
    ['GET', '/relatorios/personalizado/campos', [['pessoal.relatorios:ver', 'pessoal.informacoes:ver']]],
    ['POST', '/relatorios/personalizado', [['pessoal.relatorios:ver', 'pessoal.informacoes:ver']], {}],
    ['GET', '/relatorios/fechamento-folha', [['pessoal.relatorios:ver', 'pessoal.informacoes:ver']]],
    ['GET', '/relatorios/pendencias-abertas', [['pessoal.relatorios:ver', 'pessoal.pendencias:ver']]],
    ['GET', '/relatorios/contabil-eventos-a-lancar', [['contabil.relatorios:ver', 'contabil.eventos:ver']]],
    ['GET', '/relatorios/patrimonio-imoveis', [['patrimonio.relatorios:ver', 'patrimonio.imoveis:ver']]],
  ];
  for (const s of ['pessoal', 'contabil', 'patrimonio']) {
    lista.push(['GET', `/relatorios?setor=${s}`, [[`${s}.relatorios:ver`]]]);
    lista.push(['GET', `/alteracoes?setor=${s}`, [[`${s}.alteracoes:ver`]]]);
  }
  for (const s of ['pessoal', 'contabil'] as const) {
    for (const [rota, modulo, id, corpo] of [
      ['ocorrencias', 'ocorrencias', r[s].ocorrencia, { cliente_id: r.cliente, data: '2026-01-10', ocorrencia: 'x' }],
      ['pendencias', 'pendencias', r[s].pendencia, { cliente_id: r.cliente, descricao: 'x' }],
      ['eventos-futuros', 'eventos', r[s].evento, { cliente_id: r.cliente, competencia: '2026-01' }],
      ['senhas-setor', 'senhas', r[s].senha, { nome: 'Novo' }],
    ] as const) {
      const m = `${s}.${modulo}`;
      const outro = s === 'pessoal' ? 'contabil' : 'pessoal';
      lista.push(['GET', `/${rota}?setor=${s}`, [[`${m}:ver`]]]);
      // O setor informado na requisição não muda o do registro.
      lista.push(['GET', `/${rota}/${id}?setor=${outro}`, [[`${m}:ver`]]]);
      lista.push(['POST', `/${rota}`, [[`${m}:editar`]], { ...corpo, setor: s }]);
      lista.push(['PUT', `/${rota}/${id}?setor=${outro}`, [[`${m}:editar`]], { setor: outro }]);
      if (modulo === 'senhas') lista.push(['GET', `/${rota}/${id}/senha`, [[`${m}:ver`]]]);
      else lista.push(['GET', `/${rota}/opcoes`, verAlgum(`pessoal.${modulo}`, `contabil.${modulo}`)]);
    }
  }
  return lista;
}

test('os casos abaixo cobrem todas as rotas com permissão de módulo', () => {
  const testadas = casos().map(([m, rota]) => `${m} ${rota.split('?')[0]}`);
  // Exclusão nos setores, administração e Imposto de Renda têm testes próprios.
  const aParte = /^(DELETE \/(ocorrencias|pendencias|eventos-futuros|senhas-setor)\/|\w+ \/(admin|auth|irpf|portal)\/)/;
  const semCaso = rotas(apiRouter)
    .map((x) => x.nome.replace(/(.)\/$/, '$1'))
    .filter((nome) => !PUBLICAS.includes(nome) && !aParte.test(nome))
    .filter((nome) => {
      const padrao = new RegExp(`^${nome.replace(/:\w+/g, '[^/]+')}$`);
      return !testadas.some((t) => padrao.test(t));
    });
  assert.deepEqual(semCaso, []);
});

const TODOS = MODULOS.flatMap((m) => CATALOGO[m].acoes.map((a) => `${m}:${a}`));

test('cada rota abre só com a permissão certa', async () => {
  const id = await criarUsuario();
  for (const [metodo, rota, exige, corpo] of casos()) {
    const nome = `${metodo} ${rota}`;
    await definirPermissoes(id, []);
    assert.equal((await chamar(id, metodo, rota, corpo)).status, 403, `${nome} sem permissão`);

    for (const grupo of exige) {
      await definirPermissoes(id, grupo);
      const { status } = await chamar(id, metodo, rota, corpo);
      assert.ok(![401, 403, 500].includes(status), `${nome} com ${grupo} deu ${status}`);
    }

    // Tudo menos o que libera. Tirar "ver" tira o módulo inteiro, porque editar inclui ver.
    const libera = exige.map((g) => g[g.length - 1]);
    const resto = TODOS.filter((p) => !libera.some((l) => (l.endsWith(':ver') ? p.split(':')[0] === l.split(':')[0] : p === l)));
    await definirPermissoes(id, resto);
    assert.equal((await chamar(id, metodo, rota, corpo)).status, 403, `${nome} com todas menos ${libera}`);
  }
});

test('excluir exige a permissão de excluir do setor do registro', async () => {
  const id = await criarUsuario(TODOS.filter((p) => p !== 'contabil.ocorrencias:excluir'));
  const rota = `/ocorrencias/${r.contabil.ocorrencia}`;
  assert.equal((await chamar(id, 'DELETE', rota)).status, 403);
  await definirPermissoes(id, ['contabil.ocorrencias:excluir']);
  assert.equal((await chamar(id, 'DELETE', rota)).status, 204);
  assert.equal((await chamar(id, 'DELETE', rota)).status, 404);
  for (const [caminho, modulo, reg] of [
    ['pendencias', 'pendencias', r.pessoal.pendencia],
    ['eventos-futuros', 'eventos', r.pessoal.evento],
    ['senhas-setor', 'senhas', r.pessoal.senha],
  ]) {
    await definirPermissoes(id, TODOS.filter((p) => p !== `pessoal.${modulo}:excluir`));
    assert.equal((await chamar(id, 'DELETE', `/${caminho}/${reg}`)).status, 403);
    await definirPermissoes(id, [`pessoal.${modulo}:excluir`]);
    assert.equal((await chamar(id, 'DELETE', `/${caminho}/${reg}`)).status, 204);
  }
});

test('administração só para administrador', async () => {
  const comum = await criarUsuario(TODOS);
  const admin = await criarUsuario([], { is_admin: true });
  for (const rota of ['/admin/modulos', '/admin/usuarios', `/admin/usuarios/${comum}`, '/admin/alteracoes']) {
    assert.equal((await chamar(comum, 'GET', rota)).status, 403, rota);
    assert.equal((await chamar(admin, 'GET', rota)).status, 200, rota);
  }
  assert.equal((await chamar(comum, 'PUT', `/admin/usuarios/${comum}/acesso`, {})).status, 403);
});

test('administrador acessa tudo sem nenhuma linha de permissão', async () => {
  const admin = await criarUsuario([], { is_admin: true });
  for (const [metodo, rota, , corpo] of casos()) {
    const { status } = await chamar(admin, metodo, rota, corpo);
    assert.ok(![401, 403, 500].includes(status), `${metodo} ${rota} deu ${status}`);
  }
});

test('setor desconhecido é recusado em vez de virar o pessoal', async () => {
  const admin = await criarUsuario([], { is_admin: true });
  for (const rota of ['/ocorrencias', '/senhas-setor', '/relatorios', '/alteracoes']) {
    assert.equal((await chamar(admin, 'GET', `${rota}?setor=fiscal`)).status, 400, rota);
    assert.equal((await chamar(admin, 'GET', rota)).status, 200, rota);
  }
});
