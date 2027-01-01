export function formatarMoeda(valor: number): string {
  const centavos = Number.isFinite(valor) ? Math.round(valor * 100) : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: centavos % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}
