import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { apagarObjeto, lerObjeto, tamanhoGravado, urlDeEnvio, urlDeLeitura } from '../../lib/armazenamento.js';
import { antivirusConfigurado, verificarVirus } from '../../lib/antivirus.js';
import { AppError, BadRequest, Forbidden, NotFound } from '../../lib/errors.js';
import { logErro } from '../../lib/log.js';
import { pode } from '../permissoes/permissoes.repository.js';
import { alterarDeclaracao, type Autor, type Quem, type Trx } from './irpf.alcance.js';
import { CATEGORIAS_ARQUIVO, textoObrigatorio, uuidOpcional, type CategoriaArquivo } from './irpf.dominio.js';

const MB = 1024 * 1024;
const MAXIMO = 25 * MB;
const MAX_POR_DECLARACAO = 200;

/** Tipos aceitos e como reconhecê-los pelo conteúdo — o que o navegador declara não basta. */
const TIPOS: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 1024).includes('%PDF-'),
  'image/jpeg': (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  'image/heic': (b) => b.toString('latin1', 4, 8) === 'ftyp' && /^(hei[cx]|hevc|mif1|msf1)$/.test(b.toString('latin1', 8, 12)),
};
/** Abrem no navegador; os demais são baixados. */
const INLINE = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
/** Cópia de segurança e declaração do programa da Receita: formato próprio, sempre baixadas. */
const EXTENSAO_RECEITA = /\.(dec|rec|dbk|bak)$/i;
const OCTETOS = 'application/octet-stream';

export const NOME_CATEGORIA: Record<CategoriaArquivo, string> = {
  documento: 'Documento', interno: 'Arquivo interno', recibo: 'Recibo de entrega', declaracao: 'Declaração',
  copia_seguranca: 'Cópia de segurança', darf: 'Guia do imposto', comprovante_honorario: 'Comprovante de honorário',
};
const SUBSTITUI_ANTERIOR: readonly CategoriaArquivo[] = ['recibo', 'declaracao', 'copia_seguranca', 'darf'];

/** O comprovante segue os honorários; o resto, os documentos. */
const moduloDe = (categoria: CategoriaArquivo): 'irpf.honorarios' | 'irpf.documentos' =>
  categoria === 'comprovante_honorario' ? 'irpf.honorarios' : 'irpf.documentos';

const podeVerSensivel = (quem: Quem) => pode(quem.acesso, 'irpf.documentos_sensiveis', 'ver');

export const novoArquivoSchema = z.object({
  categoria: z.enum(CATEGORIAS_ARQUIVO),
  item_id: uuidOpcional,
  quota_numero: z.number().int().min(1).nullish().transform((v) => v ?? null),
  /** Arquivo recusado que este corrige. */
  substitui_id: uuidOpcional,
  nome: textoObrigatorio('Arquivo sem nome', 255),
  tipo: z.string().max(100),
  tamanho: z.number().int().positive().max(MAXIMO, 'O arquivo passa de 25 MB'),
});
export type NovoArquivo = z.infer<typeof novoArquivoSchema>;

/** Quem envia: alguém da equipe ou o cliente, pelo portal. */
export type Remetente = { origem: 'equipe'; usuario: { id: string; name: string } } | { origem: 'cliente' };

const TIPO_RECUSADO = 'Envie em PDF ou foto (JPG, PNG, WEBP ou HEIC).';

/** Passo 1: registra e devolve o endereço para o navegador gravar direto no armazenamento. */
export async function iniciarEnvio(de: Remetente, declaracaoId: string, input: NovoArquivo) {
  const receita = (input.categoria === 'copia_seguranca' || input.categoria === 'declaracao') && EXTENSAO_RECEITA.test(input.nome);
  const tipo = receita ? OCTETOS : input.tipo === 'image/heif' ? 'image/heic' : input.tipo;
  if (!receita && !Object.hasOwn(TIPOS, tipo)) throw BadRequest(TIPO_RECUSADO);
  if ((input.categoria === 'documento') !== !!input.item_id) throw BadRequest('Documento precisa estar em um item do checklist.');
  if ((input.categoria === 'darf') !== (input.quota_numero !== null)) throw BadRequest('Informe a quota da guia.');

  const { n } = await db
    .selectFrom('irpf_arquivos')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('declaracao_id', '=', declaracaoId)
    .where('situacao', '<>', 'bloqueado')
    .executeTakeFirstOrThrow();
  if (Number(n) >= MAX_POR_DECLARACAO) throw BadRequest('Esta declaração chegou ao limite de arquivos.');

  let sensivel = false;
  if (input.item_id) {
    const item = await db.selectFrom('irpf_checklist_itens').select('sensivel').where('id', '=', input.item_id).where('declaracao_id', '=', declaracaoId).executeTakeFirst();
    if (!item) throw NotFound('Item não encontrado');
    sensivel = item.sensivel;
  }
  if (input.quota_numero) {
    const quota = await db.selectFrom('irpf_quotas').select('numero').where('declaracao_id', '=', declaracaoId).where('numero', '=', input.quota_numero).executeTakeFirst();
    if (!quota) throw NotFound('Quota não encontrada');
  }
  if (input.substitui_id) {
    const anterior = await db
      .selectFrom('irpf_arquivos')
      .select('id')
      .where('id', '=', input.substitui_id)
      .where('declaracao_id', '=', declaracaoId)
      .where('item_id', '=', input.item_id)
      .where('conferencia', '=', 'recusado')
      .executeTakeFirst();
    if (!anterior) throw BadRequest('O arquivo a substituir não está mais recusado.');
  }

  const chave = `irpf/${randomUUID()}`;
  const envio = await urlDeEnvio(chave, tipo, input.tamanho); // antes do registro: sem configuração, nada fica pela metade
  const { id } = await db
    .insertInto('irpf_arquivos')
    .values({
      declaracao_id: declaracaoId, item_id: input.item_id, categoria: input.categoria, quota_numero: input.quota_numero, substitui_id: input.substitui_id,
      chave, nome: input.nome, tipo, tamanho: input.tamanho, sensivel, origem: de.origem, enviado_por: de.origem === 'equipe' ? de.usuario.id : null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { id, ...envio };
}

/** Situação do item a partir dos arquivos que valem. Sem nenhum, volta a pendente. */
async function recalcularItem(trx: Trx, itemId: string): Promise<void> {
  const arquivos = await trx
    .selectFrom('irpf_arquivos')
    .select(['conferencia', 'motivo_recusa', 'conferido_por', 'conferido_em'])
    .where('item_id', '=', itemId)
    .where('situacao', '=', 'disponivel')
    .where('excluido_em', 'is', null)
    .where('substituido_em', 'is', null)
    .orderBy('conferido_em', 'desc')
    .execute();
  const recusado = arquivos.find((a) => a.conferencia === 'recusado');
  const aprovado = arquivos.length > 0 && arquivos.every((a) => a.conferencia === 'aprovado');
  const conferido = recusado ?? (aprovado ? arquivos[0] : null);
  await trx
    .updateTable('irpf_checklist_itens')
    .set((eb) => ({
      situacao: arquivos.length === 0 ? 'pendente' : recusado ? 'recusado' : aprovado ? 'aprovado' : 'recebido',
      motivo: recusado?.motivo_recusa ?? null, previsao: null,
      conferido_por: conferido?.conferido_por ?? null, conferido_em: conferido?.conferido_em ?? null,
      version: eb('version', '+', 1),
    }))
    .where('id', '=', itemId)
    .execute();
}

/** Passo 2: confere o que chegou (tamanho, tipo real, vírus) e só então libera. */
export async function concluirEnvio(de: Remetente, declaracaoId: string, arquivoId: string): Promise<void> {
  const a = await db.selectFrom('irpf_arquivos').selectAll().where('id', '=', arquivoId).where('declaracao_id', '=', declaracaoId).executeTakeFirst();
  if (!a || a.origem !== de.origem || a.enviado_por !== (de.origem === 'equipe' ? de.usuario.id : null)) throw NotFound('Envio não encontrado');
  if (a.situacao === 'disponivel') return; // repetição do mesmo pedido
  if (a.situacao === 'bloqueado') throw BadRequest('Este envio foi recusado. Envie o arquivo de novo.');

  const recusar = async (motivo: string): Promise<never> => {
    await db.updateTable('irpf_arquivos').set({ situacao: 'bloqueado' }).where('id', '=', a.id).execute();
    await apagarObjeto(a.chave).catch((err) => logErro('[irpf] falha ao apagar envio recusado', err));
    throw BadRequest(motivo);
  };

  const tamanho = await tamanhoGravado(a.chave);
  if (tamanho === null) throw BadRequest('O arquivo não chegou. Envie de novo.');
  if (tamanho !== a.tamanho) await recusar('O arquivo chegou incompleto. Envie de novo.');
  const conteudo = await lerObjeto(a.chave, antivirusConfigurado() ? undefined : 1024);
  if (a.tipo !== OCTETOS && !TIPOS[a.tipo](conteudo)) await recusar(`O conteúdo não corresponde ao tipo do arquivo. ${TIPO_RECUSADO}`);
  let antivirus: 'limpo' | 'nao_verificado';
  try {
    const v = await verificarVirus(conteudo);
    if (v === 'infectado') await recusar('O arquivo foi bloqueado pelo antivírus.');
    antivirus = v as typeof antivirus;
  } catch (err) {
    if (err instanceof AppError) throw err;
    logErro('[irpf] antivírus indisponível', err);
    throw new AppError(503, 'Não foi possível verificar o arquivo agora. Tente de novo em alguns minutos.', 'ANTIVIRUS_FORA');
  }

  const autor: Autor = de.origem === 'equipe' ? de.usuario : { id: null, name: 'Cliente (portal)' };
  await alterarDeclaracao(autor, declaracaoId, null, async (trx) => {
    const atual = await trx.selectFrom('irpf_arquivos').select('situacao').where('id', '=', a.id).executeTakeFirstOrThrow();
    if (atual.situacao !== 'aguardando_envio') return { historico: [] };
    if (SUBSTITUI_ANTERIOR.includes(a.categoria)) {
      let q = trx
        .updateTable('irpf_arquivos')
        .set({ substituido_em: new Date() })
        .where('declaracao_id', '=', declaracaoId)
        .where('categoria', '=', a.categoria)
        .where('situacao', '=', 'disponivel')
        .where('substituido_em', 'is', null);
      if (a.quota_numero) q = q.where('quota_numero', '=', a.quota_numero);
      await q.execute();
    }
    if (a.substitui_id) await trx.updateTable('irpf_arquivos').set({ substituido_em: new Date() }).where('id', '=', a.substitui_id).where('substituido_em', 'is', null).execute();
    await trx.updateTable('irpf_arquivos').set({ situacao: 'disponivel', antivirus }).where('id', '=', a.id).execute();
    if (a.item_id) await recalcularItem(trx, a.item_id);
    if (a.categoria === 'comprovante_honorario' && de.origem === 'cliente') {
      await trx.updateTable('irpf_honorarios').set({ cliente_avisou_em: new Date() }).where('declaracao_id', '=', declaracaoId).execute();
    }
    return { historico: `${NOME_CATEGORIA[a.categoria]}: arquivo anexado`, modulo: moduloDe(a.categoria) };
  });
}

/** Arquivos da declaração. O que a pessoa não pode abrir aparece só como restrito. */
export async function listarArquivos(quem: Quem, declaracaoId: string) {
  const linhas = await db
    .selectFrom('irpf_arquivos as a')
    .leftJoin('usuarios as e', 'e.id', 'a.enviado_por')
    .leftJoin('usuarios as c', 'c.id', 'a.conferido_por')
    .select(['a.id', 'a.item_id', 'a.categoria', 'a.quota_numero', 'a.nome', 'a.tipo', 'a.tamanho', 'a.antivirus', 'a.conferencia', 'a.motivo_recusa',
      'c.nome as conferido_por', 'a.sensivel', 'a.origem', 'e.nome as enviado_por', 'a.substituido_em', 'a.created_at'])
    .where('a.declaracao_id', '=', declaracaoId)
    .where('a.situacao', '=', 'disponivel')
    .where('a.excluido_em', 'is', null)
    .orderBy('a.created_at')
    .execute();
  return linhas
    .filter((a) => pode(quem.acesso, moduloDe(a.categoria), 'ver'))
    .map((a) => {
      const restrito = a.sensivel && !podeVerSensivel(quem);
      return { ...a, restrito, ...(restrito ? { nome: 'Documento restrito', motivo_recusa: null } : {}) };
    });
}

/** Arquivo que vale, com a permissão da ação e o sigilo conferidos. */
async function arquivoPara(quem: Quem, declaracaoId: string, arquivoId: string, acao: 'ver' | 'editar' | 'excluir') {
  const a = await db
    .selectFrom('irpf_arquivos')
    .selectAll()
    .where('id', '=', arquivoId)
    .where('declaracao_id', '=', declaracaoId)
    .where('situacao', '=', 'disponivel')
    .where('excluido_em', 'is', null)
    .executeTakeFirst();
  if (!a) throw NotFound('Arquivo não encontrado');
  if (!pode(quem.acesso, moduloDe(a.categoria), acao)) throw Forbidden();
  if (a.sensivel && !podeVerSensivel(quem)) throw Forbidden('Este documento é restrito.');
  return a;
}

/** Endereço de 2 minutos. O registro de quem abriu vem antes: se ele falhar, nada é aberto. */
export async function abrirArquivo(quem: Quem, declaracaoId: string, arquivoId: string, ip: string | undefined) {
  const a = await arquivoPara(quem, declaracaoId, arquivoId, 'ver');
  const url = await urlDeLeitura(a.chave, a.nome, a.tipo, INLINE.has(a.tipo));
  await db.insertInto('irpf_acessos').values({ arquivo_id: a.id, ator: 'usuario', usuario_id: quem.usuario.id, ip }).execute();
  return { url };
}

/** O cliente só abre o que é para ele: recibo, declaração e guias. */
export const VISIVEIS_AO_CLIENTE = ['recibo', 'declaracao', 'darf'] as const;

export async function abrirArquivoDoCliente(declaracaoId: string, arquivoId: string, ip: string | undefined) {
  const a = await db
    .selectFrom('irpf_arquivos')
    .select(['id', 'chave', 'nome', 'tipo'])
    .where('id', '=', arquivoId)
    .where('declaracao_id', '=', declaracaoId)
    .where('categoria', 'in', VISIVEIS_AO_CLIENTE)
    .where('situacao', '=', 'disponivel')
    .where('excluido_em', 'is', null)
    .where('substituido_em', 'is', null)
    .executeTakeFirst();
  if (!a) throw NotFound('Arquivo não encontrado');
  const url = await urlDeLeitura(a.chave, a.nome, a.tipo, INLINE.has(a.tipo));
  await db.insertInto('irpf_acessos').values({ arquivo_id: a.id, ator: 'cliente', ip }).execute();
  return { url };
}

export const conferenciaSchema = z
  .object({ conferencia: z.enum(['aprovado', 'recusado', 'aguardando']), motivo: z.string().trim().max(500).nullish() })
  .refine((c) => c.conferencia !== 'recusado' || c.motivo, { path: ['motivo'], message: 'Informe o motivo da recusa' });

export async function conferir(quem: Quem, declaracaoId: string, arquivoId: string, input: z.infer<typeof conferenciaSchema>) {
  const a = await arquivoPara(quem, declaracaoId, arquivoId, 'editar');
  if (a.categoria !== 'documento') throw BadRequest('Só documentos do checklist passam por conferência.');
  await alterarDeclaracao(quem.usuario, declaracaoId, null, async (trx) => {
    const conferido = input.conferencia !== 'aguardando';
    const r = await trx
      .updateTable('irpf_arquivos')
      .set({
        conferencia: input.conferencia, motivo_recusa: input.conferencia === 'recusado' ? input.motivo : null,
        conferido_por: conferido ? quem.usuario.id : null, conferido_em: conferido ? new Date() : null,
      })
      .where('id', '=', a.id)
      .where('excluido_em', 'is', null)
      .where('substituido_em', 'is', null)
      .executeTakeFirst();
    if (!r.numUpdatedRows) throw BadRequest('Este arquivo já foi substituído. Recarregue a página.');
    await recalcularItem(trx, a.item_id!);
    return { historico: `Documento do checklist: arquivo ${{ aprovado: 'aprovado', recusado: 'recusado', aguardando: 'voltou para conferência' }[input.conferencia]}`, modulo: 'irpf.documentos' };
  });
}

/** Tira da tela. O conteúdo continua guardado. */
export async function excluirArquivo(quem: Quem, declaracaoId: string, arquivoId: string) {
  const a = await arquivoPara(quem, declaracaoId, arquivoId, 'excluir');
  await alterarDeclaracao(quem.usuario, declaracaoId, null, async (trx) => {
    await trx.updateTable('irpf_arquivos').set({ excluido_em: new Date(), excluido_por: quem.usuario.id }).where('id', '=', a.id).execute();
    if (a.item_id) await recalcularItem(trx, a.item_id);
    return { historico: `${NOME_CATEGORIA[a.categoria]}: arquivo excluído`, modulo: moduloDe(a.categoria) };
  });
}
