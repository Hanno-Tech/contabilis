import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveIcon from '@mui/icons-material/Save';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { apiErrorMessage, isConflict } from '../../api/client';
import {
  fetchModulosAdmin,
  fetchUsuarioAdmin,
  listAlteracoesAcesso,
  listUsuariosAdmin,
  salvarAcesso,
} from '../../api/resources';
import { useAuth } from '../../auth/AuthContext';
import { MatrizPermissoes, type Matriz } from '../../components/MatrizPermissoes';
import { Mono, SectionCard, SituacaoChip } from '../../components/ui';
import type { PermissaoModulo } from '../../types';

const paraMatriz = (permissoes: PermissaoModulo[]): Matriz =>
  Object.fromEntries(permissoes.map(({ modulo, ...p }) => [modulo, p]));

const iguais = (a: Matriz, b: Matriz) =>
  Object.keys(a).every((m) => a[m].ver === b[m]?.ver && a[m].editar === b[m]?.editar && a[m].excluir === b[m]?.excluir);

/** Acesso de uma pessoa: administrador, matriz de permissões e histórico. */
export function AdminUsuarioPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { user, recarregar } = useAuth();

  const chave = ['admin', 'usuario', id];
  const { data: alvo, error, refetch } = useQuery({ queryKey: chave, queryFn: () => fetchUsuarioAdmin(id) });
  const { data: modulos } = useQuery({ queryKey: ['admin', 'modulos'], queryFn: fetchModulosAdmin });
  const { data: usuarios } = useQuery({ queryKey: ['admin', 'usuarios'], queryFn: listUsuariosAdmin });
  const { data: historico } = useQuery({ queryKey: ['admin', 'alteracoes', id], queryFn: () => listAlteracoesAcesso(id) });

  const [isAdmin, setIsAdmin] = useState(false);
  const [matriz, setMatriz] = useState<Matriz | null>(null);
  const [mensagem, setMensagem] = useState<{ tipo: 'success' | 'error' | 'info'; texto: string } | null>(null);
  const [conflito, setConflito] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!alvo) return;
    setIsAdmin(alvo.is_admin);
    setMatriz(paraMatriz(alvo.permissoes));
  }, [alvo]);

  if (error) return <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar o usuário.')}</Alert>;
  if (!alvo || !modulos || !matriz) {
    return (
      <Box sx={{ p: 6, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  const souEu = alvo.id === user?.id;
  const mudou = isAdmin !== alvo.is_admin || !iguais(matriz, paraMatriz(alvo.permissoes));

  async function salvar() {
    if (!alvo || !matriz) return;
    if (isAdmin && !alvo.is_admin) {
      if (!window.confirm(`Tornar ${alvo.nome} administrador(a)? A pessoa poderá acessar tudo e mudar o acesso de todos.`)) return;
    }
    if (!isAdmin && alvo.is_admin && souEu) {
      if (!window.confirm('Remover o SEU acesso de administrador? Você não poderá mais abrir esta tela.')) return;
    }
    setSalvando(true);
    setMensagem(null);
    setConflito(false);
    try {
      const salvo = await salvarAcesso(id, {
        version: alvo.version,
        is_admin: isAdmin,
        permissoes: Object.entries(matriz).map(([modulo, p]) => ({ modulo, ...p })),
      });
      queryClient.setQueryData(chave, salvo);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'usuarios'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'alteracoes'] });
      setMensagem({ tipo: 'success', texto: 'Acesso salvo. Já vale na próxima ação da pessoa no sistema.' });
      if (souEu) await recarregar();
    } catch (err) {
      if (isConflict(err)) setConflito(true);
      else setMensagem({ tipo: 'error', texto: apiErrorMessage(err, 'Não foi possível salvar o acesso.') });
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Box>
      <Button startIcon={<ArrowBackIcon />} component={RouterLink} to="/admin/usuarios" sx={{ mb: 2 }}>
        Voltar
      </Button>
      <Stack direction="row" spacing={1.5} alignItems="center">
        <Typography variant="h5">{alvo.nome}</Typography>
        <SituacaoChip situacao={alvo.ativo ? 'Ativo' : 'Inativo'} />
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        <Mono>@{alvo.username}</Mono>
        {souEu && ' · é você'}
      </Typography>

      {mensagem && (
        <Alert severity={mensagem.tipo} sx={{ mb: 2 }}>
          {mensagem.texto}
        </Alert>
      )}
      {conflito && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                setConflito(false);
                void refetch();
              }}
            >
              Recarregar
            </Button>
          }
        >
          Outra pessoa alterou este acesso enquanto você editava. Recarregue para ver como ficou.
        </Alert>
      )}

      <SectionCard title="Administrador">
        <FormControlLabel
          control={<Switch checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />}
          label="Acessa todos os módulos e define as permissões de todos"
        />
      </SectionCard>

      <SectionCard
        title="Permissões por módulo"
        action={
          <Autocomplete
            size="small"
            sx={{ width: { xs: 180, sm: 280 } }}
            options={(usuarios ?? []).filter((u) => u.id !== id)}
            getOptionLabel={(u) => u.nome}
            getOptionKey={(u) => u.id}
            value={null}
            blurOnSelect
            clearOnBlur
            disabled={isAdmin}
            onChange={(_, u) => {
              if (!u) return;
              setMatriz(paraMatriz(u.permissoes));
              setMensagem({ tipo: 'info', texto: `Permissões copiadas de ${u.nome}. Confira e salve.` });
            }}
            renderInput={(params) => <TextField {...params} label="Copiar de outra pessoa" />}
          />
        }
      >
        {isAdmin && (
          <Alert severity="info" sx={{ mb: 2 }}>
            Administradores acessam tudo. O que está marcado abaixo volta a valer se a pessoa deixar de ser.
          </Alert>
        )}
        <Box sx={{ overflowX: 'auto' }}>
          <MatrizPermissoes modulos={modulos} valor={matriz} onChange={setMatriz} disabled={isAdmin} />
        </Box>
      </SectionCard>

      <Stack
        direction="row"
        spacing={2}
        justifyContent="flex-end"
        alignItems="center"
        sx={{ position: 'sticky', bottom: 0, zIndex: 1, py: 1.5, mb: 2, bgcolor: 'background.default' }}
      >
        {mudou && (
          <Typography variant="body2" color="text.secondary">
            Alterações não salvas
          </Typography>
        )}
        <Button variant="contained" startIcon={<SaveIcon />} disabled={!mudou || salvando} onClick={() => void salvar()}>
          {salvando ? 'Salvando...' : 'Salvar'}
        </Button>
      </Stack>

      <SectionCard title="Histórico de acesso">
        {historico && historico.length > 0 ? (
          <Stack spacing={2}>
            {historico.map((h) => (
              <Box key={h.id}>
                <Typography variant="body2">
                  <strong>{h.usuario_nome}</strong> em <Mono>{new Date(h.created_at).toLocaleString('pt-BR')}</Mono>
                </Typography>
                {h.alteracoes.map((a) => (
                  <Typography key={a.campo} variant="body2" color="text.secondary">
                    {a.rotulo}: {a.de} → {a.para}
                  </Typography>
                ))}
              </Box>
            ))}
          </Stack>
        ) : (
          <Typography variant="body2" color="text.disabled">
            Nenhuma mudança registrada.
          </Typography>
        )}
      </SectionCard>
    </Box>
  );
}
