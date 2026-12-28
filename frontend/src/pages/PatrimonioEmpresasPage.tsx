import GroupsIcon from '@mui/icons-material/Groups';
import SearchIcon from '@mui/icons-material/Search';
import {
  Box,
  Chip,
  CircularProgress,
  FormControlLabel,
  InputAdornment,
  Paper,
  Stack,
  Switch,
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
import { useNavigate } from 'react-router-dom';
import { listEmpresasPatrimonio } from '../api/resources';
import { EmptyState, Mono } from '../components/ui';

/** Dados gerais do patrimônio: uma linha por empresa. */
export function PatrimonioEmpresasPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [soComImoveis, setSoComImoveis] = useState(false);
  const { data, isLoading } = useQuery({ queryKey: ['patrimonio-empresas'], queryFn: listEmpresasPatrimonio });

  const termo = q.trim().toLowerCase();
  const linhas = (data ?? []).filter(
    (e) =>
      (!soComImoveis || e.imoveis > 0) &&
      (!termo || `${e.codigo} ${e.nome} ${e.cnpj ?? ''}`.toLowerCase().includes(termo)),
  );

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 3 }}>
        <GroupsIcon color="primary" />
        <Typography variant="h5">Informações Gerais</Typography>
      </Stack>
      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
          <TextField
            placeholder="Buscar por código, nome ou CNPJ"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            size="small"
            fullWidth
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            }}
          />
          <FormControlLabel
            sx={{ whiteSpace: 'nowrap' }}
            control={<Switch checked={soComImoveis} onChange={(e) => setSoComImoveis(e.target.checked)} />}
            label="Só com imóveis"
          />
        </Stack>
      </Paper>
      <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
        {isLoading ? (
          <Box sx={{ p: 6, textAlign: 'center' }}>
            <CircularProgress />
          </Box>
        ) : linhas.length > 0 ? (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Código</TableCell>
                <TableCell>Empresa</TableCell>
                <TableCell>CNPJ</TableCell>
                <TableCell align="right">Imóveis</TableCell>
                <TableCell>Contas do IPTU</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {linhas.map((e) => (
                <TableRow key={e.cliente_id} hover sx={{ cursor: 'pointer' }} onClick={() => navigate(`/patrimonio/empresas/${e.cliente_id}`)}>
                  <TableCell>
                    <Mono>{e.codigo}</Mono>
                  </TableCell>
                  <TableCell sx={{ fontWeight: 600 }}>{e.nome}</TableCell>
                  <TableCell>{e.cnpj ? <Mono>{e.cnpj}</Mono> : '—'}</TableCell>
                  <TableCell align="right">{e.imoveis}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      variant="outlined"
                      color={e.contas_configuradas ? 'success' : 'default'}
                      label={e.contas_configuradas ? 'Configuradas' : 'Pendentes'}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <EmptyState message="Nenhuma empresa encontrada." />
        )}
      </Paper>
    </Box>
  );
}
