import * as XLSX from 'xlsx';
import { QUADROS_IMOVEL } from './contabil-campos';

/** Linha da planilha já mapeada para as chaves do cadastro. */
export interface LinhaImportacao {
  linha: number;
  cliente: string | null;
  numero_ordem: string | number | null;
  campos: Record<string, string | number | null>;
}

export interface LeituraPlanilha {
  linhas: LinhaImportacao[];
  /** Colunas reconhecidas (rótulo do cabeçalho). */
  reconhecidas: string[];
  /** Colunas da planilha que não existem no cadastro e serão ignoradas. */
  ignoradas: string[];
  temCliente: boolean;
}

const COL_CLIENTE = 'Cliente (código, CNPJ ou nome)';
const COL_NUMERO = 'Nº de ordem';

const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\(r\$\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Colunas que vão para o histórico anual do valor venal. */
const CAMPOS_ANO = [
  { key: 'exercicio', label: 'Exercício do valor venal' },
  { key: 'valor_venal', label: 'Valor venal do imóvel na prefeitura (R$)' },
  { key: 'aliquota', label: 'Alíquota do IPTU (%)' },
];

const CAMPOS = [...QUADROS_IMOVEL.flatMap((q) => q.fields), ...CAMPOS_ANO];

/** Cabeçalho normalizado -> chave ('cliente' e 'numero_ordem' são especiais). */
const MAPA: Map<string, string> = new Map();
for (const c of CAMPOS) MAPA.set(norm(c.label), c.key);
const alias: Record<string, string> = {
  cliente: 'cliente',
  'cliente codigo cnpj ou nome': 'cliente',
  empresa: 'cliente',
  'razao social': 'cliente',
  'numero de ordem': 'numero_ordem',
  'n de ordem': 'numero_ordem',
  'n o de ordem': 'numero_ordem',
  'no de ordem': 'numero_ordem',
  'nº de ordem': 'numero_ordem',
  'nome do cartorio em que esta registrado': 'cartorio',
  'cod imovel reduzido prefeitura': 'codigo_prefeitura',
  'valor venal do imovel na prefeitura': 'valor_venal',
  'valor da integralizacao compra': 'valor_integralizacao',
  'indice da atualizacao do ano': 'indice_atualizacao',
  aliquota: 'aliquota',
  exercicio: 'exercicio',
  'valor venal': 'valor_venal',
  'aliquota do iptu': 'aliquota',
  'valor de aquisicao do imovel': 'valor_aquisicao',
  'situacao do imovel': 'situacao',
  'processo de transferencia do imovel para a holding totalmente finalizado': 'transferencia_finalizada',
  'documentos enviados para o ri para integralizacao': 'documentos_enviados_ri',
};
for (const [k, v] of Object.entries(alias)) MAPA.set(norm(k), v);

const rotuloDe = (key: string) => CAMPOS.find((c) => c.key === key)?.label ?? key;

/** Gera e baixa o modelo (.xlsx) com cabeçalhos, um exemplo e a aba de instruções. */
export function baixarModeloImoveis(): void {
  const cabecalho = [COL_CLIENTE, COL_NUMERO, ...CAMPOS.map((c) => c.label)];
  const exemplo: Record<string, string> = {
    tipo: 'Urbano',
    municipio: 'Caxias do Sul',
    matricula: '12345',
    forma_aquisicao: 'Integralização',
    utilizacao: 'Locado',
    itbi_isencao_obtida: 'Sim',
    valor_integralizacao: '300000,00',
    exercicio: String(new Date().getFullYear()),
    valor_venal: '350000,00',
    aliquota: '0,5',
    valor_aquisicao: '300000,00',
    contabilizado: 'Sim',
    grupo_contabilizado: 'Imobilizado',
    situacao: 'Ativo',
  };
  const linhaExemplo = [
    '1001',
    '1',
    ...CAMPOS.map((c) => exemplo[c.key] ?? ''),
  ];
  const ws = XLSX.utils.aoa_to_sheet([cabecalho, linhaExemplo]);
  ws['!cols'] = cabecalho.map((h) => ({ wch: Math.min(40, Math.max(14, h.length + 2)) }));
  ws['!freeze'] = { xSplit: 0, ySplit: 1 } as never;

  const instrucoes = [
    ['Como preencher'],
    ['• Cada linha é um imóvel. A linha 2 da aba "Imóveis" é só um exemplo — apague-a antes de importar.'],
    ['• Cliente: código, CNPJ ou nome exato do cliente já cadastrado (obrigatório).'],
    ['• Nº de ordem: identifica o imóvel dentro do cliente. Se já existir, o imóvel é ATUALIZADO; se não, é criado. Em branco, o sistema usa a matrícula para localizar o imóvel ou cria um novo com o próximo número.'],
    ['• Células em branco não apagam o que já está cadastrado.'],
    ['• Perguntas com "?": responda Sim ou Não.'],
    ['• Valores em reais: use o formato 1234,56 ou 1.234,56.'],
    ['• Valor venal e alíquota vão para o histórico do ano informado em "Exercício do valor venal" (em branco: ano atual).'],
    ['• Alíquota em %: digite 0,5 para 0,5% (célula comum, sem o formato de porcentagem do Excel).'],
    [],
    ['Opções aceitas'],
    ['Tipo do imóvel', 'Urbano, Rural'],
    ['Forma de aquisição', 'Integralização, Compra, Recebido em doação'],
    ['Utilização atual', 'Investimento, Em estoque para venda, Locado, Em processo de loteamento, Verificar'],
    ['Grupo em que foi contabilizado', 'Imobilizado, Estoque'],
    ['Situação', 'Ativo, Vendido, Transformado em Empreendimento Imobiliário, Permutado, Utilizado para Liquidação de Quotas, Devolvido ao Sócio por Redução de Capital Social'],
  ];
  const wi = XLSX.utils.aoa_to_sheet(instrucoes);
  wi['!cols'] = [{ wch: 34 }, { wch: 100 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Imóveis');
  XLSX.utils.book_append_sheet(wb, wi, 'Instruções');
  XLSX.writeFile(wb, 'modelo-importacao-imoveis.xlsx');
}

/** Lê a planilha (modelo ou a original do controle de imóveis) e mapeia as colunas. */
export async function lerPlanilhaImoveis(arquivo: File): Promise<LeituraPlanilha> {
  const wb = XLSX.read(await arquivo.arrayBuffer(), { type: 'array' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error('A planilha está vazia.');
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: false });

  // Linha de cabeçalho = a das 6 primeiras com mais colunas reconhecidas.
  let h = 0;
  let melhor = -1;
  rows.slice(0, 6).forEach((r, i) => {
    const n = r.filter((c) => MAPA.has(norm(c))).length;
    if (n > melhor) {
      melhor = n;
      h = i;
    }
  });
  if (melhor < 2) throw new Error('Não encontrei o cabeçalho da planilha. Use o modelo para importar.');

  // Coluna -> chave. Rótulos mesclados na linha de cima (ex.: "Número de ordem") também valem.
  const colunas: { idx: number; key: string; titulo: string }[] = [];
  const ignoradas: string[] = [];
  const largura = Math.max(...rows.slice(0, h + 1).map((r) => r.length));
  for (let idx = 0; idx < largura; idx++) {
    let key: string | undefined;
    let titulo = '';
    for (let r = h; r >= 0 && !key; r--) {
      const cel = rows[r]?.[idx];
      if (cel != null && MAPA.has(norm(cel))) {
        key = MAPA.get(norm(cel));
        titulo = String(cel).trim();
      }
    }
    if (key) colunas.push({ idx, key, titulo });
    else if (rows[h]?.[idx] != null && String(rows[h][idx]).trim()) ignoradas.push(String(rows[h][idx]).trim());
  }

  const temCliente = colunas.some((c) => c.key === 'cliente');
  const linhas: LinhaImportacao[] = [];
  rows.slice(h + 1).forEach((r, i) => {
    const l: LinhaImportacao = { linha: h + 2 + i, cliente: null, numero_ordem: null, campos: {} };
    let algum = false;
    for (const c of colunas) {
      const v = r[c.idx];
      if (v == null || String(v).trim() === '') continue;
      algum = true;
      const val = typeof v === 'number' ? v : String(v).trim();
      if (c.key === 'cliente') l.cliente = String(val);
      else if (c.key === 'numero_ordem') l.numero_ordem = val;
      else l.campos[c.key] = val;
    }
    if (algum) linhas.push(l);
  });

  return {
    linhas,
    reconhecidas: [...new Set(colunas.map((c) => (c.key === 'cliente' ? 'Cliente' : c.key === 'numero_ordem' ? 'Nº de ordem' : rotuloDe(c.key))))],
    ignoradas,
    temCliente,
  };
}
