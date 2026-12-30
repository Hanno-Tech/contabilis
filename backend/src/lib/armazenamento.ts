import { AwsV4Signer } from 'aws4fetch';
import { AppError } from './errors.js';

/**
 * Armazenamento de arquivos com a API do S3: Cloudflare R2 em produção, MinIO
 * no computador de quem desenvolve. O bucket é privado; quem envia ou abre usa
 * um endereço assinado, de vida curta, e o conteúdo não passa pela API.
 *
 * A configuração é lida a cada uso, e a falta dela só afeta as rotas de arquivo:
 * o resto do sistema segue no ar.
 */
function config() {
  const { R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!R2_ENDPOINT || !R2_BUCKET || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    throw new AppError(503, 'O armazenamento de arquivos ainda não foi configurado.', 'ARMAZENAMENTO_NAO_CONFIGURADO');
  }
  return { base: `${R2_ENDPOINT.replace(/\/$/, '')}/${R2_BUCKET}`, accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY };
}

async function assinar(
  method: 'GET' | 'PUT' | 'HEAD' | 'DELETE',
  chave: string,
  { segundos = 60, headers = {}, params = {} }: { segundos?: number; headers?: Record<string, string>; params?: Record<string, string> } = {},
): Promise<string> {
  const { base, ...credenciais } = config();
  const url = new URL(chave ? `${base}/${chave}` : base);
  for (const [k, v] of Object.entries({ ...params, 'X-Amz-Expires': String(segundos) })) url.searchParams.set(k, v);
  const { url: assinada } = await new AwsV4Signer({
    ...credenciais, method, url: url.toString(), headers, service: 's3', region: 'auto', signQuery: true, allHeaders: true,
  }).sign();
  return assinada.toString();
}

/**
 * Endereço para o navegador gravar o arquivo. Tipo e tamanho vão assinados, e
 * `If-None-Match: *` impede sobrescrever: o endereço serve para um envio só.
 */
export async function urlDeEnvio(chave: string, tipo: string, tamanho: number) {
  const headers = { 'content-type': tipo, 'if-none-match': '*' };
  const url = await assinar('PUT', chave, { segundos: 600, headers: { ...headers, 'content-length': String(tamanho) } });
  return { url, headers };
}

/** Endereço para abrir. `inline` mostra no navegador; senão, baixa com o nome dado. */
export const urlDeLeitura = (chave: string, nome: string, tipo: string, inline: boolean) =>
  assinar('GET', chave, {
    segundos: 120,
    params: {
      'response-content-type': tipo,
      'response-content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(nome)}`,
    },
  });

async function pedir(metodo: 'GET' | 'HEAD' | 'DELETE' | 'PUT', chave: string, headers: Record<string, string> = {}): Promise<Response> {
  try {
    return await fetch(await assinar(metodo, chave), { method: metodo, headers, signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(502, 'O armazenamento de arquivos não respondeu. Tente de novo.', 'ARMAZENAMENTO_FORA');
  }
}

/** Tamanho do objeto gravado, ou `null` se não existe. */
export async function tamanhoGravado(chave: string): Promise<number | null> {
  const res = await pedir('HEAD', chave);
  if (res.status === 404) return null;
  if (!res.ok) throw new AppError(502, 'O armazenamento de arquivos recusou a consulta.', 'ARMAZENAMENTO_FORA');
  return Number(res.headers.get('content-length'));
}

/** Conteúdo do objeto; com `ate`, só os primeiros bytes. */
export async function lerObjeto(chave: string, ate?: number): Promise<Buffer> {
  const res = await pedir('GET', chave, ate ? { range: `bytes=0-${ate - 1}` } : {});
  if (!res.ok) throw new AppError(502, 'O armazenamento de arquivos recusou a leitura.', 'ARMAZENAMENTO_FORA');
  return Buffer.from(await res.arrayBuffer());
}

export async function apagarObjeto(chave: string): Promise<void> {
  await pedir('DELETE', chave);
}

/** Cria o bucket se faltar. Só para o ambiente local; no R2 ele é criado no painel. */
export async function prepararBucket(): Promise<void> {
  const res = await pedir('PUT', '');
  if (!res.ok && res.status !== 409) throw new Error(`Não foi possível criar o bucket (${res.status}).`);
}
