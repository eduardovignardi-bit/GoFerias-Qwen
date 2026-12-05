import { connection } from 'next/server';
import type { MetadataRoute } from 'next';
import { supabase } from '@/lib/supabase';

const DOMINIO = 'https://www.goferias.com.br';
const TAMANHO_PAGINA = 1000;

type ImovelSitemap = {
  id: string;
  created_at: string | null;
};

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();

  const imoveis: ImovelSitemap[] = [];
  let inicio = 0;

  while (true) {
    const { data, error } = await supabase
      .from('properties')
      .select('id, created_at')
      .eq('is_active', true)
      .order('id', { ascending: true })
      .range(inicio, inicio + TAMANHO_PAGINA - 1);

    if (error) {
      console.error('Erro ao carregar imóveis para o sitemap:', error);
      throw error;
    }

    const pagina = (data || []) as ImovelSitemap[];
    imoveis.push(...pagina);
    if (pagina.length < TAMANHO_PAGINA) break;
    inicio += TAMANHO_PAGINA;
  }

  return [
    {
      url: `${DOMINIO}/`,
      changeFrequency: 'daily',
      priority: 1,
    },
    ...imoveis.map((imovel) => ({
      url: `${DOMINIO}/imovel/${encodeURIComponent(imovel.id)}`,
      ...(imovel.created_at ? { lastModified: imovel.created_at } : {}),
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
  ];
}
