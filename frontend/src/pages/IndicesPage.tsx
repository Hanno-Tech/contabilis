import CalculateOutlinedIcon from '@mui/icons-material/CalculateOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PercentIcon from '@mui/icons-material/Percent';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  IconButton,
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
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { apiErrorMessage } from '../api/client';
import { calcularValoresVenais, excluirIndice, listIndices, salvarIndice } from '../api/resources';
import { useAuth } from '../auth/AuthContext';
import { EmptyState, SectionCard } from '../components/ui';
import { lerDecimal, percentual } from '../lib/formatos';
import type { ResultadoCalculo } from '../types';

function Resultado({ r }: { r: ResultadoCalculo }) {
  return (
    <Alert severity={r.ignorados.length ? 'warning' : 'success'} sx={{ mb: 2 }}>
      <strong>{r.exercicio}:</strong> {r.calculados} valor(es) venal(is) calculado(s)
      {r.semAlteracao > 0 && `, ${r.semAlteracao} já estavam atualizados`}
      {r.ignorados.length > 0 && `, ${r.ignorados.length} imóvel(is) sem cálculo:`}
      {r.ignorados.length > 0 && (
        <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2, maxHeight: 180, overflow: 'auto' }}>
          {r.ignorados.map((i) => (
            <li key={i.imovel_id}>
              <RouterLink to={`/patrimonio/imoveis/${i.imovel_id}/editar`}>{i.descricao}</RouterLink>: {i.motivo}
            </li>
          ))}
        </Box>
      )}
    </Alert>
  );
}

/** Índices de atualização do valor venal, por município e ano. */
export function IndicesPage() {
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const podeEditar = pode('patrimonio.indices', 'editar');
  const { data } = useQuery({ queryKey: ['indices'], queryFn: listIndices });
  const [municipio, setMunicipio] = useState('');
  const [ano, setAno] = useState(String(new Date().getFullYear() + 1));
  const [indice, setIndice] = useState('');
  const [anoCalculo, setAnoCalculo] = useState(String(new Date().getFullYear() + 1));
  const [resultados, setResultados] = useState<ResultadoCalculo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function executar(acao: () => Promise<ResultadoCalculo[]>) {
    setErro(null);
    setResultados([]);
    setOcupado(true);
    try {
      setResultados(await acao());
      queryClient.invalidateQueries({ queryKey: ['indices'] });
      queryClient.invalidateQueries({ queryKey: ['exercicios'] });
      queryClient.invalidateQueries({ queryKey: ['contabilizacao'] });
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível concluir.'));
    } finally {
      setOcupado(false);
    }
  }

  function adicionar(e: React.FormEvent) {
    e.preventDefault();
    const p = lerDecimal(indice);
    if (!municipio.trim() || p === null || Number.isNaN(p)) {
      setErro('Informe o município, o ano e o índice.');
      return;
    }
    executar(async () => {
      const res = await salvarIndice({ municipio: municipio.trim(), exercicio: Number(ano), percentual: p });
      setIndice('');
      return res.calculos;
    });
  }

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
        <PercentIcon color="primary" />
        <Typography variant="h5">Índices do valor venal</Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Valor venal do ano = valor do ano anterior + índice do município. Imóveis rurais, inativos ou com valor
        digitado manualmente não são alterados.
      </Typography>

      {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
      {resultados.map((r) => (
        <Resultado key={r.exercicio} r={r} />
      ))}

      {podeEditar && (
        <SectionCard title="Inserir ou corrigir índice">
          <Stack component="form" onSubmit={adicionar} direction={{ xs: 'column', md: 'row' }} spacing={2} alignItems="flex-start">
            <Autocomplete
              freeSolo
              options={data?.municipios ?? []}
              inputValue={municipio}
              onInputChange={(_, v) => setMunicipio(v)}
              sx={{ flex: 1, width: '100%' }}
              renderInput={(params) => <TextField {...params} label="Município" size="small" />}
            />
            <TextField label="Ano" type="number" size="small" value={ano} onChange={(e) => setAno(e.target.value)} sx={{ width: 110 }} />
            <TextField label="Índice (%)" size="small" value={indice} onChange={(e) => setIndice(e.target.value)} sx={{ width: 140 }} helperText="Ex.: 4,62" />
            <Button type="submit" variant="contained" disabled={ocupado}>
              Salvar e calcular
            </Button>
          </Stack>
        </SectionCard>
      )}

      {podeEditar && (
        <SectionCard title="Calcular todos os clientes">
          <Stack direction="row" spacing={2} alignItems="center">
            <TextField label="Ano" type="number" size="small" value={anoCalculo} onChange={(e) => setAnoCalculo(e.target.value)} sx={{ width: 110 }} />
            <Button
              variant="outlined"
              startIcon={<CalculateOutlinedIcon />}
              disabled={ocupado}
              onClick={() => executar(async () => [await calcularValoresVenais(Number(anoCalculo))])}
            >
              {ocupado ? 'Calculando...' : 'Calcular valor venal'}
            </Button>
          </Stack>
        </SectionCard>
      )}

      <Paper variant="outlined">
        {data && data.indices.length > 0 ? (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Ano</TableCell>
                <TableCell>Município</TableCell>
                <TableCell align="right">Índice</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {data.indices.map((i) => (
                <TableRow key={i.id} hover>
                  <TableCell>{i.exercicio}</TableCell>
                  <TableCell>{i.municipio}</TableCell>
                  <TableCell align="right">{percentual(i.percentual)}</TableCell>
                  <TableCell align="right">
                    {pode('patrimonio.indices', 'excluir') && (
                      <IconButton
                        size="small"
                        aria-label={`Excluir índice de ${i.municipio} ${i.exercicio}`}
                        onClick={async () => {
                          if (!window.confirm('Excluir este índice? Os valores já calculados são mantidos.')) return;
                          await excluirIndice(i.id);
                          queryClient.invalidateQueries({ queryKey: ['indices'] });
                        }}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState message="Nenhum índice cadastrado." />
        )}
      </Paper>
    </Box>
  );
}
