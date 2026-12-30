import { Box, Button, Chip, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { ACAO_RECEITA, SITUACAO_RECEITA } from '../../lib/irpf';
import type { PropsAba } from '../../pages/irpf/DeclaracaoPage';
import { CampoData } from '../CampoData';
import { Mono, SectionCard, formatDate } from '../ui';
import { CampoLista, DialogoAcao } from './comum';

function ReceitaDialog({ agir, onFechar }: { agir: PropsAba['agir']; onFechar: () => void }) {
  const [situacao, setSituacao] = useState<keyof typeof SITUACAO_RECEITA>('em_processamento');
  const [detalhe, setDetalhe] = useState('');
  const [acao, setAcao] = useState<keyof typeof ACAO_RECEITA | ''>('');
  const [prazo, setPrazo] = useState('');
  const [consulta, setConsulta] = useState('');
  const problema = situacao === 'com_pendencia' || situacao === 'intimacao';
  return (
    <DialogoAcao
      titulo="Situação na Receita" onFechar={onFechar}
      onConfirmar={() => agir('post', '/situacoes-receita', { situacao, detalhe: detalhe || null, proxima_acao: acao || null, prazo_acao: prazo || null, proxima_consulta: consulta || null })}
    >
      <CampoLista label="Situação" opcoes={SITUACAO_RECEITA} valor={situacao} onChange={setSituacao} />
      <TextField label="Detalhe" value={detalhe} onChange={(e) => setDetalhe(e.target.value)} size="small" multiline minRows={2} placeholder="Ex.: lote da restituição ou motivo da pendência" />
      <CampoLista label="Próxima ação" opcoes={ACAO_RECEITA} valor={acao} vazio="Nenhuma" onChange={setAcao} required={problema} />
      <Stack direction="row" spacing={2}>
        <CampoData label="Prazo da ação" value={prazo} onChange={setPrazo} size="small" fullWidth required={situacao === 'intimacao'} />
        <CampoData label="Consultar de novo em" value={consulta} onChange={setConsulta} size="small" fullWidth />
      </Stack>
    </DialogoAcao>
  );
}

/** Acompanhamento depois da entrega. Registro manual; vale o mais recente. */
export function AbaReceita({ d, agir }: PropsAba) {
  const [aberto, setAberto] = useState(false);
  return (
    <SectionCard title="Situação na Receita" action={d.pode.editar && d.transmitida_em && <Button size="small" variant="contained" onClick={() => setAberto(true)}>Registrar situação</Button>}>
      {!d.transmitida_em && <Typography variant="body2" color="text.disabled">Disponível depois da transmissão.</Typography>}
      {d.transmitida_em && d.receita.length === 0 && <Typography variant="body2" color="text.disabled">Nada registrado ainda.</Typography>}
      {d.receita.map((r, i) => (
        <Box key={r.id} sx={{ py: 1, borderTop: i ? 1 : 0, borderColor: 'divider', opacity: i ? 0.7 : 1 }}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Chip size="small" color={r.situacao === 'com_pendencia' || r.situacao === 'intimacao' ? 'error' : 'default'} label={SITUACAO_RECEITA[r.situacao]} />
            <Typography variant="caption" color="text.secondary">
              <Mono>{new Date(r.created_at).toLocaleString('pt-BR')}</Mono> · {r.registrada_por}
            </Typography>
          </Stack>
          {r.detalhe && <Typography variant="body2" sx={{ mt: 0.5 }}>{r.detalhe}</Typography>}
          <Typography variant="body2" color="text.secondary">
            {[
              r.proxima_acao && `Próxima ação: ${ACAO_RECEITA[r.proxima_acao]}`, r.prazo_acao && `prazo ${formatDate(r.prazo_acao)}`,
              r.proxima_consulta && `consultar de novo em ${formatDate(r.proxima_consulta)}`,
            ].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
      ))}
      {aberto && <ReceitaDialog agir={agir} onFechar={() => setAberto(false)} />}
    </SectionCard>
  );
}
