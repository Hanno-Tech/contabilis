import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import {
  Alert,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiErrorMessage } from '../api/client';
import { excluirExercicio, listExercicios, salvarExercicio } from '../api/resources';
import { useAuth } from '../auth/AuthContext';
import { lerDecimal, moeda, percentual } from '../lib/formatos';
import type { Exercicio } from '../types';
import { SectionCard } from './ui';

const paraTexto = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));

/**
 * Histórico anual do valor venal. Salva por conta própria (não depende do
 * botão "Salvar" do imóvel); por isso os botões são todos `type="button"`.
 */
export function ValorVenalCard({ imovelId, rural }: { imovelId: string; rural: boolean }) {
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const podeEditar = pode('patrimonio.imoveis', 'editar');
  const chave = ['exercicios', imovelId];
  const { data: exercicios } = useQuery({ queryKey: chave, queryFn: () => listExercicios(imovelId) });
  const [edicao, setEdicao] = useState<{ novo: boolean; ano: string; venal: string; aliquota: string; iptu: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  function abrir(e?: Exercicio) {
    setErro(null);
    const ultimo = exercicios?.[0];
    setEdicao({
      novo: !e,
      ano: String(e?.exercicio ?? (ultimo ? ultimo.exercicio + 1 : new Date().getFullYear())),
      venal: paraTexto(e?.valor_venal),
      aliquota: paraTexto(e ? e.aliquota : ultimo?.aliquota),
      iptu: paraTexto(e?.valor_iptu_informado),
    });
  }

  async function salvar() {
    if (!edicao) return;
    const ano = Number(edicao.ano);
    const venal = lerDecimal(edicao.venal);
    const aliquota = rural ? null : lerDecimal(edicao.aliquota);
    const iptu = rural ? null : lerDecimal(edicao.iptu);
    if (!Number.isInteger(ano)) return setErro('Informe o exercício.');
    if (venal === null || [venal, aliquota, iptu].some((v) => Number.isNaN(v))) {
      return setErro('Confira os valores: o valor venal é obrigatório.');
    }
    if (edicao.novo && exercicios?.some((e) => e.exercicio === ano)) {
      return setErro(`O exercício ${ano} já está cadastrado. Edite a linha dele.`);
    }
    try {
      await salvarExercicio(imovelId, ano, { valor_venal: venal, aliquota, valor_iptu: iptu });
      await queryClient.invalidateQueries({ queryKey: chave });
      setEdicao(null);
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível salvar.'));
    }
  }

  async function excluir(ano: number) {
    if (!window.confirm(`Excluir o exercício ${ano}?`)) return;
    await excluirExercicio(imovelId, ano);
    queryClient.invalidateQueries({ queryKey: chave });
  }

  const set = (campo: 'ano' | 'venal' | 'aliquota' | 'iptu') => (e: { target: { value: string } }) =>
    setEdicao((f) => (f ? { ...f, [campo]: e.target.value } : f));

  return (
    <SectionCard
      title="Histórico do valor venal"
      action={
        podeEditar && (
          <Button type="button" size="small" startIcon={<AddIcon />} onClick={() => abrir()}>
            Novo exercício
          </Button>
        )
      }
    >
      {rural && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
          Imóvel rural não tem IPTU: não entra no cálculo por índice nem na contabilização.
        </Typography>
      )}
      {exercicios && exercicios.length > 0 ? (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Exercício</TableCell>
              <TableCell align="right">Valor venal</TableCell>
              {!rural && <TableCell align="right">Alíquota do IPTU</TableCell>}
              {!rural && <TableCell align="right">Valor do IPTU</TableCell>}
              <TableCell>Origem</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {exercicios.map((e) => (
              <TableRow key={e.exercicio}>
                <TableCell>{e.exercicio}</TableCell>
                <TableCell align="right">{moeda(e.valor_venal)}</TableCell>
                {!rural && <TableCell align="right">{percentual(e.aliquota)}</TableCell>}
                {!rural && <TableCell align="right">{moeda(e.valor_iptu)}</TableCell>}
                <TableCell>
                  <Chip
                    size="small"
                    variant="outlined"
                    label={e.origem === 'calculado' ? `Índice ${percentual(e.indice)}` : 'Manual'}
                  />
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {podeEditar && (
                    <IconButton type="button" size="small" aria-label={`Editar ${e.exercicio}`} onClick={() => abrir(e)}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  )}
                  {pode('patrimonio.imoveis', 'excluir') && (
                    <IconButton type="button" size="small" aria-label={`Excluir ${e.exercicio}`} onClick={() => excluir(e.exercicio)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <Typography variant="body2" color="text.disabled">
          Nenhum valor venal cadastrado.
        </Typography>
      )}

      <Dialog
        open={!!edicao}
        onClose={() => setEdicao(null)}
        fullWidth
        maxWidth="xs"
        // O diálogo está dentro do formulário do imóvel: Enter salva o exercício, não o imóvel.
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
            e.preventDefault();
            salvar();
          }
        }}
      >
        <DialogTitle>{edicao?.novo ? 'Novo exercício' : `Exercício ${edicao?.ano}`}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {erro && <Alert severity="error">{erro}</Alert>}
            {edicao?.novo && <TextField label="Exercício" type="number" size="small" value={edicao.ano} onChange={set('ano')} />}
            <TextField label="Valor venal (R$)" size="small" autoFocus value={edicao?.venal ?? ''} onChange={set('venal')} />
            {!rural && (
              <>
                <TextField label="Alíquota do IPTU (%)" size="small" value={edicao?.aliquota ?? ''} onChange={set('aliquota')} helperText="Ex.: 0,5" />
                <TextField
                  label="Valor do IPTU (R$)"
                  size="small"
                  value={edicao?.iptu ?? ''}
                  onChange={set('iptu')}
                  helperText="Em branco: valor venal × alíquota"
                />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button type="button" onClick={() => setEdicao(null)}>
            Cancelar
          </Button>
          <Button type="button" variant="contained" onClick={salvar}>
            Salvar
          </Button>
        </DialogActions>
      </Dialog>
    </SectionCard>
  );
}
