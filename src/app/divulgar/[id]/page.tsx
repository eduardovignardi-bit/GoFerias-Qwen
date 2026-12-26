import { cache } from 'react';
import { connection } from 'next/server';
import type { Metadata } from 'next';
import { supabase } from '@/lib/supabase';
import { limparContagemCamasDoTitulo, limparMarcadoresAvaliacao, limparTituloImovel } from '@/lib/property-title';
import { extrairComodidadesDaDescricao } from '@/lib/property-description';
import ConteudoDivulgarImovel from './ConteudoDivulgarImovel';

const DOMINIO = 'https://www.goferias.com.br';
export const instant = false;

type ImovelDivulgacao = {
  id: string;
  title: string | null;
  description: string | null;
  city: string | null;
  neighborhood: string | null;
  guests: number | null;
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  images: unknown;
  image_url: string | null;
  price_per_night: number | string | null;
  cleaning_fee: number | string | null;
};

type PropriedadesPagina = { params: Promise<{ id: string }> };

const buscarImovel = cache(async (id: string): Promise<ImovelDivulgacao | null> => {
  const { data, error } = await supabase
    .from('properties')
    .select('id, title, description, city, neighborhood, guests, bedrooms, beds, bathrooms, images, image_url, price_per_night, cleaning_fee')
    .eq('id', id)
    .eq('is_active', true)
    .maybeSingle();

  if (error) throw error;
  return data as ImovelDivulgacao | null;
});

function tituloLimpo(imovel: ImovelDivulgacao): string {
  const locais = new Set(
    [imovel.city, imovel.neighborhood]
      .map((local) => local?.trim().toLocaleLowerCase('pt-BR'))
      .filter((local): local is string => Boolean(local))
  );
  const partes = limparContagemCamasDoTitulo(limparTituloImovel(imovel.title))
    .split('·')
    .map((parte) => parte.trim())
    .filter((parte) => (
      parte &&
      !locais.has(parte.toLocaleLowerCase('pt-BR')) &&
      !/^\d+(?:[.,]\d+)?\s+(?:hóspedes?|quartos?|camas?|banheiros?)$/i.test(parte)
    ));
  return partes.join(' · ') || 'Imóvel para temporada';
}

function destino(imovel: ImovelDivulgacao): string {
  return imovel.city?.trim() || 'Brasil';
}

function formatarDiaria(valor: number | string | null): string {
  const diaria = Number(valor);
  return Number.isFinite(diaria) && diaria > 0
    ? diaria.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    : 'Consulte valores';
}

function fotoSegura(valor: unknown): string | null {
  if (typeof valor !== 'string' || !valor.trim()) return null;
  try {
    const url = new URL(valor.trim());
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function obterFotos(imovel: ImovelDivulgacao): string[] {
  const fotos = [
    ...(Array.isArray(imovel.images) ? imovel.images : []),
    imovel.image_url,
  ].map(fotoSegura).filter((foto): foto is string => Boolean(foto));
  return Array.from(new Set(fotos));
}

function metadadosNaoEncontrado(): Metadata {
  const title = 'Imóvel não encontrado | GoFérias';
  const description = 'Este anúncio não está disponível. Encontre acomodações para sua próxima viagem no GoFérias.';
  return {
    title,
    description,
    robots: { index: false, follow: false },
    openGraph: {
      title,
      description,
      siteName: 'GoFérias',
      type: 'website',
    },
    twitter: {
      card: 'summary',
      title,
      description,
    },
  };
}

export async function generateMetadata({ params }: PropriedadesPagina): Promise<Metadata> {
  await connection();
  const { id } = await params;
  let imovel: ImovelDivulgacao | null;
  try {
    imovel = await buscarImovel(id);
  } catch (error) {
    console.error(`Erro ao buscar anúncio divulgado ${id}:`, error);
    return metadadosNaoEncontrado();
  }

  if (!imovel) return metadadosNaoEncontrado();

  const nome = tituloLimpo(imovel);
  const cidade = destino(imovel);
  const diaria = formatarDiaria(imovel.price_per_night);
  const title = `${nome} em ${cidade} | ${diaria} por diária | GoFérias`;
  const description = `Conheça ${nome} em ${cidade}. ${diaria} por diária, reserva direta com o anfitrião e zero taxa para o hóspede.`;
  const foto = obterFotos(imovel)[0];
  const url = `${DOMINIO}/divulgar/${encodeURIComponent(id)}`;

  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: 'GoFérias',
      type: 'website',
      ...(foto ? { images: [{ url: foto, width: 1200, height: 630, alt: nome }] } : {}),
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      ...(foto ? { images: [foto] } : {}),
    },
  };
}

function PaginaNaoEncontrada() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 py-16 text-center">
      <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#E87722]">GoFérias</p>
      <h1 className="mt-3 text-3xl font-bold text-slate-950">Este anúncio não está disponível</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600">
        O imóvel pode ter sido pausado ou removido. Explore outras acomodações para sua viagem.
      </p>
      <a
        href="/marketplace"
        className="mt-6 rounded-xl bg-[#155E75] px-5 py-3 text-sm font-bold text-white hover:bg-[#104b5e]"
      >
        Ver acomodações
      </a>
    </main>
  );
}

export default async function PaginaDivulgarImovel({ params }: PropriedadesPagina) {
  await connection();
  const { id } = await params;
  let imovel: ImovelDivulgacao | null = null;
  try {
    imovel = await buscarImovel(id);
  } catch (error) {
    console.error(`Erro ao carregar landing do imóvel ${id}:`, error);
  }
  if (!imovel) return <PaginaNaoEncontrada />;
  const descricao = extrairComodidadesDaDescricao(
    limparMarcadoresAvaliacao(imovel.description || '')
  );

  return (
    <ConteudoDivulgarImovel
      imovel={{
        id: imovel.id,
        title: tituloLimpo(imovel),
        description: descricao.textoLimpo,
        comodidadesAtivas: descricao.comodidadesAtivas,
        city: imovel.city,
        neighborhood: imovel.neighborhood,
        guests: imovel.guests,
        bedrooms: imovel.bedrooms,
        beds: imovel.beds,
        bathrooms: imovel.bathrooms,
        fotos: obterFotos(imovel),
        price_per_night: imovel.price_per_night,
        cleaning_fee: imovel.cleaning_fee,
      }}
    />
  );
}
