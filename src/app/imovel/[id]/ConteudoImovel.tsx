'use client';

import ComodidadesImovel, { extrairComodidadesDaDescricao } from './ComodidadesImovel';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';
import LogoGoFerias from '@/components/LogoGoFerias';
import WidgetReserva from './WidgetReserva';
import { formatarMoeda } from '@/lib/currency';
import { limparContagemCamasDoTitulo, limparMarcadoresAvaliacao, limparTituloImovel } from '@/lib/property-title';

type Imovel = {
  id: string;
  title?: string | null;
  images?: unknown;
  image_url?: string | null;
  city?: string | null;
  state?: string | null;
  neighborhood?: string | null;
  owner_id?: string | null;
  guests?: number | null;
  bedrooms?: number | null;
  beds?: number | null;
  bathrooms?: number | null;
  instant_book?: boolean | null;
  price_per_night: number | string;
  cleaning_fee?: number | string | null;
  description?: string | null;
  [key: string]: unknown;
};

type ResultadoImovel = {
  id: string;
  tentativa: number;
  imovel: Imovel | null;
  erro: string | null;
};

type AvaliacaoImovel = {
  id: string;
  guest_name: string;
  rating: number;
  comment: string | null;
  created_at: string;
};

type Coordenadas = {
  lat: number;
  lon: number;
};

type EnderecoPrivado = {
  street: string | null;
  street_number: string | null;
  cep: string | null;
};

type AnfitriaoVerificado = {
  nome: string;
  foto: string;
};

type ResultadoMapa = {
  imovelId: string;
  coordenadas: Coordenadas | null;
  erro: string | null;
};

function coordenadasValidas(lat: unknown, lon: unknown): Coordenadas | null {
  if (
    (typeof lat !== 'number' && typeof lat !== 'string') ||
    (typeof lon !== 'number' && typeof lon !== 'string')
  ) {
    return null;
  }

  const latitude = Number(lat);
  const longitude = Number(lon);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  return { lat: latitude, lon: longitude };
}

function plural(quantidade: number, singular: string, pluralTexto: string): string {
  return `${quantidade} ${quantidade === 1 ? singular : pluralTexto}`;
}

export default function ConteudoImovel({
  imovelId,
  buscaInicial,
}: {
  imovelId: string;
  buscaInicial?: { checkIn?: string; checkOut?: string; guests?: string };
}) {
  const [resultado, setResultado] = useState<ResultadoImovel | null>(null);
  const [resultadoMapa, setResultadoMapa] = useState<ResultadoMapa | null>(null);
  const [resultadoEnderecoPrivado, setResultadoEnderecoPrivado] = useState<{
    propertyId: string;
    endereco: EnderecoPrivado;
  } | null>(null);
  const [resultadoAnfitriaoVerificado, setResultadoAnfitriaoVerificado] = useState<{
    propertyId: string;
    anfitriao: AnfitriaoVerificado;
  } | null>(null);
  const [verTodasFotos, setVerTodasFotos] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [resultadoAvaliacoes, setResultadoAvaliacoes] = useState<{
    propertyId: string;
    avaliacoes: AvaliacaoImovel[];
    erro: boolean;
  } | null>(null);

  useEffect(() => {
    let ativo = true;

    const buscarDetalhes = async () => {
      try {
        const { data, error } = await supabase
          .from('properties')
          .select('id, title, description, images, image_url, city, state, neighborhood, owner_id, guests, bedrooms, beds, bathrooms, instant_book, price_per_night, cleaning_fee')
          .eq('id', imovelId)
          .maybeSingle();

        if (error) throw error;
        if (!ativo) return;

        setResultado({
          id: imovelId,
          tentativa,
          imovel: data as Imovel | null,
          erro: data ? null : 'Imóvel não encontrado.',
        });
      } catch (error) {
        if (!ativo) return;
        console.error('Erro ao buscar detalhes do imóvel:', error);
        setResultado({
          id: imovelId,
          tentativa,
          imovel: null,
          erro: 'Não foi possível carregar este imóvel. Verifique sua conexão e tente novamente.',
        });
      }
    };

    void buscarDetalhes();
    return () => {
      ativo = false;
    };
  }, [imovelId, tentativa]);

  const carregando = resultado?.id !== imovelId || resultado.tentativa !== tentativa;
  const imovel = carregando ? null : resultado?.imovel || null;
  const carregandoAvaliacoes = resultadoAvaliacoes?.propertyId !== imovelId;
  const erroAvaliacoes =
    resultadoAvaliacoes?.propertyId === imovelId && resultadoAvaliacoes.erro;
  const avaliacoes =
    resultadoAvaliacoes?.propertyId === imovelId ? resultadoAvaliacoes.avaliacoes : [];
  const enderecoPrivado =
    resultadoEnderecoPrivado?.propertyId === imovelId ? resultadoEnderecoPrivado.endereco : null;
  const anfitriaoVerificado =
    resultadoAnfitriaoVerificado?.propertyId === imovelId
      ? resultadoAnfitriaoVerificado.anfitriao
      : null;

  useEffect(() => {
    if (!imovel) return;

    let ativo = true;
    const parametros = new URLSearchParams({
      bairro: imovel.neighborhood?.trim() || '',
      cidade: imovel.city?.trim() || '',
      estado: imovel.state?.trim() || '',
    });

    if (!imovel.city?.trim()) {
      const buscaAlternativa = [imovel.neighborhood, imovel.state, 'Brasil']
        .map((parte) => parte?.trim())
        .filter(Boolean)
        .join(', ');
      if (buscaAlternativa) parametros.set('q', buscaAlternativa);
    }

    if (!imovel.neighborhood?.trim() && !imovel.city?.trim()) {
      return () => {
        ativo = false;
      };
    }

    const buscarCoordenadas = async () => {
      try {
        const response = await fetch(`/api/mapa?${parametros.toString()}`);
        if (!response.ok) throw new Error(`Falha ao localizar o imóvel (HTTP ${response.status}).`);

        const geo: unknown = await response.json();
        if (!geo || typeof geo !== 'object' || !('lat' in geo) || !('lon' in geo)) {
          throw new Error('Resposta do serviço de mapas sem coordenadas.');
        }

        const coordenadas = coordenadasValidas(geo.lat, geo.lon);
        if (!coordenadas) throw new Error('Coordenadas inválidas para este imóvel.');
        if (ativo) {
          setResultadoMapa({ imovelId: imovel.id, coordenadas, erro: null });
        }
      } catch (error) {
        if (ativo) {
          console.error('Erro ao localizar imóvel no mapa:', error);
          setResultadoMapa({
            imovelId: imovel.id,
            coordenadas: null,
            erro: 'Não foi possível localizar este imóvel no mapa.',
          });
        }
      }
    };

    void buscarCoordenadas();
    return () => {
      ativo = false;
    };
  }, [imovel]);

  useEffect(() => {
    let ativo = true;
    const { data: authListener } = supabase.auth.onAuthStateChange((_evento, sessao) => {
      if (!sessao) setResultadoEnderecoPrivado(null);
    });

    const buscarDadosRestritos = async () => {
      try {
        const { data: sessao, error: erroSessao } = await supabase.auth.getUser();
        if (erroSessao) throw erroSessao;
        if (sessao.user) {
          const { data, error } = await supabase.rpc('get_property_private_address', {
            p_property_id: imovelId,
          });
          if (error) throw error;
          if (ativo && Array.isArray(data) && data.length > 0) {
            setResultadoEnderecoPrivado({
              propertyId: imovelId,
              endereco: data[0] as EnderecoPrivado,
            });
          }
        }

        const resposta = await fetch(`/api/imovel/${encodeURIComponent(imovelId)}/anfitriao-verificado`);
        if (!resposta.ok) throw new Error(`Falha ao carregar dados do anfitrião (HTTP ${resposta.status}).`);
        const dados: unknown = await resposta.json();
        if (
          ativo && typeof dados === 'object' && dados !== null &&
          'nome' in dados && typeof dados.nome === 'string' &&
          'foto' in dados && typeof dados.foto === 'string'
        ) {
          setResultadoAnfitriaoVerificado({
            propertyId: imovelId,
            anfitriao: { nome: dados.nome, foto: dados.foto },
          });
        }
      } catch (error) {
        if (ativo) console.error('Erro ao carregar informações restritas do imóvel:', error);
      }
    };

    void buscarDadosRestritos();
    return () => {
      ativo = false;
      authListener.subscription.unsubscribe();
    };
  }, [imovelId]);

  useEffect(() => {
    let ativo = true;

    const buscarAvaliacoes = async () => {
      try {
        const { data, error } = await supabase
          .from('reviews')
          .select('id, guest_name, rating, comment, created_at')
          .eq('property_id', imovelId)
          .order('created_at', { ascending: false });

        if (error) throw error;
        if (ativo) {
          setResultadoAvaliacoes({
            propertyId: imovelId,
            avaliacoes: (data || []) as AvaliacaoImovel[],
            erro: false,
          });
        }
      } catch (error) {
        console.error('Erro ao carregar avaliações do imóvel:', error);
        if (ativo) setResultadoAvaliacoes({ propertyId: imovelId, avaliacoes: [], erro: true });
      }
    };

    void buscarAvaliacoes();
    return () => {
      ativo = false;
    };
  }, [imovelId]);

  if (carregando) {
    return (
      <main
        aria-busy="true"
        aria-label="Carregando detalhes do imóvel"
        className="mx-auto min-h-screen max-w-6xl animate-pulse px-6 py-8"
      >
        <div className="mb-8 h-8 w-40 rounded-lg bg-gray-200" />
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

  if (!imovel) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="font-semibold text-gray-800" role="alert">
          {resultado?.id === imovelId ? resultado.erro : 'Não foi possível carregar o imóvel.'}
        </p>
        {resultado?.erro !== 'Imóvel não encontrado.' && (
          <button
            type="button"
            onClick={() => setTentativa((atual) => atual + 1)}
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50"
          >
            Tentar novamente
          </button>
        )}
        <Link href="/marketplace" className="text-sm font-bold text-[#155E75] underline">
          ← Voltar para acomodações
        </Link>
      </main>
    );
  }

  const fotos: string[] =
    Array.isArray(imovel.images) && imovel.images.length > 0
      ? imovel.images.filter((foto): foto is string => typeof foto === 'string')
      : imovel.image_url
        ? [imovel.image_url]
        : [];
  const mediaAvaliacoes =
    avaliacoes.length > 0
      ? avaliacoes.reduce((total, avaliacao) => total + Number(avaliacao.rating), 0) / avaliacoes.length
      : 0;
  const titulo = limparContagemCamasDoTitulo(limparTituloImovel(imovel.title)) || 'Imóvel para temporada';
  const localizacao = [imovel.neighborhood, imovel.city, imovel.state].filter(Boolean).join(', ');
  const diariaExemplo = Number(imovel.price_per_night) || 0;
  const limpezaExemplo = Number(imovel.cleaning_fee) || 0;

  const resultadoMapaAtual =
    resultadoMapa?.imovelId === imovel.id ? resultadoMapa : null;
  const coords = resultadoMapaAtual?.coordenadas ?? null;
  const temEnderecoMapa = Boolean(imovel.neighborhood?.trim() || imovel.city?.trim());
  const urlMapa = coords
    ? new URL('https://www.openstreetmap.org/export/embed.html')
    : null;
  if (urlMapa && coords) {
    const bbox = [
      coords.lon - 0.015,
      coords.lat - 0.015,
      coords.lon + 0.015,
      coords.lat + 0.015,
    ].join(',');
    urlMapa.searchParams.set('bbox', bbox);
    urlMapa.searchParams.set('layer', 'mapnik');
    urlMapa.searchParams.set('marker', `${coords.lat},${coords.lon}`);
  }

  return (
    <div className="min-h-screen bg-white font-sans text-[#222222]">
      <header className="sticky top-0 z-40 border-b border-gray-200 bg-white">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-6">
          <Link href="/" aria-label="Ir para a página inicial da GoFérias">
            <LogoGoFerias />
          </Link>
          <nav className="flex items-center gap-5 text-sm font-semibold text-gray-700">
            <Link href="/marketplace" className="hover:underline">
              Acomodações
            </Link>
            <Link href="/anunciar" className="hidden hover:underline sm:inline">
              Anuncie seu imóvel
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        <h1 className="text-2xl font-bold text-gray-900 sm:text-3xl">{titulo}</h1>
        <p className="mb-5 mt-1.5 text-sm font-medium text-gray-600">{localizacao}</p>

        <div className="mb-6 flex flex-wrap items-center gap-2">
          {anfitriaoVerificado && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
              <span aria-hidden="true">✓</span>
              Identidade do anfitrião verificada
            </span>
          )}
          {imovel.instant_book === true && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-800">
              Reserva imediata
            </span>
          )}
          {!carregandoAvaliacoes && !erroAvaliacoes && avaliacoes.length > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800">
              <span className="text-amber-500" aria-hidden="true">★</span>
              {mediaAvaliacoes.toFixed(1).replace('.', ',')} · {plural(avaliacoes.length, 'avaliação', 'avaliações')}
            </span>
          ) : !carregandoAvaliacoes && !erroAvaliacoes ? (
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600">
              Novo na GoFérias · ainda sem avaliações
            </span>
          ) : null}
          <span className="inline-flex items-center rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1.5 text-xs font-semibold text-cyan-900">
            Zero taxa para o hóspede
          </span>
        </div>

        {fotos.length > 0 && (
          <div className={`relative mb-10 grid h-[320px] grid-cols-1 gap-2 overflow-hidden rounded-2xl bg-gray-100 sm:h-[420px] ${fotos.length > 1 ? 'md:grid-cols-4' : 'md:grid-cols-1'}`}>
            <div className={`h-full ${fotos.length > 1 ? 'md:col-span-2' : ''}`}>
              <img src={fotos[0]} alt="Foto principal do imóvel" className="h-full w-full object-cover" />
            </div>
            {fotos.length > 1 && (
              <>
                <div className="hidden h-full grid-rows-2 gap-2 md:grid">
                  {fotos[1] && <img src={fotos[1]} alt="Foto 2 do imóvel" className="h-full w-full object-cover" />}
                  {fotos[2] && <img src={fotos[2]} alt="Foto 3 do imóvel" className="h-full w-full object-cover" />}
                </div>
                <div className="hidden h-full grid-rows-2 gap-2 md:grid">
                  {fotos[3] && <img src={fotos[3]} alt="Foto 4 do imóvel" className="h-full w-full object-cover" />}
                  {fotos[4] && <img src={fotos[4]} alt="Foto 5 do imóvel" className="h-full w-full object-cover" />}
                </div>
              </>
            )}

            {fotos.length > 1 && (
              <button
                type="button"
                onClick={() => setVerTodasFotos(true)}
                className="absolute bottom-4 right-4 rounded-xl border border-black bg-white/95 px-4 py-2 text-xs font-semibold text-gray-900 shadow-md transition hover:bg-white"
              >
                Mostrar todas as {fotos.length} fotos
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-12 lg:grid-cols-3">
          <div className="space-y-8 lg:col-span-2">
            <section className="border-b border-gray-200 pb-6">
              <h2 className="text-xl font-semibold text-gray-900">Espaço inteiro</h2>
              <p className="mt-1.5 text-sm font-medium text-gray-700">
                {plural(imovel.guests || 2, 'hóspede', 'hóspedes')} ·{' '}
                {plural(imovel.bedrooms || 1, 'quarto', 'quartos')}
                {typeof imovel.beds === 'number' && Number.isFinite(imovel.beds)
                  ? ` · ${plural(imovel.beds, 'cama', 'camas')}`
                  : ''}
                {' · '}
                {plural(imovel.bathrooms || 1, 'banheiro', 'banheiros')}
              </p>
            </section>

            {(() => {
              const { textoLimpo, comodidadesAtivas } = extrairComodidadesDaDescricao(
                imovel.description ? limparMarcadoresAvaliacao(imovel.description) : ''
              );
              return (
                <>
                  {textoLimpo && (
                    <section className="border-b border-gray-200 pb-8">
                      <h2 className="mb-3 text-lg font-semibold">Sobre este espaço</h2>
                      <p className="whitespace-pre-line text-[15px] leading-relaxed text-gray-700">
                        {textoLimpo}
                      </p>
                    </section>
                  )}
                  <ComodidadesImovel comodidadesAtivas={comodidadesAtivas} />
                </>
              );
            })()}

            <section className="border-t border-gray-200 pt-8">
              <h2 className="mb-4 text-lg font-semibold">Regras e reserva</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 p-4">
                  <h3 className="text-sm font-bold text-slate-900">Check-in e check-out</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Horários combinados diretamente com o anfitrião após a confirmação da reserva.
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-4">
                  <h3 className="text-sm font-bold text-slate-900">Pagamento</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Diárias e taxa de limpeza detalhadas antes da confirmação, sem taxa de serviço para o hóspede.
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-4">
                  <h3 className="text-sm font-bold text-slate-900">Cancelamento</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Condições de cancelamento apresentadas antes da confirmação e registradas na reserva.
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 p-4">
                  <h3 className="text-sm font-bold text-slate-900">Endereço exato</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Por segurança, o endereço completo é compartilhado após a confirmação da reserva.
                  </p>
                </div>
              </div>
            </section>

            <section>
              <h2 className="mb-1 text-lg font-semibold">Onde você estará</h2>
              <p className="mb-4 text-sm text-gray-600">{localizacao} · localização aproximada</p>
              {enderecoPrivado && (
                <p className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                  Endereço completo, visível só para você:{' '}
                  {[enderecoPrivado.street, enderecoPrivado.street_number, enderecoPrivado.cep]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              )}
              <div className="h-80 overflow-hidden rounded-2xl border border-gray-200 bg-gray-100">
                {urlMapa ? (
                  <iframe
                    title="Localização aproximada do imóvel"
                    loading="lazy"
                    className="h-full w-full border-0"
                    src={urlMapa.toString()}
                  />
                ) : (
                  <p className="flex h-full items-center justify-center px-6 text-center text-sm text-gray-600" role="status">
                    {resultadoMapaAtual?.erro ||
                      (temEnderecoMapa
                        ? 'Localizando o imóvel no mapa...'
                        : 'Localização do imóvel não informada.')}
                  </p>
                )}
              </div>
            </section>

            <section aria-labelledby="avaliacoes-titulo" className="border-t border-gray-200 pt-8">
              <h2 id="avaliacoes-titulo" className="mb-5 text-lg font-semibold">
                Avaliações
              </h2>
              {carregandoAvaliacoes ? (
                <p className="text-sm text-slate-600">Carregando avaliações...</p>
              ) : erroAvaliacoes ? (
                <p className="text-sm text-slate-600">Não foi possível carregar as avaliações agora.</p>
              ) : avaliacoes.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <p className="text-sm font-semibold text-slate-900">Ainda sem avaliações</p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">
                    Este imóvel é novo na GoFérias. As avaliações de hóspedes aparecerão aqui após as primeiras estadias.
                  </p>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {avaliacoes.map((avaliacao) => (
                    <article key={avaliacao.id} className="rounded-2xl border border-slate-200 bg-white p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">{avaliacao.guest_name || 'Hóspede'}</h3>
                          <p className="mt-1 text-xs text-slate-500">
                            {new Date(avaliacao.created_at).toLocaleDateString('pt-BR')}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-bold text-amber-600" aria-label={`${avaliacao.rating} de 5 estrelas`}>
                          ★ {avaliacao.rating}
                        </span>
                      </div>
                      {avaliacao.comment && (
                        <p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-700">
                          {avaliacao.comment}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>

            <div className="border-t border-slate-200 pt-4 text-xs text-slate-500">
              Você é o proprietário deste imóvel?{' '}
              <a
                href={`mailto:contato@goferias.com.br?subject=${encodeURIComponent(`Reivindicar anúncio: ${titulo}`)}&body=${encodeURIComponent(`Olá! Sou o proprietário do imóvel "${titulo}" (ID: ${imovel.id}) e gostaria de assumir o gerenciamento gratuito na GoFérias.`)}`}
                className="font-semibold text-[#155E75] underline hover:text-[#104b5e]"
              >
                Reivindique este anúncio gratuitamente
              </a>
            </div>
          </div>

          <div>
            {diariaExemplo > 0 && (
              <section className="mb-5 rounded-2xl border border-cyan-100 bg-cyan-50 p-4">
                <h2 className="text-sm font-bold text-cyan-950">Exemplo para 1 noite</h2>
                <p className="mt-1 text-sm leading-6 text-cyan-900">
                  {formatarMoeda(diariaExemplo)} × 1 noite + {formatarMoeda(limpezaExemplo)} taxa de limpeza = {formatarMoeda(diariaExemplo + limpezaExemplo)}
                </p>
                <p className="mt-2 text-xs font-semibold text-cyan-900">zero taxa GoFérias para o hóspede</p>
              </section>
            )}
            <WidgetReserva
              imovel={imovel}
              checkInInicial={buscaInicial?.checkIn}
              checkOutInicial={buscaInicial?.checkOut}
              hospedesIniciais={buscaInicial?.guests}
            />
            {anfitriaoVerificado && (
              <section className="mt-5 flex items-center gap-3 rounded-2xl border border-gray-200 p-4">
                <Image
                  src={anfitriaoVerificado.foto}
                  alt={`Foto de ${anfitriaoVerificado.nome}`}
                  width={56}
                  height={56}
                  unoptimized
                  className="h-14 w-14 rounded-full object-cover"
                />
                <div>
                  <p className="text-xs text-gray-500">Anfitrião com identidade verificada</p>
                  <p className="font-semibold text-gray-900">{anfitriaoVerificado.nome}</p>
                </div>
              </section>
            )}
            <section className="mt-5 rounded-2xl border border-cyan-100 bg-cyan-50 p-4">
              <h2 className="text-sm font-bold text-cyan-950">Reserva direta</h2>
              <p className="mt-1 text-sm leading-6 text-cyan-900">
                Você fala direto com o anfitrião e não paga taxa de serviço para a GoFérias.
              </p>
            </section>
          </div>
        </div>
      </main>

      {verTodasFotos && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-white p-6">
          <div className="mx-auto max-w-4xl">
            <div className="sticky top-0 mb-6 flex items-center justify-between border-b bg-white py-4">
              <button
                type="button"
                onClick={() => setVerTodasFotos(false)}
                className="rounded-full px-4 py-2 text-sm font-bold hover:bg-gray-100"
              >
                ← Voltar ao anúncio
              </button>
              <span className="text-sm font-semibold">{fotos.length} fotos</span>
            </div>
            <div className="space-y-4">
              {fotos.map((url, index) => (
                <img
                  key={`${url}-${index}`}
                  src={url}
                  alt={`Foto ${index + 1} do imóvel`}
                  className="w-full rounded-2xl object-cover"
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}