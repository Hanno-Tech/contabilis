import AddIcon from '@mui/icons-material/Add';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutline';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { Alert, Box, Button, Checkbox, Chip, CircularProgress, FormControlLabel, Paper, Stack, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiErrorMessage } from '../../api/client';
import { buscarContribuintes } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { useAtraso } from '../../components/irpf/comum';
import { ImportarContribuintesDialog } from '../../components/irpf/ImportarContribuintesDialog';
import { LoteDialog, ResumoLote } from '../../components/irpf/LoteDialog';
import { useExercicio } from '../../components/irpf/SeletorExercicio';
import { EmptyState, Mono } from '../../components/ui';

/** Pessoas físicas atendidas pelo setor. */
export function ContribuintesPage() {
  const navigate = useNavigate();
  const { pode } = useAuth();
  const [busca, setBusca] = useState('');
  const [inativos, setInativos] = useState(false);
  const q = useAtraso(busca);
  const emLote = pode('irpf.declaracoes', 'editar') && pode('irpf.declaracoes_equipe', 'editar');
  const { exercicio } = useExercicio();
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState<'lote' | 'importar' | null>(null);
  const [resumo, setResumo] = useState<{ resumo: string; ignoradas: { nome: string; motivo: string }[] } | null>(null);
  const { data, error } = useQuery({
    queryKey: ['irpf', 'contribuintes', { q, inativos }],
    queryFn: () => buscarContribuintes(q, inativos),
    placeholderData: keepPreviousData,
  });

  const ativos = (data ?? []).filter((c) => c.ativo);
  const alternar = (id: string) =>
    setSelecionados((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Box>
          <Stack direction="row" spacing={1} alignItems="center">
            <PeopleOutlineIcon color="primary" />
            <Typography variant="h5">Contribuintes</Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {data ? `${data.length} contribuinte(s)` : 'Carregando...'}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1}>
          {selecionados.size > 0 && (
            <Button variant="outlined" onClick={() => setDialogo('lote')}>
              Abrir declarações ({selecionados.size})
            </Button>
          )}
          {pode('irpf.contribuintes', 'editar') && (
            <>
              <Button variant="outlined" startIcon={<UploadFileIcon />} onClick={() => setDialogo('importar')}>
                Importar planilha
              </Button>
              <Button variant="contained" startIcon={<AddIcon />} onClick={() => navigate('/irpf/contribuintes/novo')}>
                Novo contribuinte
              </Button>
            </>
          )}
        </Stack>
      </Stack>
      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField placeholder="Buscar por nome ou CPF" value={busca} onChange={(e) => setBusca(e.target.value)} fullWidth size="small" />
          <FormControlLabel sx={{ whiteSpace: 'nowrap' }} control={<Switch checked={inativos} onChange={(e) => setInativos(e.target.checked)} />} label="Mostrar inativos" />
        </Stack>
      </Paper>
      {resumo && <ResumoLote {...resumo} onFechar={() => setResumo(null)} />}
      {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar os contribuintes.')}</Alert>}
      <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
        {!data ? (
          !error && (
            <Box sx={{ p: 6, textAlign: 'center' }}>
              <CircularProgress />
            </Box>
          )
        ) : data.length === 0 ? (
          <EmptyState message="Nenhum contribuinte encontrado." />
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                {emLote && (
                  <TableCell padding="checkbox">
                    <Checkbox
                      inputProps={{ 'aria-label': 'Selecionar todos' }}
                      checked={ativos.length > 0 && ativos.every((c) => selecionados.has(c.id))}
                      indeterminate={selecionados.size > 0 && !ativos.every((c) => selecionados.has(c.id))}
                      onChange={(e) => setSelecionados(new Set(e.target.checked ? ativos.map((c) => c.id) : []))}
                    />
                  </TableCell>
                )}
                <TableCell>Nome</TableCell>
                <TableCell>CPF</TableCell>
                <TableCell>Telefone</TableCell>
                <TableCell>Responsável padrão</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {data.map((c) => (
                <TableRow key={c.id} hover tabIndex={0} sx={{ cursor: 'pointer' }} onClick={() => navigate(`/irpf/contribuintes/${c.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/irpf/contribuintes/${c.id}`)}>
                  {emLote && (
                    <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                      <Checkbox inputProps={{ 'aria-label': `Selecionar ${c.nome}` }} disabled={!c.ativo} checked={selecionados.has(c.id)} onChange={() => alternar(c.id)} />
                    </TableCell>
                  )}
                  <TableCell sx={{ fontWeight: 600 }}>
                    {c.nome} {!c.ativo && <Chip size="small" label="Inativo" sx={{ ml: 1 }} />}
                  </TableCell>
                  <TableCell>
                    <Mono>{c.cpf}</Mono>
                  </TableCell>
                  <TableCell>{c.telefone ?? '—'}</TableCell>
                  <TableCell>{c.responsavel_nome ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Paper>
      {dialogo === 'importar' && <ImportarContribuintesDialog onFechar={() => setDialogo(null)} />}
      {dialogo === 'lote' && exercicio !== null && (
        <LoteDialog
          ids={[...selecionados]} exercicio={exercicio} onFechar={() => setDialogo(null)}
          onConcluir={(texto, ignoradas) => {
            setResumo({ resumo: texto, ignoradas });
            setSelecionados(new Set());
          }}
        />
      )}
    </Box>
  );
}
