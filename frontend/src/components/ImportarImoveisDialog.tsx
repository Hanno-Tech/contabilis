import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import DownloadIcon from '@mui/icons-material/Download';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Stack,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { importarImoveis, type ResultadoImportacaoImoveis } from '../api/resources';
import { baixarModeloImoveis, lerPlanilhaImoveis, type LeituraPlanilha } from '../lib/importar-imoveis';

const LOTE = 300;

export function ImportarImoveisDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [arrastando, setArrastando] = useState(false);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [leitura, setLeitura] = useState<LeituraPlanilha | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [resultado, setResultado] = useState<ResultadoImportacaoImoveis | null>(null);

  const reiniciar = () => {
    setArquivo(null);
    setLeitura(null);
    setErro(null);
    setResultado(null);
    setProgresso(0);
  };
  const fechar = () => {
    if (enviando) return;
    reiniciar();
    onClose();
  };

  const escolher = async (f: File | undefined) => {
    if (!f) return;
    reiniciar();
    if (!/\.(xlsx|xlsm|xls|csv)$/i.test(f.name)) {
      setErro('Envie um arquivo Excel (.xlsx) ou CSV.');
      return;
    }
    setArquivo(f);
    try {
      const l = await lerPlanilhaImoveis(f);
      if (!l.temCliente) setErro('A planilha precisa ter a coluna "Cliente". Baixe o modelo para ver o formato.');
      else if (l.linhas.length === 0) setErro('Nenhuma linha de imóvel encontrada na planilha.');
      setLeitura(l);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível ler o arquivo.');
    }
  };

  const importar = async () => {
    if (!leitura) return;
    setEnviando(true);
    setErro(null);
    const total: ResultadoImportacaoImoveis = { criados: 0, atualizados: 0, semAlteracao: 0, erros: [] };
    try {
      for (let i = 0; i < leitura.linhas.length; i += LOTE) {
        const r = await importarImoveis(leitura.linhas.slice(i, i + LOTE));
        total.criados += r.criados;
        total.atualizados += r.atualizados;
        total.semAlteracao += r.semAlteracao;
        total.erros.push(...r.erros);
        setProgresso(Math.min(100, Math.round(((i + LOTE) / leitura.linhas.length) * 100)));
      }
      setResultado(total);
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string; error?: string } } }).response?.data;
      setErro(msg?.message ?? msg?.error ?? 'Falha ao importar. Parte das linhas pode já ter sido gravada.');
      if (total.criados + total.atualizados > 0) setResultado(total);
    } finally {
      setEnviando(false);
      queryClient.invalidateQueries({ queryKey: ['imoveis'] });
    }
  };

  return (
    <Dialog open={open} onClose={fechar} fullWidth maxWidth="sm">
      <DialogTitle>Importar imóveis por planilha</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            Imóveis já cadastrados (mesmo cliente e nº de ordem) são atualizados; os demais são criados.
            Células em branco não apagam dados existentes.
          </Typography>
          <Box>
            <Button size="small" startIcon={<DownloadIcon />} onClick={baixarModeloImoveis}>
              Baixar modelo da planilha
            </Button>
          </Box>

          {!resultado && (
            <Box
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setArrastando(true);
              }}
              onDragLeave={() => setArrastando(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastando(false);
                void escolher(e.dataTransfer.files[0]);
              }}
              sx={(t) => ({
                border: `2px dashed ${arrastando ? t.palette.primary.main : t.palette.divider}`,
                bgcolor: arrastando ? alpha(t.palette.primary.main, 0.06) : 'transparent',
                borderRadius: 2,
                p: 3,
                textAlign: 'center',
                cursor: 'pointer',
              })}
            >
              <CloudUploadOutlinedIcon color="primary" sx={{ fontSize: 40 }} />
              <Typography sx={{ fontWeight: 600 }}>
                {arquivo ? arquivo.name : 'Arraste a planilha aqui ou clique para escolher'}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                .xlsx ou .csv
              </Typography>
              <input
                ref={inputRef}
                type="file"
                hidden
                accept=".xlsx,.xlsm,.xls,.csv"
                onChange={(e) => {
                  void escolher(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </Box>
          )}

          {erro && <Alert severity="error">{erro}</Alert>}

          {leitura && !resultado && leitura.temCliente && leitura.linhas.length > 0 && (
            <Alert severity="info">
              <strong>{leitura.linhas.length}</strong> imóvel(is) encontrado(s) · {leitura.reconhecidas.length} colunas reconhecidas.
              {leitura.ignoradas.length > 0 && (
                <Typography variant="caption" component="div">
                  Colunas ignoradas (não existem no cadastro): {leitura.ignoradas.join(', ')}
                </Typography>
              )}
            </Alert>
          )}

          {enviando && <LinearProgress variant="determinate" value={progresso} />}

          {resultado && (
            <Stack spacing={1.5}>
              <Alert severity={resultado.erros.length ? 'warning' : 'success'}>
                {resultado.criados} criado(s) · {resultado.atualizados} atualizado(s) · {resultado.semAlteracao} sem alteração
                {resultado.erros.length > 0 && ` · ${resultado.erros.length} com erro`}
              </Alert>
              {resultado.erros.length > 0 && (
                <Box sx={{ maxHeight: 220, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
                  {resultado.erros.map((e, i) => (
                    <Typography key={i} variant="body2">
                      <strong>Linha {e.linha}:</strong> {e.mensagem}
                    </Typography>
                  ))}
                </Box>
              )}
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={fechar} disabled={enviando}>
          {resultado ? 'Fechar' : 'Cancelar'}
        </Button>
        {resultado ? (
          <Button onClick={reiniciar}>Importar outra planilha</Button>
        ) : (
          <Button
            variant="contained"
            onClick={importar}
            disabled={enviando || !leitura || !leitura.temCliente || leitura.linhas.length === 0}
          >
            Importar
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
