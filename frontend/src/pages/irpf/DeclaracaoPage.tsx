import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { Alert, Box, Button, Chip, CircularProgress, Link, MenuItem, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import { apiErrorMessage } from '../../api/client';
import { abrirRetificadora, agirNaDeclaracao, excluirDeclaracao, fetchDeclaracao, fetchHistoricoDeclaracao, fetchOpcoesIrpf } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { CampoData } from '../../components/CampoData';
import { AbaArquivos } from '../../components/irpf/Arquivos';
import { AbaChecklist } from '../../components/irpf/AbaChecklist';
import { AbaCliente } from '../../components/irpf/AbaCliente';
import { AbaDados } from '../../components/irpf/AbaDados';
import { AbaHonorarios } from '../../components/irpf/AbaHonorarios';
import { AbaImposto } from '../../components/irpf/AbaImposto';
import { AbaReceita } from '../../components/irpf/AbaReceita';
import { CampoLista, DialogoAcao } from '../../components/irpf/comum';
import { MoverDialog, precisaConfirmar } from '../../components/irpf/MoverDialog';
import { Mono, SectionCard, formatDate } from '../../components/ui';
import { hojeIso } from '../../lib/datas';
import { ENCERRAMENTO, NATUREZA, nomeDeclaracao } from '../../lib/irpf';
import type { Coluna, Declaracao } from '../../types-irpf';

/** Grava uma ação da declaração e atualiza a tela com o que voltou. */
export type Agir = (metodo: 'post' | 'put' | 'patch' | 'delete', caminho: string, corpo?: object) => Promise<void>;
export interface PropsAba {
  d: Declaracao;
  agir: Agir;
}

function EncerrarDialog({ d, agir, onFechar }: PropsAba & { onFechar: () => void }) {
  const [tipo, setTipo] = useState<keyof typeof ENCERRAMENTO>('nao_obrigado');
  const [motivo, setMotivo] = useState('');
  return (
    <DialogoAcao titulo="Encerrar sem entrega" confirmar="Encerrar" onFechar={onFechar} onConfirmar={() => agir('post', '/encerrar', { version: d.version, encerramento: tipo, motivo: motivo || null })}>
      <Typography variant="body2">A declaração sai do quadro e dos alertas. Pode ser reaberta depois.</Typography>
      <CampoLista label="Motivo" opcoes={ENCERRAMENTO} valor={tipo} onChange={setTipo} />
      <TextField label="Detalhes" value={motivo} onChange={(e) => setMotivo(e.target.value)} required={tipo === 'outro'} size="small" multiline minRows={2} />
    </DialogoAcao>
  );
}

function CobrancaDialog({ agir, onFechar }: PropsAba & { onFechar: () => void }) {
  const [canal, setCanal] = useState('WhatsApp');
  const [proxima, setProxima] = useState('');
  return (
    <DialogoAcao titulo="Registrar cobrança de documentos" onFechar={onFechar} onConfirmar={() => agir('post', '/cobrancas', { canal, proxima_cobranca: proxima || null })}>
      <TextField label="Cobrado por" value={canal} onChange={(e) => setCanal(e.target.value)} required size="small" />
      <CampoData label="Cobrar de novo em" value={proxima} onChange={setProxima} size="small" fullWidth helperText="Aparece nos alertas nesse dia" />
    </DialogoAcao>
  );
}

function AprovacaoDialog({ d, agir, onFechar }: PropsAba & { onFechar: () => void }) {
  const [data, setData] = useState(hojeIso());
  const [canal, setCanal] = useState('WhatsApp');
  return (
    <DialogoAcao titulo="Aprovação do cliente" desabilitado={!data} onFechar={onFechar} onConfirmar={() => agir('post', '/aprovacao', { version: d.version, data, canal: canal || null })}>
      <CampoData label="Aprovada em" value={data} onChange={setData} required size="small" fullWidth />
      <TextField label="Por onde" value={canal} onChange={(e) => setCanal(e.target.value)} size="small" />
    </DialogoAcao>
  );
}

function RetificadoraDialog({ d, onFechar }: { d: Declaracao; onFechar: () => void }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [motivo, setMotivo] = useState('');
  const [recibo, setRecibo] = useState('');
  const [aproveitar, setAproveitar] = useState<'sim' | 'nao'>('sim');
  return (
    <DialogoAcao
      titulo="Abrir retificadora"
      confirmar="Abrir"
      onFechar={onFechar}
      onConfirmar={async () => {
        const { id } = await abrirRetificadora(d.id, { motivo, recibo_anterior: recibo || null, aproveitar_checklist: aproveitar === 'sim' });
        void queryClient.invalidateQueries({ queryKey: ['irpf'] });
        navigate(`/irpf/declaracoes/${id}`);
      }}
    >
      <Alert severity="info">
        O programa da Receita pede o recibo da declaração anterior. Depois do prazo de entrega não se troca entre completa e simplificada, e não se
        retifica com fiscalização em andamento.
      </Alert>
      <TextField label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} required size="small" multiline minRows={2} />
      <TextField label="Número do recibo anterior" value={recibo} onChange={(e) => setRecibo(e.target.value)} size="small" />
      <CampoLista label="Checklist" opcoes={{ sim: 'Aproveitar o que já foi conferido', nao: 'Começar um novo' }} valor={aproveitar} onChange={setAproveitar} />
    </DialogoAcao>
  );
}

function Historico({ id }: { id: string }) {
  const { data } = useQuery({ queryKey: ['irpf', 'historico', id], queryFn: () => fetchHistoricoDeclaracao(id) });
  return (
    <SectionCard title="Histórico">
      {data?.map((h) => (
        <Typography key={h.id} variant="body2" sx={{ py: 0.25 }}>
          <Mono sx={{ color: 'text.secondary' }}>{new Date(h.created_at).toLocaleString('pt-BR')}</Mono> · <strong>{h.usuario_nome}</strong>: {h.descricao}
        </Typography>
      ))}
    </SectionCard>
  );
}

type Dialogo = 'encerrar' | 'cobranca' | 'aprovacao' | 'retificadora' | { destino: Coluna };

export function DeclaracaoPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const chave = ['irpf', 'declaracao', id];
  const { data: d, error } = useQuery({ queryKey: chave, queryFn: () => fetchDeclaracao(id) });
  const { data: opcoes } = useQuery({ queryKey: ['irpf', 'opcoes'], queryFn: fetchOpcoesIrpf });
  const [aba, setAba] = useState('checklist');
  const [dialogo, setDialogo] = useState<Dialogo | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const agir: Agir = async (metodo, caminho, corpo) => {
    queryClient.setQueryData(chave, await agirNaDeclaracao(id, metodo, caminho, corpo));
    void queryClient.invalidateQueries({ queryKey: ['irpf'], predicate: (q) => q.queryKey[1] !== 'declaracao' && q.queryKey[1] !== 'opcoes' });
  };
  /** Para botões fora de diálogo: o erro aparece no topo. */
  async function tentar(fn: () => Promise<unknown>) {
    setErro(null);
    try {
      await fn();
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível concluir.'));
    }
  }

  if (error) {
    return (
      <>
        <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar a declaração.')}</Alert>
        <Button startIcon={<ArrowBackIcon />} component={RouterLink} to="/irpf/quadro" sx={{ mt: 2 }}>
          Voltar ao quadro
        </Button>
      </>
    );
  }
  if (!d || !opcoes) {
    return (
      <Box sx={{ p: 6, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  const editar = d.pode.editar;
  const fechar = () => setDialogo(null);
  const mover = (destino: Coluna, transmitida_em: string | null) => agir('post', '/mover', { version: d.version, coluna_id: destino.id, transmitida_em });

  return (
    <Box>
      <Button startIcon={<ArrowBackIcon />} component={RouterLink} to="/irpf/quadro" sx={{ mb: 2 }}>
        Voltar ao quadro
      </Button>
      <Stack direction={{ xs: 'column', md: 'row' }} justifyContent="space-between" spacing={2} sx={{ mb: 2 }}>
        <Box>
          <Typography variant="h5">
            {pode('irpf.contribuintes', 'ver') ? (
              <Link component={RouterLink} to={`/irpf/contribuintes/${d.contribuinte_id}`} color="inherit" underline="hover">
                {d.nome}
              </Link>
            ) : (
              d.nome
            )}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            <Mono>{d.cpf}</Mono> · Exercício {d.exercicio} · {NATUREZA[d.natureza]} · {nomeDeclaracao(d.sequencia)}
            {d.representante_nome && ` · Representante: ${d.representante_nome}`}
          </Typography>
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
            {d.encerramento && <Chip size="small" label={`Encerrada: ${ENCERRAMENTO[d.encerramento]}`} />}
            {d.transmitida_em && <Chip size="small" color="success" label={`Transmitida em ${formatDate(d.transmitida_em)}`} />}
            {!d.transmitida_em && !d.encerramento && d.prazo_efetivo && (
              <Chip size="small" color={d.atrasada ? 'error' : 'default'} label={`${d.atrasada ? 'Atrasada desde' : 'Prazo'} ${formatDate(d.prazo_efetivo)}`} />
            )}
            {d.aprovada_cliente_em && (
              <Chip
                size="small" color="info"
                label={`Aprovada pelo cliente em ${formatDate(d.aprovada_cliente_em)}${d.aprovada_canal ? ` (${d.aprovada_canal})` : ''}`}
                onDelete={editar ? () => void tentar(() => agir('post', '/aprovacao', { version: d.version, data: null, canal: null })) : undefined}
              />
            )}
            {d.outras.map((o) => (
              <Chip key={o.id} size="small" variant="outlined" clickable component={RouterLink} to={`/irpf/declaracoes/${o.id}`} label={`Ver ${nomeDeclaracao(o.sequencia).toLowerCase()}`} />
            ))}
          </Stack>
        </Box>
        <TextField
          select size="small" label="Etapa" value={d.coluna_id} disabled={!editar || !!d.encerramento} sx={{ minWidth: 260, alignSelf: 'flex-start' }}
          onChange={(e) => {
            const destino = opcoes.colunas.find((k) => k.id === e.target.value)!;
            if (precisaConfirmar(d, destino)) setDialogo({ destino });
            else void tentar(() => mover(destino, null));
          }}
        >
          {opcoes.colunas.map((k) => (
            <MenuItem key={k.id} value={k.id}>
              {k.nome}
            </MenuItem>
          ))}
        </TextField>
      </Stack>

      {erro && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErro(null)}>{erro}</Alert>}
      {d.avisos.map((a) => (
        <Alert key={a} severity="warning" sx={{ mb: 2 }}>{a}</Alert>
      ))}
      {d.motivo_retificacao && <Alert severity="info" sx={{ mb: 2 }}>Motivo da retificação: {d.motivo_retificacao}</Alert>}
      {d.encerramento_motivo && <Alert severity="info" sx={{ mb: 2 }}>Encerramento: {d.encerramento_motivo}</Alert>}

      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
        {editar && !d.encerramento && !d.transmitida_em && (
          <>
            <Button size="small" variant="outlined" onClick={() => setDialogo('cobranca')}>Registrar cobrança</Button>
            {!d.aprovada_cliente_em && <Button size="small" variant="outlined" onClick={() => setDialogo('aprovacao')}>Registrar aprovação do cliente</Button>}
            <Button size="small" onClick={() => setDialogo('encerrar')}>Encerrar sem entrega</Button>
          </>
        )}
        {editar && d.transmitida_em && !d.outras.some((o) => o.sequencia > d.sequencia) && (
          <Button size="small" variant="outlined" onClick={() => setDialogo('retificadora')}>Abrir retificadora</Button>
        )}
        {editar && d.encerramento && (
          <Button size="small" variant="outlined" onClick={() => void tentar(() => agir('post', '/reabrir', { version: d.version }))}>Reabrir</Button>
        )}
        {d.pode.excluir && (
          <Button
            size="small" color="error"
            onClick={() => {
              if (!window.confirm('Enviar esta declaração para a lixeira?')) return;
              void tentar(async () => {
                await excluirDeclaracao(d.id);
                navigate('/irpf/quadro');
                void queryClient.invalidateQueries({ queryKey: ['irpf'], predicate: (q) => q.queryKey[1] !== 'declaracao' });
              });
            }}
          >
            Excluir
          </Button>
        )}
      </Stack>

      <Tabs value={aba} onChange={(_, v) => setAba(v)} variant="scrollable" sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="checklist" label={`Checklist · ${d.itens_prontos}/${d.itens_total}`} />
        <Tab value="dados" label="Dados" />
        <Tab value="imposto" label="Imposto" />
        {d.honorario_detalhe && <Tab value="honorarios" label="Honorários" />}
        {(pode('irpf.documentos', 'ver') || pode('irpf.honorarios', 'ver')) && <Tab value="arquivos" label="Documentos oficiais" />}
        <Tab value="receita" label="Receita" />
        {pode('irpf.portal', 'ver') && <Tab value="cliente" label="Cliente" />}
        <Tab value="historico" label="Histórico" />
      </Tabs>
      {aba === 'checklist' && <AbaChecklist d={d} agir={agir} />}
      {aba === 'dados' && <AbaDados d={d} agir={agir} usuarios={opcoes.usuarios} />}
      {aba === 'imposto' && <AbaImposto key={JSON.stringify([d.resultado, d.quotas])} d={d} agir={agir} />}
      {aba === 'honorarios' && d.honorario_detalhe && <AbaHonorarios d={d} h={d.honorario_detalhe} agir={agir} />}
      {aba === 'receita' && <AbaReceita d={d} agir={agir} />}
      {aba === 'arquivos' && <AbaArquivos d={d} agir={agir} />}
      {aba === 'cliente' && <AbaCliente d={d} />}
      {aba === 'historico' && <Historico id={d.id} />}

      {dialogo === 'encerrar' && <EncerrarDialog d={d} agir={agir} onFechar={fechar} />}
      {dialogo === 'cobranca' && <CobrancaDialog d={d} agir={agir} onFechar={fechar} />}
      {dialogo === 'aprovacao' && <AprovacaoDialog d={d} agir={agir} onFechar={fechar} />}
      {dialogo === 'retificadora' && <RetificadoraDialog d={d} onFechar={fechar} />}
      {dialogo && typeof dialogo === 'object' && (
        <MoverDialog declaracao={d} destino={dialogo.destino} onMover={(data) => mover(dialogo.destino, data)} onFechar={fechar} />
      )}
    </Box>
  );
}
