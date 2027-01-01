'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import GaleriaCard from './GaleriaCard';
import { limparContagemCamasDoTitulo, limparTituloImovel } from '@/lib/property-title';
import LogoGoFerias from '@/components/LogoGoFerias';
import { formatarMoeda } from '@/lib/currency';
import { formatarPlural } from '@/lib/plural';

type Coordenadas = {
  lat: number;
  lon: number;
};

type Imovel = {
  id: string;
  title?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  beds?: number | null;
  price_per_night?: number | string | null;
  cleaning_fee?: number | string | null;
  images?: unknown;
  [key: string]: unknown;
};

type ReviewNota = { property_id: string; rating: number | string };

const COORDENADAS_PADRAO: Coordenadas = { lat: -27.5954, lon: -48.548 };

function obterEnderecoImovel(imovel: Imovel): string {
  return [imovel.neighborhood, imovel.city, imovel.state, 'Brasil'].filter(Boolean).join(', ');
}

export default function Marketplace() {
  const router = useRouter();
  const [imoveis, setImoveis] = useState<Imovel[]>([]);
  const [busca, setBusca] = useState('');
  const [termoMapa, setTermoMapa] = useState('');
  const [coordsMapa, setCoordsMapa] = useState<Coordenadas>(COORDENADAS_PADRAO);
  const [carregando, setCarregando] = useState(true);
  const [erroMapa, setErroMapa] = useState('');
  const requisicaoMapa = useRef(0);
  const [emailUsuario, setEmailUsuario] = useState<string | null>(null);
  const [usuarioAutenticado, setUsuarioAutenticado] = useState(false);
  const [rotaMinhaConta, setRotaMinhaConta] = useState('/viagens');
  const [autenticacaoCarregada, setAutenticacaoCarregada] = useState(false);
  const [notasPorImovel, setNotasPorImovel] = useState<Record<string, { media: number; quantidade: number }>>({});

  useEffect(() => {
    let ativo = true;
    let sequencia = 0;
    const definirUsuario = (session: { user: { id: string; email?: string } } | null) => {
      const atual = ++sequencia;
      setUsuarioAutenticado(Boolean(session));
      setEmailUsuario(session?.user.email ?? null);
      setRotaMinhaConta('/viagens');
      setAutenticacaoCarregada(true);
      if (!session) return;
      void supabase.from('profiles').select('role').eq('id', session.user.id).maybeSingle()
        .then(({ data, error }) => {
          if (!ativo || atual !== sequencia) return;
          if (error) {
            console.error('Erro ao carregar perfil no marketplace:', error);
            return;
          }
          setRotaMinhaConta(data?.role === 'host' ? '/anfitriao' : '/viagens');
        });
    };
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!ativo) return;
      if (error) console.error('Erro ao verificar autenticação no marketplace:', error);
      definirUsuario(data.session);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_evento, session) => definirUsuario(session));
    return () => {
      ativo = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let ativo = true;

    const buscarImoveisAtivos = async () => {
      try {
        const { data, error } = await supabase
          .from('properties')
          .select('id, title, neighborhood, city, state, beds, price_per_night, cleaning_fee, images, image_url')
          .eq('is_active', true)
          .order('created_at', { ascending: false });

        if (error) throw error;
        if (!ativo) return;

        const lista = (data || []) as Imovel[];
        setImoveis(lista);
        if (lista.length > 0) {
          const { data: reviews, error: erroReviews } = await supabase
            .from('reviews')
            .select('property_id, rating')
            .in('property_id', lista.map((imovel) => imovel.id));
          if (erroReviews) throw erroReviews;
          const somaNotas: Record<string, { total: number; quantidade: number }> = {};
          for (const review of (reviews || []) as ReviewNota[]) {
            const rating = Number(review.rating);
            if (!Number.isFinite(rating) || rating < 1 || rating > 5) continue;
            const soma = somaNotas[review.property_id] || { total: 0, quantidade: 0 };
            soma.total += rating;
            soma.quantidade += 1;
            somaNotas[review.property_id] = soma;
          }
          setNotasPorImovel(Object.fromEntries(
            Object.entries(somaNotas).map(([id, soma]) => [
              id,
              { media: soma.total / soma.quantidade, quantidade: soma.quantidade },
            ])
          ));
        }
        const primeiro = lista[0];
        if (primeiro) {
          setTermoMapa(obterEnderecoImovel(primeiro));
        }
      } catch (error) {
        if (ativo) console.error('Erro ao buscar imóveis:', error);
      } finally {
        if (ativo) setCarregando(false);
      }
    };

    void buscarImoveisAtivos();
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    if (!termoMapa.trim()) return;

    const idRequisicao = ++requisicaoMapa.current;
    const temporizador = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/mapa?q=${encodeURIComponent(termoMapa.trim())}`);
        if (!response.ok) {
          throw new Error(`Falha ao localizar o endereço (HTTP ${response.status}).`);
        }

        const dados: unknown = await response.json();
        const coordenadas = dados && typeof dados === 'object' && 'lat' in dados && 'lon' in dados
          ? {
              lat: Number(dados.lat),
              lon: Number(dados.lon),
            }
          : null;
        if (!coordenadas) {
          throw new Error('O serviço de mapas retornou coordenadas inválidas.');
        }
        if (
          !Number.isFinite(coordenadas.lat) || !Number.isFinite(coordenadas.lon) ||
          coordenadas.lat < -90 || coordenadas.lat > 90 ||
          coordenadas.lon < -180 || coordenadas.lon > 180
        ) throw new Error('O serviço de mapas retornou coordenadas inválidas.');

        if (idRequisicao === requisicaoMapa.current) {
          setCoordsMapa(coordenadas);
          setErroMapa('');
        }
      } catch (error) {
        if (idRequisicao === requisicaoMapa.current) {
          console.error('Erro ao atualizar coordenadas do mapa:', error);
          setErroMapa('Não foi possível localizar esse endereço. Exibindo a última localização válida.');
        }
      }
    }, 1000);

    return () => window.clearTimeout(temporizador);
  }, [termoMapa]);

  const selecionarImovelNoMapa = (imovel: Imovel) => {
    const endereco = obterEnderecoImovel(imovel);
    if (endereco) setTermoMapa(endereco);
  };

  const imoveisFiltrados = imoveis.filter((imovel) => {
    const termoBusca = busca.toLocaleLowerCase();
    return (
      (imovel.title || '').toLocaleLowerCase().includes(termoBusca) ||
      (imovel.neighborhood || '').toLocaleLowerCase().includes(termoBusca) ||
      (imovel.city || '').toLocaleLowerCase().includes(termoBusca)
    );
  });

  const bbox = [
    coordsMapa.lon - 0.08,
    coordsMapa.lat - 0.08,
    coordsMapa.lon + 0.08,
    coordsMapa.lat + 0.08,
  ].join(',');
  const urlMapa = new URL('https://www.openstreetmap.org/export/embed.html');
  urlMapa.searchParams.set('bbox', bbox);
  urlMapa.searchParams.set('layer', 'mapnik');
  urlMapa.searchParams.set('marker', `${coordsMapa.lat},${coordsMapa.lon}`);

  return (
    <div className="flex min-h-screen flex-col bg-white font-sans text-[#222222]">
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-white">
        <div className="mx-auto flex h-20 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6">
          <LogoGoFerias />

          <div className="hidden w-full max-w-md items-center rounded-full border border-gray-300 px-4 py-2 shadow-xs transition hover:shadow-md sm:flex">
            <label htmlFor="busca-destino" className="sr-only">Buscar acomodação ou destino</label>
            <input
              id="busca-destino"
              type="search"
              value={busca}
              onChange={(event) => {
                const valor = event.target.value;
                setBusca(valor);
                setTermoMapa(valor.trim().length > 3 ? valor : '');
              }}
              placeholder="Para onde você vai? (Ex: Florianópolis, São Paulo)"
              className="w-full bg-transparent text-sm outline-none"
            />
            <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E87722] text-xs font-bold text-white">
              🔍
            </span>
          </div>

          <nav className="flex items-center gap-1 sm:gap-4" aria-label="Navegação principal">
            {autenticacaoCarregada && usuarioAutenticado ? (
              <Link href={rotaMinhaConta} className="rounded-full px-2.5 py-2 text-xs font-semibold text-gray-800 transition hover:bg-gray-100 sm:px-3.5 sm:text-sm">
                Minha conta
              </Link>
            ) : (
              <Link href="/login" className="rounded-full px-2.5 py-2 text-xs font-semibold text-gray-800 transition hover:bg-gray-100 sm:px-3.5 sm:text-sm">
                Entrar
              </Link>
            )}
              {emailUsuario &&
              emailUsuario.toLowerCase() === process.env.NEXT_PUBLIC_ADMIN_EMAIL?.toLowerCase() && (
              <a
                href="/admin/importar"
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-slate-800"
      >
              Admin
              </a>
              )}
              {emailUsuario &&
              emailUsuario.toLowerCase() === process.env.NEXT_PUBLIC_ADMIN_EMAIL?.toLowerCase() && (
              <a
                href="/admin/verificacoes"
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-600"
              >
                Verificações
              </a>
              )}

            <Link href="/anfitriao" className="rounded-full px-2.5 py-2 text-xs font-semibold text-[#155E75] transition hover:bg-gray-100 sm:px-3.5 sm:text-sm">
              Anuncie seu espaço
            </Link>
            {autenticacaoCarregada && usuarioAutenticado && <button
              type="button"
              onClick={async () => {
                const { error } = await supabase.auth.signOut();
                if (error) {
                  console.error('Erro ao encerrar sessão no marketplace:', error);
                  return;
                }
                router.push('/');
              }}
              className="px-2 py-2 text-xs font-medium text-gray-500 transition hover:text-black sm:text-sm"
            >
              Sair
            </button>}
          </nav>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col lg:flex-row">
        <main className="w-full px-4 py-8 sm:px-6 lg:w-3/5">
          {!carregando && imoveisFiltrados.length > 0 && (
            <p className="mb-6 text-xs font-semibold text-gray-500">
              {imoveisFiltrados.length} acomodação(ões) disponível(is)
            </p>
          )}

          {carregando ? (
            <p className="text-sm text-gray-500" role="status">Carregando acomodações...</p>
          ) : imoveisFiltrados.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-lg font-semibold text-gray-800">Nenhuma acomodação encontrada</p>
              <p className="mt-2 text-sm text-gray-600">Tente uma destas cidades:</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {[...new Set(imoveis.map((imovel) => imovel.city).filter((cidade): cidade is string => Boolean(cidade)))].slice(0, 5).map((cidade) => (
                  <button
                    key={cidade}
                    type="button"
                    onClick={() => setBusca(cidade)}
                    className="rounded-full border border-[#155E75]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#155E75]"
                  >
                    {cidade}
                  </button>
                ))}
              </div>
              <a
                href={`https://wa.me/5548991497313?text=${encodeURIComponent(`Olá! Não encontrei acomodação${busca.trim() ? ` em ${busca.trim()}` : ''}. Podem sugerir uma opção?`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white"
              >
                Pedir sugestões no WhatsApp
              </a>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2">
              {imoveisFiltrados.map((imovel) => {
                const imovelCincoFotos = {
                  ...imovel,
                  images: Array.isArray(imovel.images) ? imovel.images.slice(0, 5) : [],
                };

                return (
                  <Link
                    key={imovel.id}
                    href={`/imovel/${imovel.id}`}
                    onMouseEnter={() => selecionarImovelNoMapa(imovel)}
                    onFocus={() => selecionarImovelNoMapa(imovel)}
                    className="group flex cursor-pointer flex-col rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-[#155E75] focus-visible:ring-offset-4"
                  >
                    <div className="mb-3 aspect-4/3 overflow-hidden rounded-2xl bg-gray-100">
                      <GaleriaCard imovel={imovelCincoFotos} mostrarControles={false} />
                    </div>

                    <div className="flex items-start justify-between gap-2">
                      <h2 className="line-clamp-1 text-[15px] font-semibold text-gray-900">
                        {[imovel.neighborhood, imovel.city].filter(Boolean).join(', ') || 'Localização não informada'}
                      </h2>
                      {notasPorImovel[imovel.id] && (
                        <span className="shrink-0 text-xs font-medium text-gray-800">
                          ★ {notasPorImovel[imovel.id].media.toFixed(1).replace('.', ',')} ({notasPorImovel[imovel.id].quantidade})
                        </span>
                      )}
                    </div>

                    <p className="mt-0.5 line-clamp-1 text-sm text-gray-500">{limparContagemCamasDoTitulo(limparTituloImovel(imovel.title)) || 'Acomodação'}</p>
                    {typeof imovel.beds === 'number' && Number.isFinite(imovel.beds) && (
                      <p className="mt-0.5 text-xs text-gray-500">{imovel.beds} {formatarPlural(imovel.beds, 'cama', 'camas')}</p>
                    )}

                    <div className="mt-1.5 flex flex-wrap items-baseline gap-1">
                      <strong className="text-[15px] font-semibold text-gray-900">
                        {formatarMoeda(Number(imovel.price_per_night) || 0)}
                      </strong>
                      <span className="text-sm text-gray-600">noite</span>
                      {Number(imovel.cleaning_fee) > 0 && (
                        <span className="ml-1 text-xs text-gray-400">
                          (+ {formatarMoeda(Number(imovel.cleaning_fee))} limpeza)
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </main>

        <aside className="w-full border-t border-gray-200 bg-gray-100 p-4 lg:sticky lg:top-20 lg:h-[calc(100vh-5rem)] lg:min-h-[500px] lg:w-2/5 lg:border-l lg:border-t-0 lg:p-0">
          <div className="mb-2 flex items-center justify-between lg:hidden">
            <h2 className="text-sm font-semibold text-gray-800">Mapa das acomodações</h2>
            <span className="text-xs text-gray-500">Arraste para explorar</span>
          </div>
          {erroMapa && (
            <p className="mb-2 text-xs text-amber-800" role="status">{erroMapa}</p>
          )}
          <iframe
            key={`${coordsMapa.lat},${coordsMapa.lon}`}
            title="Mapa interativo das acomodações"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="h-[420px] w-full rounded-xl border-0 bg-gray-100 lg:h-full lg:rounded-none"
            src={urlMapa.toString()}
          />
        </aside>
      </div>
    </div>
  );
}
