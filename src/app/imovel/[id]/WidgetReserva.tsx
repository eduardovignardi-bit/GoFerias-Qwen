'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { calcularDiariasPorPeriodo, type TarifaSazonal } from '@/lib/pricing';
import { formatarPlural } from '@/lib/plural';
import ModalAutenticacao from '@/components/ModalAutenticacao';

const WHATSAPP_SUPORTE = '5548991497313';

type PeriodoOcupado = {
  check_in: string;
  check_out: string;
};

type ImovelReservavel = {
  id: string;
  title?: string | null;
  owner_id?: string | null;
  instant_book?: boolean | null;
  price_per_night: number | string;
  cleaning_fee?: number | string | null;
    guests?: number | null;
};

async function notificarReserva(
    bookingId: string,
    accessToken: string
): Promise<{ whatsappUrl: string | null } | null> {
    try {
      const resposta = await fetch('/api/notificar-reserva', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ bookingId, evento: 'nova_solicitacao' }),
        keepalive: true,
        signal: AbortSignal.timeout(7000),
      });
      const dados: unknown = await resposta.json().catch(() => null);
      if (!resposta.ok) {
        console.error('Não foi possível disparar notificação da reserva:', dados);
        return null;
      }

      return {
        whatsappUrl:
          typeof dados === 'object' &&
          dados !== null &&
          'whatsappUrl' in dados &&
          typeof dados.whatsappUrl === 'string'
            ? dados.whatsappUrl
            : null,
      };
    } catch (error) {
      console.error('Falha ao solicitar notificação da reserva:', error);
      return null;
    }
}

function obterDataHojeLocal(): string {
  const agora = new Date();
  const ano = agora.getFullYear();
  const mes = String(agora.getMonth() + 1).padStart(2, '0');
  const dia = String(agora.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function formatarDataCurta(valor: string | null): string {
  const partes = valor && /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  return partes ? `${partes[3]}/${partes[2]}/${partes[1]}` : 'Selecione';
}

export default function WidgetReserva({
  imovel,
  checkInInicial,
  checkOutInicial,
  hospedesIniciais,
}: {
  imovel: ImovelReservavel;
  checkInInicial?: string;
  checkOutInicial?: string;
  hospedesIniciais?: string;
}) {
  const router = useRouter();
  const maxHospedes = Math.max(1, Number(imovel.guests) || 10);
  const [periodosOcupados, setPeriodosOcupados] = useState<PeriodoOcupado[]>([]);
  const [carregandoDisponibilidade, setCarregandoDisponibilidade] = useState(true);
  const [imovelCarregadoId, setImovelCarregadoId] = useState<string | null>(null);
  const [tentativaAtualizacao, setTentativaAtualizacao] = useState(0);
  const [erroDisponibilidade, setErroDisponibilidade] = useState('');
  const [tarifasSazonais, setTarifasSazonais] = useState<TarifaSazonal[]>([]);
  const [carregandoTarifas, setCarregandoTarifas] = useState(true);
  const [erroTarifas, setErroTarifas] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [mesAtual, setMesAtual] = useState(() => new Date());
  const [checkIn, setCheckIn] = useState<string | null>(checkInInicial ?? null);
  const [checkOut, setCheckOut] = useState<string | null>(checkOutInicial ?? null);
  const [hospedes, setHospedes] = useState(() => {
    const quantidade = Number(hospedesIniciais);
    return Number.isInteger(quantidade) && quantidade >= 1 && quantidade <= maxHospedes
      ? quantidade
      : 1;
  });
  const [reservando, setReservando] = useState(false);
  const [modalAutenticacaoAberto, setModalAutenticacaoAberto] = useState(false);

  const hojeStr = obterDataHojeLocal();

  useEffect(() => {
    let ativo = true;

    const buscarTarifasSazonais = async () => {
      setCarregandoTarifas(true);
      setErroTarifas('');
      try {
        const { data, error } = await supabase
          .from('property_seasonal_rates')
          .select('label, start_date, end_date, nightly_price')
          .eq('property_id', imovel.id)
          .order('start_date', { ascending: true });
        if (error) throw error;
        if (ativo) setTarifasSazonais(data || []);
      } catch (error) {
        console.error('Erro ao carregar tarifas sazonais da reserva:', error);
        if (ativo) setErroTarifas('Não foi possível validar as tarifas deste imóvel. Tente novamente mais tarde.');
      } finally {
        if (ativo) setCarregandoTarifas(false);
      }
    };

    const buscarDisponibilidade = async () => {
      try {
        const { data: reservasData, error: erroReservas } = await supabase
          .from('bookings')
          .select('check_in, check_out, status')
          .eq('property_id', imovel.id);

        if (erroReservas) throw erroReservas;

        const ativas = (reservasData || [])
          .filter((r) => r.status !== 'cancelled' && r.status !== 'canceled' && r.status !== 'rejected')
          .map((r) => ({ check_in: r.check_in, check_out: r.check_out }));

        if (!ativo) return;
        setPeriodosOcupados(ativas);
        setErroDisponibilidade('');
        setMensagem('');
      } catch (error) {
        if (!ativo) return;
        console.error('Erro ao carregar disponibilidade:', error);
        setErroDisponibilidade('Não foi possível carregar a disponibilidade. Tente novamente.');
      } finally {
        if (ativo) {
          setCarregandoDisponibilidade(false);
          setImovelCarregadoId(imovel.id);
        }
      }
    };

    void buscarTarifasSazonais();
    void buscarDisponibilidade();
    return () => {
      ativo = false;
    };
  }, [imovel.id, tentativaAtualizacao]);

  const recarregarDisponibilidade = () => {
    setCarregandoDisponibilidade(true);
    setErroDisponibilidade('');
    setPeriodosOcupados([]);
    setCheckIn(null);
    setCheckOut(null);
    setMensagem('');
    setTentativaAtualizacao((tentativa) => tentativa + 1);
  };

  const disponibilidadeCarregando =
    carregandoDisponibilidade || imovelCarregadoId !== imovel.id;

  const isPassado = (dataStr: string) => dataStr < hojeStr;

  const isOcupado = (dataStr: string) =>
    imovelCarregadoId === imovel.id &&
    periodosOcupados.some((p) => dataStr >= p.check_in && dataStr < p.check_out);

  const isIndisponivel = (dataStr: string) => isPassado(dataStr) || isOcupado(dataStr);

  const temConflito = (inicio: string, fim: string) =>
    imovelCarregadoId === imovel.id &&
    periodosOcupados.some((p) => inicio < p.check_out && fim > p.check_in);

  const handleDia = (dataStr: string) => {
    if (disponibilidadeCarregando || erroDisponibilidade || isIndisponivel(dataStr) || reservando) return;

    setMensagem('');
    if (!checkIn || checkOut) {
      setCheckIn(dataStr);
      setCheckOut(null);
    } else if (dataStr <= checkIn) {
      setCheckIn(dataStr);
    } else if (temConflito(checkIn, dataStr)) {
      setMensagem('O período selecionado inclui datas ocupadas. Escolha outras datas.');
    } else {
      setCheckOut(dataStr);
    }
  };

  const ano = mesAtual.getFullYear();
  const mes = mesAtual.getMonth();
  const primeiroDia = new Date(ano, mes, 1).getDay();
  const totalDias = new Date(ano, mes + 1, 0).getDate();
  const dias: Array<{ dia: number; dataStr: string } | null> = [];

  for (let i = 0; i < primeiroDia; i++) dias.push(null);
  for (let dia = 1; dia <= totalDias; dia++) {
    dias.push({
      dia,
      dataStr: `${ano}-${String(mes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`,
    });
  }

  const noites =
    checkIn && checkOut
      ? Math.round(
          (new Date(`${checkOut}T12:00:00`).getTime() -
            new Date(`${checkIn}T12:00:00`).getTime()) /
            86400000
        )
      : 0;
  const diaria = Number(imovel.price_per_night) || 0;
  const limpeza = Number(imovel.cleaning_fee) || 0;
  let calculoDiarias: ReturnType<typeof calcularDiariasPorPeriodo> | null = null;
  let erroCalculoDiarias = '';
  if (checkIn && checkOut && noites > 0 && !carregandoTarifas && !erroTarifas) {
    try {
      calculoDiarias = calcularDiariasPorPeriodo({
        checkIn,
        checkOut,
        precoBase: diaria,
        tarifasSazonais,
      });
    } catch (error) {
      erroCalculoDiarias = error instanceof Error ? error.message : 'Não foi possível calcular as diárias.';
    }
  }
  const subtotal = calculoDiarias?.totalDiarias ?? 0;
  const total = subtotal + limpeza;
  const diariaExibida = calculoDiarias && noites > 0
    ? (subtotal + limpeza) / noites
    : diaria;
  const formatarMoeda = (valor: number) =>
    valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const mensagemWhatsApp = `Olá! Tenho dúvidas sobre o imóvel "${imovel.title || 'anúncio GoFérias'}"${checkIn && checkOut ? `, para as datas ${formatarDataCurta(checkIn)} a ${formatarDataCurta(checkOut)}` : ', ainda estou escolhendo as datas'}.`;
  const linkWhatsApp = `https://wa.me/${WHATSAPP_SUPORTE}?text=${encodeURIComponent(mensagemWhatsApp)}`;

  const confirmarReserva = async () => {
    if (
      !checkIn || !checkOut || noites <= 0 ||
      disponibilidadeCarregando || erroDisponibilidade ||
      carregandoTarifas || erroTarifas || !calculoDiarias || erroCalculoDiarias
    ) return;

    if (checkIn < hojeStr) {
      setMensagem('A data de check-in não pode estar no passado.');
      return;
    }

    setReservando(true);
    setMensagem('');
    try {
      const { data: { session }, error: erroSessao } = await supabase.auth.getSession();
      if (erroSessao) throw erroSessao;
      if (!session?.user) {
        setModalAutenticacaoAberto(true);
        return;
      }
      const { data: { user }, error: erroAutenticacao } = await supabase.auth.getUser();
      if (erroAutenticacao) throw erroAutenticacao;
      if (!user) {
        setModalAutenticacaoAberto(true);
        return;
      }

      if (imovel.owner_id && user.id === imovel.owner_id) {
        setMensagem('Você não pode reservar o seu próprio imóvel. Use o painel do anfitrião para bloquear datas.');
        return;
      }

      // Garante o registro do hóspede na tabela profiles para evitar erro de chave estrangeira
      await supabase
        .from('profiles')
        .upsert({ id: user.id, email: user.email }, { onConflict: 'id' });

      // Checagem final contra reservas concorrentes
      const { data: conflitos, error: erroConflitos } = await supabase
        .from('bookings')
        .select('id, status')
        .eq('property_id', imovel.id)
        .lt('check_in', checkOut)
        .gt('check_out', checkIn);

      if (erroConflitos) throw erroConflitos;
      const conflitosAtivos = (conflitos || []).filter(
        (c) => c.status !== 'cancelled' && c.status !== 'canceled' && c.status !== 'rejected'
      );

      if (conflitosAtivos.length > 0) {
        recarregarDisponibilidade();
        setMensagem('Estas datas acabaram de ser ocupadas. Atualizamos o calendário; escolha outro período.');
        return;
      }

      if (imovel.instant_book === true) {
        const respostaReserva = await fetch('/api/reservas/instantanea', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ propertyId: imovel.id, checkIn, checkOut, guests: hospedes }),
        });
        const dadosReserva: unknown = await respostaReserva.json().catch(() => null);
        const bookingId =
          typeof dadosReserva === 'object' &&
          dadosReserva !== null &&
          'bookingId' in dadosReserva &&
          typeof dadosReserva.bookingId === 'string'
            ? dadosReserva.bookingId
            : '';
        if (!respostaReserva.ok || !bookingId) {
          const erroReserva =
            typeof dadosReserva === 'object' &&
            dadosReserva !== null &&
            'error' in dadosReserva &&
            typeof dadosReserva.error === 'string'
              ? dadosReserva.error
              : 'Não foi possível criar a reserva instantânea.';
          throw new Error(erroReserva);
        }

        await notificarReserva(bookingId, session.access_token);

        let erroPagamento = 'Não foi possível iniciar o pagamento.';
        try {
          const respostaPagamento = await fetch('/api/checkout/reserva', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bookingId, propertyId: imovel.id }),
          });
          const dadosPagamento: unknown = await respostaPagamento.json().catch(() => null);
          const checkoutUrl =
            typeof dadosPagamento === 'object' &&
            dadosPagamento !== null &&
            'init_point' in dadosPagamento &&
            typeof dadosPagamento.init_point === 'string'
              ? dadosPagamento.init_point
              : '';
          if (!respostaPagamento.ok || !checkoutUrl) {
            erroPagamento =
              typeof dadosPagamento === 'object' &&
              dadosPagamento !== null &&
              'error' in dadosPagamento &&
              typeof dadosPagamento.error === 'string'
                ? dadosPagamento.error
                : erroPagamento;
            throw new Error(erroPagamento);
          }
          window.location.href = checkoutUrl;
        } catch (error) {
          const respostaCancelamento = await fetch('/api/reservas/instantanea', {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({ bookingId }),
          }).catch(() => null);
          if (!respostaCancelamento?.ok) {
            console.error('Não foi possível cancelar a reserva instantânea sem pagamento.');
          }
          throw error;
        }
        return;
      }

      const respostaReserva = await fetch('/api/reservas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ propertyId: imovel.id, checkIn, checkOut, guests: hospedes }),
      });
      const dadosReserva: unknown = await respostaReserva.json().catch(() => null);
      const bookingId =
        typeof dadosReserva === 'object' &&
        dadosReserva !== null &&
        'bookingId' in dadosReserva &&
        typeof dadosReserva.bookingId === 'string'
          ? dadosReserva.bookingId
          : '';
      if (!respostaReserva.ok || !bookingId) {
        const erroReserva =
          typeof dadosReserva === 'object' &&
          dadosReserva !== null &&
          'error' in dadosReserva &&
          typeof dadosReserva.error === 'string'
            ? dadosReserva.error
            : 'Não foi possível solicitar a reserva.';
        throw new Error(erroReserva);
      }

      const dadosNotif = await notificarReserva(bookingId, session.access_token);
      const destinoViagens = dadosNotif?.whatsappUrl
        ? `/viagens?solicitada=1&wa=${encodeURIComponent(dadosNotif.whatsappUrl)}&bookingId=${encodeURIComponent(bookingId)}`
        : '/viagens?solicitada=1';

      router.push(destinoViagens);
    } catch (error) {
      const msg =
        error && typeof error === 'object' && 'message' in error
          ? String((error as { message: unknown }).message)
          : 'Não foi possível concluir a solicitação. Verifique a disponibilidade e tente novamente.';
      console.error('Erro ao solicitar reserva:', msg, error);
      recarregarDisponibilidade();
      setMensagem(msg);
    } finally {
      setReservando(false);
    }
  };

  const hoje = new Date();
  const podeVoltarMes =
    ano > hoje.getFullYear() || (ano === hoje.getFullYear() && mes > hoje.getMonth());

  return (
    <>
    <div className="sticky top-28 rounded-2xl border border-gray-200 bg-white p-6 shadow-xl">
      <div className="mb-4 flex items-baseline justify-between">
        <div>
          <strong className="text-2xl font-bold text-[#222222]">{formatarMoeda(diariaExibida)}</strong>
          <span className="text-sm text-gray-600">
            {checkIn && checkOut && noites > 0 ? ' média/noite com limpeza' : ' / noite'}
          </span>
        </div>
      </div>

      <div className="mb-3 flex justify-center gap-3 text-[11px]" aria-label="Legenda de disponibilidade">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded border border-emerald-400 bg-emerald-100" />
          Livre
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded border border-red-400 bg-red-100" />
          Ocupado
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2.5 w-2.5 rounded bg-[#155E75]" />
          Seleção
        </span>
      </div>

      <div className="mb-2 flex items-center justify-between rounded-xl bg-gray-50 px-3 py-1.5">
        <button
          type="button"
          aria-label="Mês anterior"
          disabled={!podeVoltarMes}
          onClick={() => setMesAtual(new Date(ano, mes - 1, 1))}
          className="rounded-lg px-2 py-1 text-sm font-bold hover:bg-gray-200 disabled:opacity-30"
        >
          ←
        </button>
        <span className="text-xs font-semibold capitalize">
          {mesAtual.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
        </span>
        <button
          type="button"
          aria-label="Próximo mês"
          onClick={() => setMesAtual(new Date(ano, mes + 1, 1))}
          className="rounded-lg px-2 py-1 text-sm font-bold hover:bg-gray-200"
        >
          →
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-gray-400">
        <span>D</span><span>S</span><span>T</span><span>Q</span><span>Q</span><span>S</span><span>S</span>
      </div>
      <div className="mb-3 grid grid-cols-7 gap-1">
        {dias.map((item, index) => {
          if (!item) return <div key={`vazio-${index}`} />;
          const passado = isPassado(item.dataStr);
          const ocupado = isOcupado(item.dataStr);
          const desabilitado = passado || ocupado;
          const selecionado =
            item.dataStr === checkIn ||
            item.dataStr === checkOut ||
            (!!checkIn && !!checkOut && item.dataStr > checkIn && item.dataStr < checkOut);

          let estilo = 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100';
          if (passado) {
            estilo = 'cursor-not-allowed border-gray-100 bg-gray-50 text-gray-300';
          } else if (ocupado) {
            estilo = 'cursor-not-allowed border-red-200 bg-red-50 text-red-500 line-through';
          } else if (selecionado) {
            estilo = 'border-[#155E75] bg-[#155E75] font-bold text-white';
          }

          return (
            <button
              key={item.dataStr}
              type="button"
              aria-label={`${item.dia}${ocupado ? ', ocupado' : passado ? ', indisponível' : ', livre'}`}
              aria-pressed={selecionado}
              disabled={desabilitado || disponibilidadeCarregando || !!erroDisponibilidade || reservando}
              onClick={() => handleDia(item.dataStr)}
              className={`rounded-lg border py-1.5 text-xs transition disabled:opacity-80 ${estilo}`}
            >
              {item.dia}
            </button>
          );
        })}
      </div>

      {disponibilidadeCarregando && (
        <p className="mb-3 text-center text-xs text-gray-500" role="status">Carregando disponibilidade...</p>
      )}
      {erroDisponibilidade && (
        <div className="mb-3 rounded-lg bg-red-50 p-3 text-xs text-red-800" role="alert">
          <p>{erroDisponibilidade}</p>
          <button type="button" onClick={recarregarDisponibilidade} className="mt-1 font-semibold underline">
            Tentar novamente
          </button>
        </div>
      )}
      {carregandoTarifas && (
        <p className="mb-3 text-center text-xs text-gray-500" role="status">Carregando tarifas por data...</p>
      )}
      {(erroTarifas || erroCalculoDiarias) && (
        <p className="mb-3 rounded-lg bg-red-50 p-3 text-xs text-red-800" role="alert">
          {erroTarifas || erroCalculoDiarias}
        </p>
      )}

      <div className="mb-3 grid grid-cols-2 overflow-hidden rounded-xl border border-gray-300 text-xs">
        <div className="border-r border-gray-300 p-2.5">
          <span className="block text-[10px] font-bold uppercase text-gray-500">Check-in</span>
          <span className="font-medium text-gray-900">{formatarDataCurta(checkIn)}</span>
        </div>
        <div className="p-2.5">
          <span className="block text-[10px] font-bold uppercase text-gray-500">Check-out</span>
          <span className="font-medium text-gray-900">{formatarDataCurta(checkOut)}</span>
        </div>
      </div>

      <div className="mb-4 rounded-xl border border-gray-300 p-2.5 text-xs">
        <label className="flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase text-gray-500">Hóspedes (máx. {maxHospedes})</span>
          <select
            value={hospedes}
            onChange={(e) => setHospedes(Number(e.target.value))}
            className="rounded-lg border border-gray-200 bg-white px-2 py-1 text-xs font-semibold text-gray-900 outline-none"
          >
            {Array.from({ length: maxHospedes }, (_, i) => i + 1).map((qtd) => (
              <option key={qtd} value={qtd}>
                {qtd} {qtd === 1 ? 'hóspede' : 'hóspedes'}
              </option>
            ))}
          </select>
        </label>
      </div>

      {mensagem && <p className="mb-3 text-sm text-red-700" role="alert">{mensagem}</p>}

      <button
        type="button"
        disabled={
          noites <= 0 || reservando || disponibilidadeCarregando || !!erroDisponibilidade ||
          carregandoTarifas || !!erroTarifas || !!erroCalculoDiarias
        }
        onClick={() => void confirmarReserva()}
        className="w-full rounded-xl bg-[#E87722] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#d16617] disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        {reservando
          ? imovel.instant_book ? 'Abrindo pagamento...' : 'Enviando solicitação...'
          : noites > 0
            ? imovel.instant_book ? 'Reservar e pagar agora' : 'Solicitar reserva'
            : 'Selecione as datas'}
      </button>
      <a
        href={linkWhatsApp}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 block w-full rounded-xl border border-emerald-600 px-4 py-3 text-center text-sm font-bold text-emerald-700 transition hover:bg-emerald-50"
      >
        Tirar dúvidas no WhatsApp
      </a>

      {noites > 0 && (
        <div className="mt-4 space-y-2 border-t border-gray-200 pt-4 text-sm text-gray-700">
          <div className="flex justify-between">
            <span>
              Diárias ({noites} {formatarPlural(noites, 'noite', 'noites')}
              {calculoDiarias && calculoDiarias.noitesEspeciais > 0
                ? `: ${calculoDiarias.noitesNormais} ${formatarPlural(calculoDiarias.noitesNormais, 'normal', 'normais')}, ${calculoDiarias.noitesEspeciais} ${formatarPlural(calculoDiarias.noitesEspeciais, 'especial', 'especiais')}`
                : ''})
            </span>
            <span>{formatarMoeda(subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>Taxa de limpeza</span>
            <span>{formatarMoeda(limpeza)}</span>
          </div>
          <div className="flex flex-col justify-between gap-1 rounded-lg bg-emerald-50 px-3 py-2 font-semibold text-emerald-800 sm:flex-row sm:gap-3">
            <span>Taxa de serviço GoFérias</span>
            <span>{formatarMoeda(0)} (Você economiza até 15%)</span>
          </div>
          <div className="flex justify-between border-t border-gray-200 pt-3 text-base font-bold text-gray-900">
            <span>Total da estadia</span>
            <span>{formatarMoeda(total)}</span>
          </div>
          {calculoDiarias && (
            <p className="text-right text-xs text-gray-500">
              Média por noite (inclui limpeza): {formatarMoeda((subtotal + limpeza) / noites)}
            </p>
          )}
          <p className="text-right text-xs text-gray-500">100% repassado ao anfitrião, sem taxas ocultas.</p>
        </div>
      )}
    </div>
    <ModalAutenticacao
      aberto={modalAutenticacaoAberto}
      aoFechar={() => setModalAutenticacaoAberto(false)}
      aoAutenticar={() => {
        setModalAutenticacaoAberto(false);
        void confirmarReserva();
      }}
    />
    </>
  );
}
