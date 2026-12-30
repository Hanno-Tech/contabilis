import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { Alert, Autocomplete, Box, Button, Checkbox, Chip, FormControlLabel, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '../../api/client';
import { fetchArquivos } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { SITUACAO_ITEM, TOM_ITEM } from '../../lib/irpf';
import type { PropsAba } from '../../pages/irpf/DeclaracaoPage';
import type { ItemChecklist, SituacaoItem } from '../../types-irpf';
import { CampoData } from '../CampoData';
import { SectionCard, formatDate } from '../ui';
import { ArquivosDoItem } from './Arquivos';
import { DialogoAcao } from './comum';

type Pedido = { item: ItemChecklist; tipo: 'recusado' | 'indisponivel' | 'dispensa' };

function MotivoDialog({ pedido: { item, tipo }, agir, onFechar }: { pedido: Pedido; agir: PropsAba['agir']; onFechar: () => void }) {
  const [motivo, setMotivo] = useState(tipo === 'dispensa' ? '' : (item.motivo ?? ''));
  const [previsao, setPrevisao] = useState(item.previsao ?? '');
  const titulo = { recusado: 'Recusar documento', indisponivel: 'Documento ainda não disponível', dispensa: 'Seguir sem este documento' }[tipo];
  return (
    <DialogoAcao
      titulo={titulo}
      onFechar={onFechar}
      onConfirmar={() =>
        agir('patch', `/itens/${item.id}`, {
          version: item.version,
          ...(tipo === 'dispensa' ? { dispensa_motivo: motivo } : { situacao: tipo, motivo, previsao: previsao || null }),
        })
      }
    >
      <Typography variant="body2">{item.titulo}</Typography>
      <TextField label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} required autoFocus size="small" multiline minRows={2} />
      {tipo === 'indisponivel' && <CampoData label="Previsão" value={previsao} onChange={setPrevisao} size="small" fullWidth />}
    </DialogoAcao>
  );
}

function NovoItemDialog({ grupos, agir, onFechar }: { grupos: string[]; agir: PropsAba['agir']; onFechar: () => void }) {
  const [titulo, setTitulo] = useState('');
  const [grupo, setGrupo] = useState('');
  const [obrigatorio, setObrigatorio] = useState(true);
  const [sensivel, setSensivel] = useState(false);
  return (
    <DialogoAcao titulo="Pedir outro documento" onFechar={onFechar} onConfirmar={() => agir('post', '/itens', { titulo, grupo, orientacao: null, obrigatorio, sensivel })}>
      <TextField label="Documento" value={titulo} onChange={(e) => setTitulo(e.target.value)} required autoFocus size="small" />
      <Autocomplete freeSolo options={grupos} inputValue={grupo} onInputChange={(_, v) => setGrupo(v)} renderInput={(p) => <TextField {...p} label="Grupo" size="small" required />} />
      <FormControlLabel control={<Checkbox checked={obrigatorio} onChange={(e) => setObrigatorio(e.target.checked)} />} label="Obrigatório" />
      <FormControlLabel control={<Checkbox checked={sensivel} onChange={(e) => setSensivel(e.target.checked)} />} label="Documento de saúde ou sensível (acesso restrito)" />
    </DialogoAcao>
  );
}

/** Documentos pedidos ao cliente e a conferência de cada um. */
export function AbaChecklist({ d, agir }: PropsAba) {
  const { pode } = useAuth();
  const verArquivos = pode('irpf.documentos', 'ver');
  const { data: arquivos } = useQuery({ queryKey: ['irpf', 'arquivos', d.id], queryFn: () => fetchArquivos(d.id), enabled: verArquivos });
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [novo, setNovo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const grupos = [...new Set(d.itens.map((i) => i.grupo))];
  const editar = d.pode.editar;

  async function mudar(item: ItemChecklist, corpo: object) {
    setErro(null);
    try {
      await agir('patch', `/itens/${item.id}`, { version: item.version, ...corpo });
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível alterar o item.'));
    }
  }
  const escolher = (item: ItemChecklist, situacao: SituacaoItem) =>
    situacao === 'recusado' || situacao === 'indisponivel' ? setPedido({ item, tipo: situacao }) : void mudar(item, { situacao });

  return (
    <>
      {erro && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErro(null)}>{erro}</Alert>}
      <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
        <Typography variant="body2" color="text.secondary">
          {d.obrigatorios_pendentes ? `Faltam ${d.obrigatorios_pendentes} documento(s) obrigatório(s).` : 'Nenhum documento obrigatório pendente.'}
        </Typography>
        {editar && <Button size="small" startIcon={<AddIcon />} onClick={() => setNovo(true)}>Pedir outro documento</Button>}
      </Stack>
      {grupos.map((g) => (
        <SectionCard key={g} title={g}>
          {d.itens.filter((i) => i.grupo === g).map((i) => {
            const pronto = i.situacao === 'aprovado' || i.situacao === 'nao_se_aplica';
            return (
              <Box key={i.id} sx={{ borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
              <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }} sx={{ py: 1 }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {i.titulo}
                    {!i.obrigatorio && <Typography component="span" variant="caption" color="text.secondary"> (opcional)</Typography>}
                  </Typography>
                  <Typography variant="caption" color="text.secondary" component="div">{i.orientacao}</Typography>
                  {i.motivo && (
                    <Typography variant="caption" color={i.situacao === 'recusado' ? 'error' : 'text.secondary'} component="div">
                      {i.motivo}{i.previsao && ` · previsão ${formatDate(i.previsao)}`}
                    </Typography>
                  )}
                  {i.dispensa_motivo && <Typography variant="caption" component="div">Dispensado: {i.dispensa_motivo}</Typography>}
                  {i.conferido_por && <Typography variant="caption" color="text.secondary" component="div">Conferido por {i.conferido_por}</Typography>}
                </Box>
                {editar ? (
                  <Stack direction="row" spacing={1} alignItems="center" flexShrink={0}>
                    {i.obrigatorio && !pronto && (
                      <Button size="small" onClick={() => (i.dispensa_motivo ? void mudar(i, { dispensa_motivo: null }) : setPedido({ item: i, tipo: 'dispensa' }))}>
                        {i.dispensa_motivo ? 'Desfazer dispensa' : 'Dispensar'}
                      </Button>
                    )}
                    <Tooltip title={i.digitado_por ? `Digitado por ${i.digitado_por}` : 'Já lançado no programa da Receita'}>
                      <FormControlLabel sx={{ mr: 0 }} control={<Checkbox size="small" checked={!!i.digitado_em} onChange={(e) => void mudar(i, { digitado: e.target.checked })} />} label={<Typography variant="body2">Digitado</Typography>} />
                    </Tooltip>
                    <TextField select size="small" value={i.situacao} disabled={i.arquivos > 0} title={i.arquivos > 0 ? 'Vem da conferência dos arquivos' : undefined} onChange={(e) => escolher(i, e.target.value as SituacaoItem)} sx={{ width: 190 }} inputProps={{ 'aria-label': `Situação de ${i.titulo}` }} color={TOM_ITEM[i.situacao] === 'default' ? 'primary' : (TOM_ITEM[i.situacao] as 'success')} focused={TOM_ITEM[i.situacao] !== 'default' || undefined}>
                      {(Object.keys(SITUACAO_ITEM) as SituacaoItem[]).map((s) => (
                        <MenuItem key={s} value={s}>{SITUACAO_ITEM[s]}</MenuItem>
                      ))}
                    </TextField>
                    {i.arquivos === 0 && (
                      <IconButton size="small" aria-label={`Retirar ${i.titulo}`} onClick={() => window.confirm(`Retirar "${i.titulo}" do checklist?`) && void agir('delete', `/itens/${i.id}`).catch((err) => setErro(apiErrorMessage(err)))}>
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    )}
                  </Stack>
                ) : (
                  <Chip size="small" color={TOM_ITEM[i.situacao]} label={SITUACAO_ITEM[i.situacao]} />
                )}
              </Stack>
              {verArquivos && <ArquivosDoItem d={d} agir={agir} item={i} arquivos={(arquivos ?? []).filter((a) => a.item_id === i.id)} />}
              </Box>
            );
          })}
        </SectionCard>
      ))}
      {pedido && <MotivoDialog pedido={pedido} agir={agir} onFechar={() => setPedido(null)} />}
      {novo && <NovoItemDialog grupos={grupos} agir={agir} onFechar={() => setNovo(false)} />}
    </>
  );
}
