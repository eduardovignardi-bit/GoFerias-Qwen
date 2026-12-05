import { Suspense } from 'react';
import { cache } from 'react';
import type { Metadata } from 'next';
import { supabase } from '@/lib/supabase';
import ConteudoImovel from './ConteudoImovel';
import ComodidadesImovel, { extrairComodidadesDaDescricao } from './ComodidadesImovel';

type ImovelSeo = {
  id: string;
  title: string | null;
  description: string | null;
  city: string | null;
  neighborhood: string | null;
  state: string | null;
  location: string | null;
  images: unknown;
  image_url: string | null;
  price_per_night: number | string | null;
};

type PaginaDetalhesImovelProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkIn?: string; checkOut?: string; guests?: string }>;
};

const buscarImovelSeo = cache(async (id: string): Promise<ImovelSeo | null> => {
  const { data, error } = await supabase
    .from('properties')
    .select('id, title, description, city, neighborhood, state, location, images, image_url, price_per_night')
    .eq('id', id)
    .maybeSingle();

  if (error) throw error;
  return data as ImovelSeo | null;
});

function obterFotoPrincipal(imovel: ImovelSeo): string | undefined {
  if (Array.isArray(imovel.images)) {
    const primeiraFoto = imovel.images.find(
      (foto): foto is string => typeof foto === 'string' && foto.length > 0
    );
    if (primeiraFoto) return primeiraFoto;
  }
  return imovel.image_url || undefined;
}

function obterTitulo(imovel: ImovelSeo): string {
  return imovel.title || `Imóvel para temporada em ${imovel.city || imovel.neighborhood || imovel.location || 'destaque'}`;
}

function obterDescricao(imovel: ImovelSeo): string {
  const destino = [imovel.neighborhood, imovel.city || imovel.location].filter(Boolean).join(', ');
  const diaria = Number(imovel.price_per_night);
  const resumo = imovel.description?.replace(/\s+/g, ' ').trim()
    || (Number.isFinite(diaria) && diaria > 0
      ? `Diárias a partir de ${diaria.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}.`
      : 'Veja fotos, valores e disponibilidade deste imóvel para temporada no GoFérias.');
  if (!destino || resumo.toLocaleLowerCase('pt-BR').includes(destino.toLocaleLowerCase('pt-BR'))) {
    return resumo.slice(0, 200);
  }

  const sufixo = ` Localização: ${destino}.`;
  return `${resumo.slice(0, Math.max(0, 200 - sufixo.length)).trimEnd()}${sufixo}`;
}

export async function generateMetadata({
  params,
}: PaginaDetalhesImovelProps): Promise<Metadata> {
  const { id } = await params;
  const imovel = await buscarImovelSeo(id);

  if (!imovel) {
    return {
      title: 'Imóvel não encontrado | GoFérias',
      description: 'Este imóvel não está disponível no GoFérias.',
    };
  }

  const tituloImovel = obterTitulo(imovel);
  const destino = imovel.city || imovel.neighborhood || imovel.location;
  const tituloComDestino = destino &&
    !tituloImovel.toLocaleLowerCase('pt-BR').includes(destino.toLocaleLowerCase('pt-BR'))
    ? `${tituloImovel} em ${destino}`
    : tituloImovel;
  const title = `${tituloComDestino} | GoFérias`;
  const description = obterDescricao(imovel);
  const foto = obterFotoPrincipal(imovel);

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      ...(foto ? { images: [{ url: foto, alt: obterTitulo(imovel) }] } : {}),
    },
    twitter: {
      card: foto ? 'summary_large_image' : 'summary',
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
  const imovel = await buscarImovelSeo(id);
  const precoDiaria = imovel?.price_per_night == null
    ? Number.NaN
    : Number(imovel.price_per_night);
  const fotoPrincipal = imovel ? obterFotoPrincipal(imovel) : undefined;
  const dadosEstruturados = imovel
    ? {
        '@context': 'https://schema.org',
        '@type': 'VacationRental',
        name: obterTitulo(imovel),
        description: obterDescricao(imovel),
        ...(fotoPrincipal ? { image: [fotoPrincipal] } : {}),
        ...(imovel.city || imovel.neighborhood || imovel.location
          ? {
              address: {
                '@type': 'PostalAddress',
                addressLocality: imovel.city || imovel.neighborhood || imovel.location,
                ...(imovel.state ? { addressRegion: imovel.state } : {}),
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
