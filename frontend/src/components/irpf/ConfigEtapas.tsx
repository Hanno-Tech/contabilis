import AddIcon from '@mui/icons-material/Add';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { Alert, Box, Button, FormControlLabel, IconButton, Stack, Switch, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { apiErrorMessage } from '../../api/client';
import { ETAPA_CLIENTE } from '../../lib/irpf';
import type { Coluna, ConfiguracoesIrpf } from '../../types-irpf';
import { SectionCard, formatDate } from '../ui';
import { CampoLista, DialogoAcao } from './comum';

export type SalvarConfig = (metodo: 'post' | 'put' | 'delete', caminho: string, corpo?: object) => Promise<void>;

const { transmitida: _t, ...ANTES } = ETAPA_CLIENTE;

function EtapaDialog({ atual, salvar, onFechar }: { atual: Coluna | null; salvar: SalvarConfig; onFechar: () => void }) {
  const [nome, setNome] = useState(atual?.nome ?? '');
  const [cor, setCor] = useState(atual?.cor ?? '#0EA5E9');
  const [cliente, setCliente] = useState<keyof typeof ETAPA_CLIENTE | ''>(atual?.etapa_cliente ?? '');
  return (
    <DialogoAcao titulo={atual ? 'Etapa do quadro' : 'Nova etapa'} onFechar={onFechar} onConfirmar={() => salvar(atual ? 'put' : 'post', atual ? `/colunas/${atual.id}` : '/colunas', { nome, cor, etapa_cliente: cliente || null, version: atual?.version ?? 0 })}>
      <Stack direction="row" spacing={2}>
        <TextField label="Nome" value={nome} onChange={(e) => setNome(e.target.value)} required autoFocus size="small" fullWidth />
        <TextField label="Cor" type="color" value={cor} onChange={(e) => setCor(e.target.value)} size="small" sx={{ width: 90 }} />
      </Stack>
      {atual?.transmitida ? (
        <Typography variant="body2" color="text.secondary">Etapa depois da entrega: o cliente vê “{ETAPA_CLIENTE.transmitida}”.</Typography>
      ) : (
        <CampoLista label="O cliente vê como" opcoes={(atual ? ANTES : ETAPA_CLIENTE) as typeof ETAPA_CLIENTE} valor={cliente} vazio="Nada: continua na etapa anterior" onChange={setCliente} />
      )}
    </DialogoAcao>
  );
}

/** Etapas do quadro: nome, cor, ordem e o que cada uma mostra ao cliente. */
export function ConfigEtapas({ colunas, podeEditar, salvar }: { colunas: Coluna[]; podeEditar: boolean; salvar: SalvarConfig }) {
  const [dialogo, setDialogo] = useState<{ coluna: Coluna | null } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const fazer = (p: Promise<void>) => { setErro(null); p.catch((e) => setErro(apiErrorMessage(e))); };
  const podeTrocar = (i: number, j: number) => {
    const [a, b] = [colunas[i], colunas[j]];
    return !!a && !!b && a.transmitida === b.transmitida && !a.inicial && !b.inicial && !a.final && !b.final;
  };
  const trocar = (i: number, j: number) => {
    const ids = colunas.map((c) => c.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    fazer(salvar('put', '/colunas/ordem', { ids }));
  };
  return (
    <SectionCard title="Etapas do quadro" action={podeEditar && <Button size="small" startIcon={<AddIcon />} onClick={() => setDialogo({ coluna: null })}>Nova etapa</Button>}>
      {erro && <Alert severity="error" sx={{ mb: 1 }}>{erro}</Alert>}
      {colunas.map((c, i) => (
        <Stack key={c.id} direction="row" alignItems="center" spacing={1} sx={{ py: 0.25 }}>
          <Box sx={{ width: 12, height: 12, borderRadius: '3px', bgcolor: c.cor, flexShrink: 0 }} />
          <Typography variant="body2" sx={{ flexGrow: 1 }}>
            {c.nome}
            <Typography component="span" variant="caption" color="text.secondary"> · cliente vê: {c.etapa_cliente ? ETAPA_CLIENTE[c.etapa_cliente] : 'a anterior'}</Typography>
          </Typography>
          {podeEditar && (
            <Box sx={{ whiteSpace: 'nowrap' }}>
              <IconButton size="small" aria-label={`Subir ${c.nome}`} disabled={!podeTrocar(i, i - 1)} onClick={() => trocar(i, i - 1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Descer ${c.nome}`} disabled={!podeTrocar(i, i + 1)} onClick={() => trocar(i, i + 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Editar ${c.nome}`} onClick={() => setDialogo({ coluna: c })}><EditOutlinedIcon fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Excluir ${c.nome}`} disabled={c.inicial || c.final} onClick={() => window.confirm(`Excluir a etapa "${c.nome}"?`) && fazer(salvar('delete', `/colunas/${c.id}`))}><DeleteOutlineIcon fontSize="small" /></IconButton>
            </Box>
          )}
        </Stack>
      ))}
      {dialogo && <EtapaDialog atual={dialogo.coluna} salvar={salvar} onFechar={() => setDialogo(null)} />}
    </SectionCard>
  );
}

function GeralDialog({ geral, salvar, onFechar }: { geral: ConfiguracoesIrpf['geral']; salvar: SalvarConfig; onFechar: () => void }) {
  const [f, setF] = useState({ chave: geral.pix_chave ?? '', nome: geral.pix_nome ?? '', cidade: geral.pix_cidade ?? '', avisos: geral.avisos_automaticos });
  return (
    <DialogoAcao titulo="Pix e avisos" onFechar={onFechar} onConfirmar={() => salvar('put', '/geral', { pix_chave: f.chave || null, pix_nome: f.nome || null, pix_cidade: f.cidade || null, avisos_automaticos: f.avisos, version: geral.version })}>
      <TextField label="Chave Pix do escritório" value={f.chave} onChange={(e) => setF({ ...f, chave: e.target.value })} size="small" helperText="CNPJ só com números; telefone no formato +5554999999999" />
      <Stack direction="row" spacing={2}>
        <TextField label="Nome de quem recebe" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required={!!f.chave} size="small" fullWidth />
        <TextField label="Cidade" value={f.cidade} onChange={(e) => setF({ ...f, cidade: e.target.value })} required={!!f.chave} size="small" fullWidth />
      </Stack>
      <FormControlLabel control={<Switch checked={f.avisos} onChange={(e) => setF({ ...f, avisos: e.target.checked })} />} label="Avisar o cliente por e-mail quando precisar aprovar e quando a declaração for entregue" />
    </DialogoAcao>
  );
}

function TermoDialog({ texto, salvar, onFechar }: { texto: string; salvar: SalvarConfig; onFechar: () => void }) {
  const [t, setT] = useState(texto);
  return (
    <DialogoAcao titulo="Nova versão do termo" confirmar="Publicar" desabilitado={t.trim() === texto.trim()} onFechar={onFechar} onConfirmar={() => salvar('post', '/termo', { texto: t })}>
      <Alert severity="warning">Todos os clientes, inclusive quem já aceitou, terão de aceitar a nova versão para continuar.</Alert>
      <TextField label="Texto" value={t} onChange={(e) => setT(e.target.value)} required multiline minRows={10} maxRows={20} />
    </DialogoAcao>
  );
}

/** Pix, avisos automáticos e termo que o cliente aceita. */
export function ConfigCliente({ geral, termo, podeEditar, salvar }: Pick<ConfiguracoesIrpf, 'geral' | 'termo'> & { podeEditar: boolean; salvar: SalvarConfig }) {
  const [dialogo, setDialogo] = useState<'geral' | 'termo' | null>(null);
  return (
    <>
      <SectionCard title="Pix e avisos" action={podeEditar && <Button size="small" onClick={() => setDialogo('geral')}>Alterar</Button>}>
        <Typography variant="body2">{geral.pix_chave ? `Pix: ${geral.pix_chave} · ${geral.pix_nome}, ${geral.pix_cidade}` : 'Sem chave Pix: a página do cliente mostra só o valor.'}</Typography>
        <Typography variant="body2">Avisos automáticos por e-mail: {geral.avisos_automaticos ? 'ligados' : 'desligados'}</Typography>
      </SectionCard>
      <SectionCard title="Termo do cliente" action={podeEditar && <Button size="small" onClick={() => setDialogo('termo')}>Publicar nova versão</Button>}>
        {termo && <Typography variant="caption" color="text.secondary">Versão {termo.versao}, de {formatDate(termo.publicado_em)}</Typography>}
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', maxHeight: 200, overflowY: 'auto' }}>{termo?.texto}</Typography>
      </SectionCard>
      {dialogo === 'geral' && <GeralDialog geral={geral} salvar={salvar} onFechar={() => setDialogo(null)} />}
      {dialogo === 'termo' && <TermoDialog texto={termo?.texto ?? ''} salvar={salvar} onFechar={() => setDialogo(null)} />}
    </>
  );
}
