/** O endereço é desta máquina? Usado para recusar operações destrutivas em banco remoto. */
export function ehBancoLocal(url: string): boolean {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}
