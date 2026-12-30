import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiErrorMessage } from '../../api/client';
import { importarContribuintes } from '../../api/irpf';
import { baixarModeloContribuintes, lerPlanilhaContribuintes, type LinhaContribuinte } from '../../lib/importar-contribuintes';
import type { ResultadoCarga } from '../../types-irpf';

/** Simula ao escolher o arquivo; só grava depois da confirmação. */
export function ImportarContribuintesDialog({ onFechar }: { onFechar: () => void }) {
  const queryClient = useQueryClient();
  const [linhas, setLinhas] = useState<LinhaContribuinte[] | null>(null);
  const [ignoradas, setIgnoradas] = useState<string[]>([]);
  const [atualizar, setAtualizar] = useState(false);
  const [r, setR] = useState<ResultadoCarga | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(l: LinhaContribuinte[], comAtualizacao: boolean, gravar: boolean) {
    setErro(null);
    setOcupado(true);
    try {
      setR(await importarContribuintes({ linhas: l, atualizar: comAtualizacao, gravar }));
      if (gravar) void queryClient.invalidateQueries({ queryKey: ['irpf'] });
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível importar. Nada foi gravado.'));
    } finally {
      setOcupado(false);
    }
  }
  async function escolher(arquivo: File | undefined) {
    if (!arquivo) return;
    setR(null);
    setErro(null);
    try {
      const lida = await lerPlanilhaContribuintes(arquivo);
      setLinhas(lida.linhas);
      setIgnoradas(lida.ignoradas);
      await enviar(lida.linhas, atualizar, false);
    } catch (err) {
      setLinhas(null);
      setErro(err instanceof Error ? err.message : 'Não foi possível ler a planilha.');
    }
  }
  const pronto = r?.gravado;
  return (
    <Dialog open onClose={ocupado ? undefined : onFechar} fullWidth maxWidth="sm">
      <DialogTitle>Importar contribuintes</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {!pronto && (
            <>
              <Typography variant="body2" color="text.secondary">Colunas: nome, CPF, nascimento, telefone, e-mail e observações. Só nome e CPF são obrigatórios. Você confere antes de gravar.</Typography>
              <Stack direction="row" spacing={1}>
                <Button variant="outlined" component="label" disabled={ocupado}>
                  Escolher planilha
                  <input type="file" hidden accept=".xlsx,.xls,.csv" onChange={(e) => void escolher(e.target.files?.[0])} />
                </Button>
                <Button onClick={baixarModeloContribuintes}>Baixar modelo</Button>
              </Stack>
              <FormControlLabel
                control={<Checkbox checked={atualizar} disabled={ocupado} onChange={(e) => { setAtualizar(e.target.checked); if (linhas) void enviar(linhas, e.target.checked, false); }} />}
                label="Atualizar quem já está cadastrado (célula vazia não apaga)"
              />
            </>
          )}
          {erro && <Alert severity="error">{erro}</Alert>}
          {ignoradas.length > 0 && !pronto && <Alert severity="info">Colunas ignoradas: {ignoradas.join(', ')}.</Alert>}
          {r && (
            <Alert severity={pronto ? 'success' : 'info'}>
              {pronto ? 'Importação concluída: ' : 'Ao confirmar: '}
              {r.novos} novo(s), {r.atualizados} atualizado(s)
              {r.mantidos > 0 && `, ${r.mantidos} já cadastrado(s) sem mudança`}
              {r.erros.length > 0 && `, ${r.erros.length} linha(s) com erro, que não entram`}.
            </Alert>
          )}
          {!pronto && r && r.amostra.length > 0 && <Typography variant="body2" color="text.secondary">Novos: {r.amostra.map((a) => `${a.nome} (${a.cpf})`).join(', ')}{r.novos > r.amostra.length && '...'}</Typography>}
          {r && r.erros.length > 0 && (
            <Box component="ul" sx={{ m: 0, pl: 2.5, maxHeight: 180, overflowY: 'auto' }}>
              {r.erros.map((e) => <Typography key={e.linha} component="li" variant="body2">Linha {e.linha}: {e.mensagem}</Typography>)}
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onFechar} disabled={ocupado}>{pronto ? 'Fechar' : 'Cancelar'}</Button>
        {!pronto && <Button variant="contained" disabled={ocupado || !r || r.novos + r.atualizados === 0} onClick={() => void enviar(linhas!, atualizar, true)}>Importar</Button>}
      </DialogActions>
    </Dialog>
  );
}
