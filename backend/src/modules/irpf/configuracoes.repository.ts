import { z } from 'zod';
import { db } from '../../db/index.js';
import { BadRequest, Conflict, NotFound } from '../../lib/errors.js';
import type { SessionUser } from '../../lib/jwt.js';
import { CONFLITO, registrar } from './irpf.alcance.js';
import { data, ETAPAS_CLIENTE, NATUREZAS, SITUACOES_EXERCICIO, texto, textoObrigatorio, uuid, versao } from './irpf.dominio.js';

export async function listarExercicios() {
  const [exercicios, prazos] = await Promise.all([
    db.selectFrom('irpf_exercicios').selectAll().orderBy('ano', 'desc').execute(),
    db.selectFrom('irpf_exercicio_prazos').selectAll().execute(),
  ]);
  return exercicios.map((e) => ({
    ...e,
    prazos: prazos.filter((p) => p.exercicio === e.ano).map(({ exercicio: _e, ...p }) => p),
  }));
}

export const listarModelo = (soAtivos: boolean) => {
  const q = db.selectFrom('irpf_checklist_modelo').selectAll().orderBy('ordem').orderBy('titulo');
  return (soAtivos ? q.where('ativo', '=', true) : q).execute();
};

/** `version: 0` = exercício novo. */
export const exercicioSchema = z.object({
  situacao: z.enum(SITUACOES_EXERCICIO),
  prazos: z
    .array(z.object({ natureza: z.enum(NATUREZAS), prazo_final: data, fonte: textoObrigatorio('Informe a norma ou fonte do prazo', 300) }))
    .refine((l) => new Set(l.map((p) => p.natureza)).size === l.length, 'Tipo de declaração repetido'),
  version: z.number().int().min(0),
});

export async function salvarExercicio(usuario: SessionUser, ano: number, input: z.infer<typeof exercicioSchema>) {
  await db.transaction().execute(async (trx) => {
    if (input.version === 0) {
      const novo = await trx.insertInto('irpf_exercicios').values({ ano, situacao: input.situacao }).onConflict((oc) => oc.doNothing()).returning('ano').executeTakeFirst();
      if (!novo) throw Conflict('Este exercício já está cadastrado.');
    } else {
      const r = await trx
        .updateTable('irpf_exercicios')
        .set({ situacao: input.situacao, version: input.version + 1 })
        .where('ano', '=', ano)
        .where('version', '=', input.version)
        .executeTakeFirst();
      if (!r.numUpdatedRows) throw Conflict(CONFLITO);
    }
    await trx.deleteFrom('irpf_exercicio_prazos').where('exercicio', '=', ano).execute();
    if (input.prazos.length) await trx.insertInto('irpf_exercicio_prazos').values(input.prazos.map((p) => ({ ...p, exercicio: ano }))).execute();
    await registrar(trx, usuario, { modulo: 'irpf.configuracoes', descricao: `Exercício ${ano} ${input.version ? 'alterado' : 'criado'}` });
  });
}

/** `version: 0` = item novo. */
export const modeloSchema = z.object({
  titulo: textoObrigatorio('Informe o documento', 200),
  orientacao: texto(),
  grupo: textoObrigatorio('Informe o grupo', 100),
  ordem: z.number().int().min(0).max(100_000),
  naturezas: z.array(z.enum(NATUREZAS)),
  aplicar_por_padrao: z.boolean(),
  obrigatorio: z.boolean(),
  sensivel: z.boolean(),
  ativo: z.boolean(),
  version: z.number().int().min(0),
});

export async function salvarModelo(usuario: SessionUser, id: string | null, { version, ...input }: z.infer<typeof modeloSchema>) {
  await db.transaction().execute(async (trx) => {
    if (!id) await trx.insertInto('irpf_checklist_modelo').values(input).execute();
    else {
      const atual = await trx.selectFrom('irpf_checklist_modelo').select('version').where('id', '=', id).forUpdate().executeTakeFirst();
      if (!atual) throw NotFound('Item não encontrado');
      if (atual.version !== version) throw Conflict(CONFLITO);
      await trx.updateTable('irpf_checklist_modelo').set({ ...input, version: version + 1 }).where('id', '=', id).execute();
    }
    await registrar(trx, usuario, { modulo: 'irpf.configuracoes', descricao: 'Modelo de checklist alterado' });
  });
}

// ------------------------------------------------------------- Pix, avisos, termo

export async function obterGeral() {
  const [geral, termo] = await Promise.all([
    db.selectFrom('irpf_configuracao').select(['pix_chave', 'pix_nome', 'pix_cidade', 'avisos_automaticos', 'version']).executeTakeFirstOrThrow(),
    db.selectFrom('irpf_termos').select(['versao', 'texto', 'publicado_em']).orderBy('versao', 'desc').limit(1).executeTakeFirst(),
  ]);
  return { geral, termo: termo ?? null };
}

export const geralSchema = z
  .object({ pix_chave: texto(77), pix_nome: texto(100), pix_cidade: texto(100), avisos_automaticos: z.boolean(), version: versao })
  .refine((g) => !g.pix_chave || (g.pix_nome && g.pix_cidade), { path: ['pix_nome'], message: 'Com a chave Pix, informe também o nome e a cidade de quem recebe' });

export async function salvarGeral(usuario: SessionUser, { version, ...input }: z.infer<typeof geralSchema>) {
  await db.transaction().execute(async (trx) => {
    const r = await trx.updateTable('irpf_configuracao').set({ ...input, version: version + 1 }).where('version', '=', version).executeTakeFirst();
    if (!r.numUpdatedRows) throw Conflict(CONFLITO);
    await registrar(trx, usuario, { modulo: 'irpf.configuracoes', descricao: 'Pix e avisos alterados' });
  });
}

export const termoSchema = z.object({ texto: textoObrigatorio('Escreva o termo', 20_000) });

/** Publica uma versão nova: todos os clientes terão de aceitar de novo. */
export async function publicarTermo(usuario: SessionUser, input: z.infer<typeof termoSchema>) {
  await db.transaction().execute(async (trx) => {
    await trx.insertInto('irpf_termos').values({ texto: input.texto, publicado_por: usuario.id }).execute();
    await registrar(trx, usuario, { modulo: 'irpf.configuracoes', descricao: 'Nova versão do termo publicada' });
  });
}

// --------------------------------------------------------------------- Etapas

/** `version: 0` = etapa nova. */
export const colunaSchema = z.object({
  nome: textoObrigatorio('Informe o nome da etapa', 60),
  cor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida'),
  etapa_cliente: z.enum(ETAPAS_CLIENTE).nullable(),
  version: z.number().int().min(0),
});

/**
 * Antes ou depois da entrega não muda numa etapa existente: as declarações que
 * estão nela têm (ou não) data de transmissão, e isso deixaria de bater.
 */
export async function salvarColuna(usuario: SessionUser, id: string | null, { version, ...input }: z.infer<typeof colunaSchema>) {
  const transmitida = input.etapa_cliente === 'transmitida';
  await db.transaction().execute(async (trx) => {
    const colunas = await trx.selectFrom('irpf_colunas').selectAll().orderBy('ordem').forUpdate().execute();
    if (id) {
      const atual = colunas.find((c) => c.id === id);
      if (!atual) throw NotFound('Etapa não encontrada');
      if (atual.version !== version) throw Conflict(CONFLITO);
      if (atual.transmitida !== transmitida) throw BadRequest('Uma etapa não pode passar de antes para depois da entrega. Crie outra.');
      await trx.updateTable('irpf_colunas').set({ ...input, version: version + 1 }).where('id', '=', id).execute();
    } else {
      // Entra no fim do seu grupo: antes da primeira transmitida, ou antes da final.
      const antesDe = colunas.find((c) => (transmitida ? c.final : c.transmitida))!;
      await trx.updateTable('irpf_colunas').set((eb) => ({ ordem: eb('ordem', '+', 1) })).where('ordem', '>=', antesDe.ordem).execute();
      await trx.insertInto('irpf_colunas').values({ ...input, transmitida, ordem: antesDe.ordem }).execute();
    }
    await registrar(trx, usuario, { modulo: 'irpf.configuracoes', descricao: id ? 'Etapa do quadro alterada' : 'Etapa do quadro criada' });
  });
}

export const ordemSchema = z.object({ ids: z.array(uuid) });

export async function ordenarColunas(usuario: SessionUser, { ids }: z.infer<typeof ordemSchema>) {
  await db.transaction().execute(async (trx) => {
    const colunas = await trx.selectFrom('irpf_colunas').selectAll().forUpdate().execute();
    const nova = ids.map((id) => colunas.find((c) => c.id === id));
    if (nova.some((c) => !c) || new Set(ids).size !== colunas.length || ids.length !== colunas.length) throw Conflict('As etapas mudaram. Recarregue e tente novamente.');
    if (!nova[0]!.inicial || !nova.at(-1)!.final) throw BadRequest('A primeira e a última etapa são fixas.');
    if (nova.some((c, i) => i > 0 && nova[i - 1]!.transmitida && !c!.transmitida)) throw BadRequest('As etapas depois da entrega ficam no fim.');
    for (const [i, id] of ids.entries()) await trx.updateTable('irpf_colunas').set({ ordem: i + 1 }).where('id', '=', id).execute();
    await registrar(trx, usuario, { modulo: 'irpf.configuracoes', descricao: 'Ordem das etapas alterada' });
  });
}

export async function excluirColuna(usuario: SessionUser, id: string) {
  await db.transaction().execute(async (trx) => {
    const c = await trx.selectFrom('irpf_colunas').selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
    if (!c) throw NotFound('Etapa não encontrada');
    if (c.inicial || c.final) throw BadRequest('A primeira e a última etapa não podem ser excluídas.');
    const outra = await trx.selectFrom('irpf_colunas').select('id').where('transmitida', '=', true).where('final', '=', false).where('id', '<>', id).executeTakeFirst();
    if (c.transmitida && !outra) throw BadRequest('É preciso ter ao menos uma etapa de entrega antes da final.');
    const uso = await trx.selectFrom('irpf_declaracoes').select('id').where('coluna_id', '=', id).executeTakeFirst();
    if (uso) throw BadRequest('Há declarações nesta etapa (talvez na lixeira). Mova-as antes.');
    await trx.deleteFrom('irpf_colunas').where('id', '=', id).execute();
    await registrar(trx, usuario, { modulo: 'irpf.configuracoes', descricao: 'Etapa do quadro excluída' });
  });
}
