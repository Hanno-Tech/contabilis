import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { Alert, Box, Button, CircularProgress, Grid, Stack, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { apiErrorMessage } from '../../api/client';
import { agirNoPortal, enderecoDoPortal, fetchPortal } from '../../api/irpf';
import { useAuth } from '../../auth/AuthContext';
import { TIPO_AVISO } from '../../lib/irpf';
import type { Declaracao } from '../../types-irpf';
import { Mono, ReadField, SectionCard, formatDate } from '../ui';
import { CampoLista } from './comum';

const hora = (iso: string) => new Date(iso).toLocaleString('pt-BR');

/** Página do cliente (link, aceite do termo) e avisos por e-mail. */
export function AbaCliente({ d }: { d: Declaracao }) {
  const queryClient = useQueryClient();
  const { pode } = useAuth();
  const editar = pode('irpf.portal', 'editar');
  const chave = ['irpf', 'portal', d.id];
  const { data: p, error } = useQuery({ queryKey: chave, queryFn: () => fetchPortal(d.id) });
  const [tipo, setTipo] = useState<keyof typeof TIPO_AVISO>('acesso');
  const [msg, setMsg] = useState<{ tipo: 'success' | 'error'; texto: string } | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function fazer(fn: () => Promise<unknown>, sucesso: string) {
    setMsg(null);
    setOcupado(true);
    try {
      await fn();
      setMsg({ tipo: 'success', texto: sucesso });
    } catch (err) {
      setMsg({ tipo: 'error', texto: apiErrorMessage(err, 'Não foi possível concluir.') });
      void queryClient.invalidateQueries({ queryKey: chave }); // o e-mail que falhou fica registrado
    } finally {
      setOcupado(false);
    }
  }
  const agir = async (metodo: 'post' | 'delete', caminho: string, corpo?: object) => {
    queryClient.setQueryData(chave, await agirNoPortal(d.id, metodo, caminho, corpo));
    void queryClient.invalidateQueries({ queryKey: ['irpf', 'historico', d.id] });
  };
  const copiar = async () => {
    const endereco = await enderecoDoPortal(d.id);
    setUrl(endereco); // aparece na tela, caso o navegador não deixe copiar
    if (endereco) await navigator.clipboard?.writeText(endereco).catch(() => undefined);
  };

  if (error) return <Alert severity="error">{apiErrorMessage(error, 'Não foi possível carregar.')}</Alert>;
  if (!p) return <CircularProgress />;
  return (
    <>
      {msg && <Alert severity={msg.tipo} sx={{ mb: 2 }}>{msg.texto}</Alert>}
      {!p.email && <Alert severity="warning" sx={{ mb: 2 }}>O contribuinte não tem e-mail cadastrado. Sem ele não há acesso à página nem avisos.</Alert>}

      <SectionCard
        title="Página do cliente"
        action={
          editar && p.email && (
            <Stack direction="row" spacing={1}>
              {p.link ? (
                <>
                  <Button size="small" startIcon={<ContentCopyIcon />} disabled={ocupado} onClick={() => void fazer(copiar, 'Link copiado. Mande só para o próprio cliente.')}>Copiar link</Button>
                  <Button size="small" disabled={ocupado} onClick={() => window.confirm('Gerar outro link? O atual para de funcionar.') && void fazer(async () => { await agir('post', '/portal'); setUrl(null); }, 'Link novo gerado.')}>Gerar outro</Button>
                  <Button size="small" color="error" disabled={ocupado} onClick={() => window.confirm('Encerrar o acesso do cliente?') && void fazer(async () => { await agir('delete', '/portal'); setUrl(null); }, 'Acesso encerrado.')}>Encerrar</Button>
                </>
              ) : (
                <Button size="small" variant="contained" disabled={ocupado} onClick={() => void fazer(() => agir('post', '/portal'), 'Página liberada. Copie o link ou envie por e-mail.')}>Liberar acesso</Button>
              )}
            </Stack>
          )
        }
      >
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          O cliente envia os documentos, acompanha as etapas, aprova a entrega e vê o Pix dos honorários. Para entrar, além do link, recebe um código no e-mail cadastrado.
        </Typography>
        <Grid container spacing={2}>
          <ReadField label="Situação" value={p.link ? `Liberada até ${formatDate(p.link.expira_em)}` : 'Sem acesso'} />
          <ReadField label="E-mail" value={p.email} />
          <ReadField label="Último acesso" value={p.link?.ultimo_acesso && hora(p.link.ultimo_acesso)} />
          <ReadField label="Termo" value={p.aceite && `Aceito em ${hora(p.aceite.aceito_em)} (versão ${p.aceite.termo_versao})`} />
        </Grid>
        {url && <Box sx={{ mt: 2, wordBreak: 'break-all' }}><Mono>{url}</Mono></Box>}
      </SectionCard>

      <SectionCard title="Avisos por e-mail">
        {editar && p.email && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
            <CampoLista label="Aviso" opcoes={TIPO_AVISO} valor={tipo} onChange={setTipo} />
            <Button variant="contained" disabled={ocupado} sx={{ whiteSpace: 'nowrap', minWidth: 'fit-content' }} onClick={() => void fazer(() => agir('post', '/avisos', { tipo }), 'E-mail enviado.')}>Enviar e-mail</Button>
          </Stack>
        )}
        {p.emails.map((e) => (
          <Typography key={e.id} variant="body2" color={e.situacao === 'falhou' ? 'error' : 'text.primary'}>
            <Mono sx={{ color: 'text.secondary' }}>{hora(e.created_at)}</Mono> · {TIPO_AVISO[e.tipo]} · {e.situacao === 'falhou' ? 'não foi enviado' : 'enviado'} · {e.enviado_por}
          </Typography>
        ))}
        {p.emails.length === 0 && <Typography variant="body2" color="text.disabled">Nenhum aviso enviado.</Typography>}
      </SectionCard>
    </>
  );
}
