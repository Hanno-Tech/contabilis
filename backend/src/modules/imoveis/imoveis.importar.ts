import { z } from 'zod';
import { db } from '../../db/index.js';
import { CAMPOS_IMOVEL, CAMPOS_IMOVEL_NUMERICOS } from '../contabil/contabil.campos.js';
import { SITUACOES_IMOVEL, type ImovelInput } from './imoveis.schema.js';
import * as repo from './imoveis.repository.js';
import * as exercicios from '../patrimonio/exercicios.repository.js';
import type { Exercicio } from '../patrimonio/exercicios.repository.js';

/** Máximo de linhas por requisição (o front envia a planilha em lotes). */
export const MAX_LINHAS_IMPORTACAO = 300;

export const importarSchema = z.object({
  linhas: z
    .array(
      z.object({
        /** Linha na planilha, para apontar erros. */
        linha: z.number().int().positive(),
        cliente: z.union([z.string(), z.number()]).nullable().optional(),
        numero_ordem: z.union([z.string(), z.number()]).nullable().optional(),
        campos: z.record(z.union([z.string(), z.number()]).nullable()),
      }),
    )
    .min(1)
    .max(MAX_LINHAS_IMPORTACAO),
});
export type ImportarInput = z.infer<typeof importarSchema>;

export interface ResultadoImportacao {
  criados: number;
  atualizados: number;
  /** Linhas que já estavam idênticas ao cadastro. */
  semAlteracao: number;
  erros: { linha: number; mensagem: string }[];
}

const SIM_NAO = ['Sim', 'Não'];
/** Campos com lista fechada de opções (o que não for reconhecido é recusado). */
const OPCOES: Record<string, readonly string[]> = {
  tipo: ['Urbano', 'Rural'],
  forma_aquisicao: ['Integralização', 'Compra', 'Recebido em doação'],
  utilizacao: ['Investimento', 'Em estoque para venda', 'Locado', 'Em processo de loteamento', 'Verificar'],
  grupo_contabilizado: ['Imobilizado', 'Estoque'],
  situacao: SITUACOES_IMOVEL,
  ...Object.fromEntries(
    CAMPOS_IMOVEL.filter((c) => c.label.endsWith('?')).map((c) => [c.key, SIM_NAO]),
  ),
};

const semAcento = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

const ALIAS_SIM_NAO: Record<string, string> = { s: 'Sim', sim: 'Sim', n: 'Não', nao: 'Não' };

function vazio(v: unknown): boolean {
  return v === null || v === undefined || String(v).trim() === '';
}

function lerNumero(v: string | number): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = v.replace(/R\$/gi, '').replace(/\s/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return s !== '' && Number.isFinite(n) ? n : null;
}

/** Converte o valor da célula para o do campo; lança Error com a mensagem do problema. */
function normalizar(key: string, rotulo: string, v: string | number): string | number {
  if (CAMPOS_IMOVEL_NUMERICOS.has(key)) {
    const n = lerNumero(v);
    if (n === null) throw new Error(`${rotulo}: "${v}" não é um número válido`);
    if (n < 0) throw new Error(`${rotulo}: não pode ser negativo`);
    return n;
  }
  const texto = String(v).trim();
  const opcoes = OPCOES[key];
  if (!opcoes) return texto;
  const chave = semAcento(texto);
  const achada =
    opcoes.find((o) => semAcento(o) === chave) ??
    (opcoes === SIM_NAO ? ALIAS_SIM_NAO[chave] : undefined);
  if (!achada) throw new Error(`${rotulo}: "${texto}" não é uma opção válida (${opcoes.join(', ')})`);
  return achada;
}

type ClienteRef = { id: string; codigo: number; nome: string; cnpj: string | null };

function indexarClientes(clientes: ClienteRef[]) {
  const porCodigo = new Map<string, ClienteRef>();
  const porCnpj = new Map<string, ClienteRef>();
  const porNome = new Map<string, ClienteRef[]>();
  for (const c of clientes) {
    porCodigo.set(String(c.codigo), c);
    const cnpj = (c.cnpj ?? '').replace(/\D/g, '');
    if (cnpj) porCnpj.set(cnpj, c);
    const nome = semAcento(c.nome);
    porNome.set(nome, [...(porNome.get(nome) ?? []), c]);
  }
  return (ref: string): ClienteRef => {
    const texto = ref.trim();
    const digitos = texto.replace(/\D/g, '');
    const achado =
      (/^\d+$/.test(texto) ? porCodigo.get(String(Number(texto))) : undefined) ??
      (digitos.length >= 11 ? porCnpj.get(digitos) : undefined);
    if (achado) return achado;
    const nomes = porNome.get(semAcento(texto));
    if (nomes?.length === 1) return nomes[0];
    if (nomes && nomes.length > 1) throw new Error(`Cliente "${texto}": há mais de um com esse nome, use o código ou o CNPJ`);
    throw new Error(`Cliente "${texto}" não encontrado`);
  };
}

/** Colunas da planilha que vão para o histórico anual, e não para o cadastro. */
const CAMPOS_ANO: Record<string, string> = {
  valor_venal: 'Valor venal',
  exercicio: 'Exercício do valor venal',
  aliquota: 'Alíquota do IPTU (%)',
};

interface DadosAno {
  ano: number;
  valorVenal: number | null;
  aliquota: number | null;
}

function lerDadosAno(campos: Record<string, string | number | null>): DadosAno | null {
  const ler = (key: string) => {
    const v = campos[key];
    if (vazio(v)) return null;
    const n = lerNumero(typeof v === 'string' ? v.replace('%', '') : v!);
    if (n === null || n < 0) throw new Error(`${CAMPOS_ANO[key]}: "${v}" não é um número válido`);
    return n;
  };
  const valorVenal = ler('valor_venal');
  const aliquota = ler('aliquota');
  const ano = ler('exercicio');
  if (valorVenal === null && aliquota === null) return null;
  if (ano !== null && (!Number.isInteger(ano) || ano < 1900 || ano > 2200)) {
    throw new Error(`Exercício "${campos.exercicio}" inválido`);
  }
  if (aliquota !== null && aliquota > 100) throw new Error('Alíquota acima de 100%');
  return { ano: ano ?? new Date().getFullYear(), valorVenal, aliquota };
}

/** Grava o valor venal/alíquota do ano; devolve null se nada mudou. */
async function gravarDadosAno(imovelId: string, dados: DadosAno) {
  const antes = await exercicios.obter(imovelId, dados.ano);
  const valorVenal = dados.valorVenal ?? antes?.valor_venal ?? null;
  if (valorVenal === null) throw new Error(`Informe o valor venal de ${dados.ano} junto com a alíquota`);
  const aliquota = dados.aliquota ?? antes?.aliquota ?? null;
  if (antes && antes.valor_venal === valorVenal && antes.aliquota === aliquota) return null;
  const mesmoVenal = antes?.valor_venal === valorVenal;
  await exercicios.salvar(imovelId, dados.ano, {
    valor_venal: valorVenal,
    aliquota,
    valor_iptu: antes?.valor_iptu_informado ?? null,
    indice: mesmoVenal ? antes.indice : null,
    origem: mesmoVenal ? antes.origem : 'manual',
  });
  return { ano: dados.ano, antes, depois: (await exercicios.obter(imovelId, dados.ano))! };
}

/**
 * Importa imóveis de uma planilha. O imóvel é identificado por cliente + nº de
 * ordem (ou, sem o número, pela matrícula): se já existe, é atualizado; senão,
 * criado. Células em branco não apagam o que já está cadastrado.
 */
export async function importarImoveis(
  entrada: ImportarInput,
  registrar: (acao: 'criou' | 'editou', antes: unknown, depois: unknown) => Promise<void>,
  registrarAno: (imovel: unknown, ano: number, antes: Exercicio | null, depois: Exercicio) => Promise<void>,
): Promise<ResultadoImportacao> {
  const clientes = await db.selectFrom('clientes').select(['id', 'codigo', 'nome', 'cnpj']).execute();
  const achaCliente = indexarClientes(clientes as ClienteRef[]);
  const rotuloDe = Object.fromEntries(CAMPOS_IMOVEL.map((c) => [c.key, c.label]));

  const res: ResultadoImportacao = { criados: 0, atualizados: 0, semAlteracao: 0, erros: [] };
  // Linhas já tratadas neste envio, para detectar repetição do mesmo imóvel.
  const vistos = new Set<string>();

  for (const l of entrada.linhas) {
    try {
      if (vazio(l.cliente)) throw new Error('Cliente não informado');
      const cliente = achaCliente(String(l.cliente));

      let numero: number | null = null;
      if (!vazio(l.numero_ordem)) {
        const n = lerNumero(l.numero_ordem!);
        if (n === null || !Number.isInteger(n) || n <= 0) {
          throw new Error(`Nº de ordem "${l.numero_ordem}" inválido`);
        }
        numero = n;
      }

      const valores: Record<string, string | number> = {};
      for (const [key, bruto] of Object.entries(l.campos)) {
        if (!(key in rotuloDe) || vazio(bruto)) continue;
        valores[key] = normalizar(key, rotuloDe[key], bruto!);
      }

      const dadosAno = lerDadosAno(l.campos);

      // Localiza o imóvel existente.
      let existente = numero
        ? await db
            .selectFrom('imoveis')
            .select('id')
            .where('cliente_id', '=', cliente.id)
            .where('numero_ordem', '=', numero)
            .executeTakeFirst()
        : undefined;
      if (!existente && !numero && typeof valores.matricula === 'string') {
        const mesmos = await db
          .selectFrom('imoveis')
          .select('id')
          .where('cliente_id', '=', cliente.id)
          .where('matricula', '=', valores.matricula)
          .execute();
        if (mesmos.length > 1) {
          throw new Error(`Há mais de um imóvel com a matrícula ${valores.matricula}; informe o nº de ordem`);
        }
        existente = mesmos[0];
      }

      const chaveLinha = existente ? `id:${existente.id}` : numero ? `${cliente.id}#${numero}` : null;
      if (chaveLinha) {
        if (vistos.has(chaveLinha)) throw new Error('Imóvel repetido na planilha (mesmo cliente e nº de ordem)');
        vistos.add(chaveLinha);
      }

      if (existente) {
        const antes = await repo.getImovel(existente.id);
        if (!antes) throw new Error('Imóvel não encontrado');
        const mudou = Object.entries(valores).some(([key, novo]) => {
          const atual = (antes as Record<string, unknown>)[key];
          if (atual === null || atual === undefined) return true;
          return CAMPOS_IMOVEL_NUMERICOS.has(key) ? Number(atual) !== novo : String(atual) !== novo;
        });
        if (!mudou) {
          const gravado = dadosAno ? await gravarDadosAno(antes.id, dadosAno) : null;
          if (gravado) {
            await registrarAno(antes, gravado.ano, gravado.antes, gravado.depois);
            res.atualizados += 1;
          } else res.semAlteracao += 1;
          continue;
        }
        const merged: Record<string, unknown> = { cliente_id: cliente.id, situacao: antes.situacao };
        for (const c of CAMPOS_IMOVEL) {
          merged[c.key] = c.key in valores ? valores[c.key] : (antes as Record<string, unknown>)[c.key];
        }
        merged.situacao = valores.situacao ?? antes.situacao;
        const nova = await repo.updateImovel(antes.id, antes.version, merged as ImovelInput, antes.numero_ordem);
        if (nova === null) throw new Error('Imóvel alterado por outro usuário durante a importação');
        const depois = await repo.getImovel(antes.id);
        await registrar('editou', antes, depois);
        const gravado = dadosAno ? await gravarDadosAno(antes.id, dadosAno) : null;
        if (gravado) await registrarAno(depois, gravado.ano, gravado.antes, gravado.depois);
        res.atualizados += 1;
      } else {
        if (dadosAno && dadosAno.valorVenal === null) {
          throw new Error(`Informe o valor venal de ${dadosAno.ano} junto com a alíquota`);
        }
        const input = { cliente_id: cliente.id, numero_ordem: numero, situacao: 'Ativo', ...valores } as ImovelInput;
        const id = await repo.createImovel(input);
        const depois = await repo.getImovel(id);
        await registrar('criou', null, depois);
        const gravado = dadosAno ? await gravarDadosAno(id, dadosAno) : null;
        if (gravado) await registrarAno(depois, gravado.ano, null, gravado.depois);
        res.criados += 1;
      }
    } catch (e) {
      res.erros.push({ linha: l.linha, mensagem: e instanceof Error ? e.message : 'Erro inesperado' });
    }
  }
  return res;
}
