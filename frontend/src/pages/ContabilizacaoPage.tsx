import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  Link,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { apiErrorMessage } from '../api/client';
import { fetchContabilizacao, listClientes } from '../api/resources';
import { SectionCard } from '../components/ui';
import { isoParaBr } from '../lib/datas';
import { moeda } from '../lib/formatos';
import { baixarPlanilhaLancamentos } from '../lib/planilha-lancamentos';

/** Planilha de lançamentos contábeis do IPTU, uma empresa por vez. */
export function ContabilizacaoPage() {
  const [searchParams] = useSearchParams();
  const [clienteId, setClienteId] = useState(searchParams.get('cliente') ?? '');
  const [ano, setAno] = useState(String(new Date().getFullYear()));
  const exercicio = Number(ano);

  const { data: clientes } = useQuery({ queryKey: ['clientes', 'todos'], queryFn: () => listClientes({}) });
  const { data, error, isFetching } = useQuery({
    queryKey: ['contabilizacao', clienteId, exercicio],
    queryFn: () => fetchContabilizacao(clienteId, exercicio),
    enabled: !!clienteId && ano.length === 4,
    refetchOnMount: 'always',
  });

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 3 }}>
        <ReceiptLongOutlinedIcon color="primary" />
        <Typography variant="h5">Contabilização do IPTU</Typography>
      </Stack>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <Autocomplete
            options={clientes ?? []}
            value={clientes?.find((c) => c.id === clienteId) ?? null}
            onChange={(_, c) => setClienteId(c?.id ?? '')}
            getOptionLabel={(c) => `${c.codigo} — ${c.nome}`}
            sx={{ flex: 1 }}
            renderInput={(params) => <TextField {...params} label="Empresa" size="small" />}
          />
          <TextField label="Exercício" type="number" size="small" value={ano} onChange={(e) => setAno(e.target.value)} sx={{ width: 130 }} />
          <Button
            variant="contained"
            startIcon={<FileDownloadOutlinedIcon />}
            disabled={isFetching || !data?.lancamentos.length}
            onClick={() => data && baixarPlanilhaLancamentos(data.lancamentos, `lancamentos-iptu-${data.cliente.codigo}-${data.exercicio}.xlsx`)}
          >
            Gerar planilha
          </Button>
        </Stack>
      </Paper>

      {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível montar a contabilização.')}</Alert>}
      {isFetching && !data && (
        <Box sx={{ p: 6, textAlign: 'center' }}>
          <CircularProgress />
        </Box>
      )}
      {!clienteId && <Typography color="text.secondary">Selecione a empresa.</Typography>}

      {data && (
        <>
          {data.faltando.length > 0 && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Cadastre antes: {data.faltando.join('; ')}.{' '}
              <Link component={RouterLink} to={`/patrimonio/empresas/${clienteId}`}>
                Abrir dados da empresa
              </Link>
            </Alert>
          )}
          {data.ignorados.length > 0 && (
            <Alert severity="info" sx={{ mb: 2 }}>
              {data.ignorados.length} imóvel(is) fora da planilha:
              <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2 }}>
                {data.ignorados.map((i) => (
                  <li key={i.imovel_id}>
                    <Link component={RouterLink} to={`/patrimonio/imoveis/${i.imovel_id}/editar`}>
                      Imóvel nº {i.numero_ordem}
                    </Link>
                    : {i.motivo}
                  </li>
                ))}
              </Box>
            </Alert>
          )}

          <SectionCard title={`Imóveis incluídos (${data.incluidos.length})`}>
            {data.incluidos.length > 0 ? (
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Nº</TableCell>
                    <TableCell>Matrícula</TableCell>
                    <TableCell>Município</TableCell>
                    <TableCell align="right">IPTU {data.exercicio}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {data.incluidos.map((i) => (
                    <TableRow key={i.imovel_id}>
                      <TableCell>{i.numero_ordem}</TableCell>
                      <TableCell>{i.matricula}</TableCell>
                      <TableCell>{i.municipio ?? '—'}</TableCell>
                      <TableCell align="right">{moeda(i.valor_iptu)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Typography variant="body2" color="text.disabled">
                Nenhum imóvel desta empresa tem IPTU para {data.exercicio}.
              </Typography>
            )}
          </SectionCard>

          {data.lancamentos.length > 0 && (
            <SectionCard title={`Prévia dos lançamentos (${data.lancamentos.length})`}>
              <Box sx={{ maxHeight: 420, overflow: 'auto' }}>
                <Table size="small" stickyHeader>
                  <TableHead>
                    <TableRow>
                      <TableCell>Data</TableCell>
                      <TableCell>Débito</TableCell>
                      <TableCell>Crédito</TableCell>
                      <TableCell align="right">Valor</TableCell>
                      <TableCell>Histórico</TableCell>
                      <TableCell>Complemento</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.lancamentos.map((l, i) => (
                      <TableRow key={i}>
                        <TableCell>{isoParaBr(l.data)}</TableCell>
                        <TableCell>{l.conta_debito}</TableCell>
                        <TableCell>{l.conta_credito}</TableCell>
                        <TableCell align="right">{moeda(l.valor)}</TableCell>
                        <TableCell>{l.codigo_historico}</TableCell>
                        <TableCell>{l.complemento}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            </SectionCard>
          )}
        </>
      )}
    </Box>
  );
}
