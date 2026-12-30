import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import TuneIcon from '@mui/icons-material/Tune';
import {
  Alert, Autocomplete, Box, Button, Chip, CircularProgress, FormControlLabel, IconButton, Stack, Switch, Table, TableBody, TableCell, TableHead,
  TableRow, TextField, Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiErrorMessage } from '../../api/client';
import { fetchConfiguracoesIrpf, salvarConfiguracao } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { CampoData } from '../../components/CampoData';
import { ConfigCliente, ConfigEtapas, type SalvarConfig } from '../../components/irpf/ConfigEtapas';
import { CampoLista, DialogoAcao } from '../../components/irpf/comum';
import { SectionCard, formatDate } from '../../components/ui';
import { NATUREZA, SITUACAO_EXERCICIO } from '../../lib/irpf';
import type { Exercicio, ItemModelo, Natureza } from '../../types-irpf';

const NATUREZAS = Object.keys(NATUREZA) as Natureza[];
type Salvar = SalvarConfig;

function ExercicioDialog({ atual, sugestao, onSalvar, onFechar }: { atual: Exercicio | null; sugestao: number; onSalvar: Salvar; onFechar: () => void }) {
  const [ano, setAno] = useState(String(atual?.ano ?? sugestao));
  const [situacao, setSituacao] = useState(atual?.situacao ?? 'preparacao');
  const [prazos, setPrazos] = useState(() =>
    Object.fromEntries(NATUREZAS.map((n) => {
      const p = atual?.prazos.find((x) => x.natureza === n);
      return [n, { data: p?.prazo_final ?? '', fonte: p?.fonte ?? '' }];
    })) as Record<Natureza, { data: string; fonte: string }>,
  );
  const mudar = (n: Natureza, v: object) => setPrazos((p) => ({ ...p, [n]: { ...p[n], ...v } }));
  return (
    <DialogoAcao
      titulo={atual ? `Exercício ${atual.ano}` : 'Novo exercício'}
      onFechar={onFechar}
      onConfirmar={() =>
        onSalvar('put', `/exercicios/${ano}`, {
          situacao, version: atual?.version ?? 0,
          prazos: NATUREZAS.filter((n) => prazos[n].data).map((n) => ({ natureza: n, prazo_final: prazos[n].data, fonte: prazos[n].fonte })),
        })
      }
    >
      <Stack direction="row" spacing={2}>
        <TextField label="Ano da entrega" type="number" value={ano} onChange={(e) => setAno(e.target.value)} disabled={!!atual} size="small" fullWidth required />
        <CampoLista label="Situação" opcoes={SITUACAO_EXERCICIO} valor={situacao} onChange={setSituacao} />
      </Stack>
      <Alert severity="info">Deixe o prazo em branco até a Receita publicar a norma. Sem prazo, nada aparece como atrasado.</Alert>
      {NATUREZAS.map((n) => (
        <Stack key={n} direction="row" spacing={2}>
          <CampoData label={NATUREZA[n]} value={prazos[n].data} onChange={(data) => mudar(n, { data })} size="small" fullWidth />
          <TextField label="Norma ou fonte" value={prazos[n].fonte} onChange={(e) => mudar(n, { fonte: e.target.value })} required={!!prazos[n].data} size="small" fullWidth />
        </Stack>
      ))}
    </DialogoAcao>
  );
}

function ItemDialog({ atual, grupos, ordem, onSalvar, onFechar }: { atual: ItemModelo | null; grupos: string[]; ordem: number; onSalvar: Salvar; onFechar: () => void }) {
  const [f, setF] = useState({
    titulo: atual?.titulo ?? '', orientacao: atual?.orientacao ?? '', grupo: atual?.grupo ?? '', ordem: String(atual?.ordem ?? ordem),
    naturezas: atual?.naturezas ?? [], aplicar_por_padrao: atual?.aplicar_por_padrao ?? true, obrigatorio: atual?.obrigatorio ?? true, sensivel: atual?.sensivel ?? false, ativo: atual?.ativo ?? true,
  });
  const chave = (k: 'aplicar_por_padrao' | 'obrigatorio' | 'sensivel' | 'ativo', label: string) => (
    <FormControlLabel control={<Switch checked={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.checked })} />} label={label} />
  );
  return (
    <DialogoAcao
      titulo={atual ? 'Item do checklist' : 'Novo item do checklist'}
      onFechar={onFechar}
      onConfirmar={() =>
        onSalvar(atual ? 'put' : 'post', atual ? `/checklist/${atual.id}` : '/checklist', { ...f, orientacao: f.orientacao || null, ordem: Number(f.ordem), version: atual?.version ?? 0 })
      }
    >
      <TextField label="Documento" value={f.titulo} onChange={(e) => setF({ ...f, titulo: e.target.value })} required size="small" />
      <TextField
        label="Orientação ao cliente" value={f.orientacao} onChange={(e) => setF({ ...f, orientacao: e.target.value })} multiline minRows={2} size="small"
        helperText="{exercicio} vira o ano da entrega e {ano_calendario}, o ano dos rendimentos."
      />
      <Stack direction="row" spacing={2}>
        <Autocomplete freeSolo fullWidth options={grupos} inputValue={f.grupo} onInputChange={(_, grupo) => setF((x) => ({ ...x, grupo }))} renderInput={(p) => <TextField {...p} label="Grupo" size="small" required />} />
        <TextField label="Ordem" type="number" value={f.ordem} onChange={(e) => setF({ ...f, ordem: e.target.value })} size="small" sx={{ width: 120 }} />
      </Stack>
      <Autocomplete
        multiple options={NATUREZAS} value={f.naturezas} onChange={(_, naturezas) => setF({ ...f, naturezas })} getOptionLabel={(n) => NATUREZA[n]}
        renderInput={(p) => <TextField {...p} label="Só para os tipos" size="small" helperText="Em branco: todos os tipos de declaração" />}
      />
      <Box>
        {chave('aplicar_por_padrao', 'Já vem marcado')}
        {chave('obrigatorio', 'Obrigatório')}
        {chave('sensivel', 'Sensível (saúde): acesso restrito')}
        {chave('ativo', 'Em uso')}
      </Box>
    </DialogoAcao>
  );
}

/** Exercícios com prazos oficiais e o modelo de checklist. */
export function ConfiguracoesIrpfPage() {
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const podeEditar = pode('irpf.configuracoes', 'editar');
  const { data, error } = useQuery({ queryKey: ['irpf', 'configuracoes'], queryFn: fetchConfiguracoesIrpf });
  const [dialogo, setDialogo] = useState<{ exercicio: Exercicio | null } | { item: ItemModelo | null } | null>(null);

  const salvar: Salvar = async (metodo, caminho, corpo) => {
    queryClient.setQueryData(['irpf', 'configuracoes'], await salvarConfiguracao(metodo, caminho, corpo));
    void queryClient.invalidateQueries({ queryKey: ['irpf'], predicate: (q) => q.queryKey[1] !== 'configuracoes' });
  };

  if (error) return <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar as configurações.')}</Alert>;
  if (!data) {
    return (
      <Box sx={{ p: 6, textAlign: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }
  return (
    <Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 3 }}>
        <TuneIcon color="primary" />
        <Typography variant="h5">Configurações do Imposto de Renda</Typography>
      </Stack>

      <SectionCard title="Exercícios e prazos" action={podeEditar && <Button size="small" startIcon={<AddIcon />} onClick={() => setDialogo({ exercicio: null })}>Novo</Button>}>
        {data.exercicios.map((e) => (
          <Stack key={e.ano} direction="row" justifyContent="space-between" alignItems="center" sx={{ py: 0.75 }}>
            <Box>
              <Typography variant="body2" component="div" sx={{ fontWeight: 600 }}>
                {e.ano} <Chip size="small" variant="outlined" color={e.situacao === 'aberto' ? 'success' : 'default'} label={SITUACAO_EXERCICIO[e.situacao]} />
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {e.prazos.length ? e.prazos.map((p) => `${NATUREZA[p.natureza]}: ${formatDate(p.prazo_final)} (${p.fonte})`).join(' · ') : 'Sem prazo oficial cadastrado'}
              </Typography>
            </Box>
            {podeEditar && (
              <IconButton size="small" aria-label={`Editar exercício ${e.ano}`} onClick={() => setDialogo({ exercicio: e })}>
                <EditOutlinedIcon fontSize="small" />
              </IconButton>
            )}
          </Stack>
        ))}
      </SectionCard>

      <ConfigEtapas colunas={data.colunas} podeEditar={podeEditar} salvar={salvar} />
      <ConfigCliente geral={data.geral} termo={data.termo} podeEditar={podeEditar} salvar={salvar} />

      <SectionCard title="Modelo de checklist" action={podeEditar && <Button size="small" startIcon={<AddIcon />} onClick={() => setDialogo({ item: null })}>Novo item</Button>}>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Vale para as próximas declarações. As que já estão abertas não mudam.
        </Typography>
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Grupo</TableCell>
                <TableCell>Documento</TableCell>
                <TableCell>Regras</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {data.modelo.map((m) => (
                <TableRow key={m.id} sx={{ opacity: m.ativo ? 1 : 0.55 }}>
                  <TableCell>{m.grupo}</TableCell>
                  <TableCell>
                    {m.titulo}
                    <Typography variant="caption" color="text.secondary" component="div">
                      {m.orientacao}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="caption">
                      {[
                        m.ativo ? null : 'fora de uso', m.obrigatorio ? 'obrigatório' : 'opcional', m.aplicar_por_padrao ? 'já marcado' : 'sob escolha', m.sensivel ? 'sensível' : null,
                        m.naturezas.length ? m.naturezas.map((n) => NATUREZA[n]).join(', ') : null,
                      ].filter(Boolean).join(' · ')}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    {podeEditar && (
                      <IconButton size="small" aria-label={`Editar ${m.titulo}`} onClick={() => setDialogo({ item: m })}>
                        <EditOutlinedIcon fontSize="small" />
                      </IconButton>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      </SectionCard>

      {dialogo && 'exercicio' in dialogo && (
        <ExercicioDialog atual={dialogo.exercicio} sugestao={(data.exercicios[0]?.ano ?? new Date().getFullYear()) + 1} onSalvar={salvar} onFechar={() => setDialogo(null)} />
      )}
      {dialogo && 'item' in dialogo && (
        <ItemDialog
          atual={dialogo.item} grupos={[...new Set(data.modelo.map((m) => m.grupo))]} ordem={Math.max(0, ...data.modelo.map((m) => m.ordem)) + 10}
          onSalvar={salvar} onFechar={() => setDialogo(null)}
        />
      )}
    </Box>
  );
}
