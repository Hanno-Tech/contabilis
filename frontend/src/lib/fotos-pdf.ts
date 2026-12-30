/**
 * Junta fotos em um PDF, uma por página, no próprio aparelho do cliente. As
 * fotos são reduzidas antes: a de um celular tem vários MB, e para ler um
 * documento basta bem menos.
 */
const LADO_MAXIMO = 2000;
const A4 = { menor: 595, maior: 842 }; // pontos
const MARGEM = 18;

interface Pagina {
  jpeg: Uint8Array;
  largura: number;
  altura: number;
}

/** Lança se o navegador não souber abrir a imagem (HEIC, fora do iPhone). */
async function reduzir(foto: Blob): Promise<Pagina> {
  const bitmap = await createImageBitmap(foto, { imageOrientation: 'from-image' });
  const escala = Math.min(1, LADO_MAXIMO / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * escala));
  canvas.height = Math.max(1, Math.round(bitmap.height * escala));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff'; // PNG transparente sairia com fundo preto
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.82));
  if (!blob) throw new Error('imagem não convertida');
  return { jpeg: new Uint8Array(await blob.arrayBuffer()), largura: canvas.width, altura: canvas.height };
}

/** O navegador consegue mostrar (e portanto converter) esta imagem? */
export async function abreImagem(foto: Blob): Promise<boolean> {
  try {
    (await createImageBitmap(foto)).close();
    return true;
  } catch {
    return false;
  }
}

/** PDF mínimo: cada página tem uma imagem JPEG centralizada numa folha A4. */
export function montarPdf(paginas: Pagina[]): Blob {
  const texto = new TextEncoder();
  const partes: Uint8Array[] = [];
  const posicoes: number[] = [];
  let tamanho = 0;
  const por = (p: string | Uint8Array) => {
    const b = typeof p === 'string' ? texto.encode(p) : p;
    partes.push(b);
    tamanho += b.length;
  };
  const objeto = (n: number, corpo: () => void) => {
    posicoes[n] = tamanho;
    por(`${n} 0 obj\n`);
    corpo();
    por('\nendobj\n');
  };

  por('%PDF-1.4\n');
  objeto(1, () => por('<</Type/Catalog/Pages 2 0 R>>'));
  objeto(2, () => por(`<</Type/Pages/Count ${paginas.length}/Kids[${paginas.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  paginas.forEach((p, i) => {
    const n = 3 + i * 3;
    const deitada = p.largura > p.altura;
    const [w, h] = deitada ? [A4.maior, A4.menor] : [A4.menor, A4.maior];
    const escala = Math.min((w - 2 * MARGEM) / p.largura, (h - 2 * MARGEM) / p.altura);
    const [iw, ih] = [p.largura * escala, p.altura * escala];
    const desenho = `q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${((w - iw) / 2).toFixed(2)} ${((h - ih) / 2).toFixed(2)} cm /F Do Q`;
    objeto(n, () => por(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</F ${n + 1} 0 R>>>>/Contents ${n + 2} 0 R>>`));
    objeto(n + 1, () => {
      por(`<</Type/XObject/Subtype/Image/Width ${p.largura}/Height ${p.altura}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.jpeg.length}>>\nstream\n`);
      por(p.jpeg);
      por('\nendstream');
    });
    objeto(n + 2, () => por(`<</Length ${desenho.length}>>\nstream\n${desenho}\nendstream`));
  });
  const inicio = tamanho;
  const total = 3 + paginas.length * 3;
  por(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let n = 1; n < total; n++) por(`${String(posicoes[n]).padStart(10, '0')} 00000 n \n`);
  por(`trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${inicio}\n%%EOF`);
  return new Blob(partes as BlobPart[], { type: 'application/pdf' });
}

export async function juntarFotos(fotos: File[], titulo: string): Promise<File> {
  const paginas: Pagina[] = [];
  for (const f of fotos) paginas.push(await reduzir(f)); // uma por vez: várias fotos grandes juntas esgotam a memória do celular
  const nome = titulo.replace(/[\\/:*?"<>|]/g, ' ').trim();
  return new File([montarPdf(paginas)], `${nome}${fotos.length > 1 ? ` (${fotos.length} páginas)` : ''}.pdf`, { type: 'application/pdf' });
}
