import type { EnvioIniciado } from '../api/irpf';

/** Para o seletor de arquivos do navegador. */
export const ACEITA = '.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif';
export const ACEITA_RECEITA = `${ACEITA},.dec,.rec,.dbk,.bak`;
const MAXIMO = 25 * 1024 * 1024;

const POR_EXTENSAO: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heic',
};

/** Falha explicada ao usuário. */
export class ErroEnvio extends Error {}

/**
 * Envia um arquivo em três passos: pede o endereço, grava direto no
 * armazenamento e pede a conferência do que chegou.
 */
export async function enviarArquivo<T>(
  arquivo: File,
  dados: object,
  iniciar: (corpo: object) => Promise<EnvioIniciado>,
  concluir: (id: string) => Promise<T>,
): Promise<T> {
  if (arquivo.size === 0) throw new ErroEnvio(`"${arquivo.name}" está vazio.`);
  if (arquivo.size > MAXIMO) throw new ErroEnvio(`"${arquivo.name}" passa de 25 MB.`);
  // Alguns navegadores não informam o tipo (HEIC, por exemplo).
  const tipo = arquivo.type || POR_EXTENSAO[arquivo.name.split('.').pop()!.toLowerCase()] || 'application/octet-stream';
  const envio = await iniciar({ ...dados, nome: arquivo.name, tipo, tamanho: arquivo.size });
  let res: Response;
  try {
    res = await fetch(envio.url, { method: 'PUT', headers: envio.headers, body: arquivo });
  } catch {
    throw new ErroEnvio(`Não foi possível enviar "${arquivo.name}". Confira a internet e tente de novo.`);
  }
  if (!res.ok) throw new ErroEnvio(`"${arquivo.name}" não foi aceito. Tente enviar de novo.`);
  return concluir(envio.id);
}

export const tamanhoLegivel = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);

/**
 * Abre o arquivo em outra aba. A aba é aberta antes de pedir o endereço: depois
 * de uma espera, o navegador a bloquearia como pop-up.
 */
export async function abrirEmNovaAba(obterUrl: () => Promise<string>): Promise<void> {
  const aba = window.open('', '_blank');
  try {
    const url = await obterUrl();
    if (aba) {
      aba.opener = null;
      aba.location.replace(url);
    } else {
      window.location.assign(url);
    }
  } catch (err) {
    aba?.close();
    throw err;
  }
}
