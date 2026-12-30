import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import SaveIcon from '@mui/icons-material/Save';
import { Alert, Box, Button, IconButton, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { apiErrorMessage } from '../../api/client';
import { AreaEdicao } from '../../auth/permissao';
import { lerDecimal, moeda, paraCampo } from '../../lib/formatos';
import { FORMA_QUOTA, RESULTADO, SITUACAO_QUOTA } from '../../lib/irpf';
import type { PropsAba } from '../../pages/irpf/DeclaracaoPage';
import { CampoData } from '../CampoData';
import { SectionCard } from '../ui';
import { CampoLista } from './comum';

/** Último dia do mês seguinte ao da data. */
function mesSeguinte(iso: string): string {
  const [a, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(a, m + 1, 0)).toISOString().slice(0, 10);
}

/** Resultado e quotas do imposto a pagar. */
export function AbaImposto({ d, agir }: PropsAba) {
  const [quotas, setQuotas] = useState(d.quotas.map(({ numero: _n, valor_base, ...q }) => ({ ...q, valor: paraCampo(valor_base) })));
  const [erro, setErro] = useState<string | null>(null);
  const editar = d.pode.editar;
  const mudar = (i: number, v: object) => setQuotas((l) => l.map((q, j) => (j === i ? { ...q, ...v } : q)));

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    const valores = quotas.map((q) => lerDecimal(q.valor));
    if (valores.some((v) => !v || Number.isNaN(v)) || quotas.some((q) => !q.vencimento)) {
      setErro('Informe o vencimento e o valor de cada quota.');
      return;
    }
    try {
      await agir('put', '/quotas', { version: d.version, quotas: quotas.map(({ valor: _v, ...q }, i) => ({ ...q, valor_base: valores[i] })) });
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível salvar as quotas.'));
    }
  }

  return (
    <Box component="form" onSubmit={salvar}>
      <SectionCard title="Resultado">
        <Typography variant="body2">
          {d.resultado ? `${RESULTADO[d.resultado]}${d.resultado_valor !== null ? `: ${moeda(d.resultado_valor)}` : ''}` : 'Ainda não apurado. Informe na aba Dados.'}
        </Typography>
      </SectionCard>
      {d.resultado === 'pagar' && (
        <>
          {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
          <AreaEdicao podeEditar={editar}>
            <SectionCard
              title="Quotas"
              action={
                editar && (
                  <Button
                    size="small" startIcon={<AddIcon />}
                    onClick={() =>
                      setQuotas((l) => {
                        const ultima = l.at(-1);
                        return [...l, { vencimento: ultima?.vencimento ? mesSeguinte(ultima.vencimento) : '', valor: ultima?.valor ?? '', forma: ultima?.forma ?? 'darf', situacao: 'a_enviar' }];
                      })
                    }
                  >
                    Incluir quota
                  </Button>
                )
              }
            >
              <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                Valor sem juros. A partir da segunda quota, gere a guia do mês com os juros atualizados. Confira se o vencimento cai em dia útil.
              </Typography>
              <Stack spacing={1.5}>
                {quotas.map((q, i) => (
                  <Stack key={i} direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }}>
                    <Typography variant="body2" sx={{ width: 70, flexShrink: 0 }}>{i + 1}ª quota</Typography>
                    <CampoData label="Vencimento" value={q.vencimento} onChange={(vencimento) => mudar(i, { vencimento })} size="small" fullWidth />
                    <TextField label="Valor (R$)" value={q.valor} onChange={(e) => mudar(i, { valor: e.target.value })} size="small" fullWidth />
                    <CampoLista label="Forma" opcoes={FORMA_QUOTA} valor={q.forma} onChange={(forma) => mudar(i, { forma })} />
                    <CampoLista label="Situação" opcoes={SITUACAO_QUOTA} valor={q.situacao} onChange={(situacao) => mudar(i, { situacao })} />
                    {editar && (
                      <IconButton size="small" aria-label={`Retirar quota ${i + 1}`} onClick={() => setQuotas((l) => l.filter((_, j) => j !== i))}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                ))}
                {quotas.length === 0 && <Typography variant="body2" color="text.disabled">Nenhuma quota cadastrada.</Typography>}
              </Stack>
            </SectionCard>
          </AreaEdicao>
          {editar && (
            <Stack direction="row" justifyContent="flex-end">
              <Button type="submit" variant="contained" startIcon={<SaveIcon />}>Salvar quotas</Button>
            </Stack>
          )}
        </>
      )}
    </Box>
  );
}
