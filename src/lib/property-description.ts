const MARCADOR_COMODIDADES = 'Comodidades informadas:';
const MARCADOR_GERADO = 'Diferenciais e comodidades:';

export function extrairComodidadesDaDescricao(descricaoCompleta?: string | null) {
  const texto = descricaoCompleta || '';
  const indiceComodidades = texto.lastIndexOf(MARCADOR_COMODIDADES);
  const indiceGerado = texto.lastIndexOf(MARCADOR_GERADO);
  const gerado = indiceGerado > indiceComodidades;
  const indice = gerado ? indiceGerado : indiceComodidades;
  if (indice < 0) return { textoLimpo: texto, comodidadesAtivas: [] as string[] };

  const marcador = gerado ? MARCADOR_GERADO : MARCADOR_COMODIDADES;
  const inicioLista = indice + marcador.length;
  const fimSentencaRelativo = gerado
    ? /\.(?:[ \t]+|\r?\n[ \t\r\n]*)/.exec(texto.slice(inicioLista))
    : null;
  const fimSentenca = fimSentencaRelativo
    ? inicioLista + fimSentencaRelativo.index
    : -1;
  const fimLista = fimSentenca < 0 ? texto.length : fimSentenca;
  const continuacao = fimSentencaRelativo
    ? texto.slice(fimSentenca + fimSentencaRelativo[0].length).trim()
    : '';
  const textoLimpo = [texto.slice(0, indice).trim(), continuacao].filter(Boolean).join(' ');
  const comodidadesAtivas = texto
    .slice(inicioLista, fimLista)
    .split(/[,;\n]+/)
    .map((item) => item.trim().replace(/\.$/, ''))
    .filter(Boolean);

  return { textoLimpo, comodidadesAtivas };
}
