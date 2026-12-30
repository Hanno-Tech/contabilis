import { Alert, Box, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { criarDeclaracoesEmLote, fetchOpcoesIrpf } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { lerDecimal } from '../../lib/formatos';
import { CampoData } from '../CampoData';
import { DialogoAcao } from './comum';

/** A API abre até 50 por vez. */
const PARTE = 50;

/** Abre a declaração de várias pessoas de uma vez, com o checklist padrão. */
export function LoteDialog({ ids, exercicio: inicial, onFechar, onConcluir }: { ids: string[]; exercicio: number; onFechar: () => void; onConcluir: (resumo: string, ignoradas: { nome: string; motivo: string }[]) => void }) {
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const { data: opcoes } = useQuery({ queryKey: ['irpf', 'opcoes'], queryFn: fetchOpcoesIrpf });
  const [exercicio, setExercicio] = useState(inicial);
  const [responsavel, setResponsavel] = useState('');
  const [valor, setValor] = useState('');
  const [vencimento, setVencimento] = useState('');
  const v = lerDecimal(valor);
  const comHonorario = pode('irpf.honorarios', 'editar');
  return (
    <DialogoAcao
      titulo={`Abrir ${ids.length} declaração(ões)`} confirmar="Abrir" desabilitado={!opcoes || Number.isNaN(v)} onFechar={onFechar}
      onConfirmar={async () => {
        let criadas = 0;
        const ignoradas: { nome: string; motivo: string }[] = [];
        try {
          for (let i = 0; i < ids.length; i += PARTE) {
            const r = await criarDeclaracoesEmLote({
              contribuinte_ids: ids.slice(i, i + PARTE), exercicio, responsavel_id: responsavel || null,
              honorario: comHonorario && v ? { valor: v, isento: false, vencimento: vencimento || null, observacao: null } : null,
            });
            criadas += r.criadas;
            ignoradas.push(...r.ignoradas);
          }
        } finally {
          void queryClient.invalidateQueries({ queryKey: ['irpf'] });
        }
        onConcluir(`${criadas} declaração(ões) aberta(s).`, ignoradas);
      }}
    >
      <TextField select label="Exercício" value={opcoes ? exercicio : ''} onChange={(e) => setExercicio(Number(e.target.value))} size="small">
        {(opcoes?.exercicios ?? []).filter((e) => e.situacao !== 'encerrado').map((e) => <MenuItem key={e.ano} value={e.ano}>{e.ano}</MenuItem>)}
      </TextField>
      <TextField select label="Responsável, para quem não tem um padrão" value={opcoes ? responsavel : ''} onChange={(e) => setResponsavel(e.target.value)} size="small">
        <MenuItem value="">Sem responsável</MenuItem>
        {(opcoes?.usuarios ?? []).map((u) => <MenuItem key={u.id} value={u.id}>{u.nome}</MenuItem>)}
      </TextField>
      {comHonorario && (
        <Stack direction="row" spacing={2}>
          <TextField label="Honorário de cada uma (R$)" value={valor} onChange={(e) => setValor(e.target.value)} error={Number.isNaN(v)} size="small" fullWidth helperText="Em branco: definir depois" />
          <CampoData label="Vencimento" value={vencimento} onChange={setVencimento} size="small" fullWidth />
        </Stack>
      )}
      <Typography variant="body2" color="text.secondary">Cada declaração recebe o checklist padrão do ajuste anual. Quem já tem declaração no ano é pulado.</Typography>
    </DialogoAcao>
  );
}

export function ResumoLote({ resumo, ignoradas, onFechar }: { resumo: string; ignoradas: { nome: string; motivo: string }[]; onFechar: () => void }) {
  return (
    <Alert severity={ignoradas.length ? 'warning' : 'success'} sx={{ mb: 2 }} onClose={onFechar}>
      {resumo}
      {ignoradas.length > 0 && (
        <Box component="ul" sx={{ m: 0, pl: 2, maxHeight: 160, overflowY: 'auto' }}>
          {ignoradas.map((i, n) => <li key={n}>{i.nome}: {i.motivo}</li>)}
        </Box>
      )}
    </Alert>
  );
}
