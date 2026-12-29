import { Checkbox, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { Fragment } from 'react';
import type { AcaoPermissao } from '../lib/permissoes';
import type { ModuloAdmin, PermissaoModulo } from '../types';

export type Matriz = Record<string, Omit<PermissaoModulo, 'modulo'>>;

const ACOES: Array<{ acao: AcaoPermissao; rotulo: string }> = [
  { acao: 'ver', rotulo: 'Ver' },
  { acao: 'editar', rotulo: 'Editar' },
  { acao: 'excluir', rotulo: 'Excluir' },
];

type Celula = { modulo: string; acao: AcaoPermissao };

/** Marca ou desmarca mantendo a regra: editar e excluir exigem ver. */
function aplicar(matriz: Matriz, celulas: Celula[], valor: boolean): Matriz {
  const nova = { ...matriz };
  for (const { modulo, acao } of celulas) {
    const linha = { ...nova[modulo], [acao]: valor };
    if (valor) linha.ver = true;
    else if (acao === 'ver') linha.editar = linha.excluir = false;
    nova[modulo] = linha;
  }
  return nova;
}

/**
 * Matriz módulo × ação. As linhas de setor e a de "Todos os módulos" marcam de
 * uma vez; a coluna "Tudo" marca a linha inteira.
 */
export function MatrizPermissoes({
  modulos,
  valor,
  onChange,
  disabled,
}: {
  modulos: ModuloAdmin[];
  valor: Matriz;
  onChange: (m: Matriz) => void;
  disabled?: boolean;
}) {
  const caixa = (rotulo: string, mods: ModuloAdmin[], acoes: AcaoPermissao[]) => {
    const celulas = mods.flatMap((m) =>
      acoes.filter((a) => m.acoes.includes(a)).map((acao) => ({ modulo: m.modulo, acao })),
    );
    if (celulas.length === 0) return null;
    const marcadas = celulas.filter((c) => valor[c.modulo]?.[c.acao]).length;
    const todas = marcadas === celulas.length;
    return (
      <Checkbox
        size="small"
        disabled={disabled}
        checked={todas}
        indeterminate={marcadas > 0 && !todas}
        onChange={() => onChange(aplicar(valor, celulas, !todas))}
        inputProps={{ 'aria-label': rotulo }}
        sx={{ p: 0.5 }}
      />
    );
  };

  const colunas = (nome: string, mods: ModuloAdmin[]) => (
    <>
      <TableCell align="center">{caixa(`${nome}: tudo`, mods, ACOES.map((a) => a.acao))}</TableCell>
      {ACOES.map(({ acao, rotulo }) => (
        <TableCell key={acao} align="center">
          {caixa(`${nome}: ${rotulo.toLowerCase()}`, mods, [acao])}
        </TableCell>
      ))}
    </>
  );

  const grupos = [...new Set(modulos.map((m) => m.grupo))];
  return (
    <Table size="small" sx={{ '& td, & th': { py: 0.5 } }}>
      <TableHead>
        <TableRow>
          <TableCell>Módulo</TableCell>
          <TableCell align="center">Tudo</TableCell>
          {ACOES.map((a) => (
            <TableCell key={a.acao} align="center">
              {a.rotulo}
            </TableCell>
          ))}
        </TableRow>
      </TableHead>
      <TableBody>
        <TableRow>
          <TableCell sx={{ fontWeight: 700 }}>Todos os módulos</TableCell>
          {colunas('Todos os módulos', modulos)}
        </TableRow>
        {grupos.map((grupo) => {
          const doGrupo = modulos.filter((m) => m.grupo === grupo);
          return (
            <Fragment key={grupo}>
              <TableRow sx={{ bgcolor: 'action.hover' }}>
                <TableCell sx={{ fontWeight: 700 }}>{grupo}</TableCell>
                {colunas(grupo, doGrupo)}
              </TableRow>
              {doGrupo.map((m) => (
                <TableRow key={m.modulo} hover>
                  <TableCell sx={{ pl: 4 }}>{m.rotulo}</TableCell>
                  {colunas(`${grupo}, ${m.rotulo}`, [m])}
                </TableRow>
              ))}
            </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
