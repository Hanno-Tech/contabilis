import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SaveIcon from '@mui/icons-material/Save';
import { Alert, Autocomplete, Box, Button, Chip, CircularProgress, FormControlLabel, Grid, IconButton, Link, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import { apiErrorMessage, isConflict } from '../../api/client';
import { agirNoContribuinte, buscarContribuintes, criarContribuinte, excluirContribuinte, fetchContribuinte, fetchOpcoesIrpf } from '../../api/irpf';
import { listOpcoesCliente } from '../../api/resources';
import { useAuth } from '../../auth/AuthContext';
import { AreaEdicao } from '../../auth/permissao';
import { CampoData } from '../../components/CampoData';
import { CampoLista, DialogoAcao, useAtraso } from '../../components/irpf/comum';
import { exercicioPadrao } from '../../components/irpf/SeletorExercicio';
import { NovaDeclaracaoDialog } from '../../components/irpf/NovaDeclaracaoDialog';
import { Mono, SectionCard, formatDate } from '../../components/ui';
import { MECANISMOS, PARENTESCO, RELACAO_EMPRESA, SITUACAO_AUTORIZACAO, formatarCpf, mascaraCpf, nomeDeclaracao } from '../../lib/irpf';
import type { Autorizacao, Contribuinte } from '../../types-irpf';

type Campos = Pick<
  Contribuinte,
  'cpf' | 'nome' | 'data_nascimento' | 'email' | 'telefone' | 'representante_nome' | 'representante_relacao' | 'representante_contato' | 'responsavel_padrao_id' | 'observacoes'
>;
const CHAVES: (keyof Campos)[] = [
  'cpf', 'nome', 'data_nascimento', 'email', 'telefone', 'representante_nome', 'representante_relacao', 'representante_contato', 'responsavel_padrao_id', 'observacoes',
];
const vazio = Object.fromEntries(CHAVES.map((k) => [k, ''])) as Record<keyof Campos, string>;

const Vazio = ({ children }: { children: ReactNode }) => (
  <Typography variant="body2" color="text.disabled">
    {children}
  </Typography>
);

function VinculoDialog({ id, onSalvar, onFechar }: { id: string; onSalvar: (corpo: object) => Promise<unknown>; onFechar: () => void }) {
  const [busca, setBusca] = useState('');
  const q = useAtraso(busca);
  const { data } = useQuery({ queryKey: ['irpf', 'contribuintes', { q, inativos: false }], queryFn: () => buscarContribuintes(q) });
  const [parente, setParente] = useState<string | null>(null);
  const [parentesco, setParentesco] = useState<keyof typeof PARENTESCO>('conjuge');
  return (
    <DialogoAcao titulo="Vincular familiar" desabilitado={!parente} onConfirmar={() => onSalvar({ parente_id: parente, parentesco })} onFechar={onFechar}>
      <Autocomplete
        options={(data ?? []).filter((c) => c.id !== id)}
        getOptionLabel={(c) => `${c.nome} · ${c.cpf}`}
        getOptionKey={(c) => c.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        filterOptions={(x) => x}
        onInputChange={(_, t, motivo) => motivo === 'input' && setBusca(t)}
        onChange={(_, c) => setParente(c?.id ?? null)}
        noOptionsText="Ninguém encontrado. A pessoa precisa estar cadastrada."
        renderInput={(p) => <TextField {...p} label="Pessoa (nome ou CPF)" size="small" autoFocus />}
      />
      <CampoLista label="Essa pessoa é" opcoes={PARENTESCO} valor={parentesco} onChange={setParentesco} />
    </DialogoAcao>
  );
}

function EmpresaDialog({ onSalvar, onFechar }: { onSalvar: (corpo: object) => Promise<unknown>; onFechar: () => void }) {
  const { data } = useQuery({ queryKey: ['clientes', 'opcoes'], queryFn: listOpcoesCliente });
  const [cliente, setCliente] = useState<string | null>(null);
  const [relacao, setRelacao] = useState<keyof typeof RELACAO_EMPRESA>('socio');
  return (
    <DialogoAcao titulo="Ligar a um cliente da carteira" desabilitado={!cliente} onConfirmar={() => onSalvar({ cliente_id: cliente, relacao })} onFechar={onFechar}>
      <Autocomplete
        options={data ?? []}
        getOptionLabel={(c) => `${c.codigo} — ${c.nome}`}
        getOptionKey={(c) => c.id}
        onChange={(_, c) => setCliente(c?.id ?? null)}
        renderInput={(p) => <TextField {...p} label="Cliente" size="small" autoFocus />}
      />
      <CampoLista label="Relação" opcoes={RELACAO_EMPRESA} valor={relacao} onChange={setRelacao} />
    </DialogoAcao>
  );
}

function AutorizacaoDialog({ atual, onSalvar, onFechar }: { atual: Autorizacao | null; onSalvar: (corpo: object) => Promise<unknown>; onFechar: () => void }) {
  const { data: opcoes } = useQuery({ queryKey: ['irpf', 'opcoes'], queryFn: fetchOpcoesIrpf });
  const [mecanismo, setMecanismo] = useState(atual?.mecanismo ?? 'autorizacao_acesso');
  const [autorizado, setAutorizado] = useState(atual?.autorizado ?? 'cnpj_escritorio');
  const [profissional, setProfissional] = useState(atual?.profissional_id ?? '');
  const [situacao, setSituacao] = useState(atual?.situacao ?? 'a_solicitar');
  const [aceitar, setAceitar] = useState(atual?.aceitar_ate ?? '');
  const [validade, setValidade] = useState(atual?.valida_ate ?? '');
  const [obs, setObs] = useState(atual?.observacoes ?? '');
  return (
    <DialogoAcao
      titulo={atual ? 'Autorização de acesso' : 'Nova autorização de acesso'}
      onFechar={onFechar}
      onConfirmar={() =>
        onSalvar({
          mecanismo, autorizado, profissional_id: profissional || null, situacao, aceitar_ate: aceitar || null,
          valida_ate: validade || null, observacoes: obs || null, version: atual?.version ?? 0,
        })
      }
    >
      <CampoLista label="Tipo" opcoes={MECANISMOS} valor={mecanismo} onChange={setMecanismo} />
      <CampoLista label="Quem foi autorizado" opcoes={{ cnpj_escritorio: 'O escritório (CNPJ)', cpf_profissional: 'Um profissional (CPF)' }} valor={autorizado} onChange={setAutorizado} />
      {autorizado === 'cpf_profissional' && (
        <TextField select label="Profissional" value={opcoes ? profissional : ''} onChange={(e) => setProfissional(e.target.value)} size="small" required>
          {(opcoes?.usuarios ?? []).map((u) => (
            <MenuItem key={u.id} value={u.id}>
              {u.nome}
            </MenuItem>
          ))}
        </TextField>
      )}
      <CampoLista label="Situação" opcoes={SITUACAO_AUTORIZACAO} valor={situacao} onChange={setSituacao} />
      <Stack direction="row" spacing={2}>
        <CampoData label="Aceitar até" value={aceitar} onChange={setAceitar} size="small" fullWidth />
        <CampoData label="Vale até" value={validade} onChange={setValidade} size="small" fullWidth />
      </Stack>
      <TextField label="Observações" value={obs} onChange={(e) => setObs(e.target.value)} multiline minRows={2} size="small" helperText="Não escreva senhas aqui." />
    </DialogoAcao>
  );
}

/** Cadastro, família, empresas, autorizações e declarações de uma pessoa. */
export function ContribuintePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const podeEditar = pode('irpf.contribuintes', 'editar');
  const chave = ['irpf', 'contribuinte', id];

  const { data: opcoes } = useQuery({ queryKey: ['irpf', 'opcoes'], queryFn: fetchOpcoesIrpf });
  const { data: c, error: erroCarga } = useQuery({ queryKey: chave, queryFn: () => fetchContribuinte(id!), enabled: !!id });

  const [form, setForm] = useState(vazio);
  const [ativo, setAtivo] = useState(true);
  const [mensagem, setMensagem] = useState<{ tipo: 'success' | 'error' | 'warning'; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [dialogo, setDialogo] = useState<'vinculo' | 'empresa' | 'declaracao' | { autorizacao: Autorizacao | null } | null>(null);

  // Recarrega o formulário só quando o cadastro muda (versão): vincular um
  // familiar não pode apagar o que está sendo digitado.
  useEffect(() => {
    if (!c) return;
    setForm(Object.fromEntries(CHAVES.map((k) => [k, k === 'cpf' ? formatarCpf(c.cpf) : (c[k] ?? '')])) as typeof vazio);
    setAtivo(c.ativo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c?.id, c?.version]);

  function guardar(novo: Contribuinte) {
    queryClient.setQueryData(chave, novo);
    void queryClient.invalidateQueries({ queryKey: ['irpf'], predicate: (q) => q.queryKey[1] !== 'contribuinte' });
  }
  const agir = async (metodo: 'post' | 'put' | 'delete', caminho: string, corpo?: object) => guardar(await agirNoContribuinte(id!, metodo, caminho, corpo));
  async function remover(pergunta: string, caminho: string) {
    if (!window.confirm(pergunta)) return;
    try {
      await agir('delete', caminho);
    } catch (err) {
      setMensagem({ tipo: 'error', texto: apiErrorMessage(err) });
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setMensagem(null);
    setSalvando(true);
    const corpo = { ...Object.fromEntries(CHAVES.map((k) => [k, form[k].trim() || null])), ativo };
    try {
      if (id) {
        await agir('put', '', { ...corpo, version: c!.version });
        setMensagem({ tipo: 'success', texto: 'Cadastro salvo.' });
      } else {
        const novo = await criarContribuinte(corpo);
        void queryClient.invalidateQueries({ queryKey: ['irpf'] });
        navigate(`/irpf/contribuintes/${novo.id}`, { replace: true });
      }
    } catch (err) {
      setMensagem({ tipo: isConflict(err) ? 'warning' : 'error', texto: apiErrorMessage(err, 'Não foi possível salvar.') });
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!window.confirm(`Excluir ${c!.nome}? Esta ação não pode ser desfeita.`)) return;
    try {
      await excluirContribuinte(id!);
      void queryClient.invalidateQueries({ queryKey: ['irpf'] });
      navigate('/irpf/contribuintes');
    } catch (err) {
      setMensagem({ tipo: 'error', texto: apiErrorMessage(err, 'Não foi possível excluir.') });
    }
  }

  if (erroCarga) return <Alert severity="error">{apiErrorMessage(erroCarga, 'Não foi possível carregar o contribuinte.')}</Alert>;
  if (id && !c) {
    return (
      <Box sx={{ p: 6, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  const campo = (k: keyof Campos, label: string, extra: object = {}) => (
    <TextField label={label} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: k === 'cpf' ? mascaraCpf(e.target.value) : e.target.value }))} fullWidth size="small" {...extra} />
  );

  return (
    <Box>
      <Button startIcon={<ArrowBackIcon />} component={RouterLink} to="/irpf/contribuintes" sx={{ mb: 2 }}>
        Voltar
      </Button>
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 3 }}>
        <Typography variant="h5">{c?.nome ?? 'Novo contribuinte'}</Typography>
        <Stack direction="row" spacing={1}>
          {c && pode('irpf.contribuintes', 'excluir') && (
            <Button color="error" startIcon={<DeleteOutlineIcon />} onClick={() => void excluir()}>
              Excluir
            </Button>
          )}
          {c?.ativo && opcoes && pode('irpf.declaracoes', 'editar') && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialogo('declaracao')}>
              Nova declaração
            </Button>
          )}
        </Stack>
      </Stack>
      {mensagem && <Alert severity={mensagem.tipo} sx={{ mb: 2 }}>{mensagem.texto}</Alert>}

      <Box component="form" onSubmit={salvar}>
        <AreaEdicao podeEditar={podeEditar}>
          <SectionCard title="Dados pessoais">
            <Grid container spacing={2}>
              <Grid item xs={12} md={6}>{campo('nome', 'Nome completo', { required: true })}</Grid>
              <Grid item xs={6} md={3}>{campo('cpf', 'CPF', { required: true, inputProps: { inputMode: 'numeric' } })}</Grid>
              <Grid item xs={6} md={3}>
                <CampoData label="Nascimento" value={form.data_nascimento} onChange={(v) => setForm((f) => ({ ...f, data_nascimento: v }))} size="small" fullWidth />
              </Grid>
              <Grid item xs={12} md={4}>{campo('telefone', 'Telefone / WhatsApp')}</Grid>
              <Grid item xs={12} md={4}>{campo('email', 'E-mail')}</Grid>
              <Grid item xs={12} md={4}>
                <TextField select label="Responsável padrão" value={opcoes ? form.responsavel_padrao_id : ''} onChange={(e) => setForm((f) => ({ ...f, responsavel_padrao_id: e.target.value }))} size="small" fullWidth>
                  <MenuItem value="">Nenhum</MenuItem>
                  {(opcoes?.usuarios ?? []).map((u) => (
                    <MenuItem key={u.id} value={u.id}>
                      {u.nome}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid item xs={12}>
                {campo('observacoes', 'Observações', { multiline: true, minRows: 2, helperText: 'Não escreva senhas aqui. Use a autorização de acesso, abaixo.' })}
              </Grid>
              {id && (
                <Grid item xs={12}>
                  <FormControlLabel control={<Switch checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />} label="Ativo" />
                </Grid>
              )}
            </Grid>
          </SectionCard>
          <SectionCard title="Representante (espólio, menor ou procurador)">
            <Grid container spacing={2}>
              <Grid item xs={12} md={4}>{campo('representante_nome', 'Nome')}</Grid>
              <Grid item xs={12} md={4}>{campo('representante_relacao', 'Relação', { placeholder: 'Ex.: inventariante' })}</Grid>
              <Grid item xs={12} md={4}>{campo('representante_contato', 'Telefone ou e-mail')}</Grid>
            </Grid>
          </SectionCard>
        </AreaEdicao>
        {podeEditar && (
          <Stack direction="row" justifyContent="flex-end" sx={{ mb: 3 }}>
            <Button type="submit" variant="contained" startIcon={<SaveIcon />} disabled={salvando}>
              {salvando ? 'Salvando...' : 'Salvar cadastro'}
            </Button>
          </Stack>
        )}
      </Box>

      {c && (
        <>
          <SectionCard title="Declarações">
            {c.declaracoes.map((d) => (
              <Typography key={d.id} variant="body2" sx={{ py: 0.5 }}>
                <Link component={RouterLink} to={`/irpf/declaracoes/${d.id}`}>
                  {d.exercicio} · {nomeDeclaracao(d.sequencia)}
                </Link>{' '}
                · {opcoes?.colunas.find((k) => k.id === d.coluna_id)?.nome}
              </Typography>
            ))}
            {c.declaracoes.length === 0 && <Vazio>{pode('irpf.declaracoes_equipe', 'ver') ? 'Nenhuma declaração.' : 'Nenhuma declaração sob sua responsabilidade.'}</Vazio>}
          </SectionCard>

          <SectionCard
            title="Autorizações de acesso à Receita"
            action={podeEditar && <Button size="small" startIcon={<AddIcon />} onClick={() => setDialogo({ autorizacao: null })}>Nova</Button>}
          >
            {c.autorizacoes.map((a) => (
              <Stack key={a.id} direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 0.5 }}>
                <Box>
                  <Typography variant="body2" component="div">
                    {MECANISMOS[a.mecanismo]} · {a.autorizado === 'cnpj_escritorio' ? 'escritório' : a.profissional_nome}{' '}
                    <Chip size="small" label={SITUACAO_AUTORIZACAO[a.situacao]} color={a.situacao === 'ativa' ? 'success' : 'default'} variant="outlined" />
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {a.situacao === 'aguardando_aceite' && a.aceitar_ate && `aceitar até ${formatDate(a.aceitar_ate)}`}
                    {a.situacao === 'ativa' && a.valida_ate && `vale até ${formatDate(a.valida_ate)}`}
                    {a.observacoes && ` ${a.observacoes}`}
                  </Typography>
                </Box>
                <Box sx={{ whiteSpace: 'nowrap' }}>
                  {podeEditar && (
                    <IconButton size="small" aria-label="Editar autorização" onClick={() => setDialogo({ autorizacao: a })}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  )}
                  {pode('irpf.contribuintes', 'excluir') && (
                    <IconButton size="small" aria-label="Excluir autorização" onClick={() => void remover('Excluir esta autorização?', `/autorizacoes/${a.id}`)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  )}
                </Box>
              </Stack>
            ))}
            {c.autorizacoes.length === 0 && <Vazio>Nenhuma autorização registrada.</Vazio>}
          </SectionCard>

          <Grid container spacing={2.5}>
            <Grid item xs={12} md={6}>
              <SectionCard title="Família" action={podeEditar && <Button size="small" startIcon={<AddIcon />} onClick={() => setDialogo('vinculo')}>Vincular</Button>}>
                {c.vinculos.map((v) => (
                  <Stack key={v.id} direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="body2">
                      <Link component={RouterLink} to={`/irpf/contribuintes/${v.parente_id}`}>{v.nome}</Link> · {PARENTESCO[v.parentesco]}
                    </Typography>
                    {podeEditar && (
                      <IconButton size="small" aria-label={`Desvincular ${v.nome}`} onClick={() => void remover(`Desvincular ${v.nome}?`, `/vinculos/${v.id}`)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                ))}
                {c.vinculos.length === 0 && <Vazio>Ninguém vinculado.</Vazio>}
              </SectionCard>
            </Grid>
            <Grid item xs={12} md={6}>
              <SectionCard title="Empresas da carteira" action={podeEditar && <Button size="small" startIcon={<AddIcon />} onClick={() => setDialogo('empresa')}>Ligar</Button>}>
                {c.empresas.map((e) => (
                  <Stack key={e.id} direction="row" justifyContent="space-between" alignItems="center">
                    <Typography variant="body2">
                      <Mono>{e.cliente_codigo}</Mono> {e.cliente_nome} · {RELACAO_EMPRESA[e.relacao]}
                      {!e.cliente_id && ' (fora da carteira atual)'}
                    </Typography>
                    {podeEditar && (
                      <IconButton size="small" aria-label={`Desligar ${e.cliente_nome}`} onClick={() => void remover(`Desligar ${e.cliente_nome}?`, `/empresas/${e.id}`)}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                ))}
                {c.empresas.length === 0 && <Vazio>Nenhuma empresa ligada.</Vazio>}
              </SectionCard>
            </Grid>
          </Grid>

          <SectionCard title="Histórico do cadastro">
            {c.historico.map((h) => (
              <Typography key={h.id} variant="body2" color="text.secondary">
                <Mono>{new Date(h.created_at).toLocaleString('pt-BR')}</Mono> · {h.usuario_nome}: {h.descricao}
              </Typography>
            ))}
          </SectionCard>
        </>
      )}

      {id && dialogo === 'vinculo' && <VinculoDialog id={id} onSalvar={(x) => agir('post', '/vinculos', x)} onFechar={() => setDialogo(null)} />}
      {dialogo === 'empresa' && <EmpresaDialog onSalvar={(x) => agir('post', '/empresas', x)} onFechar={() => setDialogo(null)} />}
      {dialogo && typeof dialogo === 'object' && (
        <AutorizacaoDialog
          atual={dialogo.autorizacao}
          onSalvar={(x) => (dialogo.autorizacao ? agir('put', `/autorizacoes/${dialogo.autorizacao.id}`, x) : agir('post', '/autorizacoes', x))}
          onFechar={() => setDialogo(null)}
        />
      )}
      {dialogo === 'declaracao' && c && opcoes && <NovaDeclaracaoDialog exercicio={exercicioPadrao(opcoes)} pessoa={c} onFechar={() => setDialogo(null)} />}
    </Box>
  );
}
