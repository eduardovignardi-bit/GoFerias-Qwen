'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { PROPERTY_MONTHLY_PRICE } from '@/lib/billing';

type Props = {
  imovel: {
    id: string;
    title?: string;
    is_active?: boolean | null;
    is_paid_slot?: boolean | null;
    plan_type?: 'free' | 'monthly_fixed' | 'commission_5' | 'admin_override' | null;
    pending_plan_token?: string | null;
  };
  onActivated?: () => void;
};

async function lerResposta(resposta: Response) {
  const texto = await resposta.text();
  try {
    return JSON.parse(texto) as { error?: string; checkoutUrl?: string };
  } catch {
    throw new Error(texto || `O servidor retornou uma resposta inválida (HTTP ${resposta.status}).`);
  }
}

export default function BotaoAtivarImovel({ imovel, onActivated }: Props) {
  const planoMensalAtual =
    imovel.plan_type === 'monthly_fixed' ||
    (imovel.plan_type !== 'commission_5' && imovel.is_paid_slot === true);
  const planoParceiroAtual = imovel.plan_type === 'commission_5';
  const aguardandoPagamento = Boolean(imovel.pending_plan_token);
  const planoAtual = planoMensalAtual
    ? 'Plano Mensal'
    : planoParceiroAtual
      ? 'Plano Parceiro'
      : imovel.plan_type === 'admin_override'
        ? 'Plano administrado'
        : 'Nenhum plano escolhido';
  const [mostrarPlanos, setMostrarPlanos] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [aceitouTermos, setAceitouTermos] = useState(false);
  const [erro, setErro] = useState('');

  const fecharPlanos = () => {
    setMostrarPlanos(false);
    setAceitouTermos(false);
  };

  const obterSessao = async () => {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (!session) throw new Error('Sua sessão expirou. Entre novamente para continuar.');
    return session;
  };

  const handlePlanoMensal = async () => {
    if (!aceitouTermos) {
      setErro('Leia e aceite o Termo de Adesão do Anfitrião para continuar.');
      return;
    }

    setErro('');
    setGerando(true);
    try {
      const session = await obterSessao();
      const resposta = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ propertyId: imovel.id, aceitouTermos: true, confirmouTroca: true }),
      });
      const dados = await lerResposta(resposta);
      if (!resposta.ok) throw new Error(dados.error || 'Erro ao iniciar o pagamento.');
      if (!dados.checkoutUrl) throw new Error('O Mercado Pago não retornou o endereço do checkout.');
      window.location.href = dados.checkoutUrl;
    } catch (error) {
      console.error('Erro ao iniciar assinatura mensal:', error);
      setErro(error instanceof Error ? error.message : 'Erro de conexão ao gerar assinatura.');
    } finally {
      setGerando(false);
    }
  };

  const handlePlanoParceiro = async () => {
    if (!aceitouTermos) {
      setErro('Leia e aceite o Termo de Adesão do Anfitrião para continuar.');
      return;
    }

    setErro('');
    setGerando(true);
    try {
      const session = await obterSessao();
      const resposta = await fetch('/api/anfitriao/ativar-comissao', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ propertyId: imovel.id, aceitouTermos: true, confirmouTroca: true }),
      });
      const dados = await lerResposta(resposta);
      if (!resposta.ok) throw new Error(dados.error || 'Não foi possível ativar o plano parceiro.');
      fecharPlanos();
      onActivated?.();
    } catch (error) {
      console.error('Erro ao ativar plano parceiro:', error);
      setErro(error instanceof Error ? error.message : 'Não foi possível ativar o plano parceiro.');
    } finally {
      setGerando(false);
    }
  };

  return (
    <>
      <button
        type="button"
        disabled={aguardandoPagamento}
        onClick={(event) => {
          event.stopPropagation();
          if (aguardandoPagamento) return;
          setErro('');
          setAceitouTermos(false);
          setMostrarPlanos(true);
        }}
        className="rounded-lg bg-[#E87722] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#d16617] disabled:cursor-wait disabled:opacity-70"
      >
        {aguardandoPagamento ? 'Mensal aguardando pagamento' : planoAtual === 'Nenhum plano escolhido' ? 'Escolher plano' : 'Alterar plano'}
      </button>

      {mostrarPlanos && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) fecharPlanos();
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="ativar-imovel-titulo"
            className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#155E75]">
                  {planoAtual === 'Nenhum plano escolhido' ? 'Ativação de imóvel' : 'Plano por imóvel'}
                </p>
                <h2 id="ativar-imovel-titulo" className="mt-1 text-xl font-bold text-slate-950">
                  {planoAtual === 'Nenhum plano escolhido' ? 'Escolha um plano' : 'Alterar plano'}
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  {imovel.title ? `${imovel.title} · ` : ''}Escolha como este imóvel será cobrado.
                </p>
              </div>
              <button
                type="button"
                onClick={fecharPlanos}
                aria-label="Fechar escolha de plano"
                className="rounded-full px-3 py-1 text-xl text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>

            {erro && (
              <p role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {erro}
              </p>
            )}

            <p className="mt-5 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-950">
              Plano atual: <strong>{planoAtual}</strong>
            </p>

            {planoMensalAtual && (
              <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                A data final do período Mensal pago não é registrada pelo sistema; por isso, a troca para Parceiro não pode ser agendada com segurança.
              </p>
            )}

            <label className="mt-5 flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
              <input
                type="checkbox"
                required
                checked={aceitouTermos}
                onChange={(event) => {
                  setAceitouTermos(event.target.checked);
                  setErro('');
                }}
                className="mt-1 h-4 w-4 shrink-0 accent-[#155E75]"
              />
              <span>
                Li e concordo com o{' '}
                <a
                  href="/institucional/termos-anfitriao"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#155E75] underline underline-offset-2 hover:text-[#104b5e]"
                >
                  Termo de Adesão do Anfitrião
                </a>
                .
              </span>
            </label>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <article className={`flex flex-col rounded-2xl border p-5 ${
                planoMensalAtual ? 'border-[#155E75] bg-cyan-50/60 ring-2 ring-[#155E75]/20' : 'border-slate-200'
              }`}>
                <h3 className="flex items-center justify-between gap-2 font-bold text-slate-900">
                  Plano Mensal Fixo
                  {planoMensalAtual && <span className="text-xs text-[#155E75]">Plano atual</span>}
                </h3>
                <p className="mt-2 text-2xl font-bold text-slate-950">
                  R$ {PROPERTY_MONTHLY_PRICE.toFixed(2).replace('.', ',')}
                  <span className="text-sm font-medium text-slate-500">/mês</span>
                </p>
                <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">
                  Por imóvel. 0% de comissão sobre diárias; a taxa de limpeza continua 100% do anfitrião. Só ativa após confirmação no servidor pelo Mercado Pago.
                </p>
                <button
                  type="button"
                  onClick={() => void handlePlanoMensal()}
                  disabled={gerando || !aceitouTermos || aguardandoPagamento || planoMensalAtual}
                  className="mt-5 rounded-xl bg-[#155E75] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#104b5e] disabled:cursor-wait disabled:opacity-60"
                >
                  {gerando ? 'Conectando...' : planoMensalAtual ? 'Plano atual' : 'Confirmar troca e continuar para pagamento'}
                </button>
              </article>

              <article className={`flex flex-col rounded-2xl border p-5 ${
                planoParceiroAtual ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-600/20' : 'border-emerald-200 bg-emerald-50/60'
              }`}>
                <h3 className="flex items-center justify-between gap-2 font-bold text-slate-900">
                  Plano Parceiro
                  {planoParceiroAtual && <span className="text-xs text-emerald-800">Plano atual</span>}
                </h3>
                <p className="mt-2 text-2xl font-bold text-slate-950">
                  5% <span className="text-sm font-medium text-slate-500">por reserva</span>
                </p>
                <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">
                  R$ 0,00/mês. Ao confirmar, ativa para novas reservas; comissão de 5% somente sobre diárias e taxa de limpeza 100% do anfitrião. Reservas anteriores mantêm sua comissão gravada.
                </p>
                <button
                  type="button"
                  onClick={() => void handlePlanoParceiro()}
                  disabled={gerando || !aceitouTermos || aguardandoPagamento || planoMensalAtual || planoParceiroAtual}
                  className="mt-5 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
                >
                  {gerando
                    ? 'Ativando...'
                    : planoMensalAtual
                      ? 'Indisponível sem data do período pago'
                      : planoParceiroAtual
                        ? 'Plano atual'
                        : 'Confirmar e aplicar Plano Parceiro'}
                </button>
              </article>
            </div>
          </section>
        </div>,
        document.body
      )}
    </>
  );
}
