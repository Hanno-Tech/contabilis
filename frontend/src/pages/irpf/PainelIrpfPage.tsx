import AttachFileIcon from '@mui/icons-material/AttachFile';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { Alert, Box, CircularProgress, Grid, Stack, Typography } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiErrorMessage } from '../../api/client';
import { fetchPainelIrpf } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { useExercicio } from '../../components/irpf/SeletorExercicio';
import { ReadField, SectionCard } from '../../components/ui';
import { moeda } from '../../lib/formatos';
import { BarsHorizontais, KpiCard } from '../DashboardPage';

/** O número vai no rótulo: a barra sozinha só dá a proporção. */
const comTotal = (l: { label: string; total: number }[]) => l.map((x) => ({ ...x, label: `${x.label} (${x.total})` }));

/** Números do exercício. Cada um vê os totais das declarações que pode ver. */
export function PainelIrpfPage() {
  const navigate = useNavigate();
  const { pode } = useAuth();
  const { exercicio, seletor } = useExercicio();
  const { data: p, error } = useQuery({ queryKey: ['irpf', 'painel', exercicio], queryFn: () => fetchPainelIrpf(exercicio!), enabled: exercicio !== null });
  return (
    <Box>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Typography variant="h5">Painel do Imposto de Renda</Typography>
        {seletor}
      </Stack>
      {error && <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar o painel.')}</Alert>}
      {!p && !error && <Box sx={{ p: 6, textAlign: 'center' }}><CircularProgress /></Box>}
      {p && (
        <>
          <Grid container spacing={2.5} sx={{ mb: 2.5 }}>
            <Grid item xs={6} md={3}><KpiCard icon={<RequestQuoteOutlinedIcon />} value={p.total} label="Declarações" hint={p.encerradas ? `mais ${p.encerradas} encerrada(s) sem entrega` : undefined} color="#4F46E5" onClick={pode('irpf.declaracoes', 'ver') ? () => navigate('/irpf/quadro') : undefined} /></Grid>
            <Grid item xs={6} md={3}><KpiCard icon={<CheckCircleOutlineIcon />} value={p.transmitidas} label="Entregues" hint={p.total ? `${Math.round((p.transmitidas / p.total) * 100)}% do total` : undefined} color="#0E9F6E" /></Grid>
            <Grid item xs={6} md={3}><KpiCard icon={<AttachFileIcon />} value={p.a_conferir} label="Documentos a conferir" color="#0EA5E9" /></Grid>
            <Grid item xs={6} md={3}><KpiCard icon={<WarningAmberIcon />} value={p.alertas} label="Alertas" hint={`${p.atrasadas} atrasada(s)`} color="#E11D48" onClick={() => navigate('/irpf/alertas')} /></Grid>
          </Grid>
          <Grid container spacing={2.5}>
            <Grid item xs={12} md={6}><SectionCard title="Por etapa"><BarsHorizontais data={comTotal(p.por_etapa)} /></SectionCard></Grid>
            <Grid item xs={12} md={6}><SectionCard title="Por responsável"><BarsHorizontais data={comTotal(p.por_responsavel)} /></SectionCard></Grid>
            <Grid item xs={12} md={6}><SectionCard title="Por resultado"><BarsHorizontais data={comTotal(p.por_resultado)} /></SectionCard></Grid>
            {p.honorarios && (
              <Grid item xs={12} md={6}>
                <SectionCard title="Honorários">
                  <Grid container spacing={2}>
                    <ReadField label="Contratado" value={moeda(p.honorarios.contratado)} />
                    <ReadField label="Recebido" value={moeda(p.honorarios.recebido)} />
                    <ReadField label="A receber" value={moeda(p.honorarios.contratado - p.honorarios.recebido)} />
                    <ReadField label="Sem valor definido" value={`${p.honorarios.sem_valor} declaração(ões)`} />
                  </Grid>
                </SectionCard>
              </Grid>
            )}
          </Grid>
        </>
      )}
    </Box>
  );
}
