import { Alert, Typography } from '@mui/material';
import { useState } from 'react';
import { hojeIso } from '../../lib/datas';
import type { Cartao, Coluna } from '../../types-irpf';
import { CampoData } from '../CampoData';
import { DialogoAcao } from './comum';

/** O que falta antes de transmitir. Avisa, não impede. */
export function pendenciasParaTransmitir(d: Cartao): string[] {
  return [
    ...(d.obrigatorios_pendentes ? [`${d.obrigatorios_pendentes} documento(s) obrigatório(s) sem aprovação`] : []),
    ...(d.aprovada_cliente_em ? [] : ['a aprovação do cliente não foi registrada']),
    ...(d.resultado ? [] : ['o resultado não foi informado']),
  ];
}

/** A etapa muda direto ou precisa passar por este diálogo? */
export const precisaConfirmar = (d: Cartao, destino: Coluna) => destino.transmitida !== !!d.transmitida_em;

export function MoverDialog({
  declaracao: d,
  destino,
  onMover,
  onFechar,
}: {
  declaracao: Cartao;
  destino: Coluna;
  onMover: (transmitida_em: string | null) => Promise<unknown>;
  onFechar: () => void;
}) {
  const [data, setData] = useState(hojeIso());
  const faltas = destino.transmitida ? pendenciasParaTransmitir(d) : [];
  return (
    <DialogoAcao
      titulo={`Mover para ${destino.nome}`}
      confirmar="Mover"
      desabilitado={destino.transmitida && !data}
      onConfirmar={() => onMover(destino.transmitida ? data : null)}
      onFechar={onFechar}
    >
      <Typography variant="body2">
        {d.nome} · {d.exercicio}
      </Typography>
      {faltas.length > 0 && <Alert severity="warning">Atenção: {faltas.join('; ')}.</Alert>}
      {destino.transmitida ? (
        <CampoData label="Data da transmissão" value={data} onChange={setData} required size="small" fullWidth />
      ) : (
        <Alert severity="warning">Esta declaração consta como transmitida. Voltar a etapa apaga a data da transmissão.</Alert>
      )}
    </DialogoAcao>
  );
}
