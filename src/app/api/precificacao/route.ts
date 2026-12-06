import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

type Comparavel = {
  id?: string;
  bedrooms: number | string | null;
  bathrooms: number | string | null;
  price_per_night?: number | string | null;
  nightly_price?: number | string | null;
};

function numeroAcimaOuIgualAZero(valor: unknown): number | null {
  if ((typeof valor !== 'number' && typeof valor !== 'string') || String(valor).trim() === '') {
    return null;
  }
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 ? numero : null;
}

function numeroPositivo(valor: unknown): number | null {
  const numero = numeroAcimaOuIgualAZero(valor);
  return numero !== null && numero > 0 ? numero : null;
}

function mediana(valores: number[]): number {
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 === 0
    ? (ordenados[meio - 1] + ordenados[meio]) / 2
    : ordenados[meio];
}

function filtrarBanheiros<T extends Comparavel>(itens: T[], banheiros: number): T[] {
  const semelhantes = itens.filter((item) => {
    const quantidade = Number(item.bathrooms);
    return Number.isFinite(quantidade) && quantidade >= Math.max(0, banheiros - 1) && quantidade <= banheiros + 1;
  });
  return semelhantes.length > 0 ? semelhantes : itens;
}

function criarClienteDados() {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!serviceRoleKey) return supabase;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey);
}

async function calcular(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const dados = typeof body === 'object' && body !== null
    ? body as Record<string, unknown>
    : Object.fromEntries(new URL(request.url).searchParams.entries());

  const cidade = typeof dados.city === 'string' ? dados.city.trim() : '';
  const quartos = numeroAcimaOuIgualAZero(dados.bedrooms);
  const banheiros = numeroAcimaOuIgualAZero(dados.bathrooms) ?? 0;
  const precoBase = numeroPositivo(dados.precoBase);
  const propertyId = typeof dados.propertyId === 'string' ? dados.propertyId.trim() : '';

  if (!cidade || quartos === null || precoBase === null || quartos > 50 || banheiros > 50 || precoBase > 1_000_000) {
    return NextResponse.json(
      { error: 'Informe cidade, quartos, banheiros e um preço base válidos.' },
      { status: 400 }
    );
  }

  try {
    const dadosDb = criarClienteDados();
    const quartosMinimos = Math.max(0, Math.floor(quartos) - 1);
    const quartosMaximos = Math.ceil(quartos) + 1;
    const [imoveisResult, referenciasResult] = await Promise.all([
      dadosDb
        .from('properties')
        .select('id, bedrooms, bathrooms, price_per_night')
        .eq('is_active', true)
        .ilike('city', cidade)
        .gte('bedrooms', quartosMinimos)
        .lte('bedrooms', quartosMaximos)
        .limit(1000),
      dadosDb
        .from('market_references')
        .select('bedrooms, bathrooms, nightly_price')
        .ilike('city', cidade)
        .ilike('source', 'airbnb')
        .gte('bedrooms', quartosMinimos)
        .lte('bedrooms', quartosMaximos)
        .limit(1000),
    ]);

    if (imoveisResult.error) throw new Error(`Falha ao consultar imóveis GoFérias: ${imoveisResult.error.message}`);
    if (referenciasResult.error) throw new Error(`Falha ao consultar referências Airbnb: ${referenciasResult.error.message}`);

    const imoveisConsultados = (imoveisResult.data || []) as Comparavel[];
    const imoveisComparaveis = filtrarBanheiros(
      propertyId ? imoveisConsultados.filter((item) => item.id !== propertyId) : imoveisConsultados,
      banheiros
    );
    const referenciasComparaveis = filtrarBanheiros(
      (referenciasResult.data || []) as Comparavel[],
      banheiros
    );
    const precos = [
      ...imoveisComparaveis.map((item) => numeroPositivo(item.price_per_night)),
      ...referenciasComparaveis.map((item) => numeroPositivo(item.nightly_price)),
    ].filter((valor): valor is number => valor !== null);
    const usandoComparaveis = precos.length > 0;
    const baseSugerida = Math.round((usandoComparaveis ? mediana(precos) : precoBase) * 100) / 100;
    const fimSemanaSugerido = Math.round(baseSugerida * 1.15 * 100) / 100;
    const feriadoAltaTemporadaSugerido = Math.round(baseSugerida * 1.35 * 100) / 100;
    const comparaveis = {
      imoveisGoFerias: imoveisComparaveis.filter((item) => numeroPositivo(item.price_per_night) !== null).length,
      referenciasAirbnb: referenciasComparaveis.filter((item) => numeroPositivo(item.nightly_price) !== null).length,
      total: precos.length,
      metodo: usandoComparaveis ? 'mediana' : 'preco_base_sem_referencias',
    };

    return NextResponse.json({
      baseSugerida,
      fimSemanaSugerido,
      feriadoAltaTemporadaSugerido,
      comparaveis,
      analyzedCount: comparaveis.total,
      source: usandoComparaveis ? 'comparaveis_reais' : 'preco_base',
      standardPrice: baseSugerida,
      weekendPrice: fimSemanaSugerido,
      highSeasonPrice: feriadoAltaTemporadaSugerido,
    });
  } catch (error) {
    const detalhe = error instanceof Error ? error.message : 'Erro desconhecido';
    console.error('Erro ao calcular precificação comparativa:', detalhe);
    return NextResponse.json(
      { error: `Não foi possível consultar os preços comparáveis: ${detalhe}` },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return calcular(request);
}

export async function GET(request: Request) {
  return calcular(request);
}
