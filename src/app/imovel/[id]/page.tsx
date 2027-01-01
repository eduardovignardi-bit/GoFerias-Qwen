import { Suspense } from 'react';
import { cache } from 'react';
import type { Metadata } from 'next';
import { supabase } from '@/lib/supabase';
import { formatarPlural } from '@/lib/plural';
import ConteudoImovel from './ConteudoImovel';
import { limparContagemCamasDoTitulo, limparMarcadoresAvaliacao, limparTituloImovel } from '@/lib/property-title';

const DOMINIO = 'https://www.goferias.com.br';

type ImovelSeo = {
  id: string;
  title: string | null;
  description: string | null;
  city: string | null;
  neighborhood: string | null;
  state: string | null;
  images: unknown;
  image_url: string | null;
  beds: number | null;
  price_per_night: number | string | null;
};

type PaginaDetalhesImovelProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkIn?: string; checkOut?: string; guests?: string }>;
};

const buscarImovelSeo = cache(async (id: string): Promise<ImovelSeo | null> => {
  const { data, error } = await supabase
    .from('properties')
    .select('id, title, description, city, neighborhood, state, images, image_url, beds, price_per_night')
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  return data as ImovelSeo | null;
});

function obterFotoPrincipal(imovel: ImovelSeo): string | undefined {
  const fotos = [
    ...(Array.isArray(imovel.images) ? imovel.images : []),
    imovel.image_url,
  ];

  for (const foto of fotos) {
    if (typeof foto !== 'string' || !foto.trim()) continue;
    try {
      const url = new URL(foto.trim());
      const host = url.hostname.toLowerCase();
      if (
        url.protocol === 'https:' &&
        host &&
        host !== 'localhost' &&
        !host.endsWith('.localhost') &&
        !host.endsWith('.local') &&
        !url.username &&
        !url.password
      ) {
        return url.toString();
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

function obterTitulo(imovel: ImovelSeo): string {
  return limparContagemCamasDoTitulo(limparTituloImovel(imovel.title)) || `Imóvel para temporada em ${imovel.city || imovel.neighborhood || 'destaque'}`;
}

function obterDescricao(imovel: ImovelSeo): string {
  const diaria = Number(imovel.price_per_night);
  const resumo = limparMarcadoresAvaliacao(imovel.description
    ?.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
    || (Number.isFinite(diaria) && diaria > 0
      ? `Diárias a partir de ${diaria.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`
      : 'Veja fotos, valores e disponibilidade deste imóvel para temporada no GoFérias.'));
  return resumo.slice(0, 155);
}

function obterDestino(imovel: ImovelSeo): string {
  return imovel.city?.trim() || imovel.neighborhood?.trim() || 'Brasil';
}

function obterMetadataFallback(id: string): Metadata {
  const title = 'Imóvel para temporada | GoFérias';
  const description = 'Encontre imóveis para temporada e reserve sua próxima viagem pelo GoFérias.';
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${DOMINIO}/imovel/${encodeURIComponent(id)}`,
      siteName: 'GoFérias',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export async function generateMetadata({
  params,
}: PaginaDetalhesImovelProps): Promise<Metadata> {
  const { id } = await params;
  let imovel: ImovelSeo | null;
  try {
    imovel = await buscarImovelSeo(id);
  } catch (error) {
    console.error(`Erro ao buscar imóvel ${id} para metadados:`, error);
    return obterMetadataFallback(id);
  }

  if (!imovel) {
    return obterMetadataFallback(id);
  }

  const quantidadeCamas = typeof imovel.beds === 'number' && Number.isFinite(imovel.beds)
    ? ` · ${imovel.beds} ${formatarPlural(imovel.beds, 'cama', 'camas')}`
    : '';
  const tituloImovel = `${obterTitulo(imovel)}${quantidadeCamas}`;
  const destino = obterDestino(imovel);
  const diaria = Number(imovel.price_per_night);
  const valorFormatado = Number.isFinite(diaria) && diaria > 0
    ? diaria.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : 'consulte valores';
  const title = `${tituloImovel} em ${destino} — Diárias a partir de R$ ${valorFormatado} | GoFérias`;
  const description = obterDescricao(imovel);
  const foto = obterFotoPrincipal(imovel);
  const url = `${DOMINIO}/imovel/${encodeURIComponent(id)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url,
      siteName: 'GoFérias',
      type: 'website',
      ...(foto ? { images: [{ url: foto, width: 1200, height: 630, alt: tituloImovel }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(foto ? { images: [foto] } : {}),
    },
  };
}

function EsqueletoImovel() {
  return (
    <main
      aria-busy="true"
      aria-label="Carregando detalhes do imóvel"
      className="mx-auto min-h-screen max-w-6xl animate-pulse px-6 py-8"
    >
      <div className="mb-8 flex items-center justify-between">
        <div className="h-8 w-36 rounded-lg bg-gray-200" />
        <div className="h-5 w-40 rounded bg-gray-200" />
      </div>
      <div className="mb-4 h-9 w-2/3 rounded-lg bg-gray-200" />
      <div className="mb-8 h-5 w-1/3 rounded bg-gray-200" />
      <div className="mb-10 h-80 rounded-2xl bg-gray-200 sm:h-[420px]" />
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <div className="h-24 rounded-xl bg-gray-200" />
          <div className="h-40 rounded-xl bg-gray-200" />
        </div>
        <div className="h-96 rounded-2xl bg-gray-200" />
      </div>
    </main>
  );
}

async function PaginaImovelDinamica({ params, searchParams }: PaginaDetalhesImovelProps) {
  const [{ id }, busca] = await Promise.all([params, searchParams]);
  let imovel: ImovelSeo | null = null;
  try {
    imovel = await buscarImovelSeo(id);
  } catch (error) {
    console.error(`Erro ao buscar imóvel ${id} para dados estruturados:`, error);
  }
  const precoDiaria = imovel?.price_per_night == null
    ? Number.NaN
    : Number(imovel.price_per_night);
  const fotoPrincipal = imovel ? obterFotoPrincipal(imovel) : undefined;
  const dadosEstruturados = imovel
    ? {
        '@context': 'https://schema.org',
        '@type': 'VacationRental',
        name: `${obterTitulo(imovel)}${typeof imovel.beds === 'number' && Number.isFinite(imovel.beds)
          ? ` · ${imovel.beds} ${formatarPlural(imovel.beds, 'cama', 'camas')}`
          : ''}`,
        ...(typeof imovel.beds === 'number' && Number.isFinite(imovel.beds)
          ? { numberOfBeds: imovel.beds }
          : {}),
        description: obterDescricao(imovel),
        ...(fotoPrincipal ? { image: [fotoPrincipal] } : {}),
        ...(imovel.city || imovel.neighborhood
          ? {
              address: {
                '@type': 'PostalAddress',
                addressLocality: imovel.city || imovel.neighborhood,
                addressCountry: 'BR',
              },
            }
          : {}),
        ...(Number.isFinite(precoDiaria) && precoDiaria >= 0
          ? {
              offers: {
                '@type': 'Offer',
                price: precoDiaria,
                priceCurrency: 'BRL',
                description: 'Preço por diária',
              },
            }
          : {}),
      }
    : null;

  return (
    <>
      {dadosEstruturados && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(dadosEstruturados).replace(/</g, '\\u003c'),
          }}
        />
      )}
      <ConteudoImovel
        imovelId={id}
        buscaInicial={{
          checkIn: busca.checkIn,
          checkOut: busca.checkOut,
          guests: busca.guests,
        }}
      />
    </>
  );
}

export default function PaginaDetalhesImovel({ params, searchParams }: PaginaDetalhesImovelProps) {
  return (
    <Suspense fallback={<EsqueletoImovel />}>
      <PaginaImovelDinamica params={params} searchParams={searchParams} />
    </Suspense>
  );
}
