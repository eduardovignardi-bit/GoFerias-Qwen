import { createClient } from '@supabase/supabase-js';
import { connection } from 'next/server';
import Vitrine, { type Imovel, type ReviewNota } from './VitrineClient';

export const instant = false;

export default async function HomePage() {
  await connection();

  let initialImoveis: Imovel[] = [];
  let initialAvaliacoes: ReviewNota[] = [];
  let erroInicial = '';

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      throw new Error('Configuração pública do Supabase ausente no servidor.');
    }

    const supabaseServer = createClient(supabaseUrl, supabaseAnonKey);
    const { data: properties, error: erroProperties } = await supabaseServer
      .from('properties')
      .select('id, title, neighborhood, city, state, guests, bedrooms, beds, bathrooms, price_per_night, cleaning_fee, instant_book, images, image_url')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (erroProperties) throw erroProperties;
    initialImoveis = (properties || []) as Imovel[];

    if (initialImoveis.length > 0) {
      const { data: reviews, error: erroReviews } = await supabaseServer
        .from('reviews')
        .select('property_id, rating')
        .in('property_id', initialImoveis.map((imovel) => imovel.id));

      if (erroReviews) {
        console.error('[Home] Falha ao carregar avaliações iniciais:', erroReviews);
      } else {
        initialAvaliacoes = (reviews || []) as ReviewNota[];
      }
    }
  } catch (error) {
    console.error('[Home] Falha ao carregar imóveis no servidor:', error);
    erroInicial = 'Não foi possível carregar os imóveis agora. Tente novamente.';
  }

  return (
    <Vitrine
      initialImoveis={initialImoveis}
      initialAvaliacoes={initialAvaliacoes}
      erroInicial={erroInicial}
    />
  );
}
