import { Box, Button, CircularProgress, Stack, Typography } from '@mui/material';
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from './AuthContext';

export function ProtectedRoute() {
  const { user, loading, semConexao, recarregar, logout } = useAuth();

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <CircularProgress />
      </Box>
    );
  }
  if (!user && semConexao) {
    return (
      <Stack spacing={2} alignItems="center" justifyContent="center" sx={{ height: '100vh' }}>
        <Typography>Não foi possível falar com o servidor.</Typography>
        <Stack direction="row" spacing={1}>
          <Button variant="contained" onClick={() => void recarregar()}>
            Tentar de novo
          </Button>
          <Button onClick={logout}>Sair</Button>
        </Stack>
      </Stack>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}
