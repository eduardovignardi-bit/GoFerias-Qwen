export function limparTituloImovel(titulo: string | null | undefined): string {
  if (!titulo) return '';

  return titulo
    .split('·')
    .map((segmento) => segmento.trim())
    .filter((segmento) => !/^★\s*(?:\d+(?:[.,]\d+)?|novidade)(?:\s+.*)?$/i.test(segmento))
    .join(' · ');
}

export function limparContagemCamasDoTitulo(titulo: string): string {
  return titulo
    .replace(/\s*[·|]\s*\d+(?:[.,]\d+)?\s*(?:camas?|beds?)\b/gi, '')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:camas?|beds?)\b/gi, '')
    .replace(/\s*[·|]\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function limparMarcadoresAvaliacao(texto: string): string {
  return texto.replace(
    /\s*·\s*★\s*(?:\d+(?:[.,]\d+)?|novidade)(?:\s*\([^)]*\))?/gi,
    ''
  );
}
