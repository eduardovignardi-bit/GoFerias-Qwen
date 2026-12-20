import { limparTituloImovel } from './property-title';

export type DadosAirbnbTexto = {
  title: string;
  guests: string;
  bedrooms: string;
  beds: string;
  bathrooms: string;
  pricePerNight: string;
  city: string;
  state: string;
  neighborhood: string;
  description: string;
};

const ESTADOS_BR = [
  ['Acre', 'AC'],
  ['Alagoas', 'AL'],
  ['Amapá', 'AP'],
  ['Amazonas', 'AM'],
  ['Bahia', 'BA'],
  ['Ceará', 'CE'],
  ['Distrito Federal', 'DF'],
  ['Espírito Santo', 'ES'],
  ['Goiás', 'GO'],
  ['Maranhão', 'MA'],
  ['Mato Grosso do Sul', 'MS'],
  ['Mato Grosso', 'MT'],
  ['Minas Gerais', 'MG'],
  ['Pará', 'PA'],
  ['Paraíba', 'PB'],
  ['Paraná', 'PR'],
  ['Pernambuco', 'PE'],
  ['Piauí', 'PI'],
  ['Rio de Janeiro', 'RJ'],
  ['Rio Grande do Norte', 'RN'],
  ['Rio Grande do Sul', 'RS'],
  ['Rondônia', 'RO'],
  ['Roraima', 'RR'],
  ['Santa Catarina', 'SC'],
  ['São Paulo', 'SP'],
  ['Sergipe', 'SE'],
  ['Tocantins', 'TO'],
] as const;

const CIDADES_CONHECIDAS = [
  'Santo Amaro da Imperatriz',
  'Governador Celso Ramos',
  'Balneário Camboriú',
  'Florianópolis',
  'Imbituba',
  'Bombinhas',
  'Biguaçu',
  'Itapema',
  'Palhoça',
  'Garopaba',
  'São José',
  'São Paulo',
  'Rio de Janeiro',
  'Curitiba',
  'Porto Alegre',
  'Belo Horizonte',
  'Salvador',
  'Recife',
  'Fortaleza',
  'Brasília',
  'Gramado',
  'Foz do Iguaçu',
];

const CIDADES_SC = new Set([
  'Santo Amaro da Imperatriz',
  'Governador Celso Ramos',
  'Balneário Camboriú',
  'Florianópolis',
  'Imbituba',
  'Bombinhas',
  'Biguaçu',
  'Itapema',
  'Palhoça',
  'Garopaba',
  'São José',
]);

function normalizarTexto(valor: string): string {
  return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function extrairQuantidade(texto: string, rotulos: string): string {
  const numero = '(\\d+(?:[.,]\\d+)?)';
  const antesDoRotulo = new RegExp(`${numero}\\s*(?:${rotulos})`, 'i').exec(texto)?.[1];
  const depoisDoRotulo = new RegExp(`(?:${rotulos})\\s*[:\\-]?\\s*${numero}`, 'i').exec(texto)?.[1];
  return (antesDoRotulo || depoisDoRotulo || '').replace(',', '.');
}

function linhaDeInterface(linha: string): boolean {
  return /^(airbnb|ir para o conteúdo|pular para|menu|início|hospedagens|compartilhar|salvar|mostrar tudo|leia mais|saiba mais|mostrar tradução|adicionar datas|insira suas datas|check-?in|check-?out|avaliações?|superhost)\b/i.test(
    linha
  );
}

function linhaDeDados(linha: string): boolean {
  return (
    /\d+(?:[.,]\d+)?\s*(?:hóspedes?|guests?|quartos?|bedrooms?|camas?|beds?|banheiros?|bathrooms?|baths?)\b/i.test(linha) ||
    /(?:hóspedes?|guests?|quartos?|bedrooms?|camas?|beds?|banheiros?|bathrooms?|baths?)\s*[:\-]?\s*\d/i.test(linha) ||
    /R\$\s*[\d.]+(?:,\d{1,2})?/i.test(linha)
  );
}

function formatarPreco(valor: string | undefined): string {
  if (!valor) return '';
  const normalizado = valor.includes(',')
    ? valor.replace(/\./g, '').replace(',', '.')
    : /\.\d{1,2}$/.test(valor)
      ? valor
      : valor.replace(/\./g, '');
  const numero = Number(normalizado);
  return Number.isFinite(numero) ? String(numero) : '';
}

function extrairLocalizacao(linhas: string[]) {
  const linha = linhas.find((item) => {
    const normalizada = normalizarTexto(item);
    const temSeparadorLocalizacao = /[,·|\/–—]/.test(item);
    const partesNormalizadas = item
      .split(/[,·|\/–—]/)
      .map((parte) => normalizarTexto(parte.trim()));
    const cidadeComEm = CIDADES_CONHECIDAS.some((cidade) =>
      normalizada.includes(`em ${normalizarTexto(cidade)}`)
    );
    const contemEstado = ESTADOS_BR.some(([nome]) =>
      partesNormalizadas.includes(normalizarTexto(nome))
    );
    return (
      /(?:,|·|\|)\s*(brasil|brazil)\s*$/i.test(item) ||
      normalizada === 'brasil' ||
      contemEstado ||
      ESTADOS_BR.some(([, sigla]) => normalizada === sigla.toLowerCase()) ||
      CIDADES_CONHECIDAS.some((cidade) =>
        temSeparadorLocalizacao
          ? normalizada.includes(normalizarTexto(cidade))
          : normalizada === normalizarTexto(cidade) || cidadeComEm
      ) ||
      cidadeComEm
    );
  }) || '';

  if (!linha) return { city: '', state: '', neighborhood: '', sourceLine: '' };

  const partes = linha.split(/[,·|\/–—]/).map((parte) => parte.trim()).filter(Boolean);
  const normalizada = normalizarTexto(linha);
  const partesNormalizadas = partes.map(normalizarTexto);
  const estadoNome = ESTADOS_BR.find(([nome]) =>
    partesNormalizadas.includes(normalizarTexto(nome))
  );
  const estadoSigla = partes.find((parte) =>
    ESTADOS_BR.some(([, sigla]) => parte.toUpperCase() === sigla)
  );
  const cidadeComEm = CIDADES_CONHECIDAS.find((cidade) =>
    normalizada.includes(`em ${normalizarTexto(cidade)}`)
  );
  const cidadeConhecida = cidadeComEm || CIDADES_CONHECIDAS.find((cidade) =>
    normalizada.includes(normalizarTexto(cidade))
  );
  const segmentoCidade = cidadeConhecida
    ? partes.find((parte) => normalizarTexto(parte).includes(normalizarTexto(cidadeConhecida)))
    : '';
  const partesRestantes = partes.filter((parte) =>
    normalizarTexto(parte) !== 'brasil' &&
    normalizarTexto(parte) !== 'brazil' &&
    !ESTADOS_BR.some(([nome, sigla]) =>
      normalizarTexto(parte) === normalizarTexto(nome) || parte.toUpperCase() === sigla
    )
  );
  const neighborhoodExplicito = /(?:bairro|neighborhood)\s*[:\-]?\s*([^,|·]+)/i.exec(linha)?.[1]?.trim() || '';
  const city = cidadeComEm || segmentoCidade || partesRestantes[partesRestantes.length - 1] || '';
  const indiceCidade = partesRestantes.indexOf(city);
  const neighborhood =
    neighborhoodExplicito ||
    (indiceCidade > 0 ? partesRestantes[indiceCidade - 1] : '');
  const state =
    estadoNome?.[1] ||
    estadoSigla?.toUpperCase() ||
    (cidadeConhecida && CIDADES_SC.has(cidadeConhecida) ? 'SC' : '');
  const sourceLine = /[,·|\/–—]/.test(linha) || normalizada === 'brasil' ||
      ESTADOS_BR.some(([nome]) => normalizada === normalizarTexto(nome)) ||
      CIDADES_CONHECIDAS.some((cidade) => normalizada === normalizarTexto(cidade))
    ? linha
    : '';

  return { city, state, neighborhood, sourceLine };
}

export function extrairDadosAirbnbDoTexto(texto: string): DadosAirbnbTexto {
  const linhas = texto
    .split(/\r?\n/)
    .map((linha) => linha.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const { sourceLine, ...localizacao } = extrairLocalizacao(linhas);
  const title = limparTituloImovel(
    linhas.find(
      (linha) =>
        linha !== sourceLine &&
        linha.length <= 120 &&
        !linhaDeInterface(linha) &&
        !linhaDeDados(linha)
    ) || ''
  );
  const textoCompleto = linhas.join('\n');
  const precoPorNoite =
    /R\$\s*([\d.,]+)\s*(?:por\s+noite|noite|\/\s*noite)\b/i.exec(textoCompleto)?.[1];

  const indiceDescricao = linhas.findIndex((linha) =>
    /^(sobre este espaço|sobre o espaço|o espaço|about this space)\s*:?$/i.test(linha)
  );
  const marcadoresFimDescricao =
    /^(onde você vai dormir|o que esse lugar oferece|onde você estará|como chegar|outras observações|about this space|where you.ll sleep|what this place offers|where you.ll be)\b/i;
  let linhasDescricao: string[];
  if (indiceDescricao >= 0) {
    const candidatas = linhas.slice(indiceDescricao + 1);
    const fim = candidatas.findIndex((linha) => marcadoresFimDescricao.test(linha));
    linhasDescricao = fim < 0 ? candidatas : candidatas.slice(0, fim);
  } else {
    linhasDescricao = linhas.filter(
        (linha) =>
          linha !== title &&
            linha !== sourceLine &&
          !linhaDeInterface(linha) &&
          !linhaDeDados(linha) &&
          linha.length > 20
      );
  }

  return {
    title,
    guests: extrairQuantidade(textoCompleto, 'hóspedes?|guests?'),
    bedrooms: extrairQuantidade(textoCompleto, 'quartos?|bedrooms?'),
    beds: extrairQuantidade(textoCompleto, 'camas?|beds?'),
    bathrooms: extrairQuantidade(textoCompleto, 'banheiros?|bathrooms?|baths?'),
    pricePerNight: formatarPreco(precoPorNoite),
    ...localizacao,
    description: linhasDescricao.join('\n').slice(0, 5000).trim(),
  };
}
