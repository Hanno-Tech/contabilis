import axios from 'axios';
import type { ETAPA_CLIENTE, RESULTADO, SITUACAO_HONORARIO, SITUACAO_ITEM, SITUACAO_QUOTA } from '../lib/irpf';
import type { EnvioIniciado } from './irpf';

/**
 * API do portal do cliente. Cliente HTTP próprio: não leva o token da equipe
 * nem manda para o login dela quando a sessão acaba. A sessão é um cookie que
 * esta página não consegue ler.
 */
const http = axios.create({ baseURL: `${import.meta.env.VITE_API_URL || '/api'}/portal`, withCredentials: true });

export interface ItemPortal {
  id: string; titulo: string; orientacao: string | null; grupo: string; obrigatorio: boolean; dispensado: boolean;
  situacao: keyof typeof SITUACAO_ITEM; motivo: string | null; previsao: string | null;
  arquivos: { id: string; nome: string; conferencia: 'aguardando' | 'aprovado' | 'recusado'; motivo: string | null }[];
}
export interface ConteudoPortal {
  version: number; etapa: keyof typeof ETAPA_CLIENTE; encerrada: boolean; aceita_envio: boolean; itens: ItemPortal[];
  resultado: { tipo: keyof typeof RESULTADO; valor: number | null } | null;
  aprovada_em: string | null; pode_aprovar: boolean; transmitida_em: string | null;
  documentos: { id: string; categoria: 'recibo' | 'declaracao' | 'darf'; quota: number | null }[];
  quotas: { numero: number; vencimento: string; situacao: keyof typeof SITUACAO_QUOTA }[];
  honorario: { saldo: number; vencimento: string | null; situacao: keyof typeof SITUACAO_HONORARIO; pix: string | null } | null;
}
export interface PaginaPortal {
  nome: string; exercicio: number; sequencia: number;
  /** Termo a aceitar antes de ver o conteúdo. */
  termo: { versao: number; texto: string } | null;
  conteudo: ConteudoPortal | null;
}

const post = async <T>(url: string, corpo: object = {}) => (await http.post<T>(url, corpo)).data;

export const identificar = (token: string) => post<{ nome: string; email: string; exercicio: number }>('/identificar', { token });
export const pedirCodigo = (token: string) => post('/codigo', { token });
export const entrar = (token: string, codigo: string) => post('/sessao', { token, codigo });
export const sair = () => http.delete('/sessao');
export const fetchPagina = async () => (await http.get<PaginaPortal>('/declaracao')).data;
export const agirNoPortalCliente = (url: string, corpo?: object) => post<PaginaPortal>(url, corpo);
export const iniciarEnvioCliente = (corpo: object) => post<EnvioIniciado>('/arquivos', corpo);
export const linkDoCliente = async (id: string) => (await post<{ url: string }>(`/arquivos/${id}/link`)).url;
export const semSessao = (err: unknown) => axios.isAxiosError(err) && err.response?.status === 401;
