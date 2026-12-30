import { MenuItem, TextField } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { fetchOpcoesIrpf } from '../../api/irpf';
import type { OpcoesIrpf } from '../../types-irpf';

/** Exercício que abre por padrão: o aberto mais novo; sem nenhum, o mais novo. */
export const exercicioPadrao = (o: OpcoesIrpf) =>
  (o.exercicios.find((e) => e.situacao === 'aberto') ?? o.exercicios[0])?.ano ?? new Date().getFullYear();

/** Exercício em uso na tela (`null` enquanto carrega) e o seletor para trocá-lo. */
export function useExercicio() {
  const { data: opcoes } = useQuery({ queryKey: ['irpf', 'opcoes'], queryFn: fetchOpcoesIrpf });
  const [escolhido, setEscolhido] = useState<number | null>(null);
  const exercicio = escolhido ?? (opcoes ? exercicioPadrao(opcoes) : null);
  const seletor = (
    <TextField select size="small" label="Exercício" value={exercicio ?? ''} onChange={(e) => setEscolhido(Number(e.target.value))} sx={{ minWidth: 120 }}>
      {(opcoes?.exercicios ?? []).map((e) => (
        <MenuItem key={e.ano} value={e.ano}>
          {e.ano}
        </MenuItem>
      ))}
    </TextField>
  );
  return { opcoes, exercicio, seletor };
}
