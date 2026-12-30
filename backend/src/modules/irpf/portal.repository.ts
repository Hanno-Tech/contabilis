import { randomBytes, randomInt } from 'node:crypto';
import { sql } from 'kysely';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { portalAceitaEnvio } from '../../lib/antivirus.js';
import { enviarEmail, mascararEmail } from '../../lib/email.js';
import { AppError, BadRequest, NotFound, Unauthorized } from '../../lib/errors.js';
import { hoje } from '../../lib/hoje.js';
import { pixCopiaECola } from '../../lib/pix.js';
import { VISIVEIS_AO_CLIENTE } from './arquivos.repository.js';
import { hash } from './avisos.repository.js';
import { situacaoHonorario } from './declaracoes.repository.js';
import { alterarDeclaracao, CLIENTE } from './irpf.alcance.js';
import { dataOpcional, texto, versao, type EtapaCliente } from './irpf.dominio.js';

/**
 * Portal do cliente. O link leva à declaração, mas não basta: entrar pede um
 * código enviado ao e-mail já cadastrado pela equipe. Daí em diante vale a
 * sessão, e é dela — nunca do que o navegador mandar — que sai a declaração.
 */
const CODIGO_MIN = 10;
const TENTATIVAS = 5;
const CODIGOS_POR_HORA = 5;
export const SESSAO_HORAS = 4;

export const tokenSchema = z.object({ token: z.string().min(20).max(200) });
export const codigoSchema = tokenSchema.extend({ codigo: z.string().regex(/^\d{6}$/, 'O código tem 6 números') });

async function acharLink(token: string) {
  const link = await db
    .selectFrom('irpf_portal_links as l')
    .innerJoin('irpf_declaracoes as d', 'd.id', 'l.declaracao_id')
    .innerJoin('irpf_contribuintes as c', 'c.id', 'd.contribuinte_id')
    .select(['l.id', 'c.nome', 'c.email', 'd.exercicio'])
    .where('l.token_hash', '=', hash(token))
    .where('l.revogado_em', 'is', null)
    .where('l.expira_em', '>', new Date())
    .where('d.excluida_em', 'is', null)
    .executeTakeFirst();
  if (!link?.email) throw NotFound('Este link não vale mais. Peça um novo ao escritório.');
  return { ...link, email: link.email };
}

export async function identificar(token: string) {
  const l = await acharLink(token);
  return { nome: l.nome.split(' ')[0], email: mascararEmail(l.email), exercicio: l.exercicio };
}

export async function enviarCodigo(token: string) {
  const l = await acharLink(token);
  const codigo = String(randomInt(1_000_000)).padStart(6, '0');
  await db.transaction().execute(async (trx) => {
    await trx.selectFrom('irpf_portal_links').select('id').where('id', '=', l.id).forUpdate().execute();
    const recentes = await trx.selectFrom('irpf_portal_codigos').select('created_at').where('link_id', '=', l.id).where('created_at', '>', new Date(Date.now() - 3_600_000)).orderBy('created_at', 'desc').execute();
    if (recentes.length >= CODIGOS_POR_HORA) throw new AppError(429, 'Muitos códigos pedidos. Tente de novo daqui a uma hora.', 'RATE_LIMITED');
    if (recentes[0] && Date.now() - recentes[0].created_at.getTime() < 30_000) throw new AppError(429, 'Acabamos de enviar um código. Aguarde meio minuto para pedir outro.', 'RATE_LIMITED');
    await trx.insertInto('irpf_portal_codigos').values({ link_id: l.id, codigo_hash: hash(`${l.id}:${codigo}`), expira_em: new Date(Date.now() + CODIGO_MIN * 60_000) }).execute();
  });
  await enviarEmail({
    para: l.email,
    assunto: `Seu código de acesso: ${codigo}`,
    texto: `Use o código ${codigo} para entrar na sua página do Imposto de Renda. Ele vale por ${CODIGO_MIN} minutos.\n\nSe não foi você que pediu, ignore este e-mail.`,
  });
}

/** Confere o código mais recente e abre a sessão. Devolve o token dela. */
export async function abrirSessao(token: string, codigo: string): Promise<string> {
  const l = await acharLink(token);
  const sessao = randomBytes(32).toString('base64url');
  const erro = await db.transaction().execute(async (trx) => {
    const c = await trx.selectFrom('irpf_portal_codigos').selectAll().where('link_id', '=', l.id).orderBy('created_at', 'desc').limit(1).forUpdate().executeTakeFirst();
    if (!c || c.usado_em || c.expira_em < new Date() || c.tentativas >= TENTATIVAS) return 'Este código não vale mais. Peça outro.';
    if (c.codigo_hash !== hash(`${l.id}:${codigo}`)) {
      await trx.updateTable('irpf_portal_codigos').set({ tentativas: c.tentativas + 1 }).where('id', '=', c.id).execute();
      return 'Código incorreto.'; // devolvido, não lançado: lançar desfaria a contagem
    }
    await trx.updateTable('irpf_portal_codigos').set({ usado_em: new Date() }).where('id', '=', c.id).execute();
    await trx.insertInto('irpf_portal_sessoes').values({ token_hash: hash(sessao), link_id: l.id, expira_em: new Date(Date.now() + SESSAO_HORAS * 3_600_000) }).execute();
    await trx.updateTable('irpf_portal_links').set({ ultimo_acesso: new Date() }).where('id', '=', l.id).execute();
    return null;
  });
  if (erro) throw BadRequest(erro);
  return sessao;
}

/** Declaração da sessão. Link revogado ou declaração excluída encerram o acesso na hora. */
export async function declaracaoDaSessao(sessao: string): Promise<string> {
  const s = await db
    .selectFrom('irpf_portal_sessoes as s')
    .innerJoin('irpf_portal_links as l', 'l.id', 's.link_id')
    .innerJoin('irpf_declaracoes as d', 'd.id', 'l.declaracao_id')
    .select('d.id')
    .where('s.token_hash', '=', hash(sessao))
    .where('s.expira_em', '>', new Date())
    .where('l.revogado_em', 'is', null)
    .where('l.expira_em', '>', new Date())
    .where('d.excluida_em', 'is', null)
    .executeTakeFirst();
  if (!s) throw Unauthorized('Sua sessão terminou. Entre de novo.');
  return s.id;
}

export const encerrarSessao = (sessao: string) => db.deleteFrom('irpf_portal_sessoes').where('token_hash', '=', hash(sessao)).execute();

// -------------------------------------------------------------- O que ele vê

const ultimoTermo = () => db.selectFrom('irpf_termos').selectAll().orderBy('versao', 'desc').limit(1).executeTakeFirst();

/** Etapa pública: a da coluna; se for oculta, a última visível antes dela. */
async function etapaPublica(colunaId: string): Promise<EtapaCliente> {
  const colunas = await db.selectFrom('irpf_colunas').select(['id', 'etapa_cliente']).orderBy('ordem').execute();
  const i = colunas.findIndex((c) => c.id === colunaId);
  return colunas.slice(0, i + 1).reverse().find((c) => c.etapa_cliente)?.etapa_cliente ?? 'documentos';
}

async function carregar(id: string) {
  const d = await db
    .selectFrom('irpf_declaracoes as d')
    .innerJoin('irpf_contribuintes as c', 'c.id', 'd.contribuinte_id')
    .select(['d.coluna_id', 'd.exercicio', 'd.sequencia', 'd.resultado', 'd.resultado_valor', 'd.aprovada_cliente_em', 'd.transmitida_em', 'd.encerramento', 'd.version', 'c.nome'])
    .where('d.id', '=', id)
    .executeTakeFirstOrThrow();
  const [etapa, termo, aceite] = await Promise.all([
    etapaPublica(d.coluna_id),
    ultimoTermo(),
    db.selectFrom('irpf_termo_aceites').select((eb) => eb.fn.max('termo_versao').as('versao')).where('declaracao_id', '=', id).executeTakeFirst(),
  ]);
  const termoAceito = !!termo && aceite?.versao === termo.versao;
  return { ...d, etapa, termo, termoAceito, aberta: !d.encerramento && !d.transmitida_em };
}

export async function verDeclaracao(id: string) {
  const d = await carregar(id);
  const base = { nome: d.nome, exercicio: d.exercicio, sequencia: d.sequencia };
  // Sem aceitar o termo em vigor, só ele aparece.
  if (!d.termoAceito) return { ...base, termo: d.termo ? { versao: d.termo.versao, texto: d.termo.texto } : null, conteudo: null };

  const [itens, arquivos, quotas, h, config] = await Promise.all([
    db
      .selectFrom('irpf_checklist_itens')
      .select(['id', 'titulo', 'orientacao', 'grupo', 'obrigatorio', 'situacao', 'motivo', 'previsao', 'dispensa_motivo'])
      .where('declaracao_id', '=', id)
      .orderBy('ordem')
      .execute(),
    db
      .selectFrom('irpf_arquivos')
      .select(['id', 'item_id', 'categoria', 'quota_numero', 'nome', 'conferencia', 'motivo_recusa', 'created_at'])
      .where('declaracao_id', '=', id)
      .where('situacao', '=', 'disponivel')
      .where('excluido_em', 'is', null)
      .where('substituido_em', 'is', null)
      .orderBy('created_at')
      .execute(),
    db.selectFrom('irpf_quotas').select(['numero', 'vencimento', 'situacao']).where('declaracao_id', '=', id).where('situacao', '<>', 'cancelada').orderBy('numero').execute(),
    db
      .selectFrom('irpf_honorarios as h')
      .select(['h.valor', 'h.isento', 'h.vencimento', 'h.cliente_avisou_em',
        sql<string>`coalesce((select sum(r.valor) from irpf_honorario_recebimentos r where r.declaracao_id = h.declaracao_id and r.estornado_em is null), 0)`.as('recebido')])
      .where('h.declaracao_id', '=', id)
      .executeTakeFirst(),
    db.selectFrom('irpf_configuracao').select(['pix_chave', 'pix_nome', 'pix_cidade']).executeTakeFirstOrThrow(),
  ]);

  const mostraResultado = d.etapa === 'aprovacao' || d.etapa === 'transmitida';
  const oficiais = new Set<string>(VISIVEIS_AO_CLIENTE);
  const saldo = h && !h.isento ? Math.round((Number(h.valor) - Number(h.recebido)) * 100) / 100 : 0;
  return {
    ...base,
    termo: null,
    conteudo: {
      version: d.version,
      etapa: d.etapa,
      encerrada: !!d.encerramento,
      aceita_envio: d.aberta && portalAceitaEnvio(),
      itens: itens.map(({ dispensa_motivo, ...i }) => ({
        ...i,
        dispensado: !!dispensa_motivo,
        arquivos: arquivos.filter((a) => a.item_id === i.id).map((a) => ({ id: a.id, nome: a.nome, conferencia: a.conferencia, motivo: a.motivo_recusa })),
      })),
      resultado: mostraResultado && d.resultado ? { tipo: d.resultado, valor: d.resultado_valor === null ? null : Number(d.resultado_valor) } : null,
      aprovada_em: d.aprovada_cliente_em,
      pode_aprovar: d.aberta && d.etapa === 'aprovacao' && !d.aprovada_cliente_em,
      transmitida_em: d.transmitida_em,
      documentos: d.transmitida_em ? arquivos.filter((a) => oficiais.has(a.categoria)).map((a) => ({ id: a.id, categoria: a.categoria, quota: a.quota_numero })) : [],
      quotas: d.transmitida_em ? quotas : [],
      honorario:
        h && !h.isento
          ? {
              saldo, vencimento: h.vencimento,
              situacao: situacaoHonorario(Number(h.valor), false, Number(h.recebido), !!h.cliente_avisou_em),
              pix: saldo > 0 && config.pix_chave ? pixCopiaECola({ chave: config.pix_chave, nome: config.pix_nome!, cidade: config.pix_cidade!, valor: saldo }) : null,
            }
          : null,
    },
  };
}

// ------------------------------------------------------------ O que ele faz

export const termoSchema = z.object({ versao: z.number().int().positive() });

export async function aceitarTermo(id: string, versao: number, ip: string | undefined) {
  const termo = await ultimoTermo();
  if (termo?.versao !== versao) throw BadRequest('O termo foi atualizado. Recarregue a página para ler a nova versão.');
  await alterarDeclaracao(CLIENTE, id, null, async (trx) => {
    const r = await trx.insertInto('irpf_termo_aceites').values({ declaracao_id: id, termo_versao: versao, ip }).onConflict((oc) => oc.doNothing()).executeTakeFirst();
    return { historico: r.numInsertedOrUpdatedRows ? `Termo aceito (versão ${versao})` : [] };
  });
}

/** Termo aceito e declaração ainda aberta: vale para tudo que o cliente grava antes da entrega. */
export async function exigirAberta(id: string) {
  const d = await carregar(id);
  if (!d.termoAceito) throw BadRequest('Aceite o termo antes de continuar.');
  if (!d.aberta) throw BadRequest('Esta declaração não recebe mais alterações.');
  return d;
}

export async function exigirTermo(id: string) {
  if (!(await carregar(id)).termoAceito) throw BadRequest('Aceite o termo antes de continuar.');
}

export function exigirEnvioLiberado() {
  if (!portalAceitaEnvio()) throw new AppError(503, 'O envio por aqui está indisponível. Fale com o escritório.', 'PORTAL_SEM_ANTIVIRUS');
}

export const respostaItemSchema = z
  .object({ situacao: z.enum(['pendente', 'nao_se_aplica', 'indisponivel']), motivo: texto(300), previsao: dataOpcional })
  .refine((r) => r.situacao !== 'indisponivel' || r.motivo, { path: ['motivo'], message: 'Conte por que ainda não tem' });

/** "Não tenho" ou "ainda não tenho". Não mexe no que a equipe já conferiu. */
export async function responderItem(id: string, itemId: string, input: z.infer<typeof respostaItemSchema>) {
  await exigirAberta(id);
  await alterarDeclaracao(CLIENTE, id, null, async (trx) => {
    const item = await trx.selectFrom('irpf_checklist_itens').select(['situacao', 'version']).where('id', '=', itemId).where('declaracao_id', '=', id).executeTakeFirst();
    if (!item) throw NotFound('Documento não encontrado');
    if (!['pendente', 'nao_se_aplica', 'indisponivel'].includes(item.situacao)) throw BadRequest('Este documento já foi recebido.');
    const indisponivel = input.situacao === 'indisponivel';
    await trx
      .updateTable('irpf_checklist_itens')
      .set({ situacao: input.situacao, motivo: indisponivel ? input.motivo : null, previsao: indisponivel ? input.previsao : null, version: item.version + 1 })
      .where('id', '=', itemId)
      .execute();
    return { historico: { pendente: 'Resposta do cliente desfeita', nao_se_aplica: 'Cliente informou que um documento não se aplica', indisponivel: 'Cliente informou que ainda não tem um documento' }[input.situacao] };
  });
}

export const aprovarSchema = z.object({ version: versao });

export async function aprovarEntrega(id: string, version: number) {
  const d = await exigirAberta(id);
  if (d.etapa !== 'aprovacao') throw BadRequest('A declaração ainda não está pronta para aprovação.');
  if (d.version !== version) throw BadRequest('A declaração mudou enquanto você lia. Recarregue a página e confira de novo.');
  // Com a versão que estava na tela: aprova o que ele viu, não o que alguém acabou de mudar.
  await alterarDeclaracao(CLIENTE, id, version, async (trx) => {
    await trx.updateTable('irpf_declaracoes').set({ aprovada_cliente_em: hoje(), aprovada_canal: 'Portal', version: d.version + 1 }).where('id', '=', id).execute();
    return { historico: 'Entrega aprovada pelo cliente' };
  });
}
