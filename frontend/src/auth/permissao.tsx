import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Alert, Box, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import type { AcaoPermissao, Modulo } from '../lib/permissoes';
import { useAuth } from './AuthContext';

export function SemAcesso({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <Box sx={{ py: 10, textAlign: 'center' }}>
      <LockOutlinedIcon sx={{ fontSize: 40, color: 'text.disabled', mb: 1 }} />
      <Typography variant="h6">{titulo}</Typography>
      <Typography variant="body2" color="text.secondary">
        {texto}
      </Typography>
    </Box>
  );
}

/** Só mostra a tela a quem tem a permissão. Sem `acao`, exige ver. */
export function RequerPermissao({
  modulo,
  acao = 'ver',
  children,
}: {
  modulo: Modulo;
  acao?: AcaoPermissao;
  children: ReactNode;
}) {
  const { pode } = useAuth();
  if (pode(modulo, acao)) return <>{children}</>;
  return <SemAcesso titulo="Você não tem acesso a esta tela" texto="Se precisar dela, peça a um administrador." />;
}

export function RequerAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  if (isAdmin) return <>{children}</>;
  return <SemAcesso titulo="Você não tem acesso a esta tela" texto="Ela é só para administradores." />;
}

/**
 * Campos de um formulário que também serve de tela de consulta. Sem permissão
 * de editar, o conteúdo aparece mas não aceita foco nem clique (`inert`).
 */
export function AreaEdicao({
  podeEditar,
  semAviso,
  children,
}: {
  podeEditar: boolean;
  /** Para a segunda área da mesma tela: o aviso já apareceu. */
  semAviso?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {!podeEditar && !semAviso && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Somente leitura: você pode ver este registro, mas não alterá-lo.
        </Alert>
      )}
      {/* `inert` ainda não está nos tipos do React 18; como texto, vira o atributo HTML. */}
      <Box {...(podeEditar ? {} : { inert: '' })}>{children}</Box>
    </>
  );
}
