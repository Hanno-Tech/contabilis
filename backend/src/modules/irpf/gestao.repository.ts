import { sql } from 'kysely';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { NotFound } from '../../lib/errors.js';
import type { SessionUser } from '../../lib/jwt.js';
import type { Modulo } from '../permissoes/catalogo.js';
import { pode } from '../permissoes/permissoes.repository.js';
import type { Relatorio } from '../relatorios/relatorios.repository.js';
import { listarAlertas } from './alertas.repository.js';
import { listarCartoes, type Cartao } from './declaracoes.repository.js';
import { dentroDoAlcance, registrar, type Quem } from './irpf.alcance.js';
import { data, lerCpf, mascararCpf } from './irpf.dominio.js';

/** Painel, relatórios, trilha do setor e carga por planilha. */

const br = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');
const centavos = (v: number) => Math.round(v * 100) / 100;

function contar(lista: Cartao[], rotulo: (c: Cartao) => string) {
  const m = new Map<string, number>();
  for (const c of lista) m.set(rotulo(c), (m.get(rotulo(c)) ?? 0) + 1);
  return [...m].map(([label, total]) => ({ label, total })).sort((a, b) => b.total - a.total);
}

/** Tudo sai dos cartões, que já vêm com o alcance e o sigilo aplicados: os totais batem com o quadro. */
export async function painel(quem: Quem, exercicio: number) {
  const [todos, colunas, alertas] = await Promise.all([
    listarCartoes(quem, { exercicio }),
    db.selectFrom('irpf_colunas').select(['id', 'nome']).orderBy('ordem').execute(),
    listarAlertas(quem),
  ]);
  const ativos = todos.filter((c) => !c.encerramento);
  const comHonorario = ativos.filter((c) => c.honorario?.valor != null);
  return {
    total: ativos.length,
    transmitidas: ativos.filter((c) => c.transmitida_em).length,
    atrasadas: ativos.filter((c) => c.atrasada).length,
    encerradas: todos.length - ativos.length,
    a_conferir: ativos.reduce((s, c) => s + c.arquivos_a_conferir, 0),
    alertas: alertas.filter((a) => a.exercicio === exercicio).length,
    por_etapa: colunas.map((k) => ({ label: k.nome, total: ativos.filter((c) => c.coluna_id === k.id).length })),
    por_responsavel: contar(ativos, (c) => c.responsavel_nome ?? 'Sem responsável'),
    por_resultado: contar(ativos.filter((c) => c.resultado), (c) => ({ restituir: 'A restituir', pagar: 'A pagar', zerado: 'Sem imposto' })[c.resultado!]),
    honorarios: pode(quem.acesso, 'irpf.honorarios', 'ver')
      ? {
          contratado: centavos(comHonorario.reduce((s, c) => s + c.honorario!.valor!, 0)),
          recebido: centavos(comHonorario.reduce((s, c) => s + c.honorario!.recebido, 0)),
          sem_valor: ativos.filter((c) => c.honorario?.situacao === 'nao_definido').length,
        }
      : null,
  };
}

// ----------------------------------------------------------------- Relatórios

const RELATORIOS: Record<string, { titulo: string; descricao: string; modulo: Modulo; gerar: (quem: Quem, exercicio: number) => Promise<Omit<Relatorio, 'titulo'>> }> = {
  'documentos-pendentes': {
    titulo: 'Documentos pendentes', descricao: 'O que ainda falta de cada contribuinte.', modulo: 'irpf.declaracoes',
    async gerar(quem, exercicio) {
      const cartoes = (await listarCartoes(quem, { exercicio })).filter((c) => !c.encerramento && !c.transmitida_em);
      const itens = cartoes.length
        ? await db
            .selectFrom('irpf_checklist_itens')
            .select(['declaracao_id', 'titulo', 'situacao', 'obrigatorio', 'previsao'])
            .where('declaracao_id', 'in', cartoes.map((c) => c.id))
            .where('situacao', 'in', ['pendente', 'recusado', 'indisponivel'])
            .where('dispensa_motivo', 'is', null)
            .orderBy('ordem')
            .execute()
        : [];
      const situacao = { pendente: 'Pendente', recusado: 'Recusado', indisponivel: 'Ainda não disponível' } as Record<string, string>;
      return {
        colunas: [
          { key: 'nome', label: 'Contribuinte' }, { key: 'responsavel', label: 'Responsável' }, { key: 'documento', label: 'Documento' },
          { key: 'situacao', label: 'Situação' }, { key: 'obrigatorio', label: 'Obrigatório' }, { key: 'previsao', label: 'Previsão' },
        ],
        linhas: cartoes.flatMap((c) =>
          itens
            .filter((i) => i.declaracao_id === c.id)
            .map((i) => ({ nome: c.nome, responsavel: c.responsavel_nome ?? '', documento: i.titulo, situacao: situacao[i.situacao], obrigatorio: i.obrigatorio ? 'Sim' : 'Não', previsao: br(i.previsao) })),
        ),
      };
    },
  },
  'declaracoes-por-responsavel': {
    titulo: 'Declarações por responsável', descricao: 'Etapa, prazo e entrega de cada declaração.', modulo: 'irpf.declaracoes',
    async gerar(quem, exercicio) {
      const [cartoes, colunas] = await Promise.all([listarCartoes(quem, { exercicio }), db.selectFrom('irpf_colunas').select(['id', 'nome']).execute()]);
      const etapa = new Map(colunas.map((k) => [k.id, k.nome]));
      return {
        colunas: [
          { key: 'responsavel', label: 'Responsável' }, { key: 'nome', label: 'Contribuinte' }, { key: 'cpf', label: 'CPF' }, { key: 'tipo', label: 'Declaração' },
          { key: 'etapa', label: 'Etapa' }, { key: 'documentos', label: 'Documentos prontos' }, { key: 'prazo', label: 'Prazo' }, { key: 'transmitida', label: 'Transmitida em' },
        ],
        linhas: cartoes
          .map((c) => ({
            responsavel: c.responsavel_nome ?? 'Sem responsável', nome: c.nome, cpf: c.cpf, tipo: c.sequencia ? `Retificadora ${c.sequencia}` : 'Original',
            etapa: c.encerramento ? 'Encerrada sem entrega' : etapa.get(c.coluna_id)!, documentos: `${c.itens_prontos} de ${c.itens_total}`, prazo: br(c.prazo_efetivo), transmitida: br(c.transmitida_em),
          }))
          .sort((a, b) => a.responsavel.localeCompare(b.responsavel, 'pt-BR') || a.nome.localeCompare(b.nome, 'pt-BR')),
      };
    },
  },
  'honorarios-em-aberto': {
    titulo: 'Honorários em aberto', descricao: 'Valor, recebido e saldo de quem ainda não quitou.', modulo: 'irpf.honorarios',
    async gerar(quem, exercicio) {
      const cartoes = (await listarCartoes(quem, { exercicio })).filter((c) => !c.encerramento && c.honorario && ['pendente', 'parcial', 'em_conferencia'].includes(c.honorario.situacao));
      return {
        colunas: [
          { key: 'nome', label: 'Contribuinte' }, { key: 'valor', label: 'Valor (R$)' }, { key: 'recebido', label: 'Recebido (R$)' }, { key: 'saldo', label: 'Saldo (R$)' },
          { key: 'vencimento', label: 'Vencimento' }, { key: 'observacao', label: 'Observação' },
        ],
        linhas: cartoes.map(({ nome, honorario: h }) => ({
          nome, valor: h!.valor!, recebido: h!.recebido, saldo: centavos(h!.valor! - h!.recebido), vencimento: br(h!.vencimento),
          observacao: h!.situacao === 'em_conferencia' ? 'Cliente avisou que pagou' : '',
        })),
      };
    },
  },
};

export const listarRelatorios = (quem: Quem) =>
  Object.entries(RELATORIOS).filter(([, r]) => pode(quem.acesso, r.modulo, 'ver')).map(([key, { titulo, descricao }]) => ({ key, titulo, descricao }));

export async function gerarRelatorio(quem: Quem, chave: string, exercicio: number): Promise<Relatorio> {
  const r = Object.hasOwn(RELATORIOS, chave) ? RELATORIOS[chave] : null;
  if (!r || !pode(quem.acesso, r.modulo, 'ver')) throw NotFound('Relatório não encontrado');
  return { titulo: `${r.titulo} ${exercicio}`, ...(await r.gerar(quem, exercicio)) };
}

// ----------------------------------------------------------------- Alterações

/** Trilha do setor: só o que é de um módulo que a pessoa vê, dentro do alcance dela. */
export async function listarAlteracoes(quem: Quem, q: string | undefined) {
  const modulos = (['irpf.declaracoes', 'irpf.contribuintes', 'irpf.documentos', 'irpf.portal', 'irpf.honorarios', 'irpf.configuracoes'] as const).filter((m) => pode(quem.acesso, m, 'ver'));
  if (modulos.length === 0) return [];
  let query = db
    .selectFrom('irpf_historico as h')
    .leftJoin('irpf_declaracoes as d', 'd.id', 'h.declaracao_id')
    .leftJoin('irpf_contribuintes as c', (j) => j.on(sql<boolean>`c.id = coalesce(h.contribuinte_id, d.contribuinte_id)`))
    .select(['h.id', 'h.descricao', 'h.usuario_nome', 'h.created_at', 'h.declaracao_id', 'h.contribuinte_id', 'c.nome', 'd.exercicio', sql<boolean>`d.excluida_em is not null`.as('na_lixeira')])
    .where('h.modulo', 'in', modulos)
    .where((eb) => eb.or([eb('h.declaracao_id', 'is', null), dentroDoAlcance(quem)(eb as never) as never]));
  if (q) query = query.where((eb) => eb.or([eb('c.nome', 'ilike', `%${q}%`), eb('h.usuario_nome', 'ilike', `%${q}%`), eb('h.descricao', 'ilike', `%${q}%`)]));
  return query.orderBy('h.id', 'desc').limit(300).execute();
}

// -------------------------------------------------------- Carga por planilha

export const importarSchema = z.object({
  linhas: z
    .array(z.object({ linha: z.number().int(), nome: z.string().nullable(), cpf: z.string().nullable(), data_nascimento: z.string().nullable(), telefone: z.string().nullable(), email: z.string().nullable(), observacoes: z.string().nullable() }))
    .min(1, 'A planilha está vazia')
    .max(2000, 'Importe até 2.000 linhas por vez'),
  /** Completa e corrige quem já existe; sem isto, são deixados como estão. Célula vazia nunca apaga. */
  atualizar: z.boolean(),
  /** false = só simula. */
  gravar: z.boolean(),
});

export async function importar(usuario: SessionUser, { linhas, atualizar, gravar }: z.infer<typeof importarSchema>) {
  const erros: { linha: number; mensagem: string }[] = [];
  const vistos = new Set<string>();
  const validas: { cpf: string; campos: { nome: string; data_nascimento?: string; telefone?: string; email?: string; observacoes?: string } }[] = [];
  for (const l of linhas) {
    const limpo = (t: string | null, max = 200) => t?.trim().slice(0, max) || undefined;
    const nome = limpo(l.nome);
    // O Excel guarda CPF como número e perde os zeros da frente.
    const digitos = (l.cpf ?? '').replace(/\D/g, '');
    const cpf = digitos.length >= 8 ? lerCpf(digitos.padStart(11, '0')) : null;
    const nascimento = limpo(l.data_nascimento);
    const email = limpo(l.email);
    if (!nome) erros.push({ linha: l.linha, mensagem: 'Sem nome' });
    else if (!cpf) erros.push({ linha: l.linha, mensagem: 'CPF inválido' });
    else if (vistos.has(cpf)) erros.push({ linha: l.linha, mensagem: 'CPF repetido na planilha' });
    else if (nascimento && !data.safeParse(nascimento).success) erros.push({ linha: l.linha, mensagem: 'Data de nascimento inválida' });
    else if (email && !z.string().email().safeParse(email).success) erros.push({ linha: l.linha, mensagem: 'E-mail inválido' });
    else {
      vistos.add(cpf);
      validas.push({ cpf, campos: { nome, data_nascimento: nascimento, telefone: limpo(l.telefone, 50), email, observacoes: limpo(l.observacoes, 5000) } });
    }
  }

  return db.transaction().execute(async (trx) => {
    const existentes = validas.length
      ? new Map((await trx.selectFrom('irpf_contribuintes').select(['id', 'cpf', 'version']).where('cpf', 'in', validas.map((v) => v.cpf)).forUpdate().execute()).map((c) => [c.cpf, c]))
      : new Map<string, { id: string; cpf: string; version: number }>();
    const novos = validas.filter((v) => !existentes.has(v.cpf));
    const repetidos = validas.filter((v) => existentes.has(v.cpf));
    if (gravar) {
      if (novos.length) await trx.insertInto('irpf_contribuintes').values(novos.map((v) => ({ cpf: v.cpf, nome: v.campos.nome, data_nascimento: v.campos.data_nascimento ?? null, telefone: v.campos.telefone ?? null, email: v.campos.email ?? null, observacoes: v.campos.observacoes ?? null }))).execute();
      if (atualizar) {
        for (const v of repetidos) {
          const c = existentes.get(v.cpf)!;
          await trx.updateTable('irpf_contribuintes').set({ ...v.campos, version: c.version + 1 }).where('id', '=', c.id).execute(); // campo indefinido não entra no UPDATE
          await registrar(trx, usuario, { contribuinte_id: c.id, modulo: 'irpf.contribuintes', descricao: 'Cadastro atualizado por planilha' });
        }
      }
      await registrar(trx, usuario, { modulo: 'irpf.contribuintes', descricao: `Planilha importada: ${novos.length} novo(s), ${atualizar ? repetidos.length : 0} atualizado(s)` });
    }
    return {
      gravado: gravar, novos: novos.length, atualizados: atualizar ? repetidos.length : 0, mantidos: atualizar ? 0 : repetidos.length, erros,
      amostra: novos.slice(0, 5).map((v) => ({ nome: v.campos.nome, cpf: mascararCpf(v.cpf) })),
    };
  });
}
