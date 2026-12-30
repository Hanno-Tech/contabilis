import NotificationsActiveIcon from '@mui/icons-material/NotificationsActive';
import { Alert, Box, Chip, CircularProgress, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiErrorMessage } from '../../api/client';
import { fetchAlertas } from '../../api/irpf';
import { EmptyState, Mono, formatDate } from '../../components/ui';
import { TIPO_ALERTA } from '../../lib/irpf';
import type { Alerta } from '../../types-irpf';

function quando({ dias }: Alerta): string {
  if (dias === null) return '';
  if (dias < 0) return `há ${-dias} dia(s)`;
  return dias === 0 ? 'hoje' : `em ${dias} dia(s)`;
}

/** Tudo que pede atenção no setor, do mais urgente para o menos. */
export function AlertasPage() {
  const navigate = useNavigate();
  const { data, error } = useQuery({ queryKey: ['irpf', 'alertas'], queryFn: fetchAlertas });
  const [tipo, setTipo] = useState<Alerta['tipo'] | null>(null);
  const tipos = (Object.keys(TIPO_ALERTA) as Alerta['tipo'][]).filter((t) => data?.some((a) => a.tipo === t));
  const visiveis = data?.filter((a) => !tipo || a.tipo === tipo);

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
        <NotificationsActiveIcon color="primary" />
        <Typography variant="h5">Alertas do Imposto de Renda</Typography>
      </Stack>
      {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar os alertas.')}</Alert>}
      {tipos.length > 0 && (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
          <Chip label={`Todos · ${data!.length}`} color={tipo ? 'default' : 'primary'} onClick={() => setTipo(null)} />
          {tipos.map((t) => (
            <Chip key={t} label={`${TIPO_ALERTA[t]} · ${data!.filter((a) => a.tipo === t).length}`} color={tipo === t ? 'primary' : 'default'} onClick={() => setTipo(t)} />
          ))}
        </Stack>
      )}
      <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
        {!visiveis ? (
          !error && (
            <Box sx={{ p: 6, textAlign: 'center' }}>
              <CircularProgress />
            </Box>
          )
        ) : visiveis.length === 0 ? (
          <EmptyState message="Nada pendente. Tudo em dia." />
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>O que fazer</TableCell>
                <TableCell>Contribuinte</TableCell>
                <TableCell>Data</TableCell>
                <TableCell>Responsável</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {visiveis.map((a, i) => {
                const abrir = () => navigate(a.declaracao_id ? `/irpf/declaracoes/${a.declaracao_id}` : `/irpf/contribuintes/${a.contribuinte_id}`);
                return (
                  <TableRow key={i} hover tabIndex={0} sx={{ cursor: 'pointer' }} onClick={abrir} onKeyDown={(e) => e.key === 'Enter' && abrir()}>
                    <TableCell sx={{ fontWeight: 600 }}>{a.titulo}</TableCell>
                    <TableCell>
                      {a.nome} {a.exercicio && <Mono sx={{ color: 'text.secondary' }}>{a.exercicio}</Mono>}
                    </TableCell>
                    <TableCell>
                      {a.data && (
                        <>
                          <Mono>{formatDate(a.data)}</Mono>{' '}
                          <Typography component="span" variant="body2" color={a.dias! < 0 ? 'error' : 'text.secondary'}>
                            {quando(a)}
                          </Typography>
                        </>
                      )}
                    </TableCell>
                    <TableCell>{a.responsavel_nome ?? '—'}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Paper>
    </Box>
  );
}
