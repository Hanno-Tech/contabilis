import { db } from '../../db/index.js';
import { diasEntre, hoje, somarDias } from '../../lib/hoje.js';
import { pode } from '../permissoes/permissoes.repository.js';
import { listarCartoes, type Cartao } from './declaracoes.repository.js';
import type { Quem } from './irpf.alcance.js';

/** Antecedência, em dias, com que cada coisa aparece. */
const AVISO_CURTO = 7;
const AVISO_AUTORIZACAO = 30;
const PARADA = 7;

export interface Alerta {
  tipo: 'intimacao' | 'malha' | 'atrasada' | 'prazo' | 'conferir' | 'pagamento' | 'quota' | 'autorizacao' | 'cobranca' | 'consulta' | 'parada' | 'honorario';
  titulo: string;
  nome: string;
  declaracao_id: string | null;
  contribuinte_id: string;
  exercicio: number | null;
  responsavel_nome: string | null;
  data: string | null;
  /** Dias até a data; negativo = vencido. */
  dias: number | null;
}

const ORDEM: Alerta['tipo'][] = ['intimacao', 'malha', 'atrasada', 'quota', 'prazo', 'conferir', 'pagamento', 'autorizacao', 'cobranca', 'consulta', 'honorario', 'parada'];

/** Tudo que pede atenção, de todos os exercícios, dentro do alcance de quem pede. */
export async function listarAlertas(quem: Quem): Promise<Alerta[]> {
  const dia = hoje();
  const alertas: Alerta[] = [];
  const cartoes = await listarCartoes(quem);
  const porId = new Map(cartoes.map((c) => [c.id, c]));
  const incluir = (c: Cartao, tipo: Alerta['tipo'], titulo: string, data: string | null) =>
    alertas.push({
      tipo, titulo, nome: c.nome, declaracao_id: c.id, contribuinte_id: c.contribuinte_id, exercicio: c.exercicio,
      responsavel_nome: c.responsavel_nome, data, dias: data && diasEntre(dia, data),
    } as Alerta);
  const ate = (dias: number) => somarDias(dia, dias);

  for (const c of cartoes) {
    if (c.receita_situacao === 'intimacao') incluir(c, 'intimacao', 'Intimação da Receita', c.receita_prazo);
    if (c.receita_situacao === 'com_pendencia') incluir(c, 'malha', 'Pendência na Receita (malha)', c.receita_prazo);
    if (c.receita_consulta && c.receita_consulta <= dia) incluir(c, 'consulta', 'Consultar de novo na Receita', c.receita_consulta);
    if (c.honorario && ['pendente', 'parcial'].includes(c.honorario.situacao) && c.honorario.vencimento && c.honorario.vencimento < dia && !c.encerramento) {
      incluir(c, 'honorario', 'Honorário vencido', c.honorario.vencimento);
    }
    if (c.honorario?.situacao === 'em_conferencia') incluir(c, 'pagamento', 'Cliente avisou que pagou: confirmar', null);
    if (c.encerramento || c.transmitida_em) continue;
    if (c.arquivos_a_conferir) incluir(c, 'conferir', `${c.arquivos_a_conferir} documento(s) a conferir`, null);
    if (c.atrasada) incluir(c, 'atrasada', 'Entrega atrasada', c.prazo_efetivo);
    else if (c.prazo_efetivo && c.prazo_efetivo <= ate(AVISO_CURTO)) incluir(c, 'prazo', 'Prazo de entrega próximo', c.prazo_efetivo);
    if (c.proxima_cobranca && c.proxima_cobranca <= dia) incluir(c, 'cobranca', 'Cobrar documentos do cliente', c.proxima_cobranca);
    if (c.dias_na_etapa >= PARADA) incluir(c, 'parada', `Parada há ${c.dias_na_etapa} dias na mesma etapa`, null);
  }

  if (porId.size) {
    const quotas = await db
      .selectFrom('irpf_quotas')
      .select(['declaracao_id', 'numero', 'vencimento'])
      .where('situacao', 'in', ['a_enviar', 'enviada'])
      .where('vencimento', '<=', ate(AVISO_CURTO))
      .execute();
    for (const q of quotas) {
      const c = porId.get(q.declaracao_id); // fora do alcance ou na lixeira: não está no mapa
      if (c) incluir(c, 'quota', `Quota ${q.numero} do imposto`, q.vencimento);
    }
  }

  if (pode(quem.acesso, 'irpf.contribuintes', 'ver')) {
    const autorizacoes = await db
      .selectFrom('irpf_autorizacoes as a')
      .innerJoin('irpf_contribuintes as c', 'c.id', 'a.contribuinte_id')
      .select(['a.situacao', 'a.aceitar_ate', 'a.valida_ate', 'c.id', 'c.nome'])
      .where('c.ativo', '=', true)
      .where('a.situacao', 'in', ['aguardando_aceite', 'ativa'])
      .execute();
    for (const a of autorizacoes) {
      const aceite = a.situacao === 'aguardando_aceite';
      const data = aceite ? a.aceitar_ate : a.valida_ate;
      if (!data || data > ate(aceite ? AVISO_CURTO : AVISO_AUTORIZACAO)) continue;
      alertas.push({
        tipo: 'autorizacao', titulo: aceite ? 'Aceitar a autorização de acesso' : 'Autorização de acesso vencendo', nome: a.nome,
        declaracao_id: null, contribuinte_id: a.id, exercicio: null, responsavel_nome: null, data, dias: diasEntre(dia, data),
      });
    }
  }

  return alertas.sort(
    (a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo) || (a.dias ?? 0) - (b.dias ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR'),
  );
}
