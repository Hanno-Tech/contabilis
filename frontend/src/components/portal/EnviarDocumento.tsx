import AddIcon from '@mui/icons-material/Add';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import CloseIcon from '@mui/icons-material/Close';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, LinearProgress, Stack, Typography, useMediaQuery } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { apiErrorMessage } from '../../api/client';
import { ACEITA, ErroEnvio, tamanhoLegivel } from '../../lib/envio-arquivo';
import { abreImagem, juntarFotos } from '../../lib/fotos-pdf';
import { LARANJA } from './tema';

const MAX_PAGINAS = 40;

interface Escolhido {
  chave: number;
  arquivo: File;
  /** Endereço da miniatura; `null` = não é foto que o navegador abra, e segue como arquivo à parte. */
  foto: string | null;
}
let proxima = 0;

/**
 * Monta o envio de um documento: o cliente junta quantas páginas precisar,
 * confere e envia. As fotos viram um PDF só; PDFs escolhidos vão como estão.
 */
export function EnviarDocumento({
  titulo,
  orientacao,
  enviar,
  onFechar,
}: {
  titulo: string;
  orientacao?: string | null;
  /** Envia um arquivo pronto. `primeiro` identifica o que substitui um recusado. */
  enviar: (arquivo: File, primeiro: boolean) => Promise<unknown>;
  onFechar: () => void;
}) {
  const telaCheia = useMediaQuery(useTheme().breakpoints.down('sm'));
  const camera = useRef<HTMLInputElement>(null);
  const galeria = useRef<HTMLInputElement>(null);
  const [itens, setItens] = useState<Escolhido[]>([]);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const algumFoi = useRef(false);

  const fotos = itens.filter((i) => i.foto);
  const avulsos = itens.filter((i) => !i.foto);

  // Libera a memória das miniaturas ao sair.
  const atuais = useRef(itens);
  atuais.current = itens;
  useEffect(() => () => atuais.current.forEach((i) => i.foto && URL.revokeObjectURL(i.foto)), []);

  useEffect(() => {
    if (!enviando) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [enviando]);

  async function incluir(lista: FileList | null, campo: HTMLInputElement) {
    const novos = [...(lista ?? [])];
    campo.value = ''; // permite escolher o mesmo arquivo de novo
    setErro(null);
    if (itens.length + novos.length > MAX_PAGINAS) return setErro(`Envie até ${MAX_PAGINAS} páginas por vez.`);
    const prontos: Escolhido[] = [];
    for (const arquivo of novos) {
      const ehFoto = !/\.pdf$/i.test(arquivo.name) && arquivo.type !== 'application/pdf' && (await abreImagem(arquivo));
      prontos.push({ chave: proxima++, arquivo, foto: ehFoto ? URL.createObjectURL(arquivo) : null });
    }
    setItens((l) => [...l, ...prontos]);
  }
  const retirar = (i: Escolhido) => {
    if (i.foto) URL.revokeObjectURL(i.foto);
    setItens((l) => l.filter((x) => x.chave !== i.chave));
  };
  const mover = (n: number, passo: number) => {
    const ordem = [...fotos];
    [ordem[n], ordem[n + passo]] = [ordem[n + passo], ordem[n]];
    setItens([...ordem, ...avulsos]);
  };

  async function confirmar() {
    setErro(null);
    try {
      if (fotos.length) {
        setEnviando(fotos.length > 1 ? 'Juntando as páginas...' : 'Preparando a foto...');
        const pdf = await juntarFotos(fotos.map((f) => f.arquivo), titulo);
        setEnviando('Enviando...');
        await enviar(pdf, !algumFoi.current);
        algumFoi.current = true;
        fotos.forEach((f) => URL.revokeObjectURL(f.foto!));
        setItens(avulsos); // se o próximo falhar, o que já foi não se repete
      }
      for (const [n, a] of avulsos.entries()) {
        setEnviando(avulsos.length > 1 ? `Enviando arquivo ${n + 1} de ${avulsos.length}...` : 'Enviando...');
        await enviar(a.arquivo, !algumFoi.current);
        algumFoi.current = true;
        setItens((l) => l.filter((x) => x.chave !== a.chave));
      }
      onFechar();
    } catch (err) {
      setErro(err instanceof ErroEnvio ? err.message : apiErrorMessage(err, 'Não foi possível enviar. Tente de novo.'));
      setEnviando(null);
    }
  }

  const rotulo = !avulsos.length
    ? fotos.length > 1 ? `Enviar ${fotos.length} páginas` : 'Enviar foto'
    : fotos.length ? 'Enviar tudo' : avulsos.length > 1 ? `Enviar ${avulsos.length} arquivos` : 'Enviar arquivo';
  const escolher = (icone: ReactNode, texto: string, ref: typeof camera) => (
    <Button variant="outlined" color="secondary" size="large" startIcon={icone} onClick={() => ref.current?.click()} disabled={!!enviando} sx={{ flex: 1, py: 1.5 }}>
      {texto}
    </Button>
  );

  return (
    <Dialog open fullScreen={telaCheia} fullWidth maxWidth="sm" onClose={enviando ? undefined : onFechar} aria-labelledby="titulo-envio">
      <DialogTitle id="titulo-envio" sx={{ pr: 7 }}>
        {titulo}
        <IconButton aria-label="Fechar" onClick={onFechar} disabled={!!enviando} sx={{ position: 'absolute', right: 12, top: 12 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        {orientacao && <Typography color="text.secondary" sx={{ mb: 2 }}>{orientacao}</Typography>}
        {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
        <input ref={camera} type="file" hidden accept="image/*" capture="environment" onChange={(e) => void incluir(e.target.files, e.target)} />
        <input ref={galeria} type="file" hidden multiple accept={ACEITA} onChange={(e) => void incluir(e.target.files, e.target)} data-testid="escolher-arquivos" />

        {itens.length === 0 ? (
          <>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              {telaCheia && escolher(<PhotoCameraOutlinedIcon />, 'Tirar foto', camera)}
              {escolher(<UploadFileOutlinedIcon />, telaCheia ? 'Escolher do aparelho' : 'Escolher fotos ou PDF', galeria)}
            </Stack>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              O documento tem mais de uma página? Adicione uma foto de cada. Nós juntamos tudo em um PDF só.
            </Typography>
          </>
        ) : (
          <>
            {fotos.length > 0 && (
              <Box component="ol" aria-label="Páginas" sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)' }, gap: 2 }}>
                {fotos.map((f, n) => (
                  <Box component="li" key={f.chave}>
                    <Box sx={{ position: 'relative', aspectRatio: '3 / 4', bgcolor: '#EDEBE8', borderRadius: 1, overflow: 'hidden', border: '1px solid #D5D0CA' }}>
                      <Box component="img" src={f.foto!} alt={`Página ${n + 1}`} sx={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                      <IconButton aria-label={`Retirar página ${n + 1}`} disabled={!!enviando} onClick={() => retirar(f)} sx={{ position: 'absolute', top: 4, right: 4, bgcolor: '#fff', '&:hover': { bgcolor: '#fff' }, boxShadow: 1 }} size="small">
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </Box>
                    <Stack direction="row" alignItems="center" justifyContent="space-between">
                      <IconButton size="small" aria-label={`Mover página ${n + 1} para antes`} disabled={n === 0 || !!enviando} onClick={() => mover(n, -1)}><ArrowBackIosNewIcon sx={{ fontSize: 14 }} /></IconButton>
                      <Typography variant="body2">Página {n + 1}</Typography>
                      <IconButton size="small" aria-label={`Mover página ${n + 1} para depois`} disabled={n === fotos.length - 1 || !!enviando} onClick={() => mover(n, 1)}><ArrowForwardIosIcon sx={{ fontSize: 14 }} /></IconButton>
                    </Stack>
                  </Box>
                ))}
              </Box>
            )}
            {avulsos.map((a) => (
              <Stack key={a.chave} direction="row" spacing={1.5} alignItems="center" sx={{ py: 1 }}>
                <PictureAsPdfOutlinedIcon color="secondary" />
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>{a.arquivo.name}</Typography>
                  <Typography variant="caption" color="text.secondary">{tamanhoLegivel(a.arquivo.size)}</Typography>
                </Box>
                <IconButton size="small" aria-label={`Retirar ${a.arquivo.name}`} disabled={!!enviando} onClick={() => retirar(a)}><CloseIcon fontSize="small" /></IconButton>
              </Stack>
            ))}
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mt: 2 }}>
              {telaCheia && <Button startIcon={<PhotoCameraOutlinedIcon />} color="secondary" disabled={!!enviando} onClick={() => camera.current?.click()}>Fotografar mais uma</Button>}
              <Button startIcon={<AddIcon />} color="secondary" disabled={!!enviando} onClick={() => galeria.current?.click()}>Adicionar páginas</Button>
            </Stack>
            {fotos.length > 0 && avulsos.length > 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>As fotos viram um PDF. Os outros arquivos vão separados.</Typography>}
          </>
        )}
      </DialogContent>
      {itens.length > 0 && (
        <DialogActions sx={{ p: 2, flexDirection: 'column', alignItems: 'stretch', gap: 1 }}>
          {enviando && <LinearProgress sx={{ borderRadius: 1, '& .MuiLinearProgress-bar': { bgcolor: LARANJA } }} />}
          <Button variant="contained" size="large" disabled={!!enviando} onClick={() => void confirmar()} sx={{ py: 1.25 }}>
            {enviando ?? rotulo}
          </Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
