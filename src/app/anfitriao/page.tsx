'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import {
  PROPERTY_MONTHLY_PRICE,
  PARTNER_COMMISSION_RATE,
  PLATFORM_COMMISSION_RATE,
} from '@/lib/billing';
import { extrairDadosAirbnbDoTexto } from '@/lib/airbnb-text-extractor';
import ModalEditarImovel from './ModalEditarImovel';
import ModalCalendarioProprietario from './ModalCalendarioProprietario';
import ModalDivulgarImovel from './ModalDivulgarImovel';
import BotaoAtivarImovel from './BotaoAtivarImovel';
import VerificacaoAnfitriao from './VerificacaoAnfitriao';
import GaleriaCard from '../marketplace/GaleriaCard';
import LogoGoFerias from '@/components/LogoGoFerias';
import { limparContagemCamasDoTitulo, limparTituloImovel } from '@/lib/property-title';

type Imovel = {
  id: string;
  title: string;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  guests?: number | null;
  bedrooms?: number | null;
  beds?: number | null;
  bathrooms?: number | null;
  description?: string | null;
  instant_book?: boolean | null;
  price_per_night: number | string;
  cleaning_fee?: number | string | null;
  is_active: boolean;
  is_paid_slot?: boolean | null;
  plan_type?: 'free' | 'monthly_fixed' | 'commission_5' | 'admin_override' | null;
  plan_switch_pending?: boolean;
  created_at?: string | null;
  images?: unknown;
  image_url?: string | null;
  ical_url?: string | null;
  external_ical_url?: string | null;
  ical_last_synced_at?: string | null;
};

type Reserva = {
  id: string;
  property_id: string;
  guest_id?: string | null;
  check_in: string;
  check_out: string;
  nights: number | null;
  cleaning_fee: number | string | null;
  total_price: number | string | null;
  commission_rate?: number | string | null;
  status?: string | null;
  guest_phone?: string | null;
  guest_phone_number?: string | null;
  guest_telephone?: string | null;
  contact_phone?: string | null;
  phone?: string | null;
  telefone?: string | null;
  whatsapp?: string | null;
};

type AbaPainel = 'visao-geral' | 'imoveis' | 'reservas' | 'assinatura';
type FiltroReserva = 'todas' | 'confirmadas' | 'pendentes' | 'canceladas';
type ToastPainel = { mensagem: string; tipo: 'sucesso' | 'erro' | 'info' } | null;

function normalizarUrlAirbnb(valor: string): string | null {
  try {
    const url = new URL(valor);
    if (
      url.protocol !== 'https:' ||
      !['airbnb.com.br', 'www.airbnb.com.br', 'airbnb.com', 'www.airbnb.com'].includes(url.hostname.toLowerCase())
    ) {
      return null;
    }

    const id = /^\/rooms\/(\d+)(?:\/|$)/.exec(url.pathname)?.[1];
    return id ? `https://www.airbnb.com.br/rooms/${id}` : null;
  } catch {
    return null;
  }
}

const formatarMoeda = (valor: number) =>
  (() => {
    const centavos = Math.round((Number.isFinite(valor) ? valor : 0) * 100);
    const sinal = centavos < 0 ? '-' : '';
    const valorAbsoluto = Math.abs(centavos);
    const reais = Math.floor(valorAbsoluto / 100);
    const fracao = String(valorAbsoluto % 100).padStart(2, '0');
    const reaisFormatados = String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${sinal}R$ ${reaisFormatados},${fracao}`;
  })();

const taxaComissaoImovel = (imovel?: Imovel) =>
  imovel?.plan_type === 'commission_5' ? PARTNER_COMMISSION_RATE : PLATFORM_COMMISSION_RATE;

const taxaComissaoReserva = (imovel: Imovel | undefined, reserva: Reserva) => {
  const taxaGravada = Number(reserva.commission_rate);
  return reserva.commission_rate != null && Number.isFinite(taxaGravada) && taxaGravada >= 0 && taxaGravada <= 1
    ? taxaGravada
    : taxaComissaoImovel(imovel);
};

const formatarData = (valor: string) => {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!partes) return valor;
  const [, ano, mes, dia] = partes;
  const data = new Date(Date.UTC(Number(ano), Number(mes) - 1, Number(dia)));
  if (
    data.getUTCFullYear() !== Number(ano) ||
    data.getUTCMonth() !== Number(mes) - 1 ||
    data.getUTCDate() !== Number(dia)
  ) {
    return valor;
  }
  return `${dia}/${mes}/${ano}`;
};

const diasEntreDatas = (inicio: string, fim: string) => {
  const obterTimestampUtc = (valor: string) => {
    const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
    if (!partes) return Number.NaN;
    return Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]));
  };
  const diferenca = obterTimestampUtc(fim) - obterTimestampUtc(inicio);
  return Number.isFinite(diferenca) ? Math.round(diferenca / 86400000) : 0;
};

function statusReserva(reserva: Reserva) {
  const status = reserva.status?.toLowerCase();
  if (status === 'paid' || status === 'approved' || status === 'confirmed') {
    return { categoria: 'confirmadas' as const, rotulo: 'Confirmada' };
  }
  if (status === 'pending') return { categoria: 'pendentes' as const, rotulo: 'Pendente' };
  if (status === 'cancelled' || status === 'canceled' || status === 'rejected') {
    return { categoria: 'canceladas' as const, rotulo: 'Cancelada' };
  }
  if (status === 'blocked' || status === 'blocked_ical') {
    return { categoria: 'bloqueadas' as const, rotulo: 'Bloqueio' };
  }
  return { categoria: 'outras' as const, rotulo: 'Não informado' };
}

function telefoneDaReserva(reserva: Reserva) {
  return (
    reserva.guest_phone ||
    reserva.guest_phone_number ||
    reserva.guest_telephone ||
    reserva.contact_phone ||
    reserva.phone ||
    reserva.telefone ||
    reserva.whatsapp ||
    ''
  );
}

function linkWhatsApp(reserva: Reserva, tituloImovel: string, nomeHospede?: string) {
  const telefone = telefoneDaReserva(reserva).replace(/\D/g, '');
  const numero = telefone.length < 10 || telefone.length > 15
    ? ''
    : telefone.startsWith('55')
      ? telefone
      : `55${telefone}`;
  const nome = nomeHospede || 'Olá';
  const aprovada = ['approved', 'confirmed', 'paid'].includes(
    String(reserva.status || '').toLowerCase()
  );
  const mensagem = aprovada
    ? `Olá ${nome}! Sua reserva no ${tituloImovel} de ${formatarData(reserva.check_in)} a ${formatarData(reserva.check_out)} foi aprovada no GoFérias. Acesse https://www.goferias.com.br/viagens para concluir o pagamento.`
    : `Olá ${nome}! Recebemos sua solicitação de reserva no ${tituloImovel} de ${formatarData(reserva.check_in)} a ${formatarData(reserva.check_out)}. Em breve confirmaremos a disponibilidade pelo painel do GoFérias.`;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}

function IconePainel({
  nome,
  className = 'h-5 w-5',
}: {
  nome: 'chart' | 'calendar' | 'wallet' | 'home' | 'camera' | 'external' | 'edit' | 'whatsapp' | 'plus' | 'sparkles';
  className?: string;
}) {
  const propriedades = {
    className,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
  };

  switch (nome) {
    case 'chart':
      return <svg {...propriedades}><path d="M4 19V5M4 19h16M8 15l3-4 3 2 5-7" /></svg>;
    case 'calendar':
      return <svg {...propriedades}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>;
    case 'wallet':
      return <svg {...propriedades}><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 9h18M16 14h2" /></svg>;
    case 'home':
      return <svg {...propriedades}><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1z" /></svg>;
    case 'camera':
      return <svg {...propriedades}><path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Z" /><circle cx="12" cy="13" r="3" /></svg>;
    case 'external':
      return <svg {...propriedades}><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></svg>;
    case 'edit':
      return <svg {...propriedades}><path d="m14 5 5 5M4 20l4.5-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z" /></svg>;
    case 'whatsapp':
      return <svg {...propriedades}><path d="M20 11.5a8.4 8.4 0 0 1-12.4 7.4L4 20l1.2-3.5A8.4 8.4 0 1 1 20 11.5Z" /><path d="M9 8.5c.3 2.1 2 3.8 4.1 4.2l1-1 2 1c-.2 1.4-1.2 2.2-2.6 2.1-3.2-.3-6-3.1-6.2-6.3-.1-1.4.7-2.4 2.1-2.6l1 2-1.4.6" /></svg>;
    case 'plus':
      return <svg {...propriedades}><path d="M12 5v14M5 12h14" /></svg>;
    case 'sparkles':
      return <svg {...propriedades}><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z" /></svg>;
  }
}

export default function AreaAnfitriao() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [nomeAnfitriao, setNomeAnfitriao] = useState('');
  const [emailAnfitriao, setEmailAnfitriao] = useState('');
  const [urlAirbnb, setUrlAirbnb] = useState('');
  const [textoManual, setTextoManual] = useState('');
  const [mostrarTextoManual, setMostrarTextoManual] = useState(false);
  const [imoveis, setImoveis] = useState<Imovel[]>([]);
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [emailsHospedes, setEmailsHospedes] = useState<Record<string, string>>({});
  const [whatsappsHospedes, setWhatsappsHospedes] = useState<Record<string, string>>({});
  const [abaAtiva, setAbaAtiva] = useState<AbaPainel>('visao-geral');
  const [carregandoDados, setCarregandoDados] = useState(true);
  const [verificandoSessao, setVerificandoSessao] = useState(true);
  const [carregandoImportacao, setCarregandoImportacao] = useState(false);
  const [erroDados, setErroDados] = useState('');
  const [solicitacaoAtualizacao, setSolicitacaoAtualizacao] = useState(0);
  const [imovelEditando, setImovelEditando] = useState<Imovel | null>(null);
  const [imovelDivulgando, setImovelDivulgando] = useState<{
    imovel: Imovel;
    origem: string;
  } | null>(null);
  const [criandoImovel, setCriandoImovel] = useState(false);
  const [imovelCalendario, setImovelCalendario] = useState<Imovel | null>(null);
  const [filtroReserva, setFiltroReserva] = useState<FiltroReserva>('todas');
  const [reservaExpandida, setReservaExpandida] = useState<string | null>(null);
  const [imoveisAtualizando, setImoveisAtualizando] = useState<Record<string, boolean>>({});
  const [imovelExcluindoId, setImovelExcluindoId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastPainel>(null);
  const [respondendoId, setRespondendoId] = useState<string | null>(null);
  const [dataReferencia, setDataReferencia] = useState<number | null>(null);
  const [montado, setMontado] = useState(false);
  const dadosManuaisDetectados = useMemo(
    () => extrairDadosAirbnbDoTexto(textoManual),
    [textoManual]
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setMontado(true);
      setDataReferencia(Date.now());
    }, 0);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    let ativo = true;

    const carregarDadosUsuario = async () => {
      try {
        const { data: { session }, error: erroSessao } = await supabase.auth.getSession();
        if (erroSessao) throw erroSessao;
        if (!ativo) return;
        if (!session?.user) {
          setUserId(null);
          router.replace('/login?redirect=/anfitriao');
          return;
        }

        const { user } = session;
        setUserId(user.id);
        setVerificandoSessao(false);
        const nomeDoPerfil =
          typeof user.user_metadata?.full_name === 'string'
            ? user.user_metadata.full_name
            : typeof user.user_metadata?.name === 'string'
              ? user.user_metadata.name
              : '';
        setEmailAnfitriao(user.email || '');
        setNomeAnfitriao(nomeDoPerfil || user.email?.split('@')[0] || 'anfitrião');
        const { data: dadosImoveis, error: erroImoveis } = await supabase
          .from('properties')
          .select('id, title, neighborhood, city, state, guests, bedrooms, beds, bathrooms, description, instant_book, price_per_night, cleaning_fee, is_active, is_paid_slot, plan_type, created_at, images, image_url')
          .eq('owner_id', user.id)
          .order('created_at', { ascending: false });

        if (erroImoveis) throw erroImoveis;
        if (!ativo) return;

        const dadosImoveisBrutos = dadosImoveis || [];
        let idsImoveisAguardandoPagamento = new Set<string>();
        if (dadosImoveisBrutos.length > 0) {
          const respostaStatusPlanos = await fetch('/api/anfitriao/status-planos', {
            headers: { Authorization: `Bearer ${session.access_token}` },
            cache: 'no-store',
          });
          const statusPlanos = await respostaStatusPlanos.json();
          if (!respostaStatusPlanos.ok) {
            throw new Error(statusPlanos.error || 'Não foi possível carregar o status dos planos.');
          }
          if (!Array.isArray(statusPlanos.pendingPropertyIds)) {
            throw new Error('Resposta inválida ao carregar o status dos planos.');
          }
          idsImoveisAguardandoPagamento = new Set(
            statusPlanos.pendingPropertyIds.filter((id: unknown): id is string => typeof id === 'string')
          );
        }

        const listaImoveis = dadosImoveisBrutos.map((imovel) => ({
          ...imovel,
          plan_switch_pending: idsImoveisAguardandoPagamento.has(imovel.id),
        })) as Imovel[];
        setImoveis(listaImoveis);
        setErroDados('');

        if (listaImoveis.length === 0) {
          setReservas([]);
          setEmailsHospedes({});
          setWhatsappsHospedes({});
          return;
        }

        const { data: dadosReservas, error: erroReservas } = await supabase
          .from('bookings')
          .select('*')
          .in('property_id', listaImoveis.map((imovel) => imovel.id))
          .order('check_in', { ascending: false });

        if (erroReservas) throw erroReservas;
        if (!ativo) return;

        const listaReservas = (dadosReservas || []) as Reserva[];
        setReservas(listaReservas);

        const idsHospedes = Array.from(
          new Set(listaReservas.map((reserva) => reserva.guest_id).filter((id): id is string => !!id))
        );
        if (idsHospedes.length > 0) {
          const { data: perfis, error: erroPerfis } = await supabase
            .from('profiles')
            .select('id, email, whatsapp')
            .in('id', idsHospedes);

          if (erroPerfis) {
            console.error('Erro ao carregar identificação dos hóspedes:', erroPerfis);
            setEmailsHospedes({});
            setWhatsappsHospedes({});
          } else if (ativo) {
            setEmailsHospedes(
              Object.fromEntries(
                (perfis || [])
                  .filter((perfil) => perfil.email)
                  .map((perfil) => [perfil.id, perfil.email as string])
              )
            );
            setWhatsappsHospedes(
              Object.fromEntries(
                (perfis || [])
                  .filter((perfil) => perfil.whatsapp)
                  .map((perfil) => [perfil.id, String(perfil.whatsapp)])
              )
            );
          }
        } else {
          setEmailsHospedes({});
          setWhatsappsHospedes({});
        }
      } catch (error) {
        if (!ativo) return;
        console.error('Erro ao carregar painel do anfitrião:', error);
        setErroDados('Não foi possível carregar seus anúncios e reservas. Tente novamente.');
      } finally {
        if (ativo) {
          setVerificandoSessao(false);
          setCarregandoDados(false);
        }
      }
    };

    void carregarDadosUsuario();
    return () => {
      ativo = false;
    };
  }, [router, solicitacaoAtualizacao]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('pagamento') === 'retorno') {
      const timeout = window.setTimeout(() => {
        setToast({
          mensagem: 'Retorno da assinatura recebido. A ativação será confirmada após validação pelo Mercado Pago.',
          tipo: 'info',
        });
      }, 0);
      window.history.replaceState({}, '', '/anfitriao');
      return () => window.clearTimeout(timeout);
    }
  }, []);

  const recarregarDadosUsuario = () => {
    setVerificandoSessao(true);
    setCarregandoDados(true);
    setErroDados('');
    setReservas([]);
    setSolicitacaoAtualizacao((atualizacao) => atualizacao + 1);
  };

  const salvarImovelConcluido = () => {
    setToast({ mensagem: 'Alterações do imóvel salvas com sucesso.', tipo: 'sucesso' });
    recarregarDadosUsuario();
  };
  const responderSolicitacaoReserva = async (reservaId: string, decisao: 'approved' | 'cancelled') => {
    if (respondendoId) return;
    setRespondendoId(reservaId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setToast({ mensagem: 'Sua sessão expirou. Entre novamente.', tipo: 'erro' });
        return;
      }

      const resp = await fetch('/api/anfitriao/responder-reserva', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ reservaId, decisao }),
      });

      const dados = await resp.json();
      if (!resp.ok) {
        throw new Error(dados.error || 'Falha ao atualizar solicitação no banco.');
      }

      setReservas((atuais) =>
        atuais.map((r) => (r.id === reservaId ? { ...r, status: decisao } : r))
      );

      setToast({
        mensagem:
          decisao === 'approved'
            ? 'Reserva aprovada! O botão de pagamento já foi liberado na tela do hóspede.'
            : 'Solicitação de reserva recusada.',
        tipo: decisao === 'approved' ? 'sucesso' : 'info',
      });
    } catch (error) {
      setToast({
        mensagem: error instanceof Error ? error.message : 'Erro ao atualizar solicitação.',
        tipo: 'erro',
      });
    } finally {
      setRespondendoId(null);
    }
  };

  const alterarStatusImovel = async (imovel: Imovel) => {
    if (!userId || !imovel.is_active || imoveisAtualizando[imovel.id]) return;

    setImoveisAtualizando((atualizando) => ({ ...atualizando, [imovel.id]: true }));
    try {
      const { data, error } = await supabase
        .from('properties')
        .update({ is_active: false })
        .eq('id', imovel.id)
        .eq('owner_id', userId)
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (!data) throw new Error('O anúncio não foi encontrado ou não pertence à sua conta.');

      setImoveis((atuais) =>
        atuais.map((item) =>
          item.id === imovel.id
            ? { ...item, is_active: false }
            : item
        )
      );
      setToast({
        mensagem: 'Anúncio pausado.',
        tipo: 'sucesso',
      });
    } catch (error) {
      console.error('Erro ao alterar status do imóvel:', error);
      setToast({ mensagem: 'Não foi possível alterar o status do anúncio. Tente novamente.', tipo: 'erro' });
    } finally {
      setImoveisAtualizando((atualizando) => ({ ...atualizando, [imovel.id]: false }));
    }
  };

  const excluirImovel = async (imovel: Imovel) => {
    if (imovelExcluindoId) return;
    const confirmado = window.confirm(
      'Tem certeza que deseja excluir este imóvel permanentemente? Esta ação não pode ser desfeita.\n\nAs reservas vinculadas também serão removidas caso existam.'
    );
    if (!confirmado) return;

    setImovelExcluindoId(imovel.id);
    try {
      const { data: { session }, error: erroSessao } = await supabase.auth.getSession();
      if (erroSessao) throw erroSessao;
      if (!session?.user) throw new Error('Sua sessão expirou. Entre novamente para excluir o imóvel.');

      const usuarioEhAdmin =
        session.user.email?.toLowerCase().trim() === 'eduardovignardi@gmail.com';
      if (!usuarioEhAdmin && session.user.id !== userId) {
        throw new Error('Você não tem permissão para excluir este imóvel.');
      }

      const excluirRegistroImovel = () => {
        let consulta = supabase.from('properties').delete().eq('id', imovel.id);
        if (!usuarioEhAdmin) consulta = consulta.eq('owner_id', session.user.id);
        return consulta.select('id').maybeSingle();
      };

      let { data, error } = await excluirRegistroImovel();
      if (error?.code === '23503') {
        const { error: erroReservas } = await supabase
          .from('bookings')
          .delete()
          .eq('property_id', imovel.id);
        if (erroReservas) {
          throw new Error(
            'Não foi possível remover as reservas vinculadas. Verifique a política de DELETE da tabela bookings no Supabase.'
          );
        }
        ({ data, error } = await excluirRegistroImovel());
      }

      if (error) throw error;
      if (!data) {
        throw new Error('Imóvel não encontrado ou a política de acesso do Supabase bloqueou a exclusão.');
      }

      setImoveis((atuais) => atuais.filter((item) => item.id !== imovel.id));
      setReservas((atuais) => atuais.filter((reserva) => reserva.property_id !== imovel.id));
      setImovelEditando((atual) => (atual?.id === imovel.id ? null : atual));
      setImovelCalendario((atual) => (atual?.id === imovel.id ? null : atual));
      setToast({ mensagem: 'Imóvel excluído com sucesso.', tipo: 'sucesso' });
    } catch (error) {
      console.error('Erro ao excluir imóvel:', error);
      setToast({
        mensagem: error instanceof Error ? error.message : 'Não foi possível excluir o imóvel. Tente novamente.',
        tipo: 'erro',
      });
    } finally {
      setImovelExcluindoId(null);
    }
  };

  const handleImportar = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCarregandoImportacao(true);

    try {
      const { data: { session }, error: erroSessao } = await supabase.auth.getSession();
      if (erroSessao) throw erroSessao;
      if (!session) {
        window.alert('Sua sessão expirou. Entre novamente para importar um anúncio.');
        return;
      }

      const urlNormalizada = normalizarUrlAirbnb(urlAirbnb);
      if (!urlNormalizada) {
        window.alert('Informe uma URL HTTPS válida de um anúncio Airbnb (/rooms/...).');
        return;
      }
      setUrlAirbnb(urlNormalizada);

      const response = await fetch('/api/importar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ url: urlNormalizada, textoManual }),
      });
      const data = await response.json();

      if (data.bloqueioAirbnb || response.status === 422) {
        setMostrarTextoManual(true);
        window.alert(data.error);
        return;
      }
      if (!response.ok) {
        window.alert(data.error || 'Erro ao importar.');
        return;
      }

      if (data.precisaAtivar) {
        setToast({ mensagem: 'Anúncio salvo como rascunho. Escolha o Plano Parceiro (5% por reserva) ou o Plano Mensal (R$ 69,96/mês) para publicá-lo.', tipo: 'info' });
      } else {
        setToast({ mensagem: 'Anúncio importado. Escolha um plano para ativá-lo.', tipo: 'info' });
      }

      setUrlAirbnb('');
      setTextoManual('');
      setMostrarTextoManual(false);
      setAbaAtiva('imoveis');
      recarregarDadosUsuario();
    } catch (error) {
      console.error('Erro ao importar anúncio:', error);
      setToast({ mensagem: 'Erro de conexão ao importar o anúncio.', tipo: 'erro' });
    } finally {
      setCarregandoImportacao(false);
    }
  };

  const imoveisAtivos = imoveis.filter((imovel) => imovel.is_active);
  const imoveisPendentesAtivacao = imoveis.filter(
    (imovel) => !imovel.is_active && !imovel.plan_switch_pending
  );
  const imoveisAguardandoPagamento = imoveis.filter((imovel) => imovel.plan_switch_pending);
  const quantidadeImoveisParceiros = imoveisAtivos.filter(
    (imovel) => imovel.plan_type === 'commission_5'
  ).length;
  const quantidadeImoveisMensais = imoveisAtivos.filter(
    (imovel) =>
      imovel.plan_type === 'monthly_fixed' ||
      (!imovel.plan_type && imovel.is_paid_slot === true)
  ).length;
  const mensalidadeAtual = quantidadeImoveisMensais * PROPERTY_MONTHLY_PRICE;

  const resumoFinanceiro = useMemo(() => {
    const reservasValidas = reservas.filter(
      (reserva) => statusReserva(reserva).categoria === 'confirmadas'
    );
    const totalBruto = reservasValidas.reduce(
      (soma, reserva) => soma + (Number(reserva.total_price) || 0),
      0
    );
    const taxaLimpeza = reservasValidas.reduce(
      (soma, reserva) => soma + (Number(reserva.cleaning_fee) || 0),
      0
    );
    const comissao = reservasValidas.reduce((soma, reserva) => {
      const diariaReserva = Math.max(
        (Number(reserva.total_price) || 0) - (Number(reserva.cleaning_fee) || 0),
        0
      );
      const imovel = imoveis.find((item) => item.id === reserva.property_id);
      return soma + diariaReserva * taxaComissaoReserva(imovel, reserva);
    }, 0);

    return {
      totalBruto,
      taxaLimpeza,
      comissao,
      repasse: totalBruto - comissao,
    };
  }, [imoveis, reservas]);

  const indicadores = useMemo(() => {
    if (dataReferencia === null) {
      return {
        taxaOcupacao: 0,
        receitaLiquidaMes: 0,
        proximoRepasse: 0,
        dataProximoRepasse: '',
      };
    }

    const agora = new Date(dataReferencia);
    const inicioMes = new Date(agora.getFullYear(), agora.getMonth(), 1);
    const inicioProximoMes = new Date(agora.getFullYear(), agora.getMonth() + 1, 1);
    const inicioMesIso = `${inicioMes.getFullYear()}-${String(inicioMes.getMonth() + 1).padStart(2, '0')}-01`;
    const inicioProximoMesIso = `${inicioProximoMes.getFullYear()}-${String(inicioProximoMes.getMonth() + 1).padStart(2, '0')}-01`;
    const diasNoMes = new Date(agora.getFullYear(), agora.getMonth() + 1, 0).getDate();
    const reservasValidas = reservas.filter(
      (reserva) => statusReserva(reserva).categoria === 'confirmadas'
    );
    const idsImoveisAtivos = new Set(
      imoveis.filter((imovel) => imovel.is_active).map((imovel) => imovel.id)
    );
    const noitesOcupadas = reservasValidas
      .filter((reserva) => idsImoveisAtivos.has(reserva.property_id))
      .reduce((total, reserva) => {
        const inicio = reserva.check_in > inicioMesIso ? reserva.check_in : inicioMesIso;
        const fim = reserva.check_out < inicioProximoMesIso ? reserva.check_out : inicioProximoMesIso;
        if (fim <= inicio) return total;
        return total + Math.max(diasEntreDatas(inicio, fim), 0);
      }, 0);
    const noitesDisponiveis = idsImoveisAtivos.size * diasNoMes;
    const reservasDoMes = reservasValidas.filter(
      (reserva) => reserva.check_in >= inicioMesIso && reserva.check_in < inicioProximoMesIso
    );
    const receitaLiquidaMes = reservasDoMes.reduce((total, reserva) => {
      const bruto = Number(reserva.total_price) || 0;
      const diarias = Math.max(bruto - (Number(reserva.cleaning_fee) || 0), 0);
      const imovel = imoveis.find((item) => item.id === reserva.property_id);
      return total + bruto - diarias * taxaComissaoReserva(imovel, reserva);
    }, 0);
    const hojeIso = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
    const proximaReserva = reservasValidas
      .filter(
        (reserva) =>
          statusReserva(reserva).categoria === 'confirmadas' && reserva.check_in >= hojeIso
      )
      .sort((a, b) => a.check_in.localeCompare(b.check_in))[0];
    const proximoRepasse = proximaReserva
      ? (() => {
          const bruto = Number(proximaReserva.total_price) || 0;
          const diarias = Math.max(bruto - (Number(proximaReserva.cleaning_fee) || 0), 0);
          const imovel = imoveis.find((item) => item.id === proximaReserva.property_id);
          return bruto - diarias * taxaComissaoReserva(imovel, proximaReserva);
        })()
      : 0;

    return {
      taxaOcupacao: noitesDisponiveis
        ? Math.min(Math.round((noitesOcupadas / noitesDisponiveis) * 100), 100)
        : 0,
      receitaLiquidaMes,
      proximoRepasse,
      dataProximoRepasse: proximaReserva?.check_in || '',
    };
  }, [dataReferencia, imoveis, reservas]);

  const reservasRecentes = [...reservas]
    .filter((reserva) => statusReserva(reserva).categoria !== 'bloqueadas')
    .slice(0, 5);

  const reservasFiltradas = reservas
    .filter((reserva) => statusReserva(reserva).categoria !== 'bloqueadas')
    .filter((reserva) => filtroReserva === 'todas' || statusReserva(reserva).categoria === filtroReserva);

  const renderTabelaReservas = (lista: Reserva[]) => (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {lista.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-[#155E75]" aria-hidden="true">
            <IconePainel nome="calendar" />
          </span>
          <h3 className="font-semibold text-slate-900">
            {reservas.length === 0 ? 'Sua próxima reserva começa aqui' : 'Nenhuma reserva neste filtro'}
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            {reservas.length === 0
              ? 'Quando um hóspede reservar seu espaço, os detalhes aparecerão neste extrato.'
              : 'Tente outra opção para consultar suas reservas.'}
          </p>
          {reservas.length === 0 && (
            <button
              type="button"
            onClick={() => {
             setAbaAtiva('imoveis');
             setCriandoImovel(true);
           }}
              className="mt-5 rounded-xl bg-[#155E75] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#104b5e]"
            >
              Gerenciar meus imóveis
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th scope="col" className="px-5 py-4">Hóspede / imóvel</th>
                <th scope="col" className="px-5 py-4">Check-in / check-out</th>
                <th scope="col" className="px-5 py-4 text-right">Diárias</th>
                <th scope="col" className="px-5 py-4 text-right">Taxa de limpeza</th>
                <th scope="col" className="px-5 py-4 text-right">Comissão</th>
                <th scope="col" className="px-5 py-4 text-right">Repasse líquido</th>
                <th scope="col" className="px-5 py-4">Status / detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lista.map((reserva) => {
                const imovel = imoveis.find((item) => item.id === reserva.property_id);
                const limpeza = Number(reserva.cleaning_fee) || 0;
                const bruto = Number(reserva.total_price) || 0;
                const diarias = Math.max(bruto - limpeza, 0);
                const taxaComissao = taxaComissaoReserva(imovel, reserva);
                const comissao = diarias * taxaComissao;
                const noites = reserva.nights ?? Math.max(
                  diasEntreDatas(reserva.check_in, reserva.check_out),
                  0
                );
                const status = statusReserva(reserva);
                const statusPagamento = status.rotulo;
                const statusClass =
                  status.categoria === 'confirmadas'
                    ? 'bg-emerald-50 text-emerald-700'
                    : status.categoria === 'pendentes'
                      ? 'bg-amber-50 text-amber-700'
                      : status.categoria === 'canceladas'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-slate-100 text-slate-600';
                const telefone = linkWhatsApp(
                  {
                    ...reserva,
                    whatsapp: telefoneDaReserva(reserva) ||
                      (reserva.guest_id ? whatsappsHospedes[reserva.guest_id] : ''),
                  },
                  imovel?.title || 'seu imóvel',
                  reserva.guest_id
                    ? emailsHospedes[reserva.guest_id]?.split('@')[0]
                    : undefined
                );
                const expandida = reservaExpandida === reserva.id;

                return (
                  <Fragment key={reserva.id}>
                  <tr className="align-top text-slate-700">
                    <td className="px-5 py-4">
                      <button
                        type="button"
                        aria-expanded={expandida}
                        onClick={() => setReservaExpandida(expandida ? null : reserva.id)}
                        className="text-left"
                      >
                        <span className="block font-semibold text-slate-900">
                          {reserva.guest_id
                            ? emailsHospedes[reserva.guest_id] || `Hóspede ${reserva.guest_id.slice(0, 8)}`
                            : 'Hóspede não identificado'}
                        </span>
                        <span className="mt-1 block text-xs font-medium text-[#155E75]">
                          {expandida ? 'Ocultar detalhes' : 'Ver detalhes'}
                        </span>
                      </button>
                      <p className="mt-1 max-w-[220px] truncate text-xs text-slate-500">
                        {imovel?.title || 'Imóvel indisponível'}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-xs leading-5">
                      <span className="block">{formatarData(reserva.check_in)}</span>
                      <span className="block text-slate-500">{formatarData(reserva.check_out)}</span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">
                      <strong className="block font-semibold text-slate-900">{formatarMoeda(diarias)}</strong>
                      <span className="text-xs text-slate-500">{noites} {noites === 1 ? 'diária' : 'diárias'}</span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">{formatarMoeda(limpeza)}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-right">{formatarMoeda(comissao)}</td>
                    <td className="whitespace-nowrap px-5 py-4 text-right font-semibold text-slate-900">
                      {formatarMoeda(bruto - comissao)}
                    </td>
                    <td className="px-5 py-4">
                      <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass}`}>
                        {statusPagamento}
                      </span>
                    </td>
                  </tr>
                  {expandida && (
                    <tr key={`${reserva.id}-detalhes`} className="bg-slate-50/80">
                      <td colSpan={7} className="px-5 py-5">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-sm font-semibold text-slate-900">Detalhes da reserva</p>
                            <p className="mt-1 text-xs leading-5 text-slate-600">
                              {noites} {noites === 1 ? 'diária' : 'diárias'} · {formatarData(reserva.check_in)} a {formatarData(reserva.check_out)}
                              {' · '}Limpeza repassada integralmente ({formatarMoeda(limpeza)}); comissão de {Math.round(taxaComissao * 100)}% somente sobre diárias ({formatarMoeda(comissao)}).
                            </p>
                          </div>
                          <a
                            href={telefone}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
                          >
                            <IconePainel nome="whatsapp" className="h-4 w-4" />
                            Avisar hóspede no WhatsApp
                          </a>
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const renderPlano = (mostrarAcao = true) => {
    const imovelPendente = imoveisPendentesAtivacao[0];

    return (
      <section aria-labelledby="plano-titulo" className="overflow-hidden rounded-3xl border border-cyan-100 bg-white shadow-sm">
        <div className="grid gap-8 bg-gradient-to-br from-cyan-50 via-white to-white p-6 sm:p-8 lg:grid-cols-[1fr_auto] lg:items-center">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-cyan-800">Meu plano / assinatura</p>
            <h2 id="plano-titulo" className="mt-2 text-2xl font-bold tracking-tight text-slate-950">
              Seus espaços, com cobrança transparente
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Cada imóvel anunciado deve escolher uma modalidade: Plano Parceiro, sem mensalidade e com 5% sobre as diárias, ou Plano Mensal de{' '}
              {formatarMoeda(PROPERTY_MONTHLY_PRICE)} por imóvel, sem comissão.
            </p>
          </div>
          <div className="rounded-2xl border border-cyan-100 bg-white px-5 py-4 shadow-sm lg:min-w-56">
            <span className="text-sm font-medium text-slate-500">Mensalidade atual</span>
            {carregandoDados ? (
              <div className="mt-2 h-8 w-36 animate-pulse rounded-lg bg-slate-100" />
            ) : (
              <p className="mt-1 text-3xl font-bold tracking-tight text-slate-950">{formatarMoeda(mensalidadeAtual)}</p>
            )}
            <p className="mt-1 text-xs text-slate-500">por mês, conforme imóveis ativos</p>
          </div>
        </div>

        <div className="grid divide-y divide-slate-100 border-t border-slate-100 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="px-6 py-5">
            <span className="text-xs font-medium text-slate-500">Imóveis ativos</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {carregandoDados ? '—' : imoveisAtivos.length}
            </p>
          </div>
          <div className="px-6 py-5">
            <span className="text-xs font-medium text-slate-500">Plano mensal</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {carregandoDados ? '—' : quantidadeImoveisMensais}
            </p>
          </div>
          <div className="px-6 py-5">
            <span className="text-xs font-medium text-slate-500">Plano parceiro · 5%</span>
            <p className="mt-1 text-2xl font-bold text-slate-900">
              {carregandoDados ? '—' : quantidadeImoveisParceiros}
            </p>
          </div>
          {mostrarAcao && <div className="flex items-center px-6 py-5">
            {carregandoDados ? (
              <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
            ) : imovelPendente ? (
              <BotaoAtivarImovel imovel={imovelPendente} onActivated={recarregarDadosUsuario} />
            ) : (
              <button
                type="button"
                onClick={() => setAbaAtiva('imoveis')}
                className="w-full rounded-xl bg-[#155E75] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#104b5e]"
              >
                {imoveisAtivos.length === 0 ? 'Ativar imóvel' : 'Adicionar imóvel'}
              </button>
            )}
          </div>}
        </div>
        {imoveisPendentesAtivacao.length > 0 && !carregandoDados && (
          <p className="border-t border-slate-100 px-6 py-3 text-xs text-amber-800">
            {imoveisPendentesAtivacao.length} imóvel(is) aguardando escolha de plano.
          </p>
        )}
        {imoveisAguardandoPagamento.length > 0 && !carregandoDados && (
          <p className="border-t border-slate-100 px-6 py-3 text-xs text-amber-800">
            {imoveisAguardandoPagamento.length} imóvel(is) com Plano Mensal aguardando confirmação do Mercado Pago.
          </p>
        )}
      </section>
    );
  };

  const abas: Array<{ id: AbaPainel; label: string }> = [
    { id: 'visao-geral', label: 'Visão Geral / Financeiro' },
    { id: 'imoveis', label: 'Meus Imóveis' },
    { id: 'reservas', label: 'Reservas' },
    { id: 'assinatura', label: 'Assinatura' },
  ];

  if (verificandoSessao || !userId) {
    return <div className="p-8 text-center">Verificando acesso...</div>;
  }

  return (
    <div className="min-h-screen bg-slate-50 font-sans text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <LogoGoFerias subtitulo="Modo Anfitrião" />
          <nav className="flex items-center gap-2 sm:gap-4" aria-label="Navegação do anfitrião">
            <Link
              href="/marketplace"
              className="rounded-full px-3 py-2 text-xs font-semibold text-[#155E75] transition hover:bg-slate-100 sm:px-4 sm:text-sm"
            >
              Mudar para viajante
            </Link>
            {emailAnfitriao.toLowerCase().trim() === ((process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').toLowerCase() || 'eduardovignardi@gmail.com') && (
              <Link
                href="/admin/importar"
                className="rounded-full bg-[#E87722]/10 px-3 py-2 text-xs font-semibold text-[#b34e0d] transition hover:bg-[#E87722]/20 sm:px-4 sm:text-sm"
              >
                Painel Admin
              </Link>
            )}
            {emailAnfitriao.toLowerCase().trim() === ((process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').toLowerCase() || 'eduardovignardi@gmail.com') && (
              <Link
                href="/admin/verificacoes"
                className="rounded-full bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 sm:px-4 sm:text-sm"
              >
                Verificações
              </Link>
            )}
            <button
              type="button"
              onClick={async () => {
                const { error } = await supabase.auth.signOut();
                if (error) {
                  console.error('Erro ao encerrar sessão:', error);
                  window.alert('Não foi possível sair agora. Tente novamente.');
                  return;
                }
                router.push('/');
              }}
              className="rounded-full px-3 py-2 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 sm:px-4 sm:text-sm"
            >
              Sair
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
        <section className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.16em] text-[#E87722]">
              Painel do anfitrião
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">
              Olá, {montado && nomeAnfitriao ? nomeAnfitriao : 'anfitrião'}
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Gerencie seus anúncios, acompanhe reservas e veja seus repasses.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
              {montado && emailAnfitriao && <span>{emailAnfitriao}</span>}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {montado && userId ? 'Conta conectada' : 'Verificando conta'}
              </span>
            </div>
          </div>
          <div className="flex flex-col items-start gap-3 sm:items-end">
            <button
              type="button"
              onClick={() => setCriandoImovel(true)}
//              onClick={() => setAbaAtiva('imoveis')}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#E87722] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#d16617] focus:outline-none focus:ring-2 focus:ring-[#E87722]/30 focus:ring-offset-2"
            >
              <IconePainel nome="plus" className="h-4 w-4" />
              Novo Imóvel
            </button>
            <p className="text-xs text-slate-500">
              <span className="font-semibold text-slate-900">{!montado || carregandoDados ? '—' : imoveisAtivos.length}</span> ativo(s)
              <span className="mx-1.5 text-slate-300">/</span>
              {!montado || carregandoDados ? '—' : imoveis.length} anúncio(s)
            </p>
          </div>
        </section>
        <div className="mb-7">
          <VerificacaoAnfitriao />
        </div>
        {reservas.filter((r) => r.status === 'pending').length > 0 && (
          <div className="mb-6 rounded-2xl border-2 border-[#E87722] bg-orange-50 p-5 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-slate-900">
              Nova(s) solicitação(ões) de reserva aguardando sua aprovação ({reservas.filter((r) => r.status === 'pending').length})
            </h2>
            <div className="space-y-3">
              {reservas
                .filter((r) => r.status === 'pending')
                .map((res) => {
                  const imv = imoveis.find((i) => i.id === res.property_id);
                  return (
                    <div
                      key={res.id}
                      className="flex flex-col justify-between gap-4 rounded-xl border border-orange-200 bg-white p-4 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-900">{imv?.title || 'Imóvel'}</p>
                        <p className="text-xs text-slate-600">
                          {formatarData(res.check_in)} até {formatarData(res.check_out)} ({res.nights} noite(s)) — Total: {formatarMoeda(Number(res.total_price) || 0)}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <a
                          href={linkWhatsApp(
                            {
                              ...res,
                              whatsapp: telefoneDaReserva(res) ||
                                (res.guest_id ? whatsappsHospedes[res.guest_id] : ''),
                            },
                            imv?.title || 'seu imóvel',
                            res.guest_id ? emailsHospedes[res.guest_id]?.split('@')[0] : undefined
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          Avisar hóspede no WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() => void responderSolicitacaoReserva(res.id, 'cancelled')}
                          className="rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
                        >
                          Recusar
                        </button>
                        <button
                          type="button"
                          onClick={() => void responderSolicitacaoReserva(res.id, 'approved')}
                          className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                        >
                          Aprovar e liberar pagamento
                        </button>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        <nav className="-mx-4 mb-8 overflow-x-auto border-b border-slate-200 px-4 sm:mx-0 sm:px-0" aria-label="Seções do painel">
          <div className="flex min-w-max gap-1" role="tablist">
            {abas.map((aba) => (
              <button
                key={aba.id}
                type="button"
                role="tab"
                aria-selected={abaAtiva === aba.id}
                onClick={() => setAbaAtiva(aba.id)}
                className={`border-b-2 px-4 py-3 text-sm font-semibold transition ${
                  abaAtiva === aba.id
                    ? 'border-[#155E75] text-[#155E75]'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {aba.label}
              </button>
            ))}
          </div>
        </nav>

        {erroDados && (
          <div className="mb-6 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between" role="alert">
            <span>{erroDados}</span>
            <button
              type="button"
              onClick={recarregarDadosUsuario}
              className="self-start font-semibold underline sm:self-auto"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {abaAtiva === 'visao-geral' && (
          <div role="tabpanel" className="space-y-8">
            <section aria-labelledby="resumo-financeiro-titulo">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 id="resumo-financeiro-titulo" className="text-lg font-bold text-slate-900">
                    Indicadores do anfitrião
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Acompanhe ocupação, receitas e operação dos seus espaços.
                  </p>
                </div>
                <span className="text-xs text-slate-500">Limpeza integral para você · comissão de até 5% conforme o plano</span>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                {([
                  {
                    label: 'Taxa de ocupação',
                    value: `${indicadores.taxaOcupacao}%`,
                    detail: 'Noites reservadas neste mês',
                    icon: 'chart',
                    tone: 'bg-cyan-50 text-cyan-700',
                  },
                  {
                    label: 'Próximo repasse previsto',
                    value: formatarMoeda(indicadores.proximoRepasse),
                    detail: indicadores.dataProximoRepasse
                      ? `Estimativa · check-in em ${formatarData(indicadores.dataProximoRepasse)}`
                      : 'Sem reservas futuras confirmadas',
                    icon: 'wallet',
                    tone: 'bg-emerald-50 text-emerald-700',
                  },
                  {
                    label: 'Receita líquida no mês',
                    value: formatarMoeda(indicadores.receitaLiquidaMes),
                    detail: 'Check-ins neste mês · líquido após comissão e limpeza',
                    icon: 'calendar',
                    tone: 'bg-violet-50 text-violet-700',
                  },
                  {
                    label: 'Imóveis ativos',
                    value: String(imoveisAtivos.length),
                    detail: `${imoveis.length} anúncio(s) no total`,
                    icon: 'home',
                    tone: 'bg-amber-50 text-amber-700',
                  },
                ] as const).map((kpi) => (
                  <article key={kpi.label} className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm transition hover:shadow-md">
                    <div className="mb-5 flex items-center justify-between gap-3">
                      <span className="text-sm font-medium text-slate-500">{kpi.label}</span>
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${kpi.tone}`}>
                        <IconePainel nome={kpi.icon} />
                      </span>
                    </div>
                    {carregandoDados ? (
                      <div className="h-8 w-36 animate-pulse rounded-lg bg-slate-100" />
                    ) : (
                      <p className="text-2xl font-bold tracking-tight text-slate-950">{kpi.value}</p>
                    )}
                    <p className="mt-2 text-xs text-slate-500">{kpi.detail}</p>
                  </article>
                ))}
              </div>
              <p className="mt-3 text-xs leading-relaxed text-slate-500">
                Repasse apresentado como estimativa com base nas próximas reservas confirmadas; o prazo operacional pode variar. A taxa de limpeza é 100% sua, sem comissão.
              </p>

              <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4">
                  <h3 className="font-semibold text-slate-900">Resumo financeiro acumulado</h3>
                  <p className="mt-1 text-xs text-slate-500">Valores registrados nas reservas, excluindo bloqueios de calendário.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {[
                    ['Receita bruta', resumoFinanceiro.totalBruto],
                    ['Taxa de limpeza', resumoFinanceiro.taxaLimpeza],
                    ['Comissão conforme plano', resumoFinanceiro.comissao],
                    ['Repasse líquido', resumoFinanceiro.repasse],
                  ].map(([label, valor]) => (
                    <div key={label} className="rounded-xl bg-slate-50 px-4 py-3">
                      <p className="text-xs text-slate-500">{label}</p>
                      <p className="mt-1 font-semibold text-slate-900">
                        {carregandoDados ? '—' : formatarMoeda(Number(valor))}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {renderPlano()}

            <section aria-labelledby="reservas-recentes-titulo">
              <div className="mb-4 flex items-end justify-between gap-4">
                <div>
                  <h2 id="reservas-recentes-titulo" className="text-lg font-bold text-slate-900">Reservas recentes</h2>
                  <p className="mt-1 text-sm text-slate-500">Extrato de valores e status registrados.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAbaAtiva('reservas')}
                  className="shrink-0 text-sm font-semibold text-[#155E75] hover:underline"
                >
                  Ver todas
                </button>
              </div>
              {carregandoDados ? (
                <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5" role="status" aria-label="Carregando reservas">
                  {[0, 1, 2].map((item) => <div key={item} className="h-10 animate-pulse rounded-lg bg-slate-100" />)}
                </div>
              ) : renderTabelaReservas(reservasRecentes)}
            </section>
          </div>
        )}

        {abaAtiva === 'imoveis' && (
          <div role="tabpanel" className="space-y-8">
            <section id="importar-imovel" aria-labelledby="importar-anuncio-titulo">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
                  <h2 id="importar-anuncio-titulo" className="font-bold text-slate-900">Adicione um espaço</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Todo imóvel é publicado após a escolha do Plano Parceiro (5% sobre as diárias) ou do Plano Mensal ({formatarMoeda(PROPERTY_MONTHLY_PRICE)}/mês, sem comissão).
                  </p>
                </div>
                <form onSubmit={handleImportar} className="space-y-4 p-5 sm:p-6">
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <label htmlFor="url-airbnb" className="sr-only">Link do anúncio</label>
                    <input
                      id="url-airbnb"
                      type="url"
                      required
                      value={urlAirbnb}
                      onChange={(event) => setUrlAirbnb(event.target.value)}
                      placeholder="Cole o link do anúncio (https://...)"
                      className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-[#155E75] focus:ring-2 focus:ring-[#155E75]/10"
                    />
                    <button
                      type="submit"
                      disabled={carregandoImportacao || !userId}
                      className="rounded-xl bg-[#E87722] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#d16617] disabled:cursor-not-allowed disabled:bg-slate-300"
                    >
                      {carregandoImportacao ? 'Importando...' : 'Importar espaço'}
                    </button>
                  </div>
                  <div>
                    <button
                      type="button"
                      aria-expanded={mostrarTextoManual}
                      onClick={() => setMostrarTextoManual((visivel) => !visivel)}
                      className="text-xs font-semibold text-slate-600 underline decoration-slate-300 underline-offset-2 transition hover:text-slate-900"
                    >
                      {mostrarTextoManual ? 'Ocultar descrição manual' : 'Prefere? Cole a descrição manualmente'}
                    </button>
                    {mostrarTextoManual && (
                      <label className="mt-3 block">
                        <span className="sr-only">Descrição do anúncio</span>
                        <textarea
                          rows={4}
                          value={textoManual}
                          onChange={(event) => setTextoManual(event.target.value)}
                          placeholder="Copie o anúncio no Airbnb (Ctrl+A, Ctrl+C) e cole aqui..."
                          className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-[#155E75] focus:ring-2 focus:ring-[#155E75]/10"
                        />
                        {textoManual.trim() && (dadosManuaisDetectados.title || dadosManuaisDetectados.pricePerNight) && (
                          <span className="mt-2 block text-xs text-slate-500">
                            Reconhecido localmente
                            {dadosManuaisDetectados.title ? `: ${dadosManuaisDetectados.title}` : ''}
                            {dadosManuaisDetectados.pricePerNight ? ` · R$ ${dadosManuaisDetectados.pricePerNight} por noite` : ''}
                            {dadosManuaisDetectados.guests ? ` · ${dadosManuaisDetectados.guests} hóspedes` : ''}.
                          </span>
                        )}
                      </label>
                    )}
                  </div>
                </form>
              </div>
            </section>

            <section aria-labelledby="anuncios-titulo">
              <div className="mb-4">
                <h2 id="anuncios-titulo" className="text-lg font-bold text-slate-900">Seus anúncios</h2>
                <p className="mt-1 text-sm text-slate-500">Gerencie detalhes, calendário, valores e publicação.</p>
              </div>

              {carregandoDados ? (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" role="status" aria-label="Carregando imóveis">
                  {[0, 1, 2].map((item) => (
                    <div key={item} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                      <div className="aspect-[4/3] animate-pulse bg-slate-100" />
                      <div className="space-y-3 p-5">
                        <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                        <div className="h-4 w-1/2 animate-pulse rounded bg-slate-100" />
                        <div className="h-14 animate-pulse rounded-xl bg-slate-100" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : imoveis.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
                  <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-[#155E75]" aria-hidden="true">
                    <IconePainel nome="home" />
                  </span>
                  <h3 className="font-semibold text-slate-900">Seu primeiro espaço começa aqui</h3>
                  <p className="mx-auto mt-2 max-w-md text-sm text-slate-500">
                    Importe seu anúncio e escolha o Plano Parceiro (5% sobre as diárias) ou o Plano Mensal de {formatarMoeda(PROPERTY_MONTHLY_PRICE)} por imóvel.
                  </p>
                  <a
                    href="#importar-imovel"
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#155E75] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#104b5e]"
                  >
                    <IconePainel nome="plus" className="h-4 w-4" />
                    Adicionar imóvel
                  </a>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {imoveis.map((imovel) => {
                    const imovelCincoFotos = {
                      ...imovel,
                      images: Array.isArray(imovel.images) ? imovel.images.slice(0, 5) : [],
                    };
                    const limpeza = Number(imovel.cleaning_fee) || 0;
                    const quantidadeFotos = Array.isArray(imovel.images)
                      ? imovel.images.filter((foto): foto is string => typeof foto === 'string').length
                      : 0;
                    const totalFotos = quantidadeFotos || (imovel.image_url ? 1 : 0);
                    const statusAtualizando = !!imoveisAtualizando[imovel.id];

                    return (
                      <article key={imovel.id} className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
                        <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                          <GaleriaCard imovel={imovelCincoFotos} />
                          <span className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm">
                            <span className={`h-2 w-2 rounded-full ${imovel.is_active ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                            {imovel.is_active ? 'Ativo' : 'Inativo'}
                          </span>
                          <span className={`absolute right-3 top-3 rounded-full px-3 py-1.5 text-xs font-semibold shadow-sm ${
                            imovel.plan_switch_pending
                              ? 'bg-amber-100/95 text-amber-900'
                              : imovel.plan_type === 'commission_5'
                              ? 'bg-emerald-600/95 text-white'
                              : 'bg-slate-900/90 text-white'
                          }`}>
                            {imovel.plan_switch_pending
                              ? 'Mensal aguardando pagamento'
                              : imovel.plan_type === 'commission_5'
                                ? 'Plano Parceiro · 5% por reserva'
                                : imovel.plan_type === 'monthly_fixed' || imovel.is_paid_slot
                                  ? `Plano Mensal · ${formatarMoeda(PROPERTY_MONTHLY_PRICE)}/mês`
                                  : 'Escolha um plano'}
                          </span>
                          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-slate-950/70 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm">
                            <IconePainel nome="camera" className="h-3.5 w-3.5" />
                            {totalFotos} {totalFotos === 1 ? 'foto' : 'fotos'}
                          </span>
                        </div>

                        <div className="p-5">
                          <p className="mb-1 text-xs font-medium text-slate-500">
                            {[imovel.neighborhood, imovel.city, imovel.state].filter(Boolean).join(', ')}
                          </p>
                          <h3 className="line-clamp-1 text-base font-bold text-slate-900">
                            {limparContagemCamasDoTitulo(limparTituloImovel(imovel.title)) || imovel.title}
                          </h3>
                          {typeof imovel.beds === 'number' && Number.isFinite(imovel.beds) && (
                            <p className="mt-1 text-xs text-slate-500">{imovel.beds} cama(s)</p>
                          )}
                          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3.5 py-3">
                            <div>
                              <p className="text-xs font-semibold text-slate-800">Publicação</p>
                              <p className="mt-0.5 text-[11px] text-slate-500">
                                {imovel.plan_switch_pending
                                  ? 'Plano anterior mantido até confirmação do Mercado Pago'
                                  : imovel.plan_type === 'commission_5'
                                    ? '5% de comissão somente sobre diárias'
                                    : imovel.plan_type === 'monthly_fixed' || imovel.is_paid_slot
                                      ? 'Mensalidade fixa e 0% de comissão'
                                      : imovel.is_active
                                        ? 'Plano não definido; escolha uma modalidade'
                                        : 'Rascunho; escolha um plano para publicar'}
                              </p>
                            </div>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={imovel.is_active}
                              aria-label={imovel.is_active ? `Pausar anúncio ${imovel.title}` : `Escolha um plano para ativar ${imovel.title}`}
                              title={!imovel.is_active ? 'Escolha uma modalidade de cobrança para ativar este imóvel.' : undefined}
                              disabled={!imovel.is_active || statusAtualizando}
                              onClick={() => void alterarStatusImovel(imovel)}
                              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus:outline-none focus:ring-2 focus:ring-[#155E75]/30 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                                imovel.is_active ? 'bg-emerald-600' : 'bg-slate-300'
                              }`}
                            >
                              <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                                imovel.is_active ? 'translate-x-5' : 'translate-x-0.5'
                              }`} />
                            </button>
                          </div>
                          <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3">
                            <div>
                              <span className="block text-[11px] text-slate-500">Diária</span>
                              <strong className="mt-0.5 block text-sm text-slate-900">
                                {formatarMoeda(Number(imovel.price_per_night) || 0)}
                              </strong>
                            </div>
                            <div className="border-l border-slate-200 pl-3">
                              <span className="block text-[11px] text-slate-500">Taxa de limpeza</span>
                              <strong className="mt-0.5 block text-sm text-slate-900">{formatarMoeda(limpeza)}</strong>
                            </div>
                          </div>

                          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                            {userId && imovel.is_active && (
                              <button
                                type="button"
                                onClick={(evento) => {
                                  evento.preventDefault();
                                  evento.stopPropagation();
                                  setImovelDivulgando({ imovel, origem: window.location.origin });
                                }}
                                className="rounded-lg border border-[#155E75] px-3 py-2 text-xs font-semibold text-[#155E75] transition hover:bg-cyan-50"
                              >
                                Divulgar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setImovelCalendario(imovel)}
                              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-[#155E75] hover:bg-slate-50"
                            >
                              Calendário
                            </button>
                            <button
                              type="button"
                              onClick={(evento) => {
                                evento.preventDefault();
                                evento.stopPropagation();
                                setImovelEditando(imovel);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-[#155E75] hover:bg-slate-50"
                            >
                              <IconePainel nome="edit" className="h-3.5 w-3.5" />
                              Editar anúncio
                            </button>
                            <button
                              type="button"
                              disabled={imovelExcluindoId === imovel.id}
                              onClick={() => void excluirImovel(imovel)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:border-rose-300 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {imovelExcluindoId === imovel.id ? 'Excluindo…' : 'Excluir'}
                            </button>
                            <a
                              href={`/imovel/${imovel.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-[#155E75] hover:bg-slate-50"
                            >
                              <IconePainel nome="external" className="h-3.5 w-3.5" />
                              Ver como hóspede
                            </a>
                            {userId && (
                              <BotaoAtivarImovel
                                imovel={imovel}
                                onActivated={recarregarDadosUsuario}
                              />
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {abaAtiva === 'reservas' && (
          <section role="tabpanel" aria-labelledby="reservas-titulo">
            <div className="mb-5">
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#E87722]">Financeiro</p>
              <h2 id="reservas-titulo" className="mt-1 text-2xl font-bold tracking-tight text-slate-950">Reservas e extrato</h2>
              <p className="mt-2 text-sm text-slate-500">
                O plano parceiro cobra 5% sobre as diárias; nos demais planos não há comissão. A taxa de limpeza é repassada integralmente.
              </p>
            </div>
            <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Filtrar reservas por status">
              {([
                ['todas', 'Todas'],
                ['confirmadas', 'Confirmadas'],
                ['pendentes', 'Pendentes'],
                ['canceladas', 'Canceladas'],
              ] as const).map(([filtro, label]) => {
                const quantidade = filtro === 'todas'
                  ? reservas.filter((reserva) => statusReserva(reserva).categoria !== 'bloqueadas').length
                  : reservas.filter((reserva) => statusReserva(reserva).categoria === filtro).length;
                const selecionado = filtroReserva === filtro;
                return (
                  <button
                    key={filtro}
                    type="button"
                    aria-pressed={selecionado}
                    onClick={() => setFiltroReserva(filtro)}
                    className={`rounded-full border px-4 py-2 text-xs font-semibold transition ${
                      selecionado
                        ? 'border-[#155E75] bg-[#155E75] text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    {label} <span className={selecionado ? 'text-white/75' : 'text-slate-400'}>{quantidade}</span>
                  </button>
                );
              })}
            </div>
            {carregandoDados ? (
              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5" role="status" aria-label="Carregando extrato">
                {[0, 1, 2, 3].map((item) => <div key={item} className="h-12 animate-pulse rounded-lg bg-slate-100" />)}
              </div>
            ) : renderTabelaReservas(reservasFiltradas)}
          </section>
        )}

        {abaAtiva === 'assinatura' && (
          <div role="tabpanel" className="space-y-6">
            {renderPlano(false)}
            <section aria-labelledby="planos-por-imovel-titulo" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <div className="mb-5">
                <h2 id="planos-por-imovel-titulo" className="text-lg font-bold text-slate-900">
                  Planos por imóvel
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Escolha ou altere a modalidade de cada anúncio. A troca para Mensal só é aplicada após confirmação pelo Mercado Pago.
                </p>
              </div>
              {carregandoDados ? (
                <p role="status" className="text-sm text-slate-500">Carregando seus imóveis…</p>
              ) : imoveis.length === 0 ? (
                <p className="text-sm text-slate-500">Nenhum imóvel disponível para configurar.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {imoveis.map((imovel) => (
                    <div key={imovel.id} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">{limparTituloImovel(imovel.title) || imovel.title}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {imovel.plan_switch_pending
                            ? 'Mensal aguardando pagamento'
                            : imovel.plan_type === 'commission_5'
                              ? 'Plano Parceiro · 5% sobre diárias'
                              : imovel.plan_type === 'monthly_fixed' || imovel.is_paid_slot
                                ? `Plano Mensal · ${formatarMoeda(PROPERTY_MONTHLY_PRICE)}/mês`
                                : 'Sem plano'}
                        </p>
                      </div>
                      {userId && (
                        <BotaoAtivarImovel
                          imovel={imovel}
                          onActivated={recarregarDadosUsuario}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
              <h2 className="text-lg font-bold text-slate-900">Como funciona a cobrança</h2>
              <div className="mt-4 grid gap-4 text-sm leading-6 text-slate-600 sm:grid-cols-2">
                <p><strong className="text-slate-900">Plano Parceiro:</strong> R$ 0,00 de mensalidade fixa e 5% de comissão somente sobre o valor das diárias. A taxa de limpeza é integralmente do anfitrião.</p>
                <p><strong className="text-slate-900">Plano Mensal:</strong> {formatarMoeda(PROPERTY_MONTHLY_PRICE)} por imóvel ao mês e 0% de comissão sobre as reservas.</p>
              </div>
            </section>
          </div>
        )}
      </main>

      {toast && (
        <div
          role={toast.tipo === 'erro' ? 'alert' : 'status'}
          aria-live={toast.tipo === 'erro' ? 'assertive' : 'polite'}
          className={`fixed bottom-5 right-5 z-[60] flex max-w-[calc(100vw-2.5rem)] items-center gap-3 rounded-2xl border px-4 py-3 text-sm shadow-lg ${
            toast.tipo === 'erro'
              ? 'border-rose-200 bg-white text-rose-800'
              : toast.tipo === 'info'
                ? 'border-cyan-200 bg-white text-cyan-900'
                : 'border-emerald-200 bg-white text-emerald-800'
          }`}
        >
          <span className={`h-2 w-2 shrink-0 rounded-full ${
            toast.tipo === 'erro' ? 'bg-rose-500' : toast.tipo === 'info' ? 'bg-cyan-500' : 'bg-emerald-500'
          }`} />
          <span>{toast.mensagem}</span>
          <button
            type="button"
            aria-label="Fechar notificação"
            onClick={() => setToast(null)}
            className="ml-1 rounded-full px-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            ×
          </button>
        </div>
      )}
      {criandoImovel && (
        <ModalEditarImovel
          imovel={{ id: '' }}
          onClose={() => setCriandoImovel(false)}
          onSalvo={() => {
          setCriandoImovel(false);
          salvarImovelConcluido();
       }}
       onIcalSincronizado={recarregarDadosUsuario}
        />
    )}

      {imovelEditando && (
        <ModalEditarImovel
          imovel={imovelEditando}
          onClose={() => setImovelEditando(null)}
          onSalvo={() => {
            setImovelEditando(null);
            salvarImovelConcluido();
          }}
          onIcalSincronizado={recarregarDadosUsuario}
        />
      )}
      {imovelCalendario && (
        <ModalCalendarioProprietario
          imovel={imovelCalendario}
          userId={userId}
          onClose={() => setImovelCalendario(null)}
        />
      )}
      {imovelDivulgando && (
        <ModalDivulgarImovel
          imovel={imovelDivulgando.imovel}
          origem={imovelDivulgando.origem}
          onClose={() => setImovelDivulgando(null)}
        />
      )}
    </div>
  );
}
