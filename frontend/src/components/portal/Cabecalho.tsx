import { Box, Button, Container, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { ETAPA_CLIENTE } from '../../lib/irpf';
import type { ConteudoPortal } from '../../api/portal';
import { ContabilisLogo } from '../ContabilisLogo';
import { LARANJA, MARROM, MARROM_ESCURO } from './tema';

/** Faixa da marca no topo. Traz a frase que diz como a declaração está agora. */
export function Cabecalho({ sobre, titulo, texto, onSair, children }: { sobre?: string; titulo: string; texto?: string; onSair?: () => void; children?: ReactNode }) {
  return (
    <Box component="header" sx={{ background: `linear-gradient(150deg, ${MARROM} 0%, ${MARROM_ESCURO} 100%)`, color: '#fff', pt: 2.5, pb: { xs: 7, sm: 8 } }}>
      <Container maxWidth="sm">
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: { xs: 4, sm: 5 }, minHeight: 36 }}>
          <ContabilisLogo style={{ height: 30, width: 'auto', color: '#fff' }} />
          {onSair && <Button size="small" onClick={onSair} sx={{ color: '#fff', '&:focus-visible': { outline: `2px solid ${LARANJA}` } }}>Sair</Button>}
        </Stack>
        {sobre && <Typography sx={{ color: 'rgba(255,255,255,0.78)', mb: 0.5 }}>{sobre}</Typography>}
        <Typography variant="h4" component="h1" sx={{ fontSize: { xs: 27, sm: 34 }, lineHeight: 1.15, textWrap: 'balance' }}>{titulo}</Typography>
        {texto && <Typography sx={{ mt: 1, color: 'rgba(255,255,255,0.86)' }}>{texto}</Typography>}
        {children}
      </Container>
    </Box>
  );
}

const ETAPAS = Object.keys(ETAPA_CLIENTE) as ConteudoPortal['etapa'][];

/**
 * Andamento em uma barra. Na etapa dos documentos ela enche a cada um que
 * chega; nas demais, para no meio da etapa. No celular só cabe o nome da atual.
 */
export function BarraProgresso({ etapa, documentos }: { etapa: ConteudoPortal['etapa']; documentos: { prontos: number; total: number } }) {
  const i = ETAPAS.indexOf(etapa);
  const parte = etapa === 'transmitida' ? 1 : etapa === 'documentos' && documentos.total ? Math.max(0.08, documentos.prontos / documentos.total) : 0.5;
  const porcento = ((i + parte) / ETAPAS.length) * 100;
  return (
    <Box sx={{ mt: 4 }}>
      <Box
        role="progressbar" aria-label="Andamento da declaração" aria-valuemin={1} aria-valuemax={ETAPAS.length} aria-valuenow={i + 1} aria-valuetext={`Etapa ${i + 1} de ${ETAPAS.length}: ${ETAPA_CLIENTE[etapa]}`}
        sx={{ position: 'relative', height: 12, borderRadius: 6, bgcolor: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}
      >
        <Box sx={{ position: 'absolute', inset: 0, width: `${porcento}%`, borderRadius: 6, bgcolor: LARANJA, transition: 'width 700ms cubic-bezier(.2,.8,.2,1)', '@media (prefers-reduced-motion: reduce)': { transition: 'none' } }} />
        {ETAPAS.slice(1).map((e, n) => (
          <Box key={e} sx={{ position: 'absolute', top: 0, bottom: 0, left: `${((n + 1) / ETAPAS.length) * 100}%`, width: 2, ml: '-1px', bgcolor: MARROM_ESCURO }} />
        ))}
      </Box>
      <Stack direction="row" justifyContent="space-between" sx={{ display: { sm: 'none' }, mt: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{ETAPA_CLIENTE[etapa]}</Typography>
        <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.78)' }}>etapa {i + 1} de {ETAPAS.length}</Typography>
      </Stack>
      <Box aria-hidden sx={{ display: { xs: 'none', sm: 'grid' }, gridTemplateColumns: `repeat(${ETAPAS.length}, 1fr)`, mt: 1 }}>
        {ETAPAS.map((e, n) => (
          <Typography key={e} variant="caption" sx={{ pr: 1, lineHeight: 1.3, fontSize: 13, fontWeight: n === i ? 700 : 400, color: n <= i ? '#fff' : 'rgba(255,255,255,0.62)' }}>{ETAPA_CLIENTE[e]}</Typography>
        ))}
      </Box>
    </Box>
  );
}
