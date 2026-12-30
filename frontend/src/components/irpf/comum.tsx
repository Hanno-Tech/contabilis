import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, type TextFieldProps } from '@mui/material';
import { useEffect, useState, type ReactNode } from 'react';
import { apiErrorMessage } from '../../api/client';

/** Seletor a partir de um mapa valor → rótulo. Com `vazio`, aceita ficar em branco. */
export function CampoLista<K extends string>({
  opcoes,
  valor,
  onChange,
  vazio,
  ...rest
}: {
  opcoes: Record<K, string>;
  valor: K | '' | null;
  onChange: (v: K) => void;
  vazio?: string;
} & Omit<TextFieldProps, 'value' | 'onChange' | 'select'>) {
  return (
    <TextField
      select
      size="small"
      fullWidth
      {...rest}
      value={valor ?? ''}
      onChange={(e) => onChange(e.target.value as K)}
      InputLabelProps={vazio ? { shrink: true } : undefined}
      SelectProps={vazio ? { displayEmpty: true } : undefined}
    >
      {vazio && <MenuItem value="">{vazio}</MenuItem>}
      {(Object.entries(opcoes) as [K, string][]).map(([k, rotulo]) => (
        <MenuItem key={k} value={k}>
          {rotulo}
        </MenuItem>
      ))}
    </TextField>
  );
}

/**
 * Diálogo que grava: mostra o erro da API dentro dele e só fecha se der certo.
 * Monte com `aberto && <DialogoAcao />` para o conteúdo começar limpo a cada vez.
 */
export function DialogoAcao({
  titulo,
  confirmar = 'Salvar',
  perigo,
  desabilitado,
  onConfirmar,
  onFechar,
  children,
}: {
  titulo: string;
  confirmar?: string;
  perigo?: boolean;
  desabilitado?: boolean;
  onConfirmar: () => Promise<unknown>;
  onFechar: () => void;
  children?: ReactNode;
}) {
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    e.stopPropagation(); // o diálogo pode estar dentro de outro formulário
    setErro(null);
    setSalvando(true);
    try {
      await onConfirmar();
      onFechar();
    } catch (err) {
      setErro(apiErrorMessage(err, 'Não foi possível concluir.'));
      setSalvando(false);
    }
  }

  return (
    <Dialog open onClose={salvando ? undefined : onFechar} fullWidth maxWidth="sm">
      <form onSubmit={enviar}>
        <DialogTitle>{titulo}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {erro && <Alert severity="error">{erro}</Alert>}
            {children}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onFechar} disabled={salvando}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" color={perigo ? 'error' : 'primary'} disabled={salvando || desabilitado}>
            {confirmar}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** Valor que só muda depois de uma pausa na digitação. */
export function useAtraso<T>(valor: T, ms = 300): T {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setAtrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return atrasado;
}
