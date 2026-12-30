import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import SaveIcon from '@mui/icons-material/Save';
import { Alert, Box, Button, Checkbox, FormControlLabel, Grid, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { apiErrorMessage } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { AreaEdicao } from '../../auth/permissao';
import { lerDecimal, paraCampo } from '../../lib/formatos';
import { COMPLEXIDADE, MODELO, NATUREZA, PRIORIDADE, RESULTADO, formatarCpf, mascaraCpf } from '../../lib/irpf';
import type { PropsAba } from '../../pages/irpf/DeclaracaoPage';
import { CampoData } from '../CampoData';
import { SectionCard } from '../ui';
import { CampoLista } from './comum';

/** Estado de erro e envio de um formulário da aba. */
function useGravar() {
  const [erro, setErro] = useState<string | null>(null);
  async function gravar(e: React.FormEvent, fn: () => Promise<void>) {
    e.preventDefault();
    setErro(null);
    try {
      await fn();
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível salvar.'));
    }
  }
  return { erro, setErro, gravar };
}

type PropsDados = PropsAba & { usuarios: { id: string; nome: string }[] };

function FormDados({ d, agir, usuarios }: PropsDados) {
  const { pode } = useAuth();
  const [f, setF] = useState({
    natureza: d.natureza, responsavel_id: d.responsavel_id ?? '', prioridade: d.prioridade, complexidade: d.complexidade, modelo: d.modelo,
    prazo: d.prazo ?? '', resultado: d.resultado, valor: paraCampo(d.resultado_valor), recibo: d.recibo_anterior ?? '', nota: d.nota_interna ?? '',
  });
  const { erro, setErro, gravar } = useGravar();
  const editar = d.pode.editar;

  const salvarDados = (e: React.FormEvent) => {
    const valor = lerDecimal(f.valor);
    if (Number.isNaN(valor)) {
      e.preventDefault();
      setErro('Confira o valor do resultado.');
      return;
    }
    void gravar(e, () =>
      agir('put', '', {
        version: d.version, natureza: f.natureza, responsavel_id: f.responsavel_id || null, prioridade: f.prioridade, complexidade: f.complexidade || null,
        modelo: f.modelo, prazo: f.prazo || null, resultado: f.resultado || null, resultado_valor: valor, recibo_anterior: f.recibo || null, nota_interna: f.nota || null,
      }),
    );
  };
  const comValor = f.resultado === 'restituir' || f.resultado === 'pagar';

  return (
    <>
      {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
      <Box component="form" onSubmit={salvarDados}>
        <AreaEdicao podeEditar={editar}>
          <SectionCard title="Dados da declaração">
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6} md={4}>
                <TextField select label="Responsável" value={f.responsavel_id} onChange={(e) => setF({ ...f, responsavel_id: e.target.value })} size="small" fullWidth disabled={!pode('irpf.declaracoes_equipe', 'editar')}>
                  <MenuItem value="">Sem responsável</MenuItem>
                  {usuarios.map((u) => <MenuItem key={u.id} value={u.id}>{u.nome}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid item xs={12} sm={6} md={4}><CampoLista label="Tipo" opcoes={NATUREZA} valor={f.natureza} onChange={(natureza) => setF({ ...f, natureza })} /></Grid>
              <Grid item xs={6} md={4}><CampoLista label="Prioridade" opcoes={PRIORIDADE} valor={f.prioridade} onChange={(prioridade) => setF({ ...f, prioridade })} /></Grid>
              <Grid item xs={6} md={4}><CampoLista label="Complexidade" opcoes={COMPLEXIDADE} valor={f.complexidade} vazio="Não informada" onChange={(complexidade) => setF({ ...f, complexidade })} /></Grid>
              <Grid item xs={6} md={4}><CampoLista label="Modelo" opcoes={MODELO} valor={f.modelo} onChange={(modelo) => setF({ ...f, modelo })} /></Grid>
              <Grid item xs={6} md={4}><CampoData label="Prazo próprio" value={f.prazo} onChange={(prazo) => setF((x) => ({ ...x, prazo }))} size="small" fullWidth helperText="Em branco: o prazo oficial" /></Grid>
              <Grid item xs={6} md={4}><CampoLista label="Resultado" opcoes={RESULTADO} valor={f.resultado} vazio="Ainda não apurado" onChange={(resultado) => setF({ ...f, resultado })} /></Grid>
              <Grid item xs={6} md={4}><TextField label="Valor (R$)" value={comValor ? f.valor : ''} disabled={!comValor} onChange={(e) => setF({ ...f, valor: e.target.value })} size="small" fullWidth /></Grid>
              <Grid item xs={12} md={4}><TextField label="Recibo da declaração anterior" value={f.recibo} onChange={(e) => setF({ ...f, recibo: e.target.value })} size="small" fullWidth /></Grid>
              <Grid item xs={12}><TextField label="Nota interna" value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} size="small" fullWidth multiline minRows={2} helperText="Não escreva senhas aqui." /></Grid>
            </Grid>
          </SectionCard>
        </AreaEdicao>
        {editar && (
          <Stack direction="row" justifyContent="flex-end" sx={{ mb: 3 }}>
            <Button type="submit" variant="contained" startIcon={<SaveIcon />}>Salvar dados</Button>
          </Stack>
        )}
      </Box>
    </>
  );
}

function FormDependentes({ d, agir }: PropsAba) {
  const [dependentes, setDependentes] = useState(d.dependentes.map((x) => ({ ...x, cpf: x.cpf ? formatarCpf(x.cpf) : '' })));
  const { erro, gravar } = useGravar();
  const editar = d.pode.editar;
  const mudarDep = (i: number, v: object) => setDependentes((l) => l.map((x, j) => (j === i ? { ...x, ...v } : x)));

  return (
    <>
      {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
      <Box
        component="form"
        onSubmit={(e: React.FormEvent) => void gravar(e, () => agir('put', '/dependentes', { version: d.version, dependentes: dependentes.map((x) => ({ ...x, cpf: x.cpf || null })) }))}
      >
        <AreaEdicao podeEditar={editar} semAviso>
          <SectionCard title="Dependentes nesta declaração" action={editar && <Button size="small" startIcon={<AddIcon />} onClick={() => setDependentes((l) => [...l, { nome: '', cpf: '', relacao: '', em_conjunto: false }])}>Incluir</Button>}>
            {dependentes.length === 0 && <Typography variant="body2" color="text.disabled">Nenhum dependente.</Typography>}
            <Stack spacing={1.5}>
              {dependentes.map((x, i) => (
                <Stack key={i} direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }}>
                  <TextField label="Nome" value={x.nome} onChange={(e) => mudarDep(i, { nome: e.target.value })} required size="small" fullWidth />
                  <TextField label="CPF" value={x.cpf} onChange={(e) => mudarDep(i, { cpf: mascaraCpf(e.target.value) })} size="small" sx={{ minWidth: 160 }} />
                  <TextField label="Relação" value={x.relacao} onChange={(e) => mudarDep(i, { relacao: e.target.value })} required size="small" sx={{ minWidth: 150 }} placeholder="Ex.: filho" />
                  <FormControlLabel sx={{ whiteSpace: 'nowrap' }} control={<Checkbox checked={x.em_conjunto} onChange={(e) => mudarDep(i, { em_conjunto: e.target.checked })} />} label="Em conjunto" />
                  {editar && (
                    <IconButton size="small" aria-label={`Retirar dependente ${x.nome}`} onClick={() => setDependentes((l) => l.filter((_, j) => j !== i))}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
              ))}
            </Stack>
          </SectionCard>
        </AreaEdicao>
        {editar && (dependentes.length > 0 || d.dependentes.length > 0) && (
          <Stack direction="row" justifyContent="flex-end">
            <Button type="submit" variant="contained" startIcon={<SaveIcon />}>Salvar dependentes</Button>
          </Stack>
        )}
      </Box>
    </>
  );
}

/**
 * Dados gerais, resultado e dependentes. São dois formulários; cada um recomeça
 * só quando os seus próprios dados mudam no servidor, para que salvar um não
 * apague o que está sendo digitado no outro.
 */
export function AbaDados(props: PropsDados) {
  const { d } = props;
  const dados = [d.natureza, d.responsavel_id, d.prioridade, d.complexidade, d.modelo, d.prazo, d.resultado, d.resultado_valor, d.recibo_anterior, d.nota_interna];
  return (
    <>
      <FormDados key={JSON.stringify(dados)} {...props} />
      <FormDependentes key={JSON.stringify([d.dependentes])} d={d} agir={props.agir} />
    </>
  );
}
