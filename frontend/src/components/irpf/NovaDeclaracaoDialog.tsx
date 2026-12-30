import { Autocomplete, Button, Checkbox, FormControlLabel, Grid, MenuItem, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { buscarContribuintes, criarDeclaracao, fetchOpcoesIrpf } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { lerDecimal } from '../../lib/formatos';
import { NATUREZA, PRIORIDADE } from '../../lib/irpf';
import type { ContribuinteItem, Natureza } from '../../types-irpf';
import { CampoData } from '../CampoData';
import { CampoLista, DialogoAcao, useAtraso } from './comum';

type Pessoa = Pick<ContribuinteItem, 'id' | 'nome' | 'responsavel_padrao_id'> & { cpf?: string };

/** Abre declaração, checklist e honorário de uma vez. */
export function NovaDeclaracaoDialog({
  exercicio: exercicioInicial,
  pessoa: pessoaInicial = null,
  onFechar,
}: {
  exercicio: number;
  pessoa?: Pessoa | null;
  onFechar: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, pode } = useAuth();
  const paraColegas = pode('irpf.declaracoes_equipe', 'editar');
  const verHonorario = pode('irpf.honorarios', 'editar');

  const { data: opcoes } = useQuery({ queryKey: ['irpf', 'opcoes'], queryFn: fetchOpcoesIrpf });
  const [pessoa, setPessoa] = useState<Pessoa | null>(pessoaInicial);
  const [busca, setBusca] = useState('');
  const q = useAtraso(busca);
  const { data: achados, isFetching } = useQuery({
    queryKey: ['irpf', 'contribuintes', { q, inativos: false }],
    queryFn: () => buscarContribuintes(q),
    enabled: !pessoaInicial,
  });

  const responsavelPadrao = (p: Pessoa | null) => (paraColegas ? (p?.responsavel_padrao_id ?? user?.id ?? '') : (user?.id ?? ''));
  const [exercicio, setExercicio] = useState(exercicioInicial);
  const [natureza, setNatureza] = useState<Natureza>('ajuste_anual');
  const [responsavel, setResponsavel] = useState(responsavelPadrao(pessoaInicial));
  const [prioridade, setPrioridade] = useState<keyof typeof PRIORIDADE>('media');
  const [prazo, setPrazo] = useState('');
  const [externa, setExterna] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [recibo, setRecibo] = useState('');
  const [valor, setValor] = useState('');
  const [isento, setIsento] = useState(false);
  const [vencimento, setVencimento] = useState('');
  const [ajustes, setAjustes] = useState<Record<string, boolean>>({}); // marcações diferentes do padrão

  const itens = useMemo(
    () => (opcoes?.modelo ?? []).filter((m) => m.naturezas.length === 0 || m.naturezas.includes(natureza)),
    [opcoes, natureza],
  );
  const marcado = (id: string, padrao: boolean) => ajustes[id] ?? padrao;

  const v = lerDecimal(valor);
  const valorInvalido = !isento && Number.isNaN(v);

  async function criar() {
    const { id } = await criarDeclaracao({
      contribuinte_id: pessoa!.id,
      exercicio,
      natureza,
      responsavel_id: responsavel || null,
      prazo: prazo || null,
      prioridade,
      original_externa: externa,
      motivo_retificacao: externa ? motivo : null,
      recibo_anterior: recibo || null,
      itens: itens.filter((m) => marcado(m.id, m.aplicar_por_padrao)).map((m) => m.id),
      honorario: verHonorario && (isento || v) ? { valor: isento ? 0 : v, isento, vencimento: vencimento || null, observacao: null } : null,
    });
    void queryClient.invalidateQueries({ queryKey: ['irpf'] });
    navigate(`/irpf/declaracoes/${id}`);
  }

  const grupos = [...new Set(itens.map((i) => i.grupo))];
  return (
    <DialogoAcao titulo="Nova declaração" confirmar="Abrir declaração" desabilitado={!pessoa || !opcoes || valorInvalido} onConfirmar={criar} onFechar={onFechar}>
      {pessoaInicial ? (
        <Typography sx={{ fontWeight: 600 }}>{pessoaInicial.nome}</Typography>
      ) : (
        <Autocomplete
          options={achados ?? []}
          value={pessoa}
          onChange={(_, p) => {
            setPessoa(p);
            setResponsavel(responsavelPadrao(p));
          }}
          inputValue={busca}
          onInputChange={(_, t) => setBusca(t)}
          loading={isFetching}
          loadingText="Buscando..."
          filterOptions={(x) => x}
          getOptionLabel={(p) => p.nome}
          getOptionKey={(p) => p.id}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          renderOption={(props, p) => (
            <li {...props} key={p.id}>
              {p.nome} · {p.cpf}
            </li>
          )}
          noOptionsText={
            pode('irpf.contribuintes', 'editar') ? (
              <Button component={RouterLink} to="/irpf/contribuintes/novo" size="small">
                Cadastrar contribuinte
              </Button>
            ) : (
              'Ninguém encontrado'
            )
          }
          renderInput={(params) => <TextField {...params} label="Contribuinte (nome ou CPF)" size="small" required autoFocus />}
        />
      )}
      <Grid container spacing={2} sx={{ ml: '-16px !important', width: 'calc(100% + 16px) !important' }}>
        <Grid item xs={6}>
          <TextField select label="Exercício" value={opcoes ? exercicio : ''} onChange={(e) => setExercicio(Number(e.target.value))} size="small" fullWidth>
            {(opcoes?.exercicios ?? []).filter((e) => e.situacao !== 'encerrado').map((e) => (
              <MenuItem key={e.ano} value={e.ano}>
                {e.ano} (ano-base {e.ano - 1})
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid item xs={6}>
          <CampoLista label="Tipo" opcoes={NATUREZA} valor={natureza} onChange={setNatureza} />
        </Grid>
        <Grid item xs={12} sm={6}>
          <TextField select label="Responsável" value={opcoes ? responsavel : ''} onChange={(e) => setResponsavel(e.target.value)} size="small" fullWidth disabled={!paraColegas}>
            {paraColegas && <MenuItem value="">Sem responsável</MenuItem>}
            {(opcoes?.usuarios ?? []).map((u) => (
              <MenuItem key={u.id} value={u.id}>
                {u.nome}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid item xs={6} sm={3}>
          <CampoLista label="Prioridade" opcoes={PRIORIDADE} valor={prioridade} onChange={setPrioridade} />
        </Grid>
        <Grid item xs={6} sm={3}>
          <CampoData label="Prazo próprio" value={prazo} onChange={setPrazo} size="small" fullWidth />
        </Grid>
        {verHonorario && (
          <>
            <Grid item xs={6} sm={4}>
              <TextField label="Honorário (R$)" value={isento ? '' : valor} onChange={(e) => setValor(e.target.value)} disabled={isento} error={valorInvalido} size="small" fullWidth />
            </Grid>
            <Grid item xs={6} sm={4}>
              <CampoData label="Vencimento" value={vencimento} onChange={setVencimento} disabled={isento} size="small" fullWidth />
            </Grid>
            <Grid item xs={12} sm={4}>
              <FormControlLabel control={<Checkbox checked={isento} onChange={(e) => setIsento(e.target.checked)} />} label="Isento" />
            </Grid>
          </>
        )}
        <Grid item xs={12}>
          <FormControlLabel
            control={<Checkbox checked={externa} onChange={(e) => setExterna(e.target.checked)} />}
            label="É retificadora de uma declaração entregue por outro contador"
          />
        </Grid>
        {externa && (
          <>
            <Grid item xs={12} sm={7}>
              <TextField label="Motivo da retificação" value={motivo} onChange={(e) => setMotivo(e.target.value)} required size="small" fullWidth />
            </Grid>
            <Grid item xs={12} sm={5}>
              <TextField label="Recibo da original" value={recibo} onChange={(e) => setRecibo(e.target.value)} size="small" fullWidth />
            </Grid>
          </>
        )}
      </Grid>
      <div>
        <Typography variant="subtitle2">Documentos a pedir</Typography>
        {grupos.map((g) => (
          <div key={g}>
            <Typography variant="caption" color="text.secondary">
              {g}
            </Typography>
            <Grid container>
              {itens
                .filter((i) => i.grupo === g)
                .map((i) => (
                  <Grid item xs={12} sm={6} key={i.id}>
                    <FormControlLabel
                      sx={{ '& .MuiTypography-root': { fontSize: 14 } }}
                      control={
                        <Checkbox
                          size="small"
                          sx={{ py: 0.25 }}
                          checked={marcado(i.id, i.aplicar_por_padrao)}
                          onChange={(e) => setAjustes((a) => ({ ...a, [i.id]: e.target.checked }))}
                        />
                      }
                      label={i.titulo}
                    />
                  </Grid>
                ))}
            </Grid>
          </div>
        ))}
      </div>
    </DialogoAcao>
  );
}
