import { Button, Checkbox, Chip, FormControlLabel, Grid, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { hojeIso } from '../../lib/datas';
import { lerDecimal, moeda, paraCampo } from '../../lib/formatos';
import { SITUACAO_HONORARIO, TOM_HONORARIO } from '../../lib/irpf';
import type { PropsAba } from '../../pages/irpf/DeclaracaoPage';
import type { Honorario } from '../../types-irpf';
import { CampoData } from '../CampoData';
import { ReadField, SectionCard, formatDate } from '../ui';
import { DialogoAcao } from './comum';

type Props = { h: Honorario; agir: PropsAba['agir']; onFechar: () => void };
function HonorarioDialog({ h, agir, onFechar }: Props) {
  const [valor, setValor] = useState(paraCampo(h.valor));
  const [isento, setIsento] = useState(h.isento);
  const [vencimento, setVencimento] = useState(h.vencimento ?? '');
  const [obs, setObs] = useState(h.observacao ?? '');
  const v = lerDecimal(valor);
  return (
    <DialogoAcao
      titulo="Honorário" desabilitado={!isento && (!v || Number.isNaN(v))} onFechar={onFechar}
      onConfirmar={() => agir('put', '/honorario', { valor: isento ? 0 : v, isento, vencimento: vencimento || null, observacao: obs || null, version: h.version })}
    >
      <FormControlLabel control={<Checkbox checked={isento} onChange={(e) => setIsento(e.target.checked)} />} label="Isento" />
      {!isento && (
        <Stack direction="row" spacing={2}>
          <TextField label="Valor (R$)" value={valor} onChange={(e) => setValor(e.target.value)} required size="small" fullWidth />
          <CampoData label="Vencimento" value={vencimento} onChange={setVencimento} size="small" fullWidth />
        </Stack>
      )}
      <TextField label="Observação" value={obs} onChange={(e) => setObs(e.target.value)} size="small" multiline minRows={2} />
    </DialogoAcao>
  );
}

function RecebimentoDialog({ h, agir, onFechar }: Props) {
  const [valor, setValor] = useState(paraCampo(h.saldo));
  const [data, setData] = useState(hojeIso());
  const [forma, setForma] = useState('Pix');
  const v = lerDecimal(valor);
  return (
    <DialogoAcao titulo="Registrar recebimento" desabilitado={!v || Number.isNaN(v) || !data} onFechar={onFechar} onConfirmar={() => agir('post', '/recebimentos', { valor: v, recebido_em: data, forma: forma || null })}>
      <Stack direction="row" spacing={2}>
        <TextField label="Valor (R$)" value={valor} onChange={(e) => setValor(e.target.value)} required size="small" fullWidth />
        <CampoData label="Recebido em" value={data} onChange={setData} required size="small" fullWidth />
      </Stack>
      <TextField label="Forma" value={forma} onChange={(e) => setForma(e.target.value)} size="small" />
    </DialogoAcao>
  );
}

function EstornoDialog({ id, agir, onFechar }: { id: string; agir: PropsAba['agir']; onFechar: () => void }) {
  const [motivo, setMotivo] = useState('');
  return (
    <DialogoAcao titulo="Estornar recebimento" confirmar="Estornar" perigo onFechar={onFechar} onConfirmar={() => agir('post', `/recebimentos/${id}/estornar`, { motivo })}>
      <TextField label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} required autoFocus size="small" />
    </DialogoAcao>
  );
}

export function AbaHonorarios({ h, agir }: PropsAba & { h: Honorario }) {
  const { pode } = useAuth();
  const [dialogo, setDialogo] = useState<'honorario' | 'recebimento' | { estorno: string } | null>(null);
  const editar = pode('irpf.honorarios', 'editar');
  const fechar = () => setDialogo(null);
  return (
    <>
      <SectionCard
        title="Honorário"
        action={
          editar && (
            <Stack direction="row" spacing={1}>
              <Button size="small" onClick={() => setDialogo('honorario')}>{h.valor === null ? 'Definir' : 'Alterar'}</Button>
              {!!h.saldo && <Button size="small" variant="contained" onClick={() => setDialogo('recebimento')}>Registrar recebimento</Button>}
            </Stack>
          )
        }
      >
        <Grid container spacing={2}>
          <ReadField label="Situação" value={<Chip size="small" color={TOM_HONORARIO[h.situacao]} label={SITUACAO_HONORARIO[h.situacao]} />} />
          <ReadField label="Valor" value={h.valor === null ? null : moeda(h.valor)} />
          <ReadField label="Vencimento" value={h.vencimento && formatDate(h.vencimento)} />
          <ReadField label="Recebido" value={moeda(h.recebido)} />
          <ReadField label="Saldo" value={h.saldo === null ? null : moeda(h.saldo)} />
          <ReadField label="Observação" value={h.observacao} />
        </Grid>
      </SectionCard>
      {h.recebimentos.length > 0 && (
        <SectionCard title="Recebimentos">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Data</TableCell>
                <TableCell>Valor</TableCell>
                <TableCell>Forma</TableCell>
                <TableCell>Registrado por</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {h.recebimentos.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{formatDate(r.recebido_em)}</TableCell>
                  <TableCell sx={{ textDecoration: r.estornado_em ? 'line-through' : 'none' }}>{moeda(r.valor)}</TableCell>
                  <TableCell>{r.forma ?? '—'}</TableCell>
                  <TableCell>{r.registrado_por}</TableCell>
                  <TableCell align="right">
                    {r.estornado_em ? (
                      <Typography variant="caption">Estornado: {r.estorno_motivo}</Typography>
                    ) : (
                      pode('irpf.honorarios', 'excluir') && <Button size="small" color="error" onClick={() => setDialogo({ estorno: r.id })}>Estornar</Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </SectionCard>
      )}
      {dialogo === 'honorario' && <HonorarioDialog h={h} agir={agir} onFechar={fechar} />}
      {dialogo === 'recebimento' && <RecebimentoDialog h={h} agir={agir} onFechar={fechar} />}
      {dialogo && typeof dialogo === 'object' && <EstornoDialog id={dialogo.estorno} agir={agir} onFechar={fechar} />}
    </>
  );
}
