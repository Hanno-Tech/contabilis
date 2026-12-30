import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { Alert, Box, Button, CircularProgress, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, Tab, Tabs, TextField, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { apiErrorMessage } from '../../api/client';
import { fetchRelatorioIrpf, listRelatoriosIrpf } from '../../api/irpf';
import { useExercicio } from '../../components/irpf/SeletorExercicio';
import { EmptyState } from '../../components/ui';
import { exportRelatorioExcel } from '../../lib/exportExcel';

export function RelatoriosIrpfPage() {
  const { exercicio, seletor } = useExercicio();
  const { data: catalogo } = useQuery({ queryKey: ['irpf', 'relatorios'], queryFn: listRelatoriosIrpf });
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const chave = escolhido ?? catalogo?.[0]?.key ?? null;
  const { data: rel, error } = useQuery({
    queryKey: ['irpf', 'relatorio', chave, exercicio],
    queryFn: () => fetchRelatorioIrpf(chave!, exercicio!),
    enabled: !!chave && exercicio !== null,
  });
  const termo = q.trim().toLowerCase();
  const linhas = rel?.linhas.filter((l) => !termo || Object.values(l).some((v) => String(v).toLowerCase().includes(termo))) ?? [];
  const valor = (v: unknown) => (typeof v === 'number' ? v.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : String(v ?? ''));

  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h5">Relatórios do Imposto de Renda</Typography>
        {seletor}
      </Stack>
      {catalogo?.length === 0 && <EmptyState message="Nenhum relatório liberado para você." />}
      {chave && (
        <>
          <Tabs value={chave} onChange={(_, v) => setEscolhido(v)} variant="scrollable" sx={{ mb: 1 }}>
            {catalogo!.map((r) => <Tab key={r.key} value={r.key} label={r.titulo} />)}
          </Tabs>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{catalogo!.find((r) => r.key === chave)?.descricao}</Typography>
          <Stack direction="row" spacing={2} sx={{ mb: 2 }}>
            <TextField size="small" fullWidth placeholder="Filtrar" value={q} onChange={(e) => setQ(e.target.value)} />
            <Button variant="contained" startIcon={<FileDownloadOutlinedIcon />} disabled={!linhas.length} onClick={() => exportRelatorioExcel({ ...rel!, linhas })}>Excel</Button>
          </Stack>
          {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível gerar o relatório.')}</Alert>}
          {!rel && !error && <Box sx={{ p: 6, textAlign: 'center' }}><CircularProgress /></Box>}
          {rel && (
            <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
              {linhas.length === 0 ? <EmptyState message="Nada a mostrar." /> : (
                <Table size="small">
                  <TableHead><TableRow>{rel.colunas.map((c) => <TableCell key={c.key}>{c.label}</TableCell>)}</TableRow></TableHead>
                  <TableBody>
                    {linhas.map((l, i) => <TableRow key={i} hover>{rel.colunas.map((c) => <TableCell key={c.key}>{valor(l[c.key])}</TableCell>)}</TableRow>)}
                  </TableBody>
                </Table>
              )}
            </Paper>
          )}
        </>
      )}
    </Box>
  );
}
