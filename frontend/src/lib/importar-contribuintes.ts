import * as XLSX from 'xlsx';

export interface LinhaContribuinte {
  linha: number;
  nome: string | null;
  cpf: string | null;
  data_nascimento: string | null;
  telefone: string | null;
  email: string | null;
  observacoes: string | null;
}
type Chave = Exclude<keyof LinhaContribuinte, 'linha'>;

const norm = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Cabeçalhos aceitos para cada campo. O primeiro é o do modelo. */
const COLUNAS: Record<Chave, string[]> = {
  nome: ['Nome', 'Nome completo', 'Contribuinte', 'Cliente'],
  cpf: ['CPF', 'CPF do contribuinte', 'Documento'],
  data_nascimento: ['Data de nascimento', 'Nascimento', 'Dt nascimento'],
  telefone: ['Telefone', 'WhatsApp', 'Celular', 'Telefone / WhatsApp', 'Fone'],
  email: ['E-mail', 'Email'],
  observacoes: ['Observações', 'Observação', 'Obs'],
};
const MAPA = new Map((Object.entries(COLUNAS) as [Chave, string[]][]).flatMap(([k, nomes]) => nomes.map((n) => [norm(n), k] as const)));

/** Data do Excel (número de série) ou texto dd/mm/aaaa -> ISO. O que não reconhece segue como está, e a API recusa. */
function paraIso(v: unknown): string | null {
  if (v === null || v === '') return null;
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86_400_000)).toISOString().slice(0, 10);
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(v).trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : String(v).trim();
}

export async function lerPlanilhaContribuintes(arquivo: File): Promise<{ linhas: LinhaContribuinte[]; ignoradas: string[] }> {
  const wb = XLSX.read(await arquivo.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = ws ? XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true }) : [];
  const h = rows.slice(0, 10).findIndex((r) => r.some((c) => MAPA.get(norm(c)) === 'cpf') && r.some((c) => MAPA.get(norm(c)) === 'nome'));
  if (h < 0) throw new Error('Não encontrei as colunas Nome e CPF. Use o modelo da planilha.');
  const colunas = new Map<Chave, number>();
  const ignoradas: string[] = [];
  rows[h].forEach((c, i) => {
    const k = MAPA.get(norm(c));
    if (k && !colunas.has(k)) colunas.set(k, i);
    else if (norm(c)) ignoradas.push(String(c).trim());
  });
  const linhas = rows.slice(h + 1).flatMap((r, i): LinhaContribuinte[] => {
    const ler = (k: Chave) => {
      const v = colunas.has(k) ? r[colunas.get(k)!] : null;
      return v === null || String(v).trim() === '' ? null : v;
    };
    if (!ler('nome') && !ler('cpf')) return [];
    const texto = (k: Chave) => (ler(k) === null ? null : String(ler(k)).trim());
    return [{ linha: h + 2 + i, nome: texto('nome'), cpf: texto('cpf'), data_nascimento: paraIso(ler('data_nascimento')), telefone: texto('telefone'), email: texto('email'), observacoes: texto('observacoes') }];
  });
  if (linhas.length === 0) throw new Error('A planilha não tem linhas preenchidas.');
  return { linhas, ignoradas };
}

export function baixarModeloContribuintes(): void {
  const ws = XLSX.utils.aoa_to_sheet([Object.values(COLUNAS).map((n) => n[0])]);
  ws['!cols'] = [32, 18, 20, 20, 32, 40].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Contribuintes');
  XLSX.writeFile(wb, 'modelo-contribuintes.xlsx');
}
