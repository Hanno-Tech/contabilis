import type { Relatorio, RelatorioResumo } from '../types';
import type {
  Alerta, AlteracaoIrpf, Arquivo, PainelIrpf, PortalDaDeclaracao, ResultadoCarga, Cartao, ConfiguracoesIrpf, Contribuinte, ContribuinteItem, Declaracao, OpcoesIrpf, RegistroHistorico,
} from '../types-irpf';
import { api } from './client';

const ler = async <T>(url: string, params?: object) => (await api.get<T>(`/irpf${url}`, { params })).data;

type Metodo = 'post' | 'put' | 'patch' | 'delete';
const enviar = async <T>(metodo: Metodo, url: string, corpo?: object) =>
  (await api.request<T>({ method: metodo, url: `/irpf${url}`, data: corpo })).data;

export const fetchOpcoesIrpf = () => ler<OpcoesIrpf>('/opcoes');
export const fetchAlertas = () => ler<Alerta[]>('/alertas');
export const fetchQuadro = (exercicio: number) => ler<Cartao[]>('/quadro', { exercicio });
export const fetchLixeira = () => ler<Cartao[]>('/lixeira');
export const fetchDeclaracao = (id: string) => ler<Declaracao>(`/declaracoes/${id}`);
export const fetchHistoricoDeclaracao = (id: string) => ler<RegistroHistorico[]>(`/declaracoes/${id}/historico`);

export const criarDeclaracao = (corpo: object) => enviar<{ id: string }>('post', '/declaracoes', corpo);
export const abrirRetificadora = (id: string, corpo: object) => enviar<{ id: string }>('post', `/declaracoes/${id}/retificadora`, corpo);
export const excluirDeclaracao = (id: string) => enviar<void>('delete', `/declaracoes/${id}`);
export const restaurarDeclaracao = (id: string) => enviar<void>('post', `/declaracoes/${id}/restaurar`);
/** Demais ações: todas devolvem a declaração como ficou. */
export const agirNaDeclaracao = (id: string, metodo: Metodo, caminho: string, corpo?: object) =>
  enviar<Declaracao>(metodo, `/declaracoes/${id}${caminho}`, corpo);

/** Por POST: a busca pode ter CPF, e endereço fica em log. */
export const buscarContribuintes = (q: string, inativos = false) =>
  enviar<ContribuinteItem[]>('post', '/contribuintes/busca', { q, inativos });
export const fetchContribuinte = (id: string) => ler<Contribuinte>(`/contribuintes/${id}`);
export const criarContribuinte = (corpo: object) => enviar<{ id: string }>('post', '/contribuintes', corpo);
export const excluirContribuinte = (id: string) => enviar<void>('delete', `/contribuintes/${id}`);
export const agirNoContribuinte = (id: string, metodo: Metodo, caminho: string, corpo?: object) =>
  enviar<Contribuinte>(metodo, `/contribuintes/${id}${caminho}`, corpo);

export const fetchConfiguracoesIrpf = () => ler<ConfiguracoesIrpf>('/configuracoes');
export const salvarConfiguracao = (metodo: 'post' | 'put' | 'delete', caminho: string, corpo?: object) =>
  enviar<ConfiguracoesIrpf>(metodo, `/configuracoes${caminho}`, corpo);

export const fetchPainelIrpf = (exercicio: number) => ler<PainelIrpf>('/painel', { exercicio });
export const listRelatoriosIrpf = () => ler<RelatorioResumo[]>('/relatorios');
export const fetchRelatorioIrpf = (chave: string, exercicio: number) => ler<Relatorio>(`/relatorios/${chave}`, { exercicio });
export const fetchAlteracoesIrpf = (q: string) => ler<AlteracaoIrpf[]>('/alteracoes', { q: q || undefined });
export const importarContribuintes = (corpo: object) => enviar<ResultadoCarga>('post', '/contribuintes/importar', corpo);
export const criarDeclaracoesEmLote = (corpo: object) =>
  enviar<{ criadas: number; ignoradas: { nome: string; motivo: string }[] }>('post', '/declaracoes/lote', corpo);

// ------------------------------------------------------------------- Arquivos
export const fetchArquivos = (id: string) => ler<Arquivo[]>(`/declaracoes/${id}/arquivos`);
export const iniciarEnvio = (id: string, corpo: object) => enviar<EnvioIniciado>('post', `/declaracoes/${id}/arquivos`, corpo);
export const linkDoArquivo = async (id: string, arquivoId: string) =>
  (await enviar<{ url: string }>('post', `/declaracoes/${id}/arquivos/${arquivoId}/link`)).url;

/** Endereço assinado para o navegador gravar direto no armazenamento. */
export interface EnvioIniciado {
  id: string;
  url: string;
  headers: Record<string, string>;
}

// -------------------------------------------------------------- Acesso do cliente
export const fetchPortal = (id: string) => ler<PortalDaDeclaracao>(`/declaracoes/${id}/portal`);
export const agirNoPortal = (id: string, metodo: 'post' | 'delete', caminho: string, corpo?: object) =>
  enviar<PortalDaDeclaracao>(metodo, `/declaracoes/${id}${caminho}`, corpo);
export const enderecoDoPortal = async (id: string) =>
  (await enviar<{ url: string | null }>('post', `/declaracoes/${id}/portal/endereco`)).url;
