import { createTheme } from '@mui/material/styles';
import { theme } from '../../theme';

/** Marca da Contabilis (contabilis.net), como na tela de entrada do sistema. */
export const MARROM = '#52473D';
export const MARROM_ESCURO = '#3B332C';
export const LARANJA = '#FF8A1E';
export const TITULO = '"Work Sans", "Exo 2", sans-serif';
const TEXTO = '"Exo 2", sans-serif';

const variantes = ['body1', 'body2', 'caption', 'button', 'subtitle1', 'subtitle2'] as const;
const titulos = ['h4', 'h5', 'h6'] as const;

export const temaPortal = createTheme(theme, {
  components: {
    MuiButton: { styleOverrides: { containedPrimary: { '&.Mui-disabled': { background: '#E7E3DF', boxShadow: 'none', color: '#7A6E62' } } } },
  },
  palette: { text: { primary: MARROM_ESCURO, secondary: '#6F645A' } },
  typography: {
    fontFamily: TEXTO,
    ...Object.fromEntries(variantes.map((v) => [v, { fontFamily: TEXTO }])),
    ...Object.fromEntries(titulos.map((v) => [v, { fontFamily: TITULO, fontWeight: 700, letterSpacing: '-0.01em' }])),
    body2: { fontFamily: TEXTO, fontSize: 15, lineHeight: 1.5 },
  },
});
