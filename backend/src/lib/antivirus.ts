import { connect } from 'node:net';

/**
 * Antivírus por clamd (`CLAMAV_HOST=host:porta`), protocolo INSTREAM.
 *
 * Sem configuração devolve `nao_verificado`, aceito só no que a própria equipe
 * envia. No portal do cliente ele é exigido, a não ser que
 * `PORTAL_SEM_ANTIVIRUS=true` diga o contrário (uso local).
 */
export const antivirusConfigurado = () => !!process.env.CLAMAV_HOST;
export const portalAceitaEnvio = () => antivirusConfigurado() || process.env.PORTAL_SEM_ANTIVIRUS === 'true';

export type Verificacao = 'limpo' | 'infectado' | 'nao_verificado';

/** Lança se o antivírus não responder: falha na verificação nunca libera o arquivo. */
export async function verificarVirus(conteudo: Buffer): Promise<Verificacao> {
  const destino = process.env.CLAMAV_HOST;
  if (!destino) return 'nao_verificado';
  const [host, porta = '3310'] = destino.split(':');
  const resposta = await new Promise<string>((ok, falha) => {
    const s = connect(Number(porta), host);
    let texto = '';
    s.setTimeout(20_000, () => s.destroy(new Error('antivírus: tempo esgotado')));
    s.on('error', falha);
    s.on('data', (d) => (texto += d.toString()));
    s.on('close', () => ok(texto));
    s.on('connect', () => {
      const tamanho = Buffer.alloc(4);
      s.write('zINSTREAM\0');
      for (let i = 0; i < conteudo.length; i += 65_536) {
        const parte = conteudo.subarray(i, i + 65_536);
        const n = Buffer.alloc(4);
        n.writeUInt32BE(parte.length);
        s.write(n);
        s.write(parte);
      }
      s.write(tamanho); // bloco vazio encerra o envio
    });
  });
  if (/FOUND/.test(resposta)) return 'infectado';
  if (/\bOK\b/.test(resposta)) return 'limpo';
  throw new Error('antivírus: resposta inesperada');
}
