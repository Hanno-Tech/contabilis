import { Alert, Box, CircularProgress, Link, Paper, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { apiErrorMessage } from '../../api/client';
import { fetchAlteracoesIrpf } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { useAtraso } from '../../components/irpf/comum';
import { EmptyState, Mono } from '../../components/ui';
import type { AlteracaoIrpf } from '../../types-irpf';

/** O que foi feito no setor, do mais novo para o mais antigo. */
export function AlteracoesIrpfPage() {
  const { pode } = useAuth();
  const [busca, setBusca] = useState('');
  const q = useAtraso(busca.trim());
  const { data, error } = useQuery({ queryKey: ['irpf', 'alteracoes', q], queryFn: () => fetchAlteracoesIrpf(q), placeholderData: keepPreviousData });
  const destino = (a: AlteracaoIrpf) => {
    if (a.declaracao_id) return a.na_lixeira || !pode('irpf.declaracoes', 'ver') ? null : `/irpf/declaracoes/${a.declaracao_id}`;
    return a.contribuinte_id && pode('irpf.contribuintes', 'ver') ? `/irpf/contribuintes/${a.contribuinte_id}` : null;
  };
  return (
    <Box>
      <Typography variant="h5" sx={{ mb: 2 }}>Alterações do Imposto de Renda</Typography>
      <TextField size="small" fullWidth placeholder="Buscar por contribuinte, pessoa ou ação" value={busca} onChange={(e) => setBusca(e.target.value)} sx={{ mb: 2 }} />
      {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar as alterações.')}</Alert>}
      <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
        {!data ? !error && <Box sx={{ p: 6, textAlign: 'center' }}><CircularProgress /></Box> : data.length === 0 ? <EmptyState message="Nada encontrado." /> : (
          <Table size="small">
            <TableHead><TableRow><TableCell>Quando</TableCell><TableCell>Quem</TableCell><TableCell>O quê</TableCell><TableCell>Contribuinte</TableCell></TableRow></TableHead>
            <TableBody>
              {data.map((a) => {
                const para = destino(a);
                const nome = `${a.nome ?? ''}${a.exercicio ? ` · ${a.exercicio}` : ''}`;
                return (
                  <TableRow key={a.id} hover>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}><Mono>{new Date(a.created_at).toLocaleString('pt-BR')}</Mono></TableCell>
                    <TableCell>{a.usuario_nome}</TableCell>
                    <TableCell>{a.descricao}</TableCell>
                    <TableCell>{para ? <Link component={RouterLink} to={para}>{nome}</Link> : nome}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Paper>
      {data?.length === 300 && <Typography variant="caption" color="text.secondary">Mostrando as 300 mais recentes. Use a busca para achar as anteriores.</Typography>}
    </Box>
  );
}
