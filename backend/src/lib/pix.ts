/** Código "Pix copia e cola" (BR Code estático do Banco Central). */
const campo = (id: string, valor: string) => id + String(valor.length).padStart(2, '0') + valor;

/** Só letras, números e espaço, sem acento: o padrão não aceita o resto em todos os bancos. */
const limpo = (t: string, max: number) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]/g, '').trim().slice(0, max).toUpperCase();

/** CRC-16/CCITT-FALSE. */
export function crc16(texto: string): string {
  let crc = 0xffff;
  for (const b of Buffer.from(texto, 'utf8')) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function pixCopiaECola({ chave, nome, cidade, valor }: { chave: string; nome: string; cidade: string; valor: number }): string {
  const semCrc =
    campo('00', '01') +
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)) +
    campo('52', '0000') +
    campo('53', '986') +
    campo('54', valor.toFixed(2)) +
    campo('58', 'BR') +
    campo('59', limpo(nome, 25)) +
    campo('60', limpo(cidade, 15)) +
    campo('62', campo('05', '***')) +
    '6304';
  return semCrc + crc16(semCrc);
}
