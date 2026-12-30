import AttachFileIcon from '@mui/icons-material/AttachFile';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Alert, Box, Button, Chip, CircularProgress, IconButton, Link, Stack, TextField, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { apiErrorMessage } from '../../api/client';
import { fetchArquivos, iniciarEnvio, linkDoArquivo } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { ACEITA, ACEITA_RECEITA, ErroEnvio, abrirEmNovaAba, enviarArquivo, tamanhoLegivel } from '../../lib/envio-arquivo';
import { CATEGORIA_ARQUIVO } from '../../lib/irpf';
import type { PropsAba } from '../../pages/irpf/DeclaracaoPage';
import type { Arquivo, CategoriaArquivo, ItemChecklist } from '../../types-irpf';
import { SectionCard, formatDate } from '../ui';
import { DialogoAcao } from './comum';

const mensagem = (err: unknown) => (err instanceof ErroEnvio ? err.message : apiErrorMessage(err, 'Não foi possível concluir.'));

/** Botão que também aceita soltar arquivos em cima. Envia um por vez. */
export function BotaoAnexar({
  rotulo = 'Anexar',
  aceita = ACEITA,
  varios,
  enviar,
}: {
  rotulo?: string;
  aceita?: string;
  varios?: boolean;
  enviar: (arquivo: File) => Promise<unknown>;
}) {
  const campo = useRef<HTMLInputElement>(null);
  const [enviando, setEnviando] = useState<string | null>(null);
  const [sobre, setSobre] = useState(false);
  const [erros, setErros] = useState<string[]>([]);

  // Fechar ou recarregar a página no meio perderia o envio.
  useEffect(() => {
    if (!enviando) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [enviando]);

  async function processar(lista: FileList | null) {
    const arquivos = [...(lista ?? [])].slice(0, varios ? undefined : 1);
    const falhas: string[] = [];
    for (const [i, a] of arquivos.entries()) {
      setEnviando(arquivos.length > 1 ? `Enviando ${i + 1} de ${arquivos.length}...` : 'Enviando...');
      try {
        await enviar(a);
      } catch (err) {
        falhas.push(`${a.name}: ${mensagem(err)}`);
      }
    }
    setEnviando(null);
    setErros(falhas);
    if (campo.current) campo.current.value = '';
  }

  return (
    <Box
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setSobre(true);
      }}
      onDragLeave={() => setSobre(false)}
      onDrop={(e) => {
        e.preventDefault();
        setSobre(false);
        if (!enviando) void processar(e.dataTransfer.files);
      }}
      sx={{ display: 'inline-block', borderRadius: 1, outline: sobre ? '2px dashed' : 'none', outlineColor: 'primary.main', bgcolor: (t) => (sobre ? alpha(t.palette.primary.main, 0.08) : 'transparent') }}
    >
      <input ref={campo} type="file" hidden accept={aceita} multiple={varios} onChange={(e) => void processar(e.target.files)} />
      <Button size="small" startIcon={enviando ? <CircularProgress size={14} /> : <AttachFileIcon />} disabled={!!enviando} onClick={() => campo.current?.click()}>
        {enviando ?? rotulo}
      </Button>
      {erros.map((e) => (
        <Typography key={e} variant="caption" color="error" component="div" role="alert">
          {e}
        </Typography>
      ))}
    </Box>
  );
}

/** Ações de arquivo da equipe, com a tela atualizada depois. */
function useArquivos({ d, agir }: PropsAba) {
  const queryClient = useQueryClient();
  const [erro, setErro] = useState<string | null>(null);
  const atualizar = () => queryClient.invalidateQueries({ queryKey: ['irpf', 'arquivos', d.id] });
  const acao = async (metodo: 'post' | 'delete', caminho: string, corpo?: object) => {
    await agir(metodo, `/arquivos/${caminho}`, corpo);
    await atualizar();
  };
  return {
    erro,
    acao,
    enviar: (dados: object) => (arquivo: File) =>
      enviarArquivo(arquivo, { item_id: null, quota_numero: null, substitui_id: null, ...dados }, (c) => iniciarEnvio(d.id, c), (id) => acao('post', `${id}/concluir`)),
    abrir: (a: Arquivo) => {
      setErro(null);
      abrirEmNovaAba(() => linkDoArquivo(d.id, a.id)).catch((err) => setErro(mensagem(err)));
    },
    excluir: (a: Arquivo) => {
      setErro(null);
      if (window.confirm(`Excluir "${a.nome}"?`)) acao('delete', a.id).catch((err) => setErro(mensagem(err)));
    },
    tentar: (fn: () => Promise<unknown>) => {
      setErro(null);
      fn().catch((err) => setErro(mensagem(err)));
    },
  };
}

function LinhaArquivo({ a, onAbrir, onExcluir, children }: { a: Arquivo; onAbrir: () => void; onExcluir?: () => void; children?: ReactNode }) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ py: 0.25, opacity: a.substituido_em ? 0.6 : 1 }}>
      {a.restrito ? (
        <Typography variant="body2" color="text.secondary" component="span">
          <LockOutlinedIcon sx={{ fontSize: 15, verticalAlign: 'text-bottom' }} /> Documento restrito
        </Typography>
      ) : (
        <Link component="button" type="button" variant="body2" onClick={onAbrir} sx={{ textAlign: 'left', wordBreak: 'break-word' }}>
          {a.nome}
        </Link>
      )}
      <Typography variant="caption" color="text.secondary">
        {tamanhoLegivel(a.tamanho)} · {a.origem === 'cliente' ? 'enviado pelo cliente' : a.enviado_por} em {formatDate(a.created_at)}
        {a.antivirus === 'nao_verificado' && a.origem === 'cliente' && ' · sem verificação de vírus'}
        {a.substituido_em && ' · substituído'}
      </Typography>
      {children}
      {onExcluir && !a.restrito && (
        <IconButton size="small" aria-label={`Excluir ${a.nome}`} onClick={onExcluir}>
          <DeleteOutlineIcon sx={{ fontSize: 17 }} />
        </IconButton>
      )}
    </Stack>
  );
}

/** Arquivos de um item do checklist, com a conferência de cada um. */
export function ArquivosDoItem({ d, agir, item, arquivos }: PropsAba & { item: ItemChecklist; arquivos: Arquivo[] }) {
  const { pode } = useAuth();
  const editar = pode('irpf.documentos', 'editar');
  const { erro, acao, enviar, abrir, excluir, tentar } = useArquivos({ d, agir });
  const [recusar, setRecusar] = useState<Arquivo | null>(null);
  const [motivo, setMotivo] = useState('');
  const conferir = (a: Arquivo, conferencia: string, texto?: string) => acao('post', `${a.id}/conferencia`, { conferencia, motivo: texto });

  return (
    <Box sx={{ pl: 2, pb: 1 }}>
      {arquivos.map((a) => (
        <LinhaArquivo key={a.id} a={a} onAbrir={() => abrir(a)} onExcluir={pode('irpf.documentos', 'excluir') ? () => excluir(a) : undefined}>
          {!a.substituido_em && a.conferencia !== 'aguardando' && (
            <Chip size="small" color={a.conferencia === 'aprovado' ? 'success' : 'error'} label={a.conferencia === 'aprovado' ? 'Aprovado' : `Recusado: ${a.motivo_recusa ?? ''}`} />
          )}
          {editar && !a.substituido_em && !a.restrito && (
            <>
              {a.conferencia !== 'aprovado' && <Button size="small" color="success" onClick={() => tentar(() => conferir(a, 'aprovado'))}>Aprovar</Button>}
              {a.conferencia !== 'recusado' && (
                <Button size="small" color="error" onClick={() => { setMotivo(''); setRecusar(a); }}>
                  Recusar
                </Button>
              )}
              {a.conferencia === 'recusado' && <BotaoAnexar rotulo="Enviar o corrigido" enviar={enviar({ categoria: 'documento', item_id: item.id, substitui_id: a.id })} />}
            </>
          )}
        </LinhaArquivo>
      ))}
      {editar && <BotaoAnexar varios enviar={enviar({ categoria: 'documento', item_id: item.id })} />}
      {erro && <Typography variant="caption" color="error" component="div" role="alert">{erro}</Typography>}
      {recusar && (
        <DialogoAcao titulo="Recusar documento" confirmar="Recusar" onFechar={() => setRecusar(null)} onConfirmar={() => conferir(recusar, 'recusado', motivo)}>
          <Typography variant="body2">{recusar.nome}</Typography>
          <TextField label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} required autoFocus size="small" multiline minRows={2} helperText="O cliente verá este texto na página dele." />
        </DialogoAcao>
      )}
    </Box>
  );
}

/** Recibo, declaração, guias, comprovantes e arquivos internos. */
export function AbaArquivos({ d, agir }: PropsAba) {
  const { pode } = useAuth();
  const { data, error } = useQuery({ queryKey: ['irpf', 'arquivos', d.id], queryFn: () => fetchArquivos(d.id) });
  const { erro, enviar, abrir, excluir } = useArquivos({ d, agir });

  const bloco = (categoria: CategoriaArquivo, { nota, quota, titulo, varios }: { nota?: string; quota?: number; titulo?: string; varios?: boolean } = {}) => {
    const modulo = categoria === 'comprovante_honorario' ? 'irpf.honorarios' : 'irpf.documentos';
    if (!pode(modulo, 'ver')) return null;
    const lista = (data ?? []).filter((a) => a.categoria === categoria && (quota === undefined || a.quota_numero === quota));
    return (
      <Box key={`${categoria}-${quota ?? ''}`} sx={{ py: 1, borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {titulo ?? CATEGORIA_ARQUIVO[categoria]}
            {nota && <Typography component="span" variant="caption" color="text.secondary"> {nota}</Typography>}
          </Typography>
          {pode(modulo, 'editar') && (
            <BotaoAnexar
              varios={varios}
              rotulo={!varios && lista.some((a) => !a.substituido_em) ? 'Trocar' : 'Anexar'}
              aceita={categoria === 'copia_seguranca' || categoria === 'declaracao' ? ACEITA_RECEITA : ACEITA}
              enviar={enviar({ categoria, quota_numero: quota ?? null })}
            />
          )}
        </Stack>
        {lista.map((a) => (
          <LinhaArquivo key={a.id} a={a} onAbrir={() => abrir(a)} onExcluir={pode(modulo, 'excluir') ? () => excluir(a) : undefined} />
        ))}
      </Box>
    );
  };

  return (
    <>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{mensagem(error)}</Alert>}
      {erro && <Alert severity="error" sx={{ mb: 2 }}>{erro}</Alert>}
      <SectionCard title="Entrega">
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Depois da transmissão, o cliente vê na página dele o recibo, a declaração e as guias. O resto é só da equipe.
        </Typography>
        {bloco('recibo')}
        {bloco('declaracao')}
        {bloco('copia_seguranca', { nota: '(só da equipe)' })}
      </SectionCard>
      {pode('irpf.documentos', 'ver') && (
        <SectionCard title="Guias do imposto">
          {d.quotas.map((q) => bloco('darf', { quota: q.numero, titulo: `${q.numero}ª quota`, nota: `vence em ${formatDate(q.vencimento)}` }))}
          {d.quotas.length === 0 && <Typography variant="body2" color="text.disabled">Cadastre as quotas na aba Imposto para anexar as guias.</Typography>}
        </SectionCard>
      )}
      <SectionCard title="Outros">
        {bloco('comprovante_honorario', { varios: true })}
        {bloco('interno', { varios: true, nota: '(só da equipe)' })}
      </SectionCard>
    </>
  );
}
