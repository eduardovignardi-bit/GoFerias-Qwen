import { NextResponse } from 'next/server';

function lerCoordenada(lat: unknown, lon: unknown): { lat: number; lon: number } | null {
  if (typeof lat !== 'string' || typeof lon !== 'string') return null;

  const latitude = Number(lat);
  const longitude = Number(lon);
  if (
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  ) {
    return { lat: latitude, lon: longitude };
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function limparParametro(value: string | null): string {
  return value?.trim() ?? '';
}

function montarConsulta(partes: string[]): string {
  return partes.filter(Boolean).join(', ');
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const endereco = limparParametro(searchParams.get('endereco'));
  const bairro = limparParametro(searchParams.get('bairro'));
  const cidade = limparParametro(searchParams.get('cidade'));
  const estado = limparParametro(searchParams.get('estado'));
  const consultas = cidade
    ? [
        endereco && montarConsulta([endereco, bairro, cidade, estado, 'Brasil']),
        bairro && montarConsulta([bairro, cidade, estado, 'Brasil']),
        montarConsulta([cidade, estado, 'Brasil']),
      ].filter((consulta): consulta is string => Boolean(consulta))
    : [limparParametro(searchParams.get('q'))].filter(Boolean);
  const consultasUnicas = [...new Set(consultas)];

  if (consultasUnicas.length === 0) {
    return NextResponse.json({ error: 'Informe uma localização para pesquisar.' }, { status: 400 });
  }

  try {
    for (const [indice, consulta] of consultasUnicas.entries()) {
      if (indice > 0) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      const url = new URL('https://nominatim.openstreetmap.org/search');
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('limit', '1');
      url.searchParams.set('q', consulta);

      const response = await fetch(url, {
        headers: {
          'User-Agent': 'GoFeriasApp/1.0',
          'Accept-Language': 'pt-BR,pt;q=0.9',
        },
        next: { revalidate: 3600 },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        console.error('Geocodificador OSM respondeu com erro:', response.status);
        return NextResponse.json(
          { error: 'O serviço de mapas não conseguiu localizar esse endereço.' },
          { status: 502 }
        );
      }

      const resultados: unknown = await response.json();
      if (!Array.isArray(resultados)) {
        console.error('Geocodificador OSM retornou uma resposta inválida.');
        return NextResponse.json(
          { error: 'O serviço de mapas retornou uma resposta inválida.' },
          { status: 502 }
        );
      }

      const resultado = resultados[0];
      const coordenadas = isRecord(resultado)
        ? lerCoordenada(resultado.lat, resultado.lon)
        : null;
      if (coordenadas) return NextResponse.json(coordenadas);
    }

    return NextResponse.json(
      { error: 'Nenhuma coordenada válida foi encontrada para esse endereço.' },
      { status: 404 }
    );
  } catch (error) {
    console.error('Erro ao consultar geocodificador OSM:', error);
    return NextResponse.json(
      { error: 'Não foi possível consultar o serviço de mapas.' },
      { status: 502 }
    );
  }
}
