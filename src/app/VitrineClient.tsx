'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import GaleriaCard from './marketplace/GaleriaCard';
import ModalAutenticacao from '@/components/ModalAutenticacao';
import LogoGoFerias from '@/components/LogoGoFerias';
import { formatarMoeda } from '@/lib/currency';
import { formatarPlural } from '@/lib/plural';
import { supabase } from '@/lib/supabase';
import { limparContagemCamasDoTitulo, limparTituloImovel } from '@/lib/property-title';

export type Imovel = {
  id: string;
  title?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  guests?: number | null;
  bedrooms?: number | null;
  beds?: number | null;
  bathrooms?: number | null;
  price_per_night?: number | string | null;
  cleaning_fee?: number | string | null;
  instant_book?: boolean | null;
  images?: unknown;
  image_url?: string | null;
};

export type ReviewNota = {
  property_id: string;
  rating: number | string;
};

type IntencaoAutenticacao =
  | { tipo: 'reservar'; imovelId: string }
  | { tipo: 'favoritar' }
  | null;

function SeloAnfitriaoVerificado({ imovelId }: { imovelId: string }) {
  const [verificado, setVerificado] = useState(false);

  useEffect(() => {
    let ativo = true;
    const buscarVerificacao = async () => {
      try {
        const resposta = await fetch(`/api/imovel/${encodeURIComponent(imovelId)}/anfitriao-verificado`);
        if (!resposta.ok) throw new Error(`Falha ao carregar selo do anfitrião (HTTP ${resposta.status}).`);
        const dados: unknown = await resposta.json();
        if (
          ativo && typeof dados === 'object' && dados !== null &&
          'nome' in dados && typeof dados.nome === 'string' &&
          'foto' in dados && typeof dados.foto === 'string'
        ) {
          setVerificado(true);
        }
      } catch (error) {
        if (ativo) console.error('Erro ao carregar selo do anfitrião:', error);
      }
    };

    void buscarVerificacao();
    return () => {
      ativo = false;
    };
  }, [imovelId]);

  if (!verificado) return null;
  return (
    <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
      <span aria-hidden="true">✓</span>
      Anfitrião verificado
    </span>
  );
}

function dataLocalHoje(): string {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
}

function formatarDataCurta(valor: string): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : 'Data inválida';
}

function urlDoImovel(imovelId: string, checkIn: string, checkOut: string, hospedes: number): string {
  const parametros = new URLSearchParams();
  if (checkIn && checkOut) {
    parametros.set('checkIn', checkIn);
    parametros.set('checkOut', checkOut);
  }
  parametros.set('guests', String(hospedes));
  return `/imovel/${imovelId}?${parametros.toString()}`;
}

export default function Vitrine({
  initialImoveis,
  initialAvaliacoes,
  erroInicial,
}: {
  initialImoveis: Imovel[];
  initialAvaliacoes: ReviewNota[];
  erroInicial?: string;
}) {
  const router = useRouter();
  const [imoveis] = useState<Imovel[]>(initialImoveis);
  const [avaliacoes] = useState<ReviewNota[]>(initialAvaliacoes);
  const [resultados, setResultados] = useState<Imovel[] | null>(null);
  const [destino, setDestino] = useState('');
  const [filtroRapidoAtivo, setFiltroRapidoAtivo] = useState('all');
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [hospedes, setHospedes] = useState(2);
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState(erroInicial || '');
  const [mensagem, setMensagem] = useState('');
  const [usuarioAutenticado, setUsuarioAutenticado] = useState(false);
  const [rotaMinhaConta, setRotaMinhaConta] = useState('/viagens');
  const [modalAutenticacaoAberto, setModalAutenticacaoAberto] = useState(false);
  const [intencaoAutenticacao, setIntencaoAutenticacao] = useState<IntencaoAutenticacao>(null);

  useEffect(() => {
    let ativo = true;
    let sequenciaUsuario = 0;
    const timers: number[] = [];

    const definirUsuario = (userId: string | null) => {
      const sequenciaAtual = ++sequenciaUsuario;
      setUsuarioAutenticado(Boolean(userId));
      setRotaMinhaConta('/viagens');

      if (!userId) return;

      const timer = window.setTimeout(() => {
        void supabase
          .from('profiles')
          .select('role')
          .eq('id', userId)
          .maybeSingle()
          .then(({ data, error }) => {
            if (!ativo || sequenciaAtual !== sequenciaUsuario) return;
            if (error) {
              console.error('Erro ao carregar o perfil do usuário:', error);
              return;
            }
            setRotaMinhaConta(data?.role === 'host' ? '/anfitriao' : '/viagens');
          });
      }, 0);
      timers.push(timer);
    };

    const atualizarUsuario = async () => {
      const { data, error } = await supabase.auth.getSession();
      if (!ativo) return;
      if (error) {
        console.error('Erro ao verificar autenticação:', error);
        return;
      }
      definirUsuario(data.session?.user.id || null);
    };

    void atualizarUsuario();
    const { data: listener } = supabase.auth.onAuthStateChange((_evento, session) => {
      definirUsuario(session?.user.id || null);
    });

    return () => {
      ativo = false;
      timers.forEach((timer) => window.clearTimeout(timer));
      listener.subscription.unsubscribe();
    };
  }, []);

  const listaVisivel = useMemo(
    () => resultados || imoveis,
    [imoveis, resultados]
  );
  const resumoAvaliacoes = useMemo(() => {
    const somas: Record<string, { total: number; quantidade: number }> = {};
    for (const avaliacao of avaliacoes) {
      const nota = Number(avaliacao.rating);
      if (!Number.isFinite(nota) || nota < 1 || nota > 5) continue;
      const atual = somas[avaliacao.property_id] || { total: 0, quantidade: 0 };
      atual.total += nota;
      atual.quantidade += 1;
      somas[avaliacao.property_id] = atual;
    }

    return Object.fromEntries(
      Object.entries(somas).map(([propertyId, soma]) => [
        propertyId,
        { media: soma.total / soma.quantidade, quantidade: soma.quantidade },
      ])
    );
  }, [avaliacoes]);

  const cidadesDisponiveis = useMemo(() => {
    const cidadesUnicas = new Map<string, string>();
    for (const imovel of imoveis) {
      const cidade = imovel.city?.trim();
      if (cidade) cidadesUnicas.set(cidade.toLocaleLowerCase('pt-BR'), cidade);
    }
    return [...cidadesUnicas.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [imoveis]);

  const filtrosRapidos = useMemo(() => [
    { id: 'all', label: 'Todos os destinos', city: '', instantBook: false },
    ...cidadesDisponiveis.map((city) => ({
      id: `city:${city.toLocaleLowerCase('pt-BR')}`,
      label: city,
      city,
      instantBook: false,
    })),
    ...(imoveis.some((imovel) => imovel.instant_book === true)
      ? [{ id: 'instant-book', label: '⚡ Reserva Instantânea', city: '', instantBook: true }]
      : []),
  ], [cidadesDisponiveis, imoveis]);

  const executarBusca = async (destinoBusca: string, somenteReservaInstantanea = false) => {
    setErro('');
    setMensagem('');

    if (Boolean(checkIn) !== Boolean(checkOut)) {
      setErro('Informe as datas de check-in e check-out.');
      return;
    }
    if (checkIn && (checkIn < dataLocalHoje() || checkOut <= checkIn)) {
      setErro('Escolha datas futuras e um check-out posterior ao check-in.');
      return;
    }

    setBuscando(true);
    try {
      const termo = destinoBusca.trim().toLocaleLowerCase('pt-BR');
      let encontrados = imoveis.filter((imovel) => {
        const localizacao = [imovel.title, imovel.neighborhood, imovel.city, imovel.state]
          .filter(Boolean)
          .join(' ')
          .toLocaleLowerCase('pt-BR');
        const comportaHospedes = !imovel.guests || Number(imovel.guests) >= hospedes;
        const reservaInstantaneaCompativel =
          !somenteReservaInstantanea || imovel.instant_book === true;
        return (!termo || localizacao.includes(termo)) &&
          comportaHospedes &&
          reservaInstantaneaCompativel;
      });

      if (checkIn && checkOut && encontrados.length > 0) {
        const idsEncontrados = new Set(encontrados.map((imovel) => imovel.id));
        const lotesDeIds: string[][] = [];
        const ids = [...idsEncontrados];
        for (let indice = 0; indice < ids.length; indice += 100) {
          lotesDeIds.push(ids.slice(indice, indice + 100));
        }
        const consultarReservas = async () => {
          const resultados = await Promise.all(lotesDeIds.map(async (lote) => {
            const { data, error } = await supabase
              .from('bookings')
              .select('property_id, check_in, check_out, status')
              .in('property_id', lote)
              .lt('check_in', checkOut)
              .gt('check_out', checkIn);
            if (error) throw error;
            return data || [];
          }));
          return resultados.flat();
        };
        const [resultadoReservas] = await Promise.allSettled([consultarReservas()]);
        const erroReservas = resultadoReservas.status === 'rejected' ? resultadoReservas.reason : null;

        if (erroReservas) {
          console.warn('Não foi possível validar todas as datas da busca.', {
            erroReservas,
          });
          setResultados(encontrados);
          setMensagem('Não foi possível confirmar a disponibilidade para essas datas. Exibimos os imóveis compatíveis com destino e hóspedes; confirme as datas na página do imóvel.');
          return;
        }

        const reservas = resultadoReservas.status === 'fulfilled'
          ? resultadoReservas.value
          : [];
        const ocupados = new Set(
          reservas
            .filter((reserva) =>
              idsEncontrados.has(reserva.property_id) &&
              !['cancelled', 'canceled', 'rejected'].includes((reserva.status || '').toLowerCase())
            )
            .map((reserva) => reserva.property_id)
        );
        encontrados = encontrados.filter((imovel) => !ocupados.has(imovel.id));
      }

      setResultados(encontrados);
    } finally {
      setBuscando(false);
    }
  };

  const buscar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    const filtroSelecionado = filtrosRapidos.find((filtro) => filtro.id === filtroRapidoAtivo);
    void executarBusca(destino, filtroSelecionado?.instantBook || false);
  };

  const aplicarFiltroRapido = (filtro: (typeof filtrosRapidos)[number]) => {
    setDestino(filtro.city);
    setFiltroRapidoAtivo(filtro.id);
    void executarBusca(filtro.city, filtro.instantBook);
  };

  const sair = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error('Erro ao encerrar sessão:', error);
      setErro('Não foi possível sair da sua conta. Tente novamente.');
    }
  };

  const whatsappSemResultado = `https://wa.me/5548991497313?text=${encodeURIComponent(
    `Olá! Não encontrei uma opção${destino.trim() ? ` em ${destino.trim()}` : ' para os filtros selecionados'}${checkIn && checkOut ? ` para as datas ${formatarDataCurta(checkIn)} a ${formatarDataCurta(checkOut)}` : ''}. Podem sugerir uma alternativa?`
  )}`;
  const textoSemResultado = destino.trim()
    ? `Não encontramos imóveis em ${destino.trim()} com estes filtros. Veja outras cidades ou peça uma sugestão à equipe.`
    : 'Não encontramos imóveis para os filtros selecionados. Veja outras cidades ou peça uma sugestão à equipe.';

  const abrirAutenticacao = async (intencao: Exclude<IntencaoAutenticacao, null>) => {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      console.error('Erro ao verificar autenticação:', error);
      setErro('Não foi possível verificar sua sessão. Tente novamente.');
      return;
    }

    if (data.session?.user) {
      setUsuarioAutenticado(true);
      if (intencao.tipo === 'reservar') {
        router.push(urlDoImovel(intencao.imovelId, checkIn, checkOut, hospedes));
      } else {
        setMensagem('A opção de salvar favoritos estará disponível em breve.');
      }
      return;
    }

    setIntencaoAutenticacao(intencao);
    setModalAutenticacaoAberto(true);
  };

  const concluirAutenticacao = () => {
    setUsuarioAutenticado(true);
    setModalAutenticacaoAberto(false);
    if (intencaoAutenticacao?.tipo === 'reservar') {
      router.push(urlDoImovel(intencaoAutenticacao.imovelId, checkIn, checkOut, hospedes));
    } else if (intencaoAutenticacao?.tipo === 'favoritar') {
      setMensagem('A opção de salvar favoritos estará disponível em breve.');
    }
    setIntencaoAutenticacao(null);
  };

  return (
    <main className="min-h-screen bg-white font-sans text-[#222222]">
      <header className="border-b border-gray-100 bg-white">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" aria-label="GoFérias - página inicial">
            <LogoGoFerias />
          </Link>
          <nav className="flex shrink-0 items-center gap-1 sm:gap-3" aria-label="Navegação principal">
            <Link
              href="/anunciar"
              aria-label="Anunciar imóvel"
              className="whitespace-nowrap rounded-full px-1.5 py-2 text-xs font-semibold text-[#155E75] hover:underline sm:px-3 sm:text-sm"
            >
              Anunciar imóvel
            </Link>
            {usuarioAutenticado ? (
              <>
                <Link href={rotaMinhaConta} className="whitespace-nowrap rounded-full bg-[#155E75] px-2.5 py-2 text-xs font-bold text-white hover:bg-[#104b5e] sm:px-4 sm:text-sm">
                  Minha conta
                </Link>
                <button
                  type="button"
                  onClick={() => void sair()}
                  className="rounded-full px-2 py-2 text-xs font-semibold text-gray-500 transition hover:bg-gray-100 hover:text-gray-900 sm:px-3 sm:text-sm"
                >
                  Sair
                </button>
              </>
            ) : (
              <>
                <Link href="#imoveis" className="rounded-full px-2 py-2 text-xs font-semibold text-gray-600 transition hover:bg-gray-100 sm:px-3 sm:text-sm">
                  Explorar
                </Link>
                <Link href="/login" className="rounded-full border border-gray-300 px-3 py-2 text-xs font-bold text-gray-800 transition hover:border-[#155E75] hover:text-[#155E75] sm:px-4 sm:text-sm">
                  Entrar
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <section className="relative overflow-hidden bg-[#f2f8f8]">
        <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 sm:py-4 lg:py-5">
          <div>
            <h1 className="text-2xl font-extrabold leading-tight tracking-tight text-[#123c49] sm:text-3xl lg:whitespace-nowrap lg:text-3xl">
              Aluguel de temporada direto com o anfitrião
            </h1>
            <p className="mt-1 text-xs leading-5 text-gray-600 sm:text-sm lg:whitespace-nowrap lg:leading-4">
              Reserve na Grande Florianópolis e região com transparência e zero taxa de intermediação para o hóspede.
            </p>

            <form onSubmit={buscar} className="mt-2 grid grid-cols-3 gap-1.5 rounded-2xl border border-gray-100 bg-white p-2 shadow-lg sm:gap-2 lg:mt-1 lg:grid-cols-4 lg:rounded-full lg:p-1.5">
              <div className="col-span-3 flex min-w-0 items-center gap-2 px-1.5 py-1 lg:col-span-1 lg:px-2">
                <label className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-500 sm:text-xs">Destino</span>
                  <input
                    type="search"
                    value={destino}
                    onChange={(event) => {
                      setDestino(event.target.value);
                      setFiltroRapidoAtivo('');
                    }}
                    placeholder="Para onde você vai?"
                    className="mt-0.5 w-full bg-transparent text-xs outline-none placeholder:text-gray-400 sm:text-sm"
                  />
                </label>
                <button
                  type="submit"
                  disabled={buscando}
                  aria-label="Buscar imóveis"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E87722] text-lg text-white transition hover:bg-[#d16617] disabled:bg-gray-300 sm:h-10 sm:w-10"
                >
                  {buscando ? '…' : '⌕'}
                </button>
              </div>
              <label className="min-w-0 border-gray-200 px-1.5 py-1 lg:border-l lg:px-2">
                <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-500 sm:text-xs">Check-in</span>
                <input
                  type="date"
                  value={checkIn}
                  onChange={(event) => setCheckIn(event.target.value)}
                  className="mt-0.5 w-full min-w-0 bg-transparent text-[11px] outline-none sm:text-sm"
                />
              </label>
              <label className="min-w-0 border-gray-200 px-1.5 py-1 lg:border-l lg:px-2">
                <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-500 sm:text-xs">Check-out</span>
                <input
                  type="date"
                  min={checkIn || undefined}
                  value={checkOut}
                  onChange={(event) => setCheckOut(event.target.value)}
                  className="mt-0.5 w-full min-w-0 bg-transparent text-[11px] outline-none sm:text-sm"
                />
              </label>
              <div className="flex min-w-0 items-center gap-1 border-gray-200 px-1.5 py-1 lg:border-l lg:px-2">
                <label className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-gray-500 sm:text-xs">Hóspedes</span>
                  <select
                    value={hospedes}
                    onChange={(event) => setHospedes(Number(event.target.value))}
                    className="mt-0.5 w-full bg-transparent text-[11px] outline-none sm:text-sm"
                  >
                    {Array.from({ length: 10 }, (_, index) => index + 1).map((quantidade) => (
                      <option key={quantidade} value={quantidade}>
                        {quantidade} {quantidade === 1 ? 'hóspede' : 'hóspedes'}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </form>
            <div className="mt-2 flex gap-1.5 overflow-x-auto whitespace-nowrap pb-1 lg:mt-1" role="group" aria-label="Filtrar por destino">
              {filtrosRapidos.map((filtro) => {
                const selecionado = filtroRapidoAtivo === filtro.id;
                return (
                  <button
                    key={filtro.id}
                    type="button"
                    aria-pressed={selecionado}
                    disabled={buscando}
                    onClick={() => aplicarFiltroRapido(filtro)}
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:cursor-wait disabled:opacity-60 sm:text-xs ${
                      selecionado
                        ? 'border-[#155E75] bg-[#155E75] text-white'
                        : 'border-[#155E75]/20 bg-white text-[#155E75] hover:bg-[#155E75]/5'
                    }`}
                  >
                    {filtro.label}
                  </button>
                );
              })}
            </div>
            {erro && <p className="mt-3 text-sm font-medium text-red-700" role="alert">{erro}</p>}
          </div>
        </div>
      </section>

      <section id="imoveis" className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-6">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-4 sm:mb-3">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.15em] text-[#E87722]">
              {resultados ? 'Sua busca' : 'Escolhas para você'}
            </p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-gray-900 sm:text-2xl">
              {resultados ? 'Imóveis encontrados' : 'Imóveis em Destaque'}
            </h2>
          </div>
          <Link href="/marketplace" className="text-sm font-bold text-[#155E75] hover:underline">
            Ver todos os imóveis →
          </Link>
        </div>

        {mensagem && <p className="mb-5 text-sm text-gray-600" role="status">{mensagem}</p>}
        {erro && imoveis.length === 0 ? (
          <p className="py-12 text-center text-sm text-red-700" role="alert">{erro}</p>
        ) : listaVisivel.length === 0 ? (
          <div className="rounded-2xl border border-cyan-100 bg-cyan-50 px-6 py-10 text-center">
            <p className="mx-auto max-w-xl text-base leading-7 text-slate-700">
              {textoSemResultado}
            </p>
            {cidadesDisponiveis.length > 0 && (
              <div className="mt-4 flex flex-wrap justify-center gap-2" aria-label="Sugestões de destinos">
                {cidadesDisponiveis.slice(0, 5).map((cidade) => (
                  <button
                    key={cidade}
                    type="button"
                    onClick={() => {
                      const filtro = filtrosRapidos.find((opcao) => opcao.city === cidade);
                      if (filtro) aplicarFiltroRapido(filtro);
                    }}
                    className="rounded-full border border-[#155E75]/30 bg-white px-3 py-1.5 text-xs font-semibold text-[#155E75] hover:bg-[#155E75]/5"
                  >
                    {cidade}
                  </button>
                ))}
              </div>
            )}
            <a
              href={whatsappSemResultado}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 inline-flex items-center justify-center rounded-full bg-emerald-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-emerald-700"
            >
              Falar com a equipe no WhatsApp
            </a>
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {listaVisivel.map((imovel) => {
              const nota = resumoAvaliacoes[imovel.id];
              const tituloImovel = limparContagemCamasDoTitulo(limparTituloImovel(imovel.title));
              return (
              <article key={imovel.id} className="group overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
                <div className="relative aspect-[16/9] overflow-hidden bg-gray-100">
                  <Link href={urlDoImovel(imovel.id, checkIn, checkOut, hospedes)} aria-label={`Ver ${tituloImovel || 'imóvel'}`}>
                    <GaleriaCard imovel={imovel} mostrarControles={false} />
                  </Link>
                  <button
                    type="button"
                    aria-label="Favoritar imóvel"
                    onClick={() => void abrirAutenticacao({ tipo: 'favoritar' })}
                    className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-xl text-gray-700 shadow transition hover:scale-105 hover:text-[#E87722]"
                  >
                    ♡
                  </button>
                </div>
                <div className="p-4">
                  {imovel.instant_book === true && (
                    <span className="mb-2 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200">
                      <span aria-hidden="true">⚡</span>
                      Reserva Instantânea
                    </span>
                  )}
                  <SeloAnfitriaoVerificado imovelId={imovel.id} />
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#155E75]">
                    {[imovel.neighborhood, imovel.city].filter(Boolean).join(', ') || 'Brasil'}
                  </p>
                  <h3 className="mt-1 line-clamp-1 text-lg font-bold text-gray-900">{tituloImovel || 'Acomodação para temporada'}</h3>
                  {nota && (
                    <p className="mt-1 text-xs font-semibold text-slate-700" aria-label={`Nota ${nota.media.toFixed(1)} de 5, baseada em ${nota.quantidade} avaliações`}>
                      <span className="text-amber-500" aria-hidden="true">★</span>{' '}
                      {nota.media.toFixed(1).replace('.', ',')} ({nota.quantidade})
                    </p>
                  )}
                  <p className="mt-1 text-sm text-gray-500">
                    {[
                      typeof imovel.bedrooms === 'number' && Number.isFinite(imovel.bedrooms) &&
                        `${imovel.bedrooms} ${formatarPlural(imovel.bedrooms, 'quarto', 'quartos')}`,
                      typeof imovel.bathrooms === 'number' && Number.isFinite(imovel.bathrooms) &&
                        `${imovel.bathrooms} ${formatarPlural(imovel.bathrooms, 'banheiro', 'banheiros')}`,
                      typeof imovel.guests === 'number' && Number.isFinite(imovel.guests) &&
                        `${imovel.guests} ${formatarPlural(imovel.guests, 'hóspede', 'hóspedes')}`,
                      typeof imovel.beds === 'number' && Number.isFinite(imovel.beds) &&
                        `${imovel.beds} ${formatarPlural(imovel.beds, 'cama', 'camas')}`,
                    ].filter(Boolean).join(' · ') || 'Confira os detalhes do imóvel'}
                  </p>
                  <div className="mt-4 flex items-end justify-between gap-3">
                    <div className="text-sm text-gray-600">
                      <p>
                        <strong className="text-base text-gray-900">
                          {formatarMoeda(Number(imovel.price_per_night) || 0)}
                        </strong>{' '}
                        / noite
                      </p>
                      <p className="text-xs text-gray-500">
                        Taxa de limpeza: {formatarMoeda(Number(imovel.cleaning_fee) || 0)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void abrirAutenticacao({ tipo: 'reservar', imovelId: imovel.id })}
                      className="rounded-full bg-[#E87722] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#d16617]"
                    >
                      Reservar
                    </button>
                  </div>
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>

      <ModalAutenticacao
        aberto={modalAutenticacaoAberto}
        aoFechar={() => {
          setModalAutenticacaoAberto(false);
          setIntencaoAutenticacao(null);
        }}
        aoAutenticar={concluirAutenticacao}
      />
    </main>
  );
}
