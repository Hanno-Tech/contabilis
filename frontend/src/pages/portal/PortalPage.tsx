import CheckIcon from '@mui/icons-material/Check';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import RemoveIcon from '@mui/icons-material/Remove';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Checkbox, CircularProgress, Container, FormControlLabel, Paper, Stack, TextField, Typography,
} from '@mui/material';
import { ThemeProvider } from '@mui/material/styles';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { apiErrorMessage } from '../../api/client';
import {
  agirNoPortalCliente, entrar, fetchPagina, identificar, iniciarEnvioCliente, linkDoCliente, pedirCodigo, sair, semSessao,
  type ConteudoPortal, type ItemPortal, type PaginaPortal,
} from '../../api/portal';
import { CampoData } from '../../components/CampoData';
import { DialogoAcao } from '../../components/irpf/comum';
import { BarraProgresso, Cabecalho } from '../../components/portal/Cabecalho';
import { EnviarDocumento } from '../../components/portal/EnviarDocumento';
import { temaPortal } from '../../components/portal/tema';
import { formatDate } from '../../components/ui';
import { abrirEmNovaAba, enviarArquivo } from '../../lib/envio-arquivo';
import { moeda } from '../../lib/formatos';
import { CATEGORIA_ARQUIVO, RESULTADO } from '../../lib/irpf';

/** Cabeçalho da marca e, por cima da borda dele, o primeiro bloco da página. */
function Moldura({ cabecalho, children }: { cabecalho: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', pb: 6 }}>
      {cabecalho}
      <Container maxWidth="sm" component="main" sx={{ mt: { xs: -4, sm: -5 }, position: 'relative' }}>
        {children}
        <Typography variant="body2" color="text.secondary" sx={{ mt: 4 }}>Nunca pedimos a sua senha do gov.br.</Typography>
      </Container>
    </Box>
  );
}

function Bloco({ titulo, children }: { titulo?: string; children: ReactNode }) {
  return (
    <Paper component="section" elevation={1} sx={{ p: { xs: 2.5, sm: 3 }, mb: 2 }}>
      {titulo && <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>{titulo}</Typography>}
      {children}
    </Paper>
  );
}

// -------------------------------------------------------------------- Entrada

function Entrada({ token, aviso, onEntrar }: { token: string | null; aviso: string | null; onEntrar: () => void }) {
  const [quem, setQuem] = useState<{ nome: string; email: string; exercicio: number } | null>(null);
  const [enviado, setEnviado] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!token) return;
    identificar(token).then(setQuem).catch((e) => setErro(apiErrorMessage(e, 'Não foi possível abrir a página.')));
  }, [token]);

  async function fazer(fn: () => Promise<unknown>) {
    setErro(null);
    setOcupado(true);
    try {
      await fn();
    } catch (e) {
      setErro(apiErrorMessage(e, 'Não foi possível concluir.'));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Moldura cabecalho={<Cabecalho sobre={quem ? `Imposto de Renda ${quem.exercicio}` : undefined} titulo={quem ? `Olá, ${quem.nome}` : 'Imposto de Renda'} texto={quem ? 'Envie os documentos e acompanhe a sua declaração por aqui.' : undefined} />}>
      <Bloco>
        {aviso && <Alert severity="info" sx={{ mb: 2 }}>{aviso}</Alert>}
        {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
        {!token && <Typography>Abra esta página pelo link que o escritório enviou para você.</Typography>}
        {token && !quem && !erro && <CircularProgress />}
        {quem && (
          <Stack component="form" spacing={2} onSubmit={(e: React.FormEvent) => { e.preventDefault(); void fazer(async () => { await entrar(token!, codigo); onEntrar(); }); }}>
            <Typography>
              {enviado ? <>Digite o código que enviamos para <strong>{quem.email}</strong>. Ele vale por 10 minutos.</> : <>Para proteger os seus dados, vamos enviar um código para <strong>{quem.email}</strong>.</>}
            </Typography>
            {enviado && (
              <>
                <TextField
                  label="Código de 6 números" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus
                  inputProps={{ inputMode: 'numeric', autoComplete: 'one-time-code' }} sx={{ '& input': { fontSize: 26, letterSpacing: '0.3em', fontWeight: 600 } }}
                />
                <Button type="submit" variant="contained" size="large" disabled={ocupado || codigo.length !== 6} sx={{ py: 1.25 }}>Entrar</Button>
              </>
            )}
            <Button variant={enviado ? 'text' : 'contained'} color={enviado ? 'secondary' : 'primary'} size="large" disabled={ocupado} onClick={() => void fazer(async () => { await pedirCodigo(token!); setEnviado(true); setCodigo(''); })}>
              {enviado ? 'Enviar outro código' : 'Receber o código'}
            </Button>
          </Stack>
        )}
      </Bloco>
    </Moldura>
  );
}

// ------------------------------------------------------------------- Conteúdo

type Agir = (url: string, corpo?: object) => Promise<void>;

function Termo({ termo, agir }: { termo: { versao: number; texto: string }; agir: Agir }) {
  const [li, setLi] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <Bloco titulo="Termo de uso">
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', maxHeight: 360, overflowY: 'auto', mb: 1 }} tabIndex={0}>{termo.texto}</Typography>
      {erro && <Alert severity="error">{erro}</Alert>}
      <FormControlLabel control={<Checkbox checked={li} onChange={(e) => setLi(e.target.checked)} />} label="Li e concordo" sx={{ mb: 1 }} />
      <Button fullWidth variant="contained" size="large" disabled={!li} sx={{ py: 1.25 }} onClick={() => agir('/termo', { versao: termo.versao }).catch((e) => setErro(apiErrorMessage(e)))}>Continuar</Button>
    </Bloco>
  );
}

const SITUACAO: Record<ItemPortal['situacao'], { texto: string; cor: string; icone: ReactNode }> = {
  pendente: { texto: 'Falta enviar', cor: '#B45309', icone: <DescriptionOutlinedIcon /> },
  recusado: { texto: 'Precisa corrigir', cor: '#BE123C', icone: <PriorityHighIcon /> },
  recebido: { texto: 'Recebido, vamos conferir', cor: '#0369A1', icone: <HourglassEmptyIcon /> },
  aprovado: { texto: 'Conferido', cor: '#0B7F58', icone: <CheckIcon /> },
  nao_se_aplica: { texto: 'Você disse que não tem', cor: '#6F645A', icone: <RemoveIcon /> },
  indisponivel: { texto: 'Você vai enviar depois', cor: '#6F645A', icone: <HourglassEmptyIcon /> },
};
const arquivoRecusado = (i: ItemPortal) => i.arquivos.find((a) => a.conferencia === 'recusado');
const faltaEnviar = (i: ItemPortal) => !i.dispensado && (i.situacao === 'pendente' || i.situacao === 'recusado');

function Item({ item, aceita, agir, onEnviar }: { item: ItemPortal; aceita: boolean; agir: Agir; onEnviar: (item: ItemPortal) => void }) {
  const [depois, setDepois] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [previsao, setPrevisao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const recusado = arquivoRecusado(item);
  const s = item.dispensado && item.situacao !== 'aprovado' ? { ...SITUACAO.nao_se_aplica, texto: 'Não é mais necessário' } : SITUACAO[item.situacao];
  const responder = (situacao: string) => {
    setErro(null);
    agir(`/itens/${item.id}`, { situacao, motivo: null, previsao: null }).catch((e) => setErro(apiErrorMessage(e)));
  };

  return (
    <Stack component="li" direction="row" spacing={2} sx={{ py: 2, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0, pt: 0.5 } }}>
      <Box aria-hidden sx={{ width: 40, height: 40, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', color: s.cor, bgcolor: `${s.cor}1A` }}>{s.icone}</Box>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography component="h3" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{item.titulo}</Typography>
        <Typography variant="body2" sx={{ color: s.cor, fontWeight: 600 }}>{s.texto}{!item.obrigatorio && item.situacao === 'pendente' && ', se tiver'}</Typography>
        {item.orientacao && faltaEnviar(item) && <Typography variant="body2" color="text.secondary">{item.orientacao}</Typography>}
        {recusado?.motivo && <Alert severity="error" sx={{ mt: 1 }}>{recusado.motivo}</Alert>}
        {item.situacao === 'indisponivel' && <Typography variant="body2" color="text.secondary">{item.motivo}{item.previsao && `. Previsto para ${formatDate(item.previsao)}.`}</Typography>}
        {item.arquivos.filter((a) => a !== recusado).map((a) => <Typography key={a.id} variant="body2" color="text.secondary" sx={{ wordBreak: 'break-word' }}>{a.nome}</Typography>)}
        {aceita && (
          <Stack direction="row" flexWrap="wrap" useFlexGap spacing={0.5} sx={{ mt: 1, '& .MuiButton-root': { px: 1.5 } }}>
            {(faltaEnviar(item) || item.situacao === 'indisponivel' || item.situacao === 'nao_se_aplica') && (
              <Button variant={faltaEnviar(item) ? 'contained' : 'outlined'} color={faltaEnviar(item) ? 'primary' : 'secondary'} onClick={() => onEnviar(item)}>{recusado ? 'Enviar corrigido' : 'Enviar'}</Button>
            )}
            {(item.situacao === 'recebido' || item.situacao === 'aprovado') && <Button variant="outlined" color="secondary" size="small" onClick={() => onEnviar(item)}>Adicionar páginas</Button>}
            {item.situacao === 'pendente' && !item.dispensado && (
              <>
                <Button color="secondary" onClick={() => responder('nao_se_aplica')}>Não tenho</Button>
                <Button color="secondary" onClick={() => setDepois(true)}>Envio depois</Button>
              </>
            )}
            {(item.situacao === 'nao_se_aplica' || item.situacao === 'indisponivel') && <Button color="secondary" onClick={() => responder('pendente')}>Desfazer resposta</Button>}
          </Stack>
        )}
        {erro && <Typography variant="body2" color="error" role="alert">{erro}</Typography>}
      </Box>
      {depois && (
        <DialogoAcao titulo="Envio depois" onFechar={() => setDepois(false)} onConfirmar={() => agir(`/itens/${item.id}`, { situacao: 'indisponivel', motivo, previsao: previsao || null })}>
          <Typography>{item.titulo}</Typography>
          <TextField label="Por que ainda não tem?" value={motivo} onChange={(e) => setMotivo(e.target.value)} required size="small" placeholder="Ex.: o banco ainda não liberou" />
          <CampoData label="Quando deve ter (opcional)" value={previsao} onChange={setPrevisao} size="small" fullWidth />
        </DialogoAcao>
      )}
    </Stack>
  );
}

const Lista = ({ children }: { children: ReactNode }) => <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>{children}</Box>;

function Documentos({ c, agir, onEnviar }: { c: ConteudoPortal; agir: Agir; onEnviar: (item: ItemPortal) => void }) {
  const pendentes = c.itens.filter(faltaEnviar);
  const resolvidos = c.itens.filter((i) => !faltaEnviar(i));
  const item = (i: ItemPortal) => <Item key={i.id} item={i} aceita={c.aceita_envio} agir={agir} onEnviar={onEnviar} />;
  return (
    <>
      {!c.aceita_envio && <Alert severity="info" sx={{ mb: 2 }}>O envio por aqui está indisponível no momento. Fale com o escritório.</Alert>}
      {pendentes.length > 0 && <Bloco titulo="Documentos para enviar"><Lista>{pendentes.map(item)}</Lista></Bloco>}
      {resolvidos.length > 0 && (
        <Accordion elevation={1} disableGutters slotProps={{ heading: { component: 'h2' } }} sx={{ mb: 2, borderRadius: '12px !important', '&::before': { display: 'none' } }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />} sx={{ px: { xs: 2.5, sm: 3 }, py: 0.5 }}>
            <Typography variant="h6" component="span">Documentos resolvidos ({resolvidos.length})</Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ px: { xs: 2.5, sm: 3 } }}><Lista>{resolvidos.map(item)}</Lista></AccordionDetails>
        </Accordion>
      )}
    </>
  );
}

function Honorario({ h, agir }: { h: NonNullable<ConteudoPortal['honorario']>; agir: Agir }) {
  const [copiado, setCopiado] = useState(false);
  const [comprovante, setComprovante] = useState(false);
  if (h.situacao === 'pago') return <Bloco titulo="Honorários"><Typography>Pagamento confirmado. Obrigado!</Typography></Bloco>;
  return (
    <Bloco titulo="Honorários">
      <Typography variant="h5" component="p">{moeda(h.saldo)}</Typography>
      {h.vencimento && <Typography variant="body2" color="text.secondary">Vence em {formatDate(h.vencimento)}</Typography>}
      {h.situacao === 'em_conferencia' ? (
        <Typography sx={{ mt: 1 }}>Recebemos o seu comprovante. Vamos confirmar o pagamento.</Typography>
      ) : (
        <Stack spacing={1.5} sx={{ mt: 2 }}>
          {h.pix && (
            <>
              <TextField label="Pix copia e cola" value={h.pix} size="small" InputProps={{ readOnly: true }} onFocus={(e) => e.target.select()} />
              <Button variant="contained" size="large" startIcon={copiado ? <CheckIcon /> : <ContentCopyIcon />} onClick={() => void navigator.clipboard?.writeText(h.pix!).then(() => setCopiado(true), () => undefined)}>{copiado ? 'Código copiado' : 'Copiar código Pix'}</Button>
              <Typography variant="body2" color="text.secondary">No aplicativo do banco, escolha Pix copia e cola. Confira o nome de quem recebe antes de pagar.</Typography>
            </>
          )}
          <Button variant="outlined" color="secondary" onClick={() => setComprovante(true)}>Já paguei, enviar comprovante</Button>
        </Stack>
      )}
      {comprovante && (
        <EnviarDocumento
          titulo="Comprovante de pagamento" onFechar={() => setComprovante(false)}
          enviar={(f) => enviarArquivo(f, { categoria: 'comprovante_honorario', item_id: null, quota_numero: null, substitui_id: null }, iniciarEnvioCliente, (id) => agir(`/arquivos/${id}/concluir`))}
        />
      )}
    </Bloco>
  );
}

function Resultado({ c, agir }: { c: ConteudoPortal; agir: Agir }) {
  const [aprovar, setAprovar] = useState(false);
  if (!c.resultado) return null;
  const { tipo, valor } = c.resultado;
  return (
    <Bloco titulo="Resultado">
      <Typography>{RESULTADO[tipo]}</Typography>
      {valor !== null && <Typography variant="h4" component="p" sx={{ color: tipo === 'restituir' ? 'success.main' : 'text.primary' }}>{moeda(valor)}</Typography>}
      {c.aprovada_em && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Você aprovou em {formatDate(c.aprovada_em)}.</Typography>}
      {c.pode_aprovar && (
        <>
          <Typography variant="body2" sx={{ my: 2 }}>Tem alguma dúvida? Fale com o escritório antes. Com a sua aprovação, entregamos a declaração à Receita.</Typography>
          <Button fullWidth variant="contained" size="large" sx={{ py: 1.25 }} onClick={() => setAprovar(true)}>Aprovar a entrega</Button>
        </>
      )}
      {aprovar && (
        <DialogoAcao titulo="Aprovar a entrega" confirmar="Aprovar a entrega" onFechar={() => setAprovar(false)} onConfirmar={() => agir('/aprovacao', { version: c.version })}>
          <Typography>Confirmo o resultado <strong>{RESULTADO[tipo]}{valor !== null && `: ${moeda(valor)}`}</strong> e autorizo a entrega da minha declaração.</Typography>
        </DialogoAcao>
      )}
    </Bloco>
  );
}

function Entrega({ c }: { c: ConteudoPortal }) {
  const [erro, setErro] = useState<string | null>(null);
  const abrir = (id: string) => { setErro(null); abrirEmNovaAba(() => linkDoCliente(id)).catch((e) => setErro(apiErrorMessage(e))); };
  const oficiais = c.documentos.filter((d) => !d.quota);
  return (
    <Bloco titulo="Seus documentos">
      {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
      <Stack spacing={1}>
        {oficiais.map((d) => <Button key={d.id} variant="outlined" color="secondary" startIcon={<DescriptionOutlinedIcon />} onClick={() => abrir(d.id)} sx={{ justifyContent: 'flex-start' }}>{CATEGORIA_ARQUIVO[d.categoria]}</Button>)}
        {oficiais.length === 0 && <Typography color="text.secondary">O recibo aparecerá aqui.</Typography>}
      </Stack>
      {c.quotas.map((q) => {
        const guia = c.documentos.find((d) => d.quota === q.numero);
        return (
          <Stack key={q.numero} direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 1.5 }}>
            <Typography>{q.numero}ª quota do imposto<Typography component="span" variant="body2" color="text.secondary" display="block">{q.situacao === 'paga_informada' ? 'Paga' : `Vence em ${formatDate(q.vencimento)}`}</Typography></Typography>
            {guia && <Button color="secondary" onClick={() => abrir(guia.id)}>Abrir a guia</Button>}
          </Stack>
        );
      })}
    </Bloco>
  );
}

/** A frase do topo: o que está acontecendo e se falta algo da parte do cliente. */
function resumo(c: ConteudoPortal, faltam: number): { titulo: string; texto?: string } {
  if (c.encerrada) return { titulo: 'Esta declaração foi encerrada', texto: 'Em caso de dúvida, fale com o escritório.' };
  if (c.transmitida_em) return { titulo: 'Declaração entregue à Receita', texto: `Entregue em ${formatDate(c.transmitida_em)}.` };
  if (c.pode_aprovar && c.resultado) return { titulo: 'Sua declaração está pronta', texto: 'Confira o resultado e aprove a entrega.' };
  if (faltam) return { titulo: faltam === 1 ? 'Falta 1 documento' : `Faltam ${faltam} documentos`, texto: 'Pode enviar aos poucos. O que você já mandou fica guardado.' };
  if (c.aprovada_em) return { titulo: 'Entrega aprovada', texto: 'Agora é com a gente: vamos entregar à Receita.' };
  const texto = 'Não falta nenhum documento da sua parte.';
  if (c.etapa === 'preenchimento') return { titulo: 'Estamos preenchendo a sua declaração', texto };
  if (c.etapa === 'aprovacao') return { titulo: 'Estamos finalizando a sua declaração', texto };
  return { titulo: 'Recebemos tudo. Estamos conferindo', texto };
}

function Conteudo({ pagina, c, agir, onSair }: { pagina: PaginaPortal; c: ConteudoPortal; agir: Agir; onSair: () => void }) {
  const faltam = c.itens.filter(faltaEnviar).length;
  // Aqui, e não no item: ao chegar o primeiro arquivo o item troca de lista, e a janela sumiria com o resto por enviar.
  const [emEnvio, setEmEnvio] = useState<ItemPortal | null>(null);
  const aberta = !c.transmitida_em && !c.encerrada;
  return (
    <Moldura
      cabecalho={
        <Cabecalho sobre={`${pagina.nome}, Imposto de Renda ${pagina.exercicio}${pagina.sequencia ? ' (retificadora)' : ''}`} {...resumo(c, aberta ? faltam : 0)} onSair={onSair}>
          {!c.encerrada && <BarraProgresso etapa={c.etapa} documentos={{ prontos: c.itens.length - faltam, total: c.itens.length }} />}
        </Cabecalho>
      }
    >
      {c.transmitida_em && <Entrega c={c} />}
      <Resultado c={c} agir={agir} />
      {/* O que depende do cliente vem antes do que já está resolvido. */}
      {aberta && faltam > 0 && <Documentos c={c} agir={agir} onEnviar={setEmEnvio} />}
      {c.honorario && !c.encerrada && <Honorario h={c.honorario} agir={agir} />}
      {aberta && faltam === 0 && <Documentos c={c} agir={agir} onEnviar={setEmEnvio} />}
      {emEnvio && (
        <EnviarDocumento
          titulo={emEnvio.titulo} orientacao={emEnvio.orientacao} onFechar={() => setEmEnvio(null)}
          // O primeiro arquivo substitui o recusado; os demais se somam a ele.
          enviar={(f, primeiro) =>
            enviarArquivo(f, { categoria: 'documento', item_id: emEnvio.id, quota_numero: null, substitui_id: primeiro ? (arquivoRecusado(emEnvio)?.id ?? null) : null }, iniciarEnvioCliente, (id) => agir(`/arquivos/${id}/concluir`))
          }
        />
      )}
      {c.encerrada && <Bloco><Typography>Não há nada para fazer aqui.</Typography></Bloco>}
    </Moldura>
  );
}

/** Página do cliente. O token fica depois do `#` e nunca vai no endereço dos pedidos. */
export function PortalPage() {
  const [token] = useState(() => window.location.hash.slice(1) || null);
  const [pagina, setPagina] = useState<PaginaPortal | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'entrada' | 'dentro'>('carregando');
  const [aviso, setAviso] = useState<string | null>(null);

  const terminou = useCallback(() => {
    setAviso('Sua sessão terminou. Entre de novo para continuar.');
    setEstado('entrada');
  }, []);
  const carregar = useCallback(async () => {
    try {
      setPagina(await fetchPagina());
      setEstado('dentro');
    } catch {
      setEstado('entrada');
    }
  }, []);

  // Com link, sempre pelo código: a sessão que estiver aberta pode ser de outra pessoa da casa.
  useEffect(() => {
    document.title = 'Imposto de Renda | Contabilis';
    if (token) setEstado('entrada');
    else void carregar();
  }, [token, carregar]);

  // Voltou para a página: busca o que a equipe mudou nesse meio-tempo.
  useEffect(() => {
    if (estado !== 'dentro') return;
    const reler = () => {
      if (document.visibilityState !== 'visible') return;
      fetchPagina().then(setPagina).catch((e) => semSessao(e) && terminou());
    };
    document.addEventListener('visibilitychange', reler);
    return () => document.removeEventListener('visibilitychange', reler);
  }, [estado, terminou]);

  const agir: Agir = async (url, corpo) => {
    try {
      setPagina(await agirNoPortalCliente(url, corpo));
    } catch (e) {
      if (semSessao(e)) terminou();
      throw e;
    }
  };
  const aoSair = () => void sair().finally(() => { setPagina(null); setEstado('entrada'); });

  function tela() {
    if (estado === 'carregando') return <Moldura cabecalho={<Cabecalho titulo="Imposto de Renda" />}><Bloco><CircularProgress /></Bloco></Moldura>;
    if (estado === 'entrada' || !pagina) {
      return (
        <Entrada
          token={token} aviso={aviso}
          onEntrar={() => {
            setAviso(null);
            window.history.replaceState(null, '', window.location.pathname); // recarregar a página não pede outro código
            void carregar();
          }}
        />
      );
    }
    if (pagina.conteudo) return <Conteudo pagina={pagina} c={pagina.conteudo} agir={agir} onSair={aoSair} />;
    return (
      <Moldura cabecalho={<Cabecalho sobre={`Imposto de Renda ${pagina.exercicio}`} titulo={`Olá, ${pagina.nome.split(' ')[0]}`} texto="Antes de começar, leia e aceite o termo." onSair={aoSair} />}>
        {pagina.termo ? <Termo key={pagina.termo.versao} termo={pagina.termo} agir={agir} /> : <Bloco><Typography>Esta página ainda não está pronta. Fale com o escritório.</Typography></Bloco>}
      </Moldura>
    );
  }
  return <ThemeProvider theme={temaPortal}>{tela()}</ThemeProvider>;
}
