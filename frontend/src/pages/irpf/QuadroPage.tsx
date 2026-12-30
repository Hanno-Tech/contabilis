import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import ViewKanbanOutlinedIcon from '@mui/icons-material/ViewKanbanOutlined';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Link, Menu,
  MenuItem, Paper, Stack, Switch, TextField, Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { apiErrorMessage } from '../../api/client';
import { agirNaDeclaracao, fetchLixeira, fetchQuadro, restaurarDeclaracao } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { MoverDialog, precisaConfirmar } from '../../components/irpf/MoverDialog';
import { NovaDeclaracaoDialog } from '../../components/irpf/NovaDeclaracaoDialog';
import { useExercicio } from '../../components/irpf/SeletorExercicio';
import { EmptyState, Mono, formatDate } from '../../components/ui';
import { ENCERRAMENTO, SITUACAO_HONORARIO, SITUACAO_RECEITA, TOM_HONORARIO, nomeDeclaracao } from '../../lib/irpf';
import type { Cartao, Coluna } from '../../types-irpf';

function CartaoDeclaracao({ d, onMover, onArrastar }: { d: Cartao; onMover: (ancora: HTMLElement) => void; onArrastar: (d: Cartao | null) => void }) {
  const problema = d.receita_situacao === 'com_pendencia' || d.receita_situacao === 'intimacao';
  return (
    <Paper
      variant="outlined"
      draggable={d.pode.editar && !d.encerramento}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', ''); // o Firefox só arrasta com algum dado
        onArrastar(d);
      }}
      onDragEnd={() => onArrastar(null)}
      sx={{ p: 1.5, cursor: d.pode.editar && !d.encerramento ? 'grab' : 'default' }}
    >
      <Stack direction="row" justifyContent="space-between" spacing={1}>
        <Link component={RouterLink} to={`/irpf/declaracoes/${d.id}`} underline="hover" color="text.primary" sx={{ fontWeight: 700, fontSize: 14 }}>
          {d.nome}
        </Link>
        {d.prioridade === 'alta' && <PriorityHighIcon color="error" titleAccess="Prioridade alta" sx={{ fontSize: 18 }} />}
      </Stack>
      <Typography variant="caption" color="text.secondary" component="div">
        <Mono>{d.cpf}</Mono>
        {d.sequencia > 0 && ` · ${nomeDeclaracao(d.sequencia)}`}
      </Typography>
      <Typography variant="caption" color="text.secondary" component="div">
        {d.responsavel_nome ?? 'Sem responsável'} · {d.dias_na_etapa === 0 ? 'hoje na etapa' : `${d.dias_na_etapa} dia(s) na etapa`}
      </Typography>
      {d.itens_total > 0 && (
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 0.75 }}>
          <LinearProgress variant="determinate" value={(d.itens_prontos / d.itens_total) * 100} sx={{ flexGrow: 1, borderRadius: 2 }} aria-label="Documentos prontos" />
          <Typography variant="caption">
            {d.itens_prontos}/{d.itens_total}
          </Typography>
        </Stack>
      )}
      <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 1 }}>
        {d.encerramento && <Chip size="small" label={ENCERRAMENTO[d.encerramento]} />}
        {d.transmitida_em && <Chip size="small" color="success" variant="outlined" label={`Entregue ${formatDate(d.transmitida_em)}`} />}
        {!d.transmitida_em && !d.encerramento && d.prazo_efetivo && (
          <Chip size="small" color={d.atrasada ? 'error' : 'default'} variant="outlined" label={`${d.atrasada ? 'Atrasada' : 'Prazo'} ${formatDate(d.prazo_efetivo)}`} />
        )}
        {d.arquivos_a_conferir > 0 && <Chip size="small" color="info" label={`${d.arquivos_a_conferir} a conferir`} />}
        {problema && <Chip size="small" color="error" label={SITUACAO_RECEITA[d.receita_situacao!]} />}
        {d.honorario && d.honorario.situacao !== 'nao_definido' && (
          <Chip size="small" variant="outlined" color={TOM_HONORARIO[d.honorario.situacao]} label={`Honorário: ${SITUACAO_HONORARIO[d.honorario.situacao].toLowerCase()}`} />
        )}
      </Stack>
      {d.pode.editar && !d.encerramento && (
        <Button size="small" sx={{ mt: 0.5, ml: -0.5 }} aria-haspopup="menu" aria-label={`Mover ${d.nome} para outra etapa`} onClick={(e) => onMover(e.currentTarget)}>
          Mover para…
        </Button>
      )}
    </Paper>
  );
}

function Lixeira({ onFechar }: { onFechar: () => void }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ['irpf', 'lixeira'], queryFn: fetchLixeira });
  const [erro, setErro] = useState<string | null>(null);
  async function restaurar(id: string) {
    setErro(null);
    try {
      await restaurarDeclaracao(id);
      void queryClient.invalidateQueries({ queryKey: ['irpf'] });
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível restaurar.'));
    }
  }
  return (
    <Dialog open onClose={onFechar} fullWidth maxWidth="sm">
      <DialogTitle>Lixeira</DialogTitle>
      <DialogContent>
        {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
        {data?.map((d) => (
          <Stack key={d.id} direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 1, borderBottom: 1, borderColor: 'divider' }}>
            <Typography variant="body2">
              {d.nome} · {d.exercicio} · {nomeDeclaracao(d.sequencia)}
            </Typography>
            <Button size="small" onClick={() => void restaurar(d.id)}>
              Restaurar
            </Button>
          </Stack>
        ))}
        {data?.length === 0 && <EmptyState message="A lixeira está vazia." />}
      </DialogContent>
    </Dialog>
  );
}

/** Declarações do exercício, por etapa. */
export function QuadroPage() {
  const queryClient = useQueryClient();
  const { user, pode } = useAuth();
  const { opcoes, exercicio, seletor } = useExercicio();
  const { data: cartoes, error } = useQuery({
    queryKey: ['irpf', 'quadro', exercicio],
    queryFn: () => fetchQuadro(exercicio!),
    enabled: exercicio !== null,
  });

  const [q, setQ] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [encerradas, setEncerradas] = useState(false);
  const [nova, setNova] = useState(false);
  const [lixeira, setLixeira] = useState(false);
  const [menu, setMenu] = useState<{ d: Cartao; ancora: HTMLElement } | null>(null);
  const [mover, setMover] = useState<{ d: Cartao; destino: Coluna } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [arrastado, setArrastado] = useState<Cartao | null>(null);
  const [alvo, setAlvo] = useState<string | null>(null);

  const visiveis = useMemo(() => {
    const termo = q.trim().toLowerCase();
    return (cartoes ?? []).filter(
      (d) =>
        (encerradas || !d.encerramento) &&
        (!termo || d.nome.toLowerCase().includes(termo)) &&
        (!responsavel || (responsavel === 'nenhum' ? !d.responsavel_id : d.responsavel_id === responsavel)),
    );
  }, [cartoes, q, responsavel, encerradas]);

  async function gravarEtapa(d: Cartao, destino: Coluna, transmitida_em: string | null) {
    await agirNaDeclaracao(d.id, 'post', '/mover', { version: d.version, coluna_id: destino.id, transmitida_em });
    await queryClient.invalidateQueries({ queryKey: ['irpf'] });
  }

  async function escolherEtapa(d: Cartao, destino: Coluna) {
    setMenu(null);
    setErro(null);
    if (precisaConfirmar(d, destino)) return setMover({ d, destino });
    try {
      await gravarEtapa(d, destino, null);
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível mover.'));
      void queryClient.invalidateQueries({ queryKey: ['irpf', 'quadro'] });
    }
  }

  return (
    <Box>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1} sx={{ mb: 3 }}>
        <Box>
          <Stack direction="row" spacing={1} alignItems="center">
            <ViewKanbanOutlinedIcon color="primary" />
            <Typography variant="h5">Declarações</Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {cartoes ? `${visiveis.length} declaração(ões)` : 'Carregando...'}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center">
          {pode('irpf.declaracoes', 'excluir') && (
            <Button startIcon={<DeleteOutlineIcon />} onClick={() => setLixeira(true)}>
              Lixeira
            </Button>
          )}
          {pode('irpf.declaracoes', 'editar') && exercicio !== null && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setNova(true)}>
              Nova declaração
            </Button>
          )}
        </Stack>
      </Stack>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems={{ md: 'center' }}>
          {seletor}
          <TextField size="small" placeholder="Buscar por nome" value={q} onChange={(e) => setQ(e.target.value)} fullWidth />
          <TextField select size="small" label="Responsável" value={responsavel} onChange={(e) => setResponsavel(e.target.value)} sx={{ minWidth: 180 }}>
            <MenuItem value="">Todos</MenuItem>
            {user && <MenuItem value={user.id}>Só as minhas</MenuItem>}
            <MenuItem value="nenhum">Sem responsável</MenuItem>
            {(opcoes?.usuarios ?? []).filter((u) => u.id !== user?.id).map((u) => (
              <MenuItem key={u.id} value={u.id}>
                {u.nome}
              </MenuItem>
            ))}
          </TextField>
          <FormControlLabel sx={{ whiteSpace: 'nowrap' }} control={<Switch checked={encerradas} onChange={(e) => setEncerradas(e.target.checked)} />} label="Mostrar encerradas" />
        </Stack>
      </Paper>

      {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar as declarações.')}</Alert>}
      {erro && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErro(null)}>{erro}</Alert>}

      {!cartoes && !error ? (
        <Box sx={{ p: 6, textAlign: 'center' }}>
          <CircularProgress />
        </Box>
      ) : (
        <Box sx={{ display: 'flex', gap: 1.5, overflowX: 'auto', pb: 2, alignItems: 'flex-start' }}>
          {opcoes?.colunas.map((k) => {
            const daColuna = visiveis.filter((d) => d.coluna_id === k.id);
            return (
              <Box key={k.id} component="section" aria-label={k.nome}
                onDragOver={(e) => {
                  if (!arrastado || arrastado.coluna_id === k.id) return;
                  e.preventDefault();
                  setAlvo(k.id);
                }}
                onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setAlvo(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setAlvo(null);
                  if (arrastado) void escolherEtapa(arrastado, k);
                }}
                sx={{ width: 268, flexShrink: 0, minHeight: 320, borderRadius: 1, bgcolor: alvo === k.id ? 'action.hover' : 'transparent' }}
              >
                <Stack direction="row" justifyContent="space-between" sx={{ mb: 1, pb: 0.75, borderBottom: 3, borderColor: k.cor }}>
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {k.nome}
                  </Typography>
                  <Mono>{daColuna.length}</Mono>
                </Stack>
                <Stack spacing={1}>
                  {daColuna.map((d) => (
                    <CartaoDeclaracao key={d.id} d={d} onMover={(ancora) => setMenu({ d, ancora })} onArrastar={setArrastado} />
                  ))}
                </Stack>
              </Box>
            );
          })}
        </Box>
      )}

      <Menu open={!!menu} anchorEl={menu?.ancora} onClose={() => setMenu(null)}>
        {menu &&
          opcoes?.colunas.map((k) => (
            <MenuItem key={k.id} disabled={k.id === menu.d.coluna_id} onClick={() => void escolherEtapa(menu.d, k)}>
              {k.nome}
            </MenuItem>
          ))}
      </Menu>
      {mover && (
        <MoverDialog declaracao={mover.d} destino={mover.destino} onMover={(data) => gravarEtapa(mover.d, mover.destino, data)} onFechar={() => setMover(null)} />
      )}
      {nova && exercicio !== null && <NovaDeclaracaoDialog exercicio={exercicio} onFechar={() => setNova(false)} />}
      {lixeira && <Lixeira onFechar={() => setLixeira(false)} />}
    </Box>
  );
}
