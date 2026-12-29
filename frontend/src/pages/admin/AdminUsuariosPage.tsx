import ManageAccountsOutlinedIcon from '@mui/icons-material/ManageAccountsOutlined';
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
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
import { useNavigate } from 'react-router-dom';
import { apiErrorMessage } from '../../api/client';
import { fetchModulosAdmin, listUsuariosAdmin } from '../../api/resources';
import { EmptyState, Mono, SituacaoChip } from '../../components/ui';
import type { ModuloAdmin, UsuarioAdmin } from '../../types';

/** Setores em que a pessoa vê ao menos um módulo. */
function setoresLiberados(u: UsuarioAdmin, modulos: ModuloAdmin[]): string[] {
  const visiveis = new Set(u.permissoes.filter((p) => p.ver).map((p) => p.modulo));
  return [...new Set(modulos.filter((m) => visiveis.has(m.modulo)).map((m) => m.grupo))];
}

/** Usuários do sistema e o acesso de cada um. Só administradores. */
export function AdminUsuariosPage() {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const { data: usuarios, error } = useQuery({ queryKey: ['admin', 'usuarios'], queryFn: listUsuariosAdmin });
  const { data: modulos } = useQuery({ queryKey: ['admin', 'modulos'], queryFn: fetchModulosAdmin });

  const termo = q.trim().toLowerCase();
  const filtrados = usuarios?.filter((u) => `${u.nome} ${u.username}`.toLowerCase().includes(termo));

  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center">
        <ManageAccountsOutlinedIcon color="primary" />
        <Typography variant="h5">Usuários e permissões</Typography>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Escolha uma pessoa para definir o que ela pode ver, editar e excluir em cada módulo.
      </Typography>

      {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar os usuários.')}</Alert>}

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <TextField placeholder="Buscar por nome ou usuário" value={q} onChange={(e) => setQ(e.target.value)} fullWidth size="small" />
      </Paper>

      <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
        {!filtrados || !modulos ? (
          !error && (
            <Box sx={{ p: 6, textAlign: 'center' }}>
              <CircularProgress />
            </Box>
          )
        ) : filtrados.length > 0 ? (
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Nome</TableCell>
                <TableCell>Usuário</TableCell>
                <TableCell>Situação</TableCell>
                <TableCell>Acesso</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filtrados.map((u) => {
                const setores = setoresLiberados(u, modulos);
                return (
                  <TableRow
                    key={u.id}
                    hover
                    tabIndex={0}
                    sx={{ cursor: 'pointer' }}
                    onClick={() => navigate(`/admin/usuarios/${u.id}`)}
                    onKeyDown={(e) => e.key === 'Enter' && navigate(`/admin/usuarios/${u.id}`)}
                  >
                    <TableCell sx={{ fontWeight: 600 }}>{u.nome}</TableCell>
                    <TableCell>
                      <Mono>{u.username}</Mono>
                    </TableCell>
                    <TableCell>
                      <SituacaoChip situacao={u.ativo ? 'Ativo' : 'Inativo'} />
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                        {u.is_admin ? (
                          <Chip size="small" color="primary" label="Administrador" />
                        ) : setores.length > 0 ? (
                          setores.map((s) => <Chip key={s} size="small" variant="outlined" label={s} />)
                        ) : (
                          <Typography variant="body2" color="text.disabled">
                            Sem acesso
                          </Typography>
                        )}
                      </Stack>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <EmptyState message="Nenhum usuário encontrado." />
        )}
      </Paper>
    </Box>
  );
}
