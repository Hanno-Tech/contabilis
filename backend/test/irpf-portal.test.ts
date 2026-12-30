import { migrar, subirApi, urlBanco } from './ambiente.js';
import assert from 'node:assert/strict';
import { before, beforeEach, test } from 'node:test';
import { subirAntivirus, subirArmazenamento } from './armazenamento-falso.js';

const { db, pool } = await import('../src/db/index.js');
const { caixaDeTeste } = await import('../src/lib/email.js');
const { crc16, pixCopiaECola } = await import('../src/lib/pix.js');
const { hoje, somarDias } = await import('../src/lib/hoje.js');
const { lerCpf } = await import('../src/modules/irpf/irpf.dominio.js');
const { criarUsuario, definirPermissoes } = await import('./dados.js');

/* eslint-disable @typescript-eslint/no-explicit-any */
let chamar: Awaited<ReturnType<typeof subirApi>>;
let objetos: Awaited<ReturnType<typeof subirArmazenamento>>;
let base: string;
let admin: string;
let colunas: any[];
const etapa = (nome: string) => colunas.find((c) => c.nome === nome)!.id;

before(async () => {
  await migrar(urlBanco);
  chamar = await subirApi();
  base = chamar.base;
  objetos = await subirArmazenamento();
  admin = await criarUsuario([], { is_admin: true });
  colunas = (await chamar(admin, 'GET', '/irpf/opcoes')).corpo.colunas;
});
beforeEach(() => {
  caixaDeTeste.length = 0;
  process.env.PORTAL_SEM_ANTIVIRUS = 'true';
  process.env.CLAMAV_HOST = '';
});

let semente = 200_000_000;
function novoCpf(): string {
  const b = String(++semente);
  for (let i = 0; i < 100; i++) {
    const cpf = lerCpf(b + String(i).padStart(2, '0'));
    if (cpf) return cpf;
  }
  throw new Error('sem CPF');
}

async function declaracao(extra: object = {}, pessoa: object = {}) {
  const c = await chamar(admin, 'POST', '/irpf/contribuintes', { cpf: novoCpf(), nome: 'Carla Fictícia', email: 'carla@exemplo.com', ativo: true, ...pessoa });
  const d = await chamar(admin, 'POST', '/irpf/declaracoes', {
    contribuinte_id: c.corpo.id, exercicio: 2027, natureza: 'ajuste_anual', responsavel_id: null, prazo: null, prioridade: 'media',
    original_externa: false, motivo_retificacao: null, recibo_anterior: null, honorario: null, ...extra,
  });
  assert.equal(d.status, 201, JSON.stringify(d.corpo));
  return d.corpo.id as string;
}
const D = (id: string, resto = '') => `/irpf/declaracoes/${id}${resto}`;
const ler = async (id: string) => (await chamar(admin, 'GET', D(id))).corpo;
const agir = async (id: string, metodo: string, rota: string, corpo: object) => chamar(admin, metodo, D(id, rota), { version: (await ler(id)).version, ...corpo });
const item = async (id: string, titulo: string) => (await ler(id)).itens.find((i: any) => i.titulo === titulo);

const PDF = Buffer.from('%PDF-1.4 conteúdo fictício');
const pedido = (extra: object = {}, conteudo = PDF) => ({ categoria: 'documento', item_id: null, nome: 'informe.pdf', tipo: 'application/pdf', tamanho: conteudo.length, ...extra });
const gravar = (envio: any, conteudo = PDF) => fetch(envio.url, { method: 'PUT', headers: envio.headers, body: new Uint8Array(conteudo) });

/** Envio completo pela equipe. */
async function anexar(id: string, extra: object, conteudo = PDF, quem = admin) {
  const ini = await chamar(quem, 'POST', D(id, '/arquivos'), pedido(extra, conteudo));
  assert.equal(ini.status, 201, JSON.stringify(ini.corpo));
  await gravar(ini.corpo, conteudo);
  return { arquivo: ini.corpo.id as string, res: await chamar(quem, 'POST', D(id, `/arquivos/${ini.corpo.id}/concluir`)) };
}

// ------------------------------------------------------------------- Arquivos

test('anexar, conferir, recusar e substituir comandam a situação do item', async () => {
  const id = await declaracao();
  const { id: item_id } = await item(id, 'Bancos e corretoras');
  const a = await anexar(id, { item_id });
  assert.equal(a.res.status, 200, JSON.stringify(a.res.corpo));
  assert.equal((await item(id, 'Bancos e corretoras')).situacao, 'recebido');
  const b = await anexar(id, { item_id, nome: 'outro.pdf' });
  const conferir = (arquivo: string, conferencia: string, motivo?: string) => chamar(admin, 'POST', D(id, `/arquivos/${arquivo}/conferencia`), { conferencia, motivo });
  // Duas aprovações ao mesmo tempo não deixam o item para trás.
  await Promise.all([conferir(a.arquivo, 'aprovado'), conferir(b.arquivo, 'aprovado')]);
  assert.equal((await item(id, 'Bancos e corretoras')).situacao, 'aprovado');
  assert.equal((await conferir(b.arquivo, 'recusado')).status, 400);
  await conferir(b.arquivo, 'recusado', 'ilegível');
  const recusado = await item(id, 'Bancos e corretoras');
  assert.deepEqual([recusado.situacao, recusado.motivo], ['recusado', 'ilegível']);
  // Com arquivo, a situação não é escolhida à mão nem o item é retirado.
  assert.equal((await chamar(admin, 'PATCH', D(id, `/itens/${item_id}`), { version: recusado.version, situacao: 'aprovado' })).status, 400);
  assert.equal((await chamar(admin, 'DELETE', D(id, `/itens/${item_id}`))).status, 400);

  await anexar(id, { item_id, nome: 'corrigido.pdf', substitui_id: b.arquivo });
  assert.equal((await item(id, 'Bancos e corretoras')).situacao, 'recebido');
  assert.equal((await conferir(b.arquivo, 'aprovado')).status, 400, 'o substituído não volta');
  const lista = (await chamar(admin, 'GET', D(id, '/arquivos'))).corpo;
  assert.equal(lista.length, 3);
  for (const x of lista.filter((x: any) => !x.substituido_em)) await chamar(admin, 'DELETE', D(id, `/arquivos/${x.id}`));
  assert.equal((await item(id, 'Bancos e corretoras')).situacao, 'pendente');
});

test('tipo falso, tamanho errado e envio que não chegou são recusados', async () => {
  const id = await declaracao();
  const { id: item_id } = await item(id, 'Bancos e corretoras');
  const falso = await anexar(id, { item_id }, Buffer.from('<script>alert(1)</script>'));
  assert.equal(falso.res.status, 400);
  assert.ok(![...objetos.values()].some((o) => o.includes('<script>')), 'o conteúdo recusado é apagado');
  assert.equal((await chamar(admin, 'POST', D(id, `/arquivos/${falso.arquivo}/link`))).status, 404);

  const ini = await chamar(admin, 'POST', D(id, '/arquivos'), pedido({ item_id }));
  assert.equal((await chamar(admin, 'POST', D(id, `/arquivos/${ini.corpo.id}/concluir`))).status, 400, 'não chegou');
  await gravar(ini.corpo, Buffer.from('%PDF-1.4 outro tamanho, maior que o declarado'));
  assert.equal((await chamar(admin, 'POST', D(id, `/arquivos/${ini.corpo.id}/concluir`))).status, 400);
  for (const x of [{ tipo: 'application/zip' }, { tipo: 'text/html' }, { tipo: 'image/svg+xml' }, { tamanho: 26 * 1024 * 1024 }, { categoria: 'recibo' }]) {
    assert.equal((await chamar(admin, 'POST', D(id, '/arquivos'), { ...pedido({ item_id }), ...x })).status, 400, JSON.stringify(x));
  }
  assert.equal((await item(id, 'Bancos e corretoras')).situacao, 'pendente');
});

test('o endereço de envio não sobrescreve, e só conclui quem iniciou', async () => {
  const id = await declaracao();
  const { id: item_id } = await item(id, 'Bancos e corretoras');
  const ini = (await chamar(admin, 'POST', D(id, '/arquivos'), pedido({ item_id }))).corpo;
  assert.equal((await gravar(ini)).status, 200);
  assert.equal((await gravar(ini)).status, 412);
  const outro = await criarUsuario([], { is_admin: true });
  assert.equal((await chamar(outro, 'POST', D(id, `/arquivos/${ini.id}/concluir`))).status, 404);
});

test('abrir exige permissão, respeita o sigilo e sempre deixa registro', async () => {
  const id = await declaracao();
  const saude = await anexar(id, { item_id: (await item(id, 'Despesas de saúde')).id, nome: 'psiquiatra.pdf' });
  const eu = await criarUsuario(['irpf.declaracoes:ver', 'irpf.declaracoes_equipe:ver', 'irpf.documentos:excluir']);
  const link = (arq: string) => chamar(eu, 'POST', D(id, `/arquivos/${arq}/link`));
  const [visto] = (await chamar(eu, 'GET', D(id, '/arquivos'))).corpo;
  assert.deepEqual([visto.nome, visto.restrito], ['Documento restrito', true]);
  assert.equal((await link(saude.arquivo)).status, 403);
  assert.equal((await chamar(eu, 'DELETE', D(id, `/arquivos/${saude.arquivo}`))).status, 403);
  await definirPermissoes(eu, ['irpf.declaracoes:ver', 'irpf.declaracoes_equipe:ver', 'irpf.documentos:ver', 'irpf.documentos_sensiveis:ver']);
  const ok = await link(saude.arquivo);
  assert.equal((await fetch(ok.corpo.url)).status, 200);
  const acessos = await db.selectFrom('irpf_acessos').selectAll().where('arquivo_id', '=', saude.arquivo).execute();
  assert.deepEqual(acessos.map((a) => a.usuario_id), [eu]);
  await pool.query('ALTER TABLE irpf_acessos RENAME TO irpf_acessos_x');
  try {
    assert.equal((await link(saude.arquivo)).status, 500, 'sem registro, não abre');
  } finally {
    await pool.query('ALTER TABLE irpf_acessos_x RENAME TO irpf_acessos');
  }
  // Nome do arquivo não vai para o histórico.
  assert.ok(!JSON.stringify((await chamar(admin, 'GET', D(id, '/historico'))).corpo).includes('psiquiatra'));
});

test('comprovante de honorário segue os honorários; recibo novo substitui o anterior', async () => {
  const id = await declaracao();
  await anexar(id, { categoria: 'comprovante_honorario' });
  await anexar(id, { categoria: 'recibo', nome: 'recibo1.pdf' });
  await anexar(id, { categoria: 'recibo', nome: 'recibo2.pdf' });
  const lista = (await chamar(admin, 'GET', D(id, '/arquivos'))).corpo;
  assert.deepEqual(lista.filter((x: any) => x.categoria === 'recibo' && !x.substituido_em).map((x: any) => x.nome), ['recibo2.pdf']);
  const eu = await criarUsuario(['irpf.declaracoes:ver', 'irpf.declaracoes_equipe:ver', 'irpf.documentos:editar']);
  assert.ok(!(await chamar(eu, 'GET', D(id, '/arquivos'))).corpo.some((x: any) => x.categoria === 'comprovante_honorario'));
  assert.equal((await chamar(eu, 'POST', D(id, '/arquivos'), pedido({ categoria: 'comprovante_honorario' }))).status, 403);
});

test('sem armazenamento, só as rotas de arquivo param', async () => {
  const id = await declaracao();
  const { id: item_id } = await item(id, 'Bancos e corretoras');
  const antes = process.env.R2_ENDPOINT;
  process.env.R2_ENDPOINT = '';
  try {
    const res = await chamar(admin, 'POST', D(id, '/arquivos'), pedido({ item_id }));
    assert.deepEqual([res.status, res.corpo.error.code], [503, 'ARMAZENAMENTO_NAO_CONFIGURADO']);
    assert.equal((await chamar(admin, 'GET', D(id))).status, 200);
  } finally {
    process.env.R2_ENDPOINT = antes;
  }
});

test('antivírus: infectado é apagado, e fora do ar não libera', async () => {
  const id = await declaracao();
  const { id: item_id } = await item(id, 'Bancos e corretoras');
  process.env.CLAMAV_HOST = await subirAntivirus();
  assert.equal((await anexar(id, { item_id }, Buffer.from('%PDF- VIRUS'))).res.status, 400);
  assert.equal((await anexar(id, { item_id })).res.status, 200);
  assert.equal((await chamar(admin, 'GET', D(id, '/arquivos'))).corpo[0].antivirus, 'limpo');
  process.env.CLAMAV_HOST = '127.0.0.1:1';
  assert.equal((await anexar(id, { item_id })).res.status, 503);
  assert.equal((await chamar(admin, 'GET', D(id, '/arquivos'))).corpo.length, 1);
});

// --------------------------------------------------------------------- Portal

/** Cliente HTTP do portal, com o cookie da sessão. */
function navegador() {
  let cookie = '';
  return async (metodo: string, rota: string, corpo?: object, extra: Record<string, string> = {}) => {
    const res = await fetch(`${base}/portal${rota}`, {
      method: metodo, headers: { ...(cookie ? { cookie } : {}), ...(corpo ? { 'content-type': 'application/json' } : {}), ...extra }, body: corpo && JSON.stringify(corpo),
    });
    const novo = res.headers.get('set-cookie');
    if (novo) {
      assert.match(novo, /HttpOnly/);
      assert.match(novo, /SameSite=Strict/);
      cookie = novo.split(';')[0];
    }
    const t = await res.text();
    return { status: res.status, corpo: (t ? JSON.parse(t) : null) as any };
  };
}
const ultimoCodigo = () => /código (\d{6})/.exec(caixaDeTeste.at(-1)!.texto)![1];

async function abrirPortal(id: string, { aceitar = true } = {}) {
  assert.equal((await chamar(admin, 'POST', D(id, '/portal'))).status, 200);
  const { url } = (await chamar(admin, 'POST', D(id, '/portal/endereco'))).corpo;
  const token = url.split('#')[1];
  const nav = navegador();
  assert.equal((await nav('POST', '/codigo', { token })).status, 200);
  assert.equal((await nav('POST', '/sessao', { token, codigo: ultimoCodigo() })).status, 200);
  if (aceitar) {
    const { termo } = (await nav('GET', '/declaracao')).corpo;
    if (termo) assert.equal((await nav('POST', '/termo', { versao: termo.versao })).status, 200);
  }
  return { nav, token, url };
}

test('entrar: só com o código do e-mail, com limite de tentativas', async () => {
  const id = await declaracao();
  await chamar(admin, 'POST', D(id, '/portal'));
  const { url } = (await chamar(admin, 'POST', D(id, '/portal/endereco'))).corpo;
  assert.match(url, /^https:\/\/app\.exemplo\/cliente#/);
  const token = url.split('#')[1];
  const nav = navegador();
  assert.equal((await nav('POST', '/identificar', { token: 'x'.repeat(43) })).status, 404);
  const quem = (await nav('POST', '/identificar', { token })).corpo;
  assert.deepEqual([quem.nome, quem.email], ['Carla', 'c***@exemplo.com']);
  assert.equal((await nav('GET', '/declaracao')).status, 401);
  await nav('POST', '/codigo', { token });
  assert.equal(caixaDeTeste.at(-1)!.para, 'carla@exemplo.com');
  assert.equal((await nav('POST', '/codigo', { token })).status, 429, 'intervalo entre pedidos');
  const certo = ultimoCodigo();
  const errado = certo === '000000' ? '000001' : '000000';
  for (let i = 0; i < 5; i++) assert.equal((await nav('POST', '/sessao', { token, codigo: errado })).status, 400);
  assert.equal((await nav('POST', '/sessao', { token, codigo: certo })).status, 400, 'esgotou as tentativas');
  // Nem o token nem o código ficam em claro no banco.
  const { rows } = await pool.query(`select l::text || coalesce(c::text, '') as t from irpf_portal_links l left join irpf_portal_codigos c on c.link_id = l.id where l.declaracao_id = $1`, [id]);
  assert.ok(!rows.some((r) => r.t.includes(token) || r.t.includes(certo)));
});

test('código serve uma vez; link novo ou revogado derruba a sessão na hora', async () => {
  const id = await declaracao();
  const { nav, token } = await abrirPortal(id);
  assert.equal((await navegador()('POST', '/sessao', { token, codigo: ultimoCodigo() })).status, 400);
  assert.equal((await nav('GET', '/declaracao')).status, 200);
  await chamar(admin, 'POST', D(id, '/portal'));
  assert.equal((await nav('GET', '/declaracao')).status, 401);
  const segundo = await abrirPortal(id);
  await chamar(admin, 'DELETE', D(id, '/portal'));
  assert.equal((await segundo.nav('GET', '/declaracao')).status, 401);
  const terceiro = await abrirPortal(id);
  await terceiro.nav('DELETE', '/sessao');
  assert.equal((await terceiro.nav('GET', '/declaracao')).status, 401);
});

test('um cliente não alcança nada de outro, e as sessões não se misturam', async () => {
  const minha = await declaracao();
  const alheia = await declaracao({}, { nome: 'Outra Pessoa', email: 'outra@exemplo.com' });
  const { nav } = await abrirPortal(minha);
  const itemAlheio = (await item(alheia, 'Bancos e corretoras')).id;
  const recibo = await anexar(alheia, { categoria: 'recibo' });
  assert.equal((await nav('POST', `/itens/${itemAlheio}`, { situacao: 'nao_se_aplica' })).status, 404);
  assert.equal((await nav('POST', '/arquivos', pedido({ item_id: itemAlheio }))).status, 404);
  assert.equal((await nav('POST', `/arquivos/${recibo.arquivo}/link`)).status, 404);
  assert.equal((await nav('POST', `/arquivos/${recibo.arquivo}/concluir`)).status, 404);
  assert.ok(!JSON.stringify((await nav('GET', '/declaracao')).corpo).includes('Outra'));
  // Sessão da equipe não entra no portal; a do portal não entra no sistema.
  const { signToken } = await import('../src/lib/jwt.js');
  const jwt = signToken({ id: admin, username: 'x', name: 'x' });
  assert.equal((await navegador()('GET', '/declaracao', undefined, { authorization: `Bearer ${jwt}` })).status, 401);
  const cru = await fetch(`${base}/irpf/quadro?exercicio=2027`, { headers: { cookie: 'contabilis_portal=abc' } });
  assert.equal(cru.status, 401);
});

test('sem aceitar o termo em vigor, nada aparece nem é aceito', async () => {
  const id = await declaracao();
  const { nav } = await abrirPortal(id, { aceitar: false });
  const { id: item_id } = await item(id, 'Bancos e corretoras');
  const antes = (await nav('GET', '/declaracao')).corpo;
  assert.equal(antes.conteudo, null);
  assert.equal((await nav('POST', '/arquivos', pedido({ item_id }))).status, 400);
  assert.equal((await nav('POST', `/itens/${item_id}`, { situacao: 'nao_se_aplica' })).status, 400);
  assert.equal((await nav('POST', '/termo', { versao: antes.termo.versao + 1 })).status, 400);
  assert.ok((await nav('POST', '/termo', { versao: antes.termo.versao })).corpo.conteudo);
  // Termo novo: aceita de novo.
  await chamar(admin, 'POST', '/irpf/configuracoes/termo', { texto: 'Versão nova' });
  assert.equal((await nav('GET', '/declaracao')).corpo.termo.texto, 'Versão nova');
});

test('cliente envia documento, responde itens e só abre o que é para ele', async () => {
  const id = await declaracao();
  const { nav } = await abrirPortal(id);
  const { id: item_id } = await item(id, 'Bancos e corretoras');
  const enviar = async (extra: object) => {
    const ini = await nav('POST', '/arquivos', pedido(extra));
    assert.equal(ini.status, 201, JSON.stringify(ini.corpo));
    await gravar(ini.corpo);
    return { arquivo: ini.corpo.id, res: await nav('POST', `/arquivos/${ini.corpo.id}/concluir`) };
  };
  const { arquivo, res } = await enviar({ item_id });
  assert.equal(res.corpo.conteudo.itens.find((i: any) => i.id === item_id).situacao, 'recebido');
  assert.ok((await chamar(admin, 'GET', '/irpf/alertas')).corpo.some((a: any) => a.tipo === 'conferir' && a.declaracao_id === id));
  assert.equal((await nav('POST', `/itens/${item_id}`, { situacao: 'nao_se_aplica' })).status, 400, 'já recebido');
  assert.equal((await nav('POST', `/arquivos/${arquivo}/link`)).status, 404, 'documento enviado não é reaberto pelo portal');
  for (const categoria of ['recibo', 'interno', 'declaracao']) assert.equal((await nav('POST', '/arquivos', pedido({ categoria }))).status, 400);

  // Recusa aparece para ele, e o novo envio substitui.
  await chamar(admin, 'POST', D(id, `/arquivos/${arquivo}/conferencia`), { conferencia: 'recusado', motivo: 'falta a segunda página' });
  const visto = (await nav('GET', '/declaracao')).corpo.conteudo.itens.find((i: any) => i.id === item_id);
  assert.equal(visto.arquivos[0].motivo, 'falta a segunda página');
  await enviar({ item_id, substitui_id: arquivo });
  assert.equal((await item(id, 'Bancos e corretoras')).situacao, 'recebido');

  const outro = (await item(id, 'Educação')).id;
  assert.equal((await nav('POST', `/itens/${outro}`, { situacao: 'indisponivel' })).status, 400);
  await nav('POST', `/itens/${outro}`, { situacao: 'indisponivel', motivo: 'a escola ainda não mandou', previsao: somarDias(hoje(), 5) });
  assert.equal((await item(id, 'Educação')).motivo, 'a escola ainda não mandou');

  // Sem antivírus e sem liberação explícita, o portal não recebe arquivo.
  process.env.PORTAL_SEM_ANTIVIRUS = '';
  assert.equal((await nav('POST', '/arquivos', pedido({ item_id }))).status, 503);
  assert.equal((await nav('GET', '/declaracao')).corpo.conteudo.aceita_envio, false);
});

test('aprovação: na etapa certa, do que foi visto, e cai se o resultado mudar', async () => {
  const id = await declaracao();
  const { nav } = await abrirPortal(id);
  const dados = { natureza: 'ajuste_anual', responsavel_id: null, prioridade: 'media', complexidade: null, modelo: 'completa', prazo: null, resultado: 'restituir', resultado_valor: 500, recibo_anterior: null, nota_interna: 'segredo da equipe' };
  await agir(id, 'PUT', '', dados);
  const cedo = (await nav('GET', '/declaracao')).corpo.conteudo;
  assert.deepEqual([cedo.resultado, cedo.pode_aprovar], [null, false]);
  assert.equal((await nav('POST', '/aprovacao', { version: cedo.version })).status, 400);

  await agir(id, 'POST', '/mover', { coluna_id: etapa('Revisão') });
  assert.equal((await nav('GET', '/declaracao')).corpo.conteudo.etapa, 'preenchimento', 'etapa oculta mostra a anterior');
  caixaDeTeste.length = 0;
  await agir(id, 'POST', '/mover', { coluna_id: etapa('Aguardando aprovação do cliente') });
  assert.match(caixaDeTeste[0].assunto, /confira e aprove/);
  assert.ok(!caixaDeTeste[0].texto.includes('500'), 'sem dado fiscal no e-mail');

  const tela = (await nav('GET', '/declaracao')).corpo.conteudo;
  assert.deepEqual(tela.resultado, { tipo: 'restituir', valor: 500 });
  assert.ok(!JSON.stringify(tela).includes('segredo da equipe'));
  await agir(id, 'PUT', '', { ...dados, resultado_valor: 400 });
  assert.equal((await nav('POST', '/aprovacao', { version: tela.version })).status, 400, 'mudou enquanto lia');
  const { version } = (await nav('GET', '/declaracao')).corpo.conteudo;
  assert.equal((await nav('POST', '/aprovacao', { version })).status, 200);
  assert.deepEqual([(await ler(id)).aprovada_cliente_em, (await ler(id)).aprovada_canal], [hoje(), 'Portal']);
  await agir(id, 'PUT', '', { ...dados, resultado_valor: 300 });
  assert.equal((await ler(id)).aprovada_cliente_em, null);
});

test('depois da entrega: recibo e guias aparecem, e o checklist fecha', async () => {
  const id = await declaracao();
  const { nav } = await abrirPortal(id);
  const { arquivo } = await anexar(id, { categoria: 'recibo' });
  const interno = await anexar(id, { categoria: 'interno' });
  assert.deepEqual((await nav('GET', '/declaracao')).corpo.conteudo.documentos, []);
  await agir(id, 'POST', '/mover', { coluna_id: etapa('Transmitida'), transmitida_em: hoje() });
  const tela = (await nav('GET', '/declaracao')).corpo.conteudo;
  assert.deepEqual(tela.documentos.map((d: any) => d.id), [arquivo]);
  assert.equal((await nav('POST', `/arquivos/${arquivo}/link`)).status, 200);
  assert.equal((await nav('POST', `/arquivos/${interno.arquivo}/link`)).status, 404);
  assert.equal((await nav('POST', '/arquivos', pedido({ item_id: (await item(id, 'Educação')).id }))).status, 400);
});

test('Pix do saldo e comprovante do cliente, que a equipe confirma', async () => {
  // Exemplo do Manual de Padrões do BR Code (Banco Central).
  assert.equal(crc16('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304'), '1D3D');
  assert.match(pixCopiaECola({ chave: 'a@b.com', nome: 'Escritório São João & Cia', cidade: 'São Paulo', valor: 10 }), /5913|59\d\dESCRITORIO SAO JOAO {1,2}CIA/);

  const id = await declaracao({ honorario: { valor: 350, isento: false, vencimento: null, observacao: 'só da equipe' } });
  const { nav } = await abrirPortal(id);
  assert.equal((await nav('GET', '/declaracao')).corpo.conteudo.honorario.pix, null, 'sem chave cadastrada');
  const { geral } = (await chamar(admin, 'GET', '/irpf/configuracoes')).corpo;
  assert.equal((await chamar(admin, 'PUT', '/irpf/configuracoes/geral', { ...geral, pix_chave: 'x@y.com' })).status, 400);
  await chamar(admin, 'PUT', '/irpf/configuracoes/geral', { ...geral, pix_chave: 'pix@exemplo.com', pix_nome: 'Escritório', pix_cidade: 'Curitiba' });
  await chamar(admin, 'POST', D(id, '/recebimentos'), { valor: 100, recebido_em: hoje() });
  const h = (await nav('GET', '/declaracao')).corpo.conteudo.honorario;
  assert.equal(h.saldo, 250);
  assert.match(h.pix, /5406250\.00/);

  const ini = await nav('POST', '/arquivos', pedido({ categoria: 'comprovante_honorario' }));
  await gravar(ini.corpo);
  assert.equal((await nav('POST', `/arquivos/${ini.corpo.id}/concluir`)).corpo.conteudo.honorario.situacao, 'em_conferencia');
  assert.equal((await ler(id)).honorario.situacao, 'em_conferencia');
  assert.ok((await chamar(admin, 'GET', '/irpf/alertas')).corpo.some((a: any) => a.tipo === 'pagamento' && a.declaracao_id === id));
  await chamar(admin, 'POST', D(id, '/recebimentos'), { valor: 250, recebido_em: hoje() });
  assert.equal((await ler(id)).honorario.situacao, 'pago');
});

test('avisos: exigem e-mail, criam o link e registram falha', async () => {
  const semEmail = await declaracao({}, { email: null });
  assert.equal((await chamar(admin, 'POST', D(semEmail, '/avisos'), { tipo: 'acesso' })).status, 400);
  const id = await declaracao();
  const res = await chamar(admin, 'POST', D(id, '/avisos'), { tipo: 'pendencias' });
  assert.equal(res.corpo.emails[0].situacao, 'enviado');
  assert.ok(res.corpo.link);
  assert.match(caixaDeTeste[0].texto, /https:\/\/app\.exemplo\/cliente#/);
  assert.ok(!caixaDeTeste[0].texto.includes('saúde'), 'não lista os documentos');
  process.env.SMTP_URL = 'smtp://127.0.0.1:1';
  try {
    assert.equal((await chamar(admin, 'POST', D(id, '/avisos'), { tipo: 'acesso' })).status, 502);
    assert.equal((await chamar(admin, 'GET', D(id, '/portal'))).corpo.emails[0].situacao, 'falhou');
    // O aviso automático que falha não impede a mudança de etapa.
    assert.equal((await agir(id, 'POST', '/mover', { coluna_id: etapa('Aguardando aprovação do cliente') })).status, 200);
  } finally {
    process.env.SMTP_URL = 'teste';
  }
});

// -------------------------------------------------- Gestão, carga e configuração

test('painel e relatórios respeitam o alcance e os honorários', async () => {
  const eu = await criarUsuario(['irpf.declaracoes:ver', 'irpf.painel:ver', 'irpf.relatorios:ver', 'irpf.alteracoes:ver']);
  await declaracao({ responsavel_id: eu, honorario: { valor: 77, isento: false } }, { nome: 'Minha Cliente' });
  await declaracao({}, { nome: 'Alheia Cliente' });
  const p = (await chamar(eu, 'GET', '/irpf/painel?exercicio=2027')).corpo;
  assert.deepEqual([p.total, p.honorarios], [1, null]);
  assert.equal(p.por_etapa.reduce((s: number, e: any) => s + e.total, 0), p.total);
  assert.ok(!(await chamar(eu, 'GET', '/irpf/relatorios')).corpo.some((r: any) => r.key === 'honorarios-em-aberto'));
  assert.equal((await chamar(eu, 'GET', '/irpf/relatorios/honorarios-em-aberto?exercicio=2027')).status, 404);
  for (const rota of ['/irpf/relatorios/documentos-pendentes?exercicio=2027', '/irpf/relatorios/declaracoes-por-responsavel?exercicio=2027', '/irpf/alteracoes']) {
    const t = JSON.stringify((await chamar(eu, 'GET', rota)).corpo);
    assert.ok(t.includes('Minha Cliente') && !t.includes('Alheia'), rota);
  }
  const todos = (await chamar(admin, 'GET', '/irpf/painel?exercicio=2027')).corpo;
  const quadro = (await chamar(admin, 'GET', '/irpf/quadro?exercicio=2027')).corpo.filter((c: any) => !c.encerramento);
  assert.equal(todos.total, quadro.length);
  assert.ok((await chamar(admin, 'GET', '/irpf/relatorios/honorarios-em-aberto?exercicio=2027')).corpo.linhas.some((l: any) => l.saldo === 77));
});

test('importar: simula, não sobrescreve sem pedir e aponta cada erro', async () => {
  const existente = novoCpf();
  await chamar(admin, 'POST', '/irpf/contribuintes', { cpf: existente, nome: 'Nome Antigo', telefone: '111', ativo: true });
  let zero = '';
  for (let i = 0; !zero; i++) zero = lerCpf(`001234567${String(i).padStart(2, '0')}`) ?? '';
  const l = (linha: number, nome: string | null, cpf: string | null, extra: object = {}) => ({ linha, nome, cpf, data_nascimento: null, telefone: null, email: null, observacoes: null, ...extra });
  const linhas = [
    l(2, 'Nova Pessoa', String(Number(zero))), l(3, 'Nome Novo', existente, { email: 'novo@exemplo.com' }), l(4, 'Ruim', '12345678900'),
    l(5, null, novoCpf()), l(6, 'Repetida', zero), l(7, 'Data', novoCpf(), { data_nascimento: '1990-02-31' }),
  ];
  const enviar = (atualizar: boolean, gravar: boolean) => chamar(admin, 'POST', '/irpf/contribuintes/importar', { linhas, atualizar, gravar });
  const total = async () => (await db.selectFrom('irpf_contribuintes').select('id').execute()).length;
  const antes = await total();
  const sim = (await enviar(false, false)).corpo;
  assert.deepEqual([sim.novos, sim.mantidos, sim.erros.map((e: any) => e.linha)], [1, 1, [4, 5, 6, 7]]);
  assert.equal(await total(), antes);
  await enviar(false, true);
  assert.equal(await total(), antes + 1);
  const buscar = () => db.selectFrom('irpf_contribuintes').select(['nome', 'telefone', 'email']).where('cpf', '=', existente).executeTakeFirstOrThrow();
  assert.equal((await buscar()).nome, 'Nome Antigo');
  await enviar(true, true);
  assert.deepEqual(await buscar(), { nome: 'Nome Novo', telefone: '111', email: 'novo@exemplo.com' }, 'célula vazia não apaga');
});

test('lote abre o que dá e explica o resto; repetir não duplica', async () => {
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) ids.push((await chamar(admin, 'POST', '/irpf/contribuintes', { cpf: novoCpf(), nome: `Lote ${i}`, ativo: i !== 2, responsavel_padrao_id: i === 0 ? admin : null })).corpo.id);
  const lote = () => chamar(admin, 'POST', '/irpf/declaracoes/lote', { contribuinte_ids: ids, exercicio: 2027, responsavel_id: null, honorario: null });
  const r = (await lote()).corpo;
  assert.deepEqual([r.criadas, r.ignoradas.map((i: any) => i.nome)], [2, ['Lote 2']]);
  assert.equal((await lote()).corpo.criadas, 0);
});

test('etapas: ordem coerente, e a que está em uso não some', async () => {
  const config = async () => (await chamar(admin, 'GET', '/irpf/configuracoes')).corpo.colunas as any[];
  const nova = await chamar(admin, 'POST', '/irpf/configuracoes/colunas', { nome: 'Cálculo', cor: '#112233', etapa_cliente: null, version: 0 });
  const c = nova.corpo.colunas.find((x: any) => x.nome === 'Cálculo');
  assert.ok(nova.corpo.colunas.indexOf(c) < nova.corpo.colunas.findIndex((x: any) => x.transmitida));
  assert.equal((await chamar(admin, 'PUT', `/irpf/configuracoes/colunas/${c.id}`, { nome: 'Cálculo', cor: '#112233', etapa_cliente: 'transmitida', version: 1 })).status, 400);
  const ordenar = (ids: string[]) => chamar(admin, 'PUT', '/irpf/configuracoes/colunas/ordem', { ids });
  const ids = (await config()).map((x) => x.id);
  assert.equal((await ordenar(ids.slice(1))).status, 409);
  assert.equal((await ordenar([...ids].reverse())).status, 400);
  const trocada = [ids[0], ids[2], ids[1], ...ids.slice(3)];
  assert.equal((await ordenar(trocada)).status, 200);
  assert.deepEqual((await config()).map((x) => x.id), trocada);
  await ordenar(ids);

  const id = await declaracao();
  await agir(id, 'POST', '/mover', { coluna_id: c.id });
  const excluir = (x: string) => chamar(admin, 'DELETE', `/irpf/configuracoes/colunas/${x}`);
  assert.equal((await excluir(c.id)).status, 400);
  await agir(id, 'POST', '/mover', { coluna_id: etapa('Preenchimento') });
  assert.equal((await excluir(c.id)).status, 200);
  for (const nome of ['Aguardando documentos', 'Transmitida', 'Concluída']) assert.equal((await excluir(etapa(nome))).status, 400, nome);
});
