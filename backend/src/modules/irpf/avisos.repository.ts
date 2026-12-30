import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { decrypt, encrypt } from '../../lib/crypto.js';
import { enviarEmail, mascararEmail } from '../../lib/email.js';
import { AppError, BadRequest } from '../../lib/errors.js';
import { logErro } from '../../lib/log.js';
import { alterarDeclaracao, type Autor } from './irpf.alcance.js';
import { TIPOS_AVISO, type TipoAviso } from './irpf.dominio.js';

// ------------------------------------------------------------- Link do cliente

const VALIDADE_DIAS = 180;
export const hash = (t: string) => createHash('sha256').update(t).digest('hex');

function enderecoDoApp(): string {
  const url = process.env.APP_URL;
  if (url) return url.replace(/\/$/, '');
  if (process.env.NODE_ENV === 'production') throw new AppError(503, 'O endereço do sistema (APP_URL) não foi configurado.', 'APP_URL_NAO_CONFIGURADA');
  return 'http://localhost:5173';
}

/** O token vai depois do `#`: o navegador não o manda ao servidor, então ele não fica em log. */
const enderecoDoCliente = (token: string) => `${enderecoDoApp()}/cliente#${token}`;

const linkAtivo = (declaracaoId: string) =>
  db
    .selectFrom('irpf_portal_links')
    .selectAll()
    .where('declaracao_id', '=', declaracaoId)
    .where('revogado_em', 'is', null)
    .where('expira_em', '>', new Date())
    .executeTakeFirst();

/** Cria um link novo; o anterior e as sessões abertas nele deixam de valer. */
export async function criarLink(autor: Autor, declaracaoId: string): Promise<string> {
  const { email } = await contato(declaracaoId);
  if (!email) throw BadRequest('Cadastre o e-mail do contribuinte: é para ele que vai o código de acesso.');
  const token = randomBytes(32).toString('base64url');
  const endereco = enderecoDoCliente(token);
  await alterarDeclaracao(autor, declaracaoId, null, async (trx) => {
    await trx.updateTable('irpf_portal_links').set({ revogado_em: new Date() }).where('declaracao_id', '=', declaracaoId).where('revogado_em', 'is', null).execute();
    await trx
      .insertInto('irpf_portal_links')
      .values({ declaracao_id: declaracaoId, token_hash: hash(token), token_cifrado: encrypt(token)!, criado_por: autor.id, expira_em: new Date(Date.now() + VALIDADE_DIAS * 86_400_000) })
      .execute();
    return { historico: 'Acesso do cliente liberado', modulo: 'irpf.portal' };
  });
  return endereco;
}

export async function revogarLink(autor: Autor, declaracaoId: string) {
  await alterarDeclaracao(autor, declaracaoId, null, async (trx) => {
    const r = await trx.updateTable('irpf_portal_links').set({ revogado_em: new Date() }).where('declaracao_id', '=', declaracaoId).where('revogado_em', 'is', null).executeTakeFirst();
    return { historico: r.numUpdatedRows ? 'Acesso do cliente encerrado' : [], modulo: 'irpf.portal' };
  });
}

/** Endereço do link em vigor, para a equipe copiar. */
export async function obterEndereco(declaracaoId: string): Promise<string | null> {
  const link = await linkAtivo(declaracaoId);
  const token = link && decrypt(link.token_cifrado);
  return token ? enderecoDoCliente(token) : null;
}

export async function situacaoDoPortal(declaracaoId: string) {
  const [link, c, aceite, emails] = await Promise.all([
    linkAtivo(declaracaoId),
    contato(declaracaoId),
    db.selectFrom('irpf_termo_aceites').select(['termo_versao', 'aceito_em']).where('declaracao_id', '=', declaracaoId).orderBy('termo_versao', 'desc').executeTakeFirst(),
    db.selectFrom('irpf_emails').select(['id', 'tipo', 'situacao', 'enviado_por', 'created_at']).where('declaracao_id', '=', declaracaoId).orderBy('id', 'desc').limit(50).execute(),
  ]);
  return {
    link: link ? { criado_em: link.created_at, expira_em: link.expira_em, ultimo_acesso: link.ultimo_acesso } : null,
    email: c.email && mascararEmail(c.email),
    aceite: aceite ?? null,
    emails,
  };
}

const contato = (declaracaoId: string) =>
  db
    .selectFrom('irpf_declaracoes as d')
    .innerJoin('irpf_contribuintes as c', 'c.id', 'd.contribuinte_id')
    .select(['c.nome', 'c.email', 'd.exercicio', 'd.encerramento', 'd.excluida_em', 'd.transmitida_em'])
    .where('d.id', '=', declaracaoId)
    .executeTakeFirstOrThrow();

// --------------------------------------------------------------------- Avisos

export const avisoSchema = z.object({ tipo: z.enum(TIPOS_AVISO) });

/** Sem dado fiscal na mensagem: o que é sigiloso fica dentro do portal. */
function redigir(tipo: TipoAviso, nome: string, exercicio: number, link: string, faltam: string[]) {
  const ola = `Olá, ${nome.split(' ')[0]}.`;
  const fim = `Acesse: ${link}\n\nPara entrar, enviaremos um código a este mesmo e-mail. Este link é só seu: não o encaminhe.\n\nNunca pedimos a sua senha do gov.br.`;
  const ir = `Imposto de Renda ${exercicio}`;
  switch (tipo) {
    case 'acesso':
      return { assunto: `${ir}: envie seus documentos`, texto: `${ola}\n\nCriamos uma página para você enviar os documentos e acompanhar a sua declaração do ${ir}.\n\n${fim}` };
    case 'pendencias':
      return { assunto: `${ir}: faltam documentos`, texto: `${ola}\n\nPara continuar a sua declaração, ainda precisamos de ${faltam.length} documento(s). A lista está na sua página.\n\n${fim}` };
    case 'aprovacao':
      return { assunto: `${ir}: confira e aprove`, texto: `${ola}\n\nA sua declaração está pronta. Confira o resultado e aprove para podermos entregar.\n\n${fim}` };
    case 'transmitida':
      return { assunto: `${ir}: declaração entregue`, texto: `${ola}\n\nA sua declaração foi entregue à Receita Federal. O recibo e as guias, quando houver, ficam na sua página.\n\n${fim}` };
    case 'honorario':
      return { assunto: `${ir}: honorários`, texto: `${ola}\n\nOs dados para o pagamento dos honorários estão na sua página.\n\n${fim}` };
  }
}

/** Manda o aviso, criando o link se ainda não houver, e registra se saiu ou falhou. */
export async function enviarAviso(autor: Autor, declaracaoId: string, tipo: TipoAviso): Promise<void> {
  const c = await contato(declaracaoId);
  if (!c.email) throw BadRequest('Cadastre o e-mail do contribuinte para enviar avisos.');
  if (c.encerramento) throw BadRequest('Esta declaração está encerrada.');
  const faltam = (
    await db
      .selectFrom('irpf_checklist_itens')
      .select('titulo')
      .where('declaracao_id', '=', declaracaoId)
      .where('situacao', 'in', ['pendente', 'recusado', 'indisponivel'])
      .where('dispensa_motivo', 'is', null)
      .execute()
  ).map((i) => i.titulo);
  if (tipo === 'pendencias' && faltam.length === 0) throw BadRequest('Não há documento pendente para cobrar.');

  const link = (await obterEndereco(declaracaoId)) ?? (await criarLink(autor, declaracaoId));
  let falha: unknown;
  try {
    await enviarEmail({ para: c.email, ...redigir(tipo, c.nome, c.exercicio, link, faltam) });
  } catch (err) {
    falha = err;
  }
  await db.insertInto('irpf_emails').values({ declaracao_id: declaracaoId, tipo, situacao: falha ? 'falhou' : 'enviado', enviado_por: autor.name }).execute();
  if (falha) {
    if (falha instanceof AppError) throw falha;
    // A mensagem do servidor de e-mail repete o endereço: vai só o código.
    logErro('[irpf] falha no envio de e-mail', new Error(String((falha as { code?: string }).code ?? 'desconhecida')));
    throw new AppError(502, 'O e-mail não pôde ser enviado. Tente de novo em alguns minutos.', 'EMAIL_FALHOU');
  }
}

/**
 * Aviso automático quando a etapa muda. Só para quem já tem o portal aberto, e
 * nunca atrapalha a mudança: se o e-mail falhar, fica registrado como falho.
 */
export async function avisarMudancaDeEtapa(declaracaoId: string, colunaAntes: string, colunaDepois: string): Promise<void> {
  if (colunaAntes === colunaDepois) return;
  try {
    const { avisos_automaticos } = await db.selectFrom('irpf_configuracao').select('avisos_automaticos').executeTakeFirstOrThrow();
    if (!avisos_automaticos || !(await linkAtivo(declaracaoId)) || !(await contato(declaracaoId)).email) return;
    const colunas = await db.selectFrom('irpf_colunas').select(['id', 'etapa_cliente']).where('id', 'in', [colunaAntes, colunaDepois]).execute();
    const de = colunas.find((c) => c.id === colunaAntes)?.etapa_cliente;
    const para = colunas.find((c) => c.id === colunaDepois)?.etapa_cliente;
    if (para !== de && (para === 'aprovacao' || para === 'transmitida')) await enviarAviso({ id: null, name: 'Aviso automático' }, declaracaoId, para);
  } catch (err) {
    if (!(err instanceof AppError)) logErro('[irpf] falha no aviso automático', err);
  }
}
