import { migrar, subirApi, urlBanco } from './ambiente.js';
import assert from 'node:assert/strict';
import { before, test } from 'node:test';

const { db } = await import('../src/db/index.js');
const { apiRouter } = await import('../src/routes.js');
const { hoje, somarDias } = await import('../src/lib/hoje.js');
const { lerCpf } = await import('../src/modules/irpf/irpf.dominio.js');
const { criarUsuario, criarRegistros, definirPermissoes } = await import('./dados.js');

let chamar: Awaited<ReturnType<typeof subirApi>>;
let admin: string;
let colunas: { id: string; nome: string; transmitida: boolean; final: boolean }[];
const X = '00000000-0000-4000-8000-000000000000';

before(async () => {
  await migrar(urlBanco);
  chamar = await subirApi();
  admin = await criarUsuario([], { is_admin: true });
  colunas = (await chamar(admin, 'GET', '/irpf/opcoes')).corpo.colunas;
});

// ------------------------------------------------------------------ Fábricas

let semente = 100_000_000;
function novoCpf(): string {
  const base = String(++semente);
  for (let i = 0; i < 100; i++) {
    const cpf = lerCpf(base + String(i).padStart(2, '0'));
    if (cpf) return cpf;
  }
  throw new Error('sem CPF');
}

const pessoa = (extra: object = {}) => ({ cpf: novoCpf(), nome: 'Pessoa Fictícia', ativo: true, ...extra });

async function contribuinte(extra: object = {}): Promise<string> {
  const res = await chamar(admin, 'POST', '/irpf/contribuintes', pessoa(extra));
  assert.equal(res.status, 201, JSON.stringify(res.corpo));
  return res.corpo.id;
}

const dadosDecl = (contribuinte_id: string, extra: object = {}) => ({
  contribuinte_id, exercicio: 2027, natureza: 'ajuste_anual', responsavel_id: null, prazo: null, prioridade: 'media',
  original_externa: false, motivo_retificacao: null, recibo_anterior: null, honorario: null, ...extra,
});

async function declaracao(extra: object = {}): Promise<string> {
  const res = await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(await contribuinte(), extra));
  assert.equal(res.status, 201, JSON.stringify(res.corpo));
  return res.corpo.id;
}

const ler = async (id: string, quem = admin) => (await chamar(quem, 'GET', `/irpf/declaracoes/${id}`)).corpo;
/** Chama uma ação da declaração já com a versão atual. */
async function agir(id: string, metodo: string, caminho: string, corpo: object = {}, quem = admin) {
  const { version } = await ler(id);
  return chamar(quem, metodo, `/irpf/declaracoes/${id}${caminho}`, { version, ...corpo });
}
const etapa = (nome: string) => colunas.find((c) => c.nome === nome)!.id;
const transmitir = async (id: string) => {
  const res = await agir(id, 'POST', '/mover', { coluna_id: etapa('Transmitida'), transmitida_em: hoje() });
  assert.equal(res.status, 200, JSON.stringify(res.corpo));
};

// ---------------------------------------------------------------- Permissões

test('cada rota do IRPF exige a sua permissão', async () => {
  const c = await contribuinte();
  const d = await declaracao();
  const D = `/irpf/declaracoes/${d}`;
  const C = `/irpf/contribuintes/${c}`;
  const minhas = (a: string) => [`irpf.declaracoes:${a}`, `irpf.declaracoes_equipe:${a}`];
  const casos: [string, string, string[]][] = [
    ['GET', '/irpf/opcoes', ['irpf.contribuintes:ver']],
    ['GET', '/irpf/alertas', ['irpf.painel:ver']],
    ['POST', '/irpf/contribuintes/busca', ['irpf.contribuintes:ver']],
    ['GET', C, ['irpf.contribuintes:ver']],
    ['POST', '/irpf/contribuintes', ['irpf.contribuintes:editar']],
    ['PUT', C, ['irpf.contribuintes:editar']],
    ['DELETE', `/irpf/contribuintes/${X}`, ['irpf.contribuintes:excluir']],
    ['POST', `${C}/empresas`, ['irpf.contribuintes:editar']],
    ['DELETE', `${C}/empresas/${X}`, ['irpf.contribuintes:editar']],
    ['POST', `${C}/vinculos`, ['irpf.contribuintes:editar']],
    ['DELETE', `${C}/vinculos/${X}`, ['irpf.contribuintes:editar']],
    ['POST', `${C}/autorizacoes`, ['irpf.contribuintes:editar']],
    ['PUT', `${C}/autorizacoes/${X}`, ['irpf.contribuintes:editar']],
    ['DELETE', `${C}/autorizacoes/${X}`, ['irpf.contribuintes:excluir']],
    ['GET', '/irpf/quadro?exercicio=2027', ['irpf.declaracoes:ver']],
    ['GET', '/irpf/lixeira', ['irpf.declaracoes:excluir']],
    ['POST', '/irpf/declaracoes', ['irpf.declaracoes:editar']],
    ['GET', D, minhas('ver')],
    ['GET', `${D}/historico`, minhas('ver')],
    ['PUT', D, minhas('editar')],
    ...['mover', 'encerrar', 'reabrir', 'aprovacao', 'cobrancas', 'situacoes-receita', 'itens', 'retificadora'].map(
      (a): [string, string, string[]] => ['POST', `${D}/${a}`, minhas('editar')],
    ),
    ['PUT', `${D}/dependentes`, minhas('editar')],
    ['PUT', `${D}/quotas`, minhas('editar')],
    ['PATCH', `${D}/itens/${X}`, minhas('editar')],
    ['DELETE', `${D}/itens/${X}`, minhas('editar')],
    ['DELETE', `/irpf/declaracoes/${X}`, minhas('excluir')],
    ['POST', `/irpf/declaracoes/${X}/restaurar`, minhas('excluir')],
    ['PUT', `${D}/honorario`, [...minhas('ver'), 'irpf.honorarios:editar']],
    ['POST', `${D}/recebimentos`, [...minhas('ver'), 'irpf.honorarios:editar']],
    ['POST', `${D}/recebimentos/${X}/estornar`, [...minhas('ver'), 'irpf.honorarios:excluir']],
    ['GET', `${D}/arquivos`, [...minhas('ver'), 'irpf.documentos:ver']],
    ['POST', `${D}/arquivos`, [...minhas('ver'), 'irpf.documentos:editar']],
    ['POST', `${D}/arquivos/${X}/concluir`, [...minhas('ver'), 'irpf.documentos:ver']],
    ['POST', `${D}/arquivos/${X}/link`, [...minhas('ver'), 'irpf.documentos:ver']],
    ['POST', `${D}/arquivos/${X}/conferencia`, [...minhas('ver'), 'irpf.documentos:editar']],
    ['DELETE', `${D}/arquivos/${X}`, [...minhas('ver'), 'irpf.documentos:ver']],
    ['GET', `${D}/portal`, [...minhas('ver'), 'irpf.portal:ver']],
    ['POST', `${D}/portal`, [...minhas('ver'), 'irpf.portal:editar']],
    ['DELETE', `${D}/portal`, [...minhas('ver'), 'irpf.portal:editar']],
    ['POST', `${D}/portal/endereco`, [...minhas('ver'), 'irpf.portal:editar']],
    ['POST', `${D}/avisos`, [...minhas('ver'), 'irpf.portal:editar']],
    ['GET', '/irpf/painel?exercicio=2027', ['irpf.painel:ver']],
    ['GET', '/irpf/relatorios', ['irpf.relatorios:ver']],
    ['GET', '/irpf/relatorios/documentos-pendentes?exercicio=2027', ['irpf.declaracoes:ver', 'irpf.relatorios:ver']],
    ['GET', '/irpf/alteracoes', ['irpf.alteracoes:ver']],
    ['POST', '/irpf/contribuintes/importar', ['irpf.contribuintes:editar']],
    ['POST', '/irpf/declaracoes/lote', minhas('editar')],
    ['PUT', '/irpf/configuracoes/geral', ['irpf.configuracoes:editar']],
    ['POST', '/irpf/configuracoes/termo', ['irpf.configuracoes:editar']],
    ['POST', '/irpf/configuracoes/colunas', ['irpf.configuracoes:editar']],
    ['PUT', '/irpf/configuracoes/colunas/ordem', ['irpf.configuracoes:editar']],
    ['PUT', `/irpf/configuracoes/colunas/${X}`, ['irpf.configuracoes:editar']],
    ['DELETE', `/irpf/configuracoes/colunas/${X}`, ['irpf.configuracoes:editar']],
    ['GET', '/irpf/configuracoes', ['irpf.configuracoes:ver']],
    ['PUT', '/irpf/configuracoes/exercicios/2027', ['irpf.configuracoes:editar']],
    ['POST', '/irpf/configuracoes/checklist', ['irpf.configuracoes:editar']],
    ['PUT', `/irpf/configuracoes/checklist/${X}`, ['irpf.configuracoes:editar']],
  ];
  const id = await criarUsuario();
  for (const [metodo, rota, exige] of casos) {
    const corpo = metodo === 'GET' || metodo === 'DELETE' ? undefined : {};
    await definirPermissoes(id, []);
    assert.equal((await chamar(id, metodo, rota, corpo)).status, 403, `${metodo} ${rota} sem permissão`);
    // Uma a menos, ou só "ver" no lugar da ação, também não abre.
    const menos = [...exige.slice(0, -1), exige.at(-1)!.replace(/:(editar|excluir)$/, ':ver')];
    if (menos.join() !== exige.join()) {
      await definirPermissoes(id, menos);
      const { status } = await chamar(id, metodo, rota, corpo);
      assert.ok([403, 404].includes(status), `${metodo} ${rota} com ${menos} deu ${status}`);
    }
    await definirPermissoes(id, exige);
    const { status } = await chamar(id, metodo, rota, corpo);
    assert.ok(![401, 403, 500].includes(status), `${metodo} ${rota} com ${exige} deu ${status}`);
  }

  // A lista acima cobre todas as rotas registradas.
  const irpf = (apiRouter as never as { stack: { regexp: RegExp; handle: { stack: { route?: { path: string; methods: object } }[] } }[] }).stack
    .find((l) => String(l.regexp).includes('irpf'))!;
  const semCaso = irpf.handle.stack.flatMap(({ route }) =>
    route
      ? Object.keys(route.methods).map((m) => `${m.toUpperCase()} /irpf${route.path}`)
      : [],
  ).filter((nome) => {
    const padrao = new RegExp(`^${nome.replace(/:\w+/g, '[^/]+')}$`);
    return !casos.some(([m, rota]) => padrao.test(`${m} ${rota.split('?')[0]}`));
  });
  assert.deepEqual(semCaso, []);
});

test('só as próprias: listas, totais, alertas e detalhe respeitam o alcance', async () => {
  const eu = await criarUsuario(['irpf.declaracoes:editar', 'irpf.painel:ver', 'irpf.contribuintes:ver']);
  const minha = await declaracao({ responsavel_id: eu, prazo: '2020-01-01' });
  const alheia = await declaracao({ prazo: '2020-01-01' });
  const ids = async () => (await chamar(eu, 'GET', '/irpf/quadro?exercicio=2027')).corpo.map((c: { id: string }) => c.id);

  assert.deepEqual(await ids(), [minha]);
  assert.deepEqual((await chamar(eu, 'GET', '/irpf/alertas')).corpo.map((a: { declaracao_id: string }) => a.declaracao_id), [minha]);
  assert.equal((await chamar(eu, 'GET', `/irpf/declaracoes/${alheia}`)).status, 404);
  assert.equal((await agir(alheia, 'POST', '/encerrar', { encerramento: 'desistiu' }, eu)).status, 404);
  const dona = (await ler(alheia)).contribuinte_id;
  assert.deepEqual((await chamar(eu, 'GET', `/irpf/contribuintes/${dona}`)).corpo.declaracoes, []);

  // Não passa adiante nem cria para outra pessoa.
  const { version, ...d } = await ler(minha);
  const campos = {
    version, natureza: d.natureza, prioridade: d.prioridade, complexidade: null, modelo: d.modelo, prazo: d.prazo,
    resultado: null, resultado_valor: null, recibo_anterior: null, nota_interna: null,
  };
  assert.equal((await chamar(eu, 'PUT', `/irpf/declaracoes/${minha}`, { ...campos, responsavel_id: admin })).status, 403);
  assert.equal((await chamar(eu, 'POST', '/irpf/declaracoes', dadosDecl(await contribuinte()))).status, 403);
  assert.equal((await chamar(eu, 'POST', '/irpf/declaracoes', dadosDecl(await contribuinte(), { responsavel_id: eu }))).status, 201);

  // Vê todas, edita só as suas.
  await definirPermissoes(eu, ['irpf.declaracoes:editar', 'irpf.declaracoes_equipe:ver']);
  assert.ok((await ids()).includes(alheia));
  assert.deepEqual((await ler(alheia, eu)).pode, { editar: false, excluir: false });
  assert.equal((await agir(alheia, 'POST', '/encerrar', { encerramento: 'desistiu' }, eu)).status, 403);
  // Só "dos colegas" não libera nada.
  await definirPermissoes(eu, ['irpf.declaracoes_equipe:excluir']);
  assert.equal((await chamar(eu, 'GET', '/irpf/quadro?exercicio=2027')).status, 403);
});

test('honorário não sai na resposta para quem não pode ver', async () => {
  const id = await declaracao({ honorario: { valor: 987.65, isento: false, vencimento: '2020-01-01', observacao: null } });
  const eu = await criarUsuario(['irpf.declaracoes:editar', 'irpf.declaracoes_equipe:editar', 'irpf.painel:ver']);
  for (const rota of [`/irpf/declaracoes/${id}`, `/irpf/declaracoes/${id}/historico`, '/irpf/quadro?exercicio=2027', '/irpf/alertas']) {
    const texto = JSON.stringify((await chamar(eu, 'GET', rota)).corpo);
    assert.ok(!texto.includes('987.65') && !/[Hh]onorário/.test(texto), rota);
  }
  const res = await chamar(eu, 'POST', '/irpf/declaracoes', dadosDecl(await contribuinte(), { honorario: { valor: 1, isento: false } }));
  assert.equal(res.status, 403);
});

// ------------------------------------------------------------- Contribuintes

test('CPF: verificador, repetição e máscara', async () => {
  for (const cpf of ['123', '11111111111', '12345678900']) {
    assert.equal((await chamar(admin, 'POST', '/irpf/contribuintes', pessoa({ cpf }))).status, 400, cpf);
  }
  const cpf = novoCpf();
  const id = await contribuinte({ cpf: `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`, nome: 'Zuleica Única' });
  const rep = await chamar(admin, 'POST', '/irpf/contribuintes', pessoa({ cpf }));
  assert.deepEqual([rep.status, rep.corpo.error.code], [409, 'CPF_REPETIDO']);
  for (const q of [cpf, 'zuleica']) {
    const achados = (await chamar(admin, 'POST', '/irpf/contribuintes/busca', { q, inativos: false })).corpo;
    assert.deepEqual(achados.map((a: { id: string }) => a.id), [id]);
    assert.ok(!JSON.stringify(achados).includes(cpf));
  }
  assert.equal((await chamar(admin, 'GET', `/irpf/contribuintes/${id}`)).corpo.cpf, cpf);
});

test('família, empresas e autorizações', async () => {
  const pai = await contribuinte({ nome: 'Pai' });
  const filha = await contribuinte({ nome: 'Filha' });
  const v = await chamar(admin, 'POST', `/irpf/contribuintes/${pai}/vinculos`, { parente_id: filha, parentesco: 'filho' });
  assert.equal(v.corpo.vinculos[0].parentesco, 'filho');
  assert.equal((await chamar(admin, 'GET', `/irpf/contribuintes/${filha}`)).corpo.vinculos[0].parentesco, 'pai_mae');
  assert.equal((await chamar(admin, 'POST', `/irpf/contribuintes/${filha}/vinculos`, { parente_id: pai, parentesco: 'outro' })).status, 400);

  // A ligação sobrevive à recarga da carteira, que apaga os clientes.
  const { cliente } = await criarRegistros();
  await chamar(admin, 'POST', `/irpf/contribuintes/${pai}/empresas`, { cliente_id: cliente, relacao: 'socio' });
  await db.deleteFrom('clientes').where('id', '=', cliente).execute();
  const [empresa] = (await chamar(admin, 'GET', `/irpf/contribuintes/${pai}`)).corpo.empresas;
  assert.deepEqual([empresa.cliente_id, empresa.cliente_nome, empresa.relacao], [null, 'Empresa Teste', 'socio']);

  const aut = { mecanismo: 'autorizacao_acesso', autorizado: 'cnpj_escritorio', situacao: 'ativa', version: 0 };
  assert.equal((await chamar(admin, 'POST', `/irpf/contribuintes/${pai}/autorizacoes`, aut)).status, 400);
  const ok = await chamar(admin, 'POST', `/irpf/contribuintes/${pai}/autorizacoes`, { ...aut, valida_ate: somarDias(hoje(), 10) });
  assert.equal(ok.status, 200);
  const alertas = (await chamar(admin, 'GET', '/irpf/alertas')).corpo;
  assert.ok(alertas.some((a: { tipo: string; contribuinte_id: string; dias: number }) => a.tipo === 'autorizacao' && a.contribuinte_id === pai && a.dias === 10));
});

test('contribuinte com declaração não é excluído, nem com ela na lixeira', async () => {
  const d = await declaracao();
  const c = (await ler(d)).contribuinte_id;
  assert.equal((await chamar(admin, 'DELETE', `/irpf/declaracoes/${d}`)).status, 204);
  assert.equal((await chamar(admin, 'DELETE', `/irpf/contribuintes/${c}`)).status, 400);
  assert.equal((await chamar(admin, 'DELETE', `/irpf/contribuintes/${await contribuinte()}`)).status, 204);
});

// --------------------------------------------------------------- Declarações

test('criar: checklist da natureza, ano no texto, uma por exercício e nada pela metade', async () => {
  const c = await contribuinte();
  const res = await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(c, { natureza: 'espolio_final' }));
  const d = await ler(res.corpo.id);
  const titulos = d.itens.map((i: { titulo: string }) => i.titulo);
  assert.ok(titulos.includes('Partilha ou escritura') && !titulos.includes('Data da saída definitiva'));
  assert.ok(JSON.stringify(d.itens).includes('2026') && !JSON.stringify(d.itens).includes('{ano'));
  assert.equal((await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(c))).corpo.error.code, 'JA_EXISTE');

  // Item de checklist inexistente: a declaração inteira é desfeita.
  const outro = await contribuinte();
  assert.equal((await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(outro, { itens: [X] }))).status, 400);
  assert.equal((await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(outro))).status, 201);

  // Duas ao mesmo tempo: só uma nasce.
  const terceiro = await contribuinte();
  const juntas = await Promise.all([1, 2].map(() => chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(terceiro))));
  assert.deepEqual(juntas.map((j) => j.status).sort(), [201, 409]);
});

test('duas pessoas não se sobrescrevem', async () => {
  const id = await declaracao();
  const { version } = await ler(id);
  const mover = (nome: string) => chamar(admin, 'POST', `/irpf/declaracoes/${id}/mover`, { version, coluna_id: etapa(nome) });
  const res = await Promise.all([mover('Preenchimento'), mover('Revisão')]);
  assert.deepEqual(res.map((r) => r.status).sort(), [200, 409]);
  assert.equal(res.find((r) => r.status === 409)!.corpo.error.code, 'CONFLICT');
});

test('transmissão exige data; voltar a etapa desfaz', async () => {
  const id = await declaracao();
  assert.equal((await agir(id, 'POST', '/mover', { coluna_id: etapa('Transmitida') })).status, 400);
  assert.equal((await agir(id, 'POST', '/mover', { coluna_id: etapa('Transmitida'), transmitida_em: somarDias(hoje(), 2) })).status, 400);
  await transmitir(id);
  await agir(id, 'POST', '/mover', { coluna_id: etapa('Concluída') });
  assert.equal((await ler(id)).transmitida_em, hoje());
  assert.equal((await agir(id, 'POST', '/encerrar', { encerramento: 'desistiu' })).status, 400);
  await agir(id, 'POST', '/mover', { coluna_id: etapa('Revisão') });
  assert.equal((await ler(id)).transmitida_em, null);
});

test('atraso: prazo do exercício vale para a original, não para a retificadora', async () => {
  const id = await declaracao();
  assert.equal((await ler(id)).atrasada, false, 'sem prazo cadastrado não há atraso');
  const ler2027 = async () => (await chamar(admin, 'GET', '/irpf/configuracoes')).corpo.exercicios.find((e: { ano: number }) => e.ano === 2027);
  const prazos = [{ natureza: 'ajuste_anual', prazo_final: '2020-04-30', fonte: 'teste' }];
  const salvar = async (p: object[]) =>
    chamar(admin, 'PUT', '/irpf/configuracoes/exercicios/2027', { situacao: 'aberto', prazos: p, version: (await ler2027()).version });
  assert.equal((await salvar([{ ...prazos[0], fonte: '' }])).status, 400);
  assert.equal((await salvar(prazos)).status, 200);
  assert.equal((await ler(id)).atrasada, true);

  await transmitir(id);
  assert.equal((await ler(id)).atrasada, false);
  const ret = await chamar(admin, 'POST', `/irpf/declaracoes/${id}/retificadora`, { motivo: 'faltou um informe', aproveitar_checklist: true });
  assert.equal(ret.status, 201, JSON.stringify(ret.corpo));
  const nova = await ler(ret.corpo.id);
  assert.deepEqual([nova.sequencia, nova.atrasada, nova.retifica_id], [1, false, id]);
  assert.equal((await chamar(admin, 'POST', `/irpf/declaracoes/${id}/retificadora`, { motivo: 'x', aproveitar_checklist: true })).status, 400);
  assert.equal((await chamar(admin, 'DELETE', `/irpf/declaracoes/${id}`)).status, 400);
  await salvar([]);
});

test('retificadora de declaração feita fora exige motivo', async () => {
  const c = await contribuinte();
  assert.equal((await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(c, { original_externa: true }))).status, 400);
  const ok = await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(c, { original_externa: true, motivo_retificacao: 'erro do outro contador' }));
  assert.equal((await ler(ok.corpo.id)).sequencia, 1);
});

test('encerrar tira dos alertas e pode ser desfeito; lixeira restaura', async () => {
  const id = await declaracao({ prazo: '2020-01-01' });
  const alertas = async () => (await chamar(admin, 'GET', '/irpf/alertas')).corpo.filter((a: { declaracao_id: string }) => a.declaracao_id === id).length;
  assert.equal(await alertas(), 1);
  assert.equal((await agir(id, 'POST', '/encerrar', { encerramento: 'outro' })).status, 400);
  assert.equal((await agir(id, 'POST', '/encerrar', { encerramento: 'nao_obrigado' })).status, 200);
  assert.equal(await alertas(), 0);
  assert.equal((await agir(id, 'POST', '/reabrir')).status, 200);
  assert.equal(await alertas(), 1);

  const { contribuinte_id } = await ler(id);
  await chamar(admin, 'DELETE', `/irpf/declaracoes/${id}`);
  assert.equal(await alertas(), 0);
  assert.equal((await chamar(admin, 'GET', `/irpf/declaracoes/${id}`)).status, 404);
  assert.ok((await chamar(admin, 'GET', '/irpf/lixeira')).corpo.some((c: { id: string }) => c.id === id));
  const outra = await chamar(admin, 'POST', '/irpf/declaracoes', dadosDecl(contribuinte_id));
  assert.equal((await chamar(admin, 'POST', `/irpf/declaracoes/${id}/restaurar`)).status, 409);
  await chamar(admin, 'DELETE', `/irpf/declaracoes/${outra.corpo.id}`);
  assert.equal((await chamar(admin, 'POST', `/irpf/declaracoes/${id}/restaurar`)).status, 204);
});

test('checklist: motivo, dispensa, progresso e conflito', async () => {
  const id = await declaracao();
  const [item] = (await ler(id)).itens;
  const mudar = (corpo: object, version = item.version) => chamar(admin, 'PATCH', `/irpf/declaracoes/${id}/itens/${item.id}`, { version, ...corpo });
  const antes = await ler(id);
  assert.equal((await mudar({ situacao: 'recusado' })).status, 400);
  const aprovado = (await mudar({ situacao: 'aprovado' })).corpo;
  assert.equal(aprovado.itens_prontos, 1);
  assert.equal(aprovado.obrigatorios_pendentes, antes.obrigatorios_pendentes - 1);
  assert.equal((await mudar({ situacao: 'pendente' })).status, 409);
  const indisponivel = (await mudar({ situacao: 'indisponivel', motivo: 'banco ainda não emitiu' }, 2)).corpo;
  assert.equal(indisponivel.itens_prontos, 0);
  const dispensado = (await mudar({ dispensa_motivo: 'autorizado' }, 3)).corpo;
  assert.deepEqual([dispensado.itens_prontos, dispensado.obrigatorios_pendentes], [0, antes.obrigatorios_pendentes - 1]);
  assert.equal(dispensado.itens[0].motivo, 'banco ainda não emitiu', 'dispensar não mexe na situação');
  // Item de outra declaração não é alcançado por aqui.
  const outra = await declaracao();
  assert.equal((await chamar(admin, 'PATCH', `/irpf/declaracoes/${outra}/itens/${item.id}`, { version: 4, situacao: 'aprovado' })).status, 404);
});

test('dependentes: aviso de CPF repetido no ano, sem dizer de quem', async () => {
  const cpf = novoCpf();
  const dep = [{ nome: 'Criança', cpf, relacao: 'filho', em_conjunto: false }];
  const a = await declaracao();
  const b = await declaracao();
  assert.deepEqual((await agir(a, 'PUT', '/dependentes', { dependentes: dep })).corpo.avisos, []);
  const { avisos } = (await agir(b, 'PUT', '/dependentes', { dependentes: dep })).corpo;
  assert.equal(avisos.length, 1);
  assert.ok(!avisos[0].includes(cpf));
  assert.equal((await agir(b, 'PUT', '/dependentes', { dependentes: [...dep, ...dep] })).status, 400);
});

test('quotas: só com imposto a pagar, e única onde a regra exige', async () => {
  const id = await declaracao({ natureza: 'saida_definitiva' });
  const quota = (vencimento: string, situacao = 'a_enviar') => ({ vencimento, valor_base: 100, forma: 'darf', situacao });
  assert.equal((await agir(id, 'PUT', '/quotas', { quotas: [quota('2020-05-29')] })).status, 400);
  const d = await ler(id);
  const campos = {
    natureza: d.natureza, responsavel_id: null, prioridade: 'media', complexidade: null, modelo: 'completa', prazo: null,
    resultado: 'pagar', resultado_valor: 200, recibo_anterior: null, nota_interna: null,
  };
  assert.equal((await agir(id, 'PUT', '', campos)).status, 200);
  assert.equal((await agir(id, 'PUT', '/quotas', { quotas: [quota('2020-05-29'), quota('2020-06-30')] })).status, 400);
  assert.equal((await agir(id, 'PUT', '/quotas', { quotas: [quota('2020-05-29')] })).status, 200);
  assert.ok((await chamar(admin, 'GET', '/irpf/alertas')).corpo.some((x: { tipo: string; declaracao_id: string }) => x.tipo === 'quota' && x.declaracao_id === id));
  assert.equal((await agir(id, 'PUT', '', { ...campos, resultado: 'zerado' })).status, 400);
  await agir(id, 'PUT', '/quotas', { quotas: [quota('2020-05-29', 'paga_informada')] });
  assert.ok(!(await chamar(admin, 'GET', '/irpf/alertas')).corpo.some((x: { tipo: string; declaracao_id: string }) => x.tipo === 'quota' && x.declaracao_id === id));
});

test('honorário: situação calculada, saldo e estorno', async () => {
  const id = await declaracao();
  const receber = (valor: number) => chamar(admin, 'POST', `/irpf/declaracoes/${id}/recebimentos`, { valor, recebido_em: hoje(), forma: 'Pix' });
  assert.equal((await ler(id)).honorario.situacao, 'nao_definido');
  assert.equal((await receber(10)).status, 400);
  const honorario = (version: number, valor: number, isento = false) => chamar(admin, 'PUT', `/irpf/declaracoes/${id}/honorario`, { valor, isento, version });
  assert.equal((await honorario(0, 0)).status, 400);
  assert.equal((await honorario(0, 300.3)).corpo.honorario.situacao, 'pendente');
  assert.equal((await receber(100.1)).corpo.honorario.situacao, 'parcial');
  assert.equal((await receber(200.21)).status, 400);
  // Dois recebimentos do saldo ao mesmo tempo: só um entra.
  assert.deepEqual((await Promise.all([receber(200.2), receber(200.2)])).map((r) => r.status).sort(), [200, 400]);
  const d = await ler(id);
  assert.deepEqual([d.honorario.situacao, d.honorario_detalhe.saldo], ['pago', 0]);
  assert.equal((await honorario(1, 50)).status, 400);
  const alvo = d.honorario_detalhe.recebimentos[0].id;
  const estornar = () => chamar(admin, 'POST', `/irpf/declaracoes/${id}/recebimentos/${alvo}/estornar`, { motivo: 'lançado errado' });
  assert.equal((await estornar()).corpo.honorario.situacao, 'parcial');
  assert.equal((await estornar()).status, 404);
});

test('Receita: pendência pede ação, intimação pede prazo e fica nos alertas', async () => {
  const id = await declaracao();
  const reg = (corpo: object) => chamar(admin, 'POST', `/irpf/declaracoes/${id}/situacoes-receita`, { proxima_acao: null, ...corpo });
  assert.equal((await reg({ situacao: 'processada' })).status, 400, 'antes de transmitir');
  await transmitir(id);
  await agir(id, 'POST', '/mover', { coluna_id: etapa('Concluída') });
  assert.equal((await reg({ situacao: 'com_pendencia' })).status, 400);
  assert.equal((await reg({ situacao: 'intimacao', proxima_acao: 'responder_intimacao' })).status, 400);
  assert.equal((await reg({ situacao: 'intimacao', proxima_acao: 'responder_intimacao', prazo_acao: '2020-01-01' })).status, 200);
  const primeiro = (await chamar(admin, 'GET', '/irpf/alertas')).corpo[0];
  assert.deepEqual([primeiro.tipo, primeiro.declaracao_id], ['intimacao', id]);
  await reg({ situacao: 'processada' });
  assert.ok(!(await chamar(admin, 'GET', '/irpf/alertas')).corpo.some((a: { tipo: string }) => a.tipo === 'intimacao'));
});

test('histórico conta o que mudou, sem CPF nem valores; se falhar, nada muda', async () => {
  const id = await declaracao({ honorario: { valor: 432.1, isento: false } });
  await chamar(admin, 'POST', `/irpf/declaracoes/${id}/cobrancas`, { canal: 'WhatsApp', proxima_cobranca: hoje() });
  const texto = JSON.stringify((await chamar(admin, 'GET', `/irpf/declaracoes/${id}/historico`)).corpo);
  assert.ok(texto.includes('Cliente cobrado por WhatsApp') && texto.includes('Honorário definido'));
  assert.ok(!texto.includes('432') && !texto.includes('Pessoa Fictícia'));
  assert.equal(await db.selectFrom('alteracoes').select('id').execute().then((l) => l.length), 0, 'nada na trilha geral');

  const { pool } = await import('../src/db/index.js');
  await pool.query('ALTER TABLE irpf_historico RENAME TO irpf_historico_x');
  try {
    assert.equal((await agir(id, 'POST', '/encerrar', { encerramento: 'desistiu' })).status, 500);
  } finally {
    await pool.query('ALTER TABLE irpf_historico_x RENAME TO irpf_historico');
  }
  assert.equal((await ler(id)).encerramento, null);
});
