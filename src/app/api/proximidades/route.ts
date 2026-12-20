import { NextResponse } from 'next/server';

type Coordenada = { latitude: number; longitude: number };
type LocalProximo = {
  id: string;
  nome: string;
  categoria: string;
  distancia: string;
  distanciaMetros: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function lerCoordenada(value: unknown): number | null {
  const num = typeof value === 'string' ? Number(value) : value;
  return typeof num === 'number' && Number.isFinite(num) ? num : null;
}

function coordenadasValidas(latitude: number, longitude: number): boolean {
  return latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function calcularDistanciaMetros(origem: Coordenada, destino: Coordenada): number {
  const raioTerraMetros = 6_371_000;
  const radianos = (graus: number) => graus * (Math.PI / 180);
  const diferencaLatitude = radianos(destino.latitude - origem.latitude);
  const diferencaLongitude = radianos(destino.longitude - origem.longitude);
  const latitudeOrigem = radianos(origem.latitude);
  const latitudeDestino = radianos(destino.latitude);
  const a =
    Math.sin(diferencaLatitude / 2) ** 2 +
    Math.cos(latitudeOrigem) *
      Math.cos(latitudeDestino) *
      Math.sin(diferencaLongitude / 2) ** 2;
  return Math.round(raioTerraMetros * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function formatarDistancia(distanciaMetros: number): string {
  return distanciaMetros < 1000
    ? `${distanciaMetros} m`
    : `${(distanciaMetros / 1000).toFixed(1)} km`;
}

function obterCategoria(tags: Record<string, unknown>): string | null {
  if (tags.amenity === 'pharmacy') return 'Farmácia';
  if (tags.shop === 'supermarket' || tags.shop === 'convenience') return 'Mercado';
  if (tags.shop === 'bakery' || tags.craft === 'bakery') return 'Padaria';
  if (
    tags.amenity === 'restaurant' ||
    tags.amenity === 'cafe' ||
    tags.amenity === 'fast_food'
  ) {
    return 'Restaurante';
  }
  if (tags.natural === 'beach' || tags.leisure === 'beach') return 'Praia';
  return null;
}

function lerLocal(elemento: Record<string, unknown>, origem: Coordenada): LocalProximo | null {
  if (!isRecord(elemento.tags)) return null;
  const nome = elemento.tags.name;
  if (typeof nome !== 'string' || !nome.trim()) return null;

  const centro = isRecord(elemento.center) ? elemento.center : elemento;
  const latitude = lerCoordenada(centro.lat);
  const longitude = lerCoordenada(centro.lon);
  const categoria = obterCategoria(elemento.tags);
  if (
    latitude === null ||
    longitude === null ||
    !coordenadasValidas(latitude, longitude) ||
    !categoria
  ) {
    return null;
  }

  const distanciaMetros = calcularDistanciaMetros(origem, { latitude, longitude });
  if (distanciaMetros > 3000) return null;

  const tipo = typeof elemento.type === 'string' ? elemento.type : 'local';
  const id = typeof elemento.id === 'number' || typeof elemento.id === 'string'
    ? elemento.id
    : `${nome}-${distanciaMetros}`;

  return {
    id: `${tipo}-${id}`,
    nome: nome.trim().slice(0, 160),
    categoria,
    distancia: formatarDistancia(distanciaMetros),
    distanciaMetros,
  };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const latitude = lerCoordenada(searchParams.get('latitude'));
  const longitude = lerCoordenada(searchParams.get('longitude'));

  if (
    latitude === null ||
    longitude === null ||
    !coordenadasValidas(latitude, longitude)
  ) {
    return NextResponse.json(
      { error: 'Informe latitude e longitude válidas para buscar locais próximos.' },
      { status: 400 }
    );
  }

  const origem = { latitude, longitude };
  const raioMetros = 3000;
  const query = `
    [out:json][timeout:10];
    (
      nwr(around:${raioMetros},${latitude},${longitude})["amenity"~"^(restaurant|cafe|fast_food|pharmacy)$"];
      nwr(around:${raioMetros},${latitude},${longitude})["shop"~"^(supermarket|convenience|bakery)$"];
      nwr(around:${raioMetros},${latitude},${longitude})["craft"="bakery"];
      nwr(around:${raioMetros},${latitude},${longitude})["natural"="beach"];
      nwr(around:${raioMetros},${latitude},${longitude})["leisure"="beach"];
    );
    out tags center 100;
  `;

  try {
    const response = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'GoFeriasApp/1.0 (contato@goferias.com.br)',
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      console.error('Overpass respondeu com erro:', response.status);
      return NextResponse.json(
        { error: 'O serviço de locais próximos está indisponível. Tente novamente mais tarde.' },
        { status: 502 }
      );
    }

    const dados: unknown = await response.json();
    if (!isRecord(dados) || !Array.isArray(dados.elements)) {
      console.error('Resposta inválida do Overpass.');
      return NextResponse.json(
        { error: 'O serviço de locais próximos retornou uma resposta inválida.' },
        { status: 502 }
      );
    }

    const locais = dados.elements
      .filter(isRecord)
      .map((elemento) => lerLocal(elemento, origem))
      .filter((local): local is LocalProximo => local !== null)
      .sort((a, b) => a.distanciaMetros - b.distanciaMetros)
      .slice(0, 20);

    return NextResponse.json(
      { locais, atribuicao: '© OpenStreetMap contributors' },
      { headers: { 'Cache-Control': 'public, max-age=600, stale-while-revalidate=1800' } }
    );
  } catch (error) {
    console.error('Erro ao consultar Overpass:', error);
    return NextResponse.json(
      { error: 'Não foi possível consultar os locais próximos.' },
      { status: 502 }
    );
  }
}
