export function limparTituloImovel(titulo: string | null | undefined): string {
  if (!titulo) return '';

  return titulo
    .split('·')
    .map((segmento) => segmento.trim())
    .filter((segmento) => !/^★\s*(?:\d+(?:[.,]\d+)?|novidade)(?:\s+.*)?$/i.test(segmento))
    .join(' · ');
}

export function limparMarcadoresAvaliacao(texto: string): string {
  return texto.replace(
    /\s*·\s*★\s*(?:\d+(?:[.,]\d+)?|novidade)(?:\s*\([^)]*\))?/gi,
    ''
  );
}
