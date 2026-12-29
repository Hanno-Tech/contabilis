import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveIcon from '@mui/icons-material/Save';
import { Alert, Box, Button, CircularProgress, Grid, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { apiErrorMessage } from '../api/client';
import { fetchEmpresaPatrimonio, salvarEmpresaPatrimonio } from '../api/resources';
import { useAuth } from '../auth/AuthContext';
import { AreaEdicao } from '../auth/permissao';
import { SectionCard } from '../components/ui';

const QUADROS = [
  {
    titulo: 'IPTU — lançamento anual (01/01)',
    nota: 'Valor cheio do IPTU do exercício.',
    campos: [
      ['iptu_anual_debito', 'Conta débito'],
      ['iptu_anual_credito', 'Conta crédito'],
      ['iptu_anual_historico', 'Código do histórico'],
    ],
  },
  {
    titulo: 'IPTU — apropriação mensal',
    nota: 'Doze lançamentos, no último dia de cada mês, proporcionais aos dias.',
    campos: [
      ['iptu_mensal_debito', 'Conta débito'],
      ['iptu_mensal_credito', 'Conta crédito'],
      ['iptu_mensal_historico', 'Código do histórico'],
    ],
  },
  {
    titulo: 'Outras colunas da planilha (opcionais)',
    nota: 'Preenchidas em todos os lançamentos, se informadas.',
    campos: [
      ['codigo_filial', 'Código matriz/filial'],
      ['centro_custo_debito', 'Centro de custo débito'],
      ['centro_custo_credito', 'Centro de custo crédito'],
    ],
  },
] as const;

const CHAVES = [...QUADROS.flatMap((q) => q.campos.map(([k]) => k as string)), 'observacoes'];

export function PatrimonioEmpresaPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const podeEditar = pode('patrimonio.informacoes', 'editar');
  const { data, error } = useQuery({
    queryKey: ['patrimonio-empresa', id],
    queryFn: () => fetchEmpresaPatrimonio(id),
  });
  const [form, setForm] = useState<Record<string, string>>({});
  const [version, setVersion] = useState(0);
  const [mensagem, setMensagem] = useState<{ tipo: 'success' | 'error'; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [carregado, setCarregado] = useState(false);

  useEffect(() => {
    // Carrega uma vez: uma atualização em segundo plano não apaga o que está sendo digitado.
    if (!data || carregado) return;
    setForm(Object.fromEntries(CHAVES.map((k) => [k, String(data.dados?.[k] ?? '')])));
    setVersion(Number(data.dados?.version ?? 0));
    setCarregado(true);
  }, [data, carregado]);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    setMensagem(null);
    try {
      const salvo = await salvarEmpresaPatrimonio(id, { ...form, version });
      setVersion(Number(salvo.dados?.version ?? 0));
      queryClient.setQueryData(['patrimonio-empresa', id], salvo);
      queryClient.invalidateQueries({ queryKey: ['patrimonio-empresas'] });
      queryClient.invalidateQueries({ queryKey: ['contabilizacao'] });
      setMensagem({ tipo: 'success', texto: 'Dados salvos.' });
    } catch (err) {
      setMensagem({ tipo: 'error', texto: apiErrorMessage(err, 'Não foi possível salvar.') });
    } finally {
      setSalvando(false);
    }
  }

  if (error) return <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar a empresa.')}</Alert>;
  if (!data || !carregado) {
    return (
      <Box sx={{ p: 6, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  const campo = (key: string, label: string, extra: object = {}) => (
    <TextField
      label={label}
      value={form[key] ?? ''}
      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
      fullWidth
      size="small"
      {...extra}
    />
  );

  return (
    <Box component="form" onSubmit={salvar}>
      <Button startIcon={<ArrowBackIcon />} component={RouterLink} to="/patrimonio/empresas" sx={{ mb: 2 }}>
        Voltar
      </Button>
      <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1} sx={{ mb: 3 }}>
        <Typography variant="h5">
          {data.cliente.codigo} — {data.cliente.nome}
        </Typography>
        <Stack direction="row" spacing={1}>
          {pode('patrimonio.imoveis', 'ver') && (
            <Button component={RouterLink} to={`/patrimonio/imoveis?cliente=${id}`}>
              Ver imóveis
            </Button>
          )}
          {pode('patrimonio.contabilizacao', 'ver') && (
            <Button component={RouterLink} to={`/patrimonio/contabilizacao?cliente=${id}`}>
              Contabilização
            </Button>
          )}
        </Stack>
      </Stack>

      {mensagem && (
        <Alert severity={mensagem.tipo} sx={{ mb: 2 }}>
          {mensagem.texto}
        </Alert>
      )}

      <AreaEdicao podeEditar={podeEditar}>
        {QUADROS.map((q) => (
          <SectionCard key={q.titulo} title={q.titulo}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
              {q.nota}
            </Typography>
            <Grid container spacing={2}>
              {q.campos.map(([key, label]) => (
                <Grid key={key} item xs={12} md={4}>
                  {campo(key, label)}
                </Grid>
              ))}
            </Grid>
          </SectionCard>
        ))}
        <SectionCard title="Observações">{campo('observacoes', 'Observações', { multiline: true, minRows: 3 })}</SectionCard>
      </AreaEdicao>

      <Stack direction="row" justifyContent="flex-end">
        {podeEditar && (
          <Button type="submit" variant="contained" startIcon={<SaveIcon />} disabled={salvando}>
            {salvando ? 'Salvando...' : 'Salvar'}
          </Button>
        )}
      </Stack>
    </Box>
  );
}
