/**
 * Copia texto para a área de transferência.
 *
 * `navigator.clipboard` só existe em HTTPS ou localhost. No servidor próprio o
 * app é acessado por `http://nome-do-servidor`, então há o caminho alternativo
 * pelo `execCommand`, que funciona em HTTP.
 */
export function copiarTexto(texto: string): void {
  if (window.isSecureContext) {
    void navigator.clipboard.writeText(texto);
    return;
  }
  const area = document.createElement('textarea');
  area.value = texto;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}
