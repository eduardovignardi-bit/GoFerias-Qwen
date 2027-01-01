'use client';

import { useState } from 'react';
import { createPortal } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { formatarMoeda } from '@/lib/currency';
import { PROPERTY_MONTHLY_PRICE } from '@/lib/billing';

type Props = {
  imovel: { id: string };
  onActivated?: () => void;
  triggerLabel?: string;
  triggerClassName?: string;
  showChevron?: boolean;
};

async function lerResposta(resposta: Response) {
  const texto = await resposta.text();
  try {
    return JSON.parse(texto) as { error?: string; checkoutUrl?: string };
  } catch {
    throw new Error(texto || `O servidor retornou uma resposta inválida (HTTP ${resposta.status}).`);
  }
}

export default function BotaoAtivarImovel({
  imovel,
  onActivated,
  triggerLabel = 'Escolher plano',
  triggerClassName,
  showChevron = false,
}: Props) {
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
        body: JSON.stringify({ propertyId: imovel.id, aceitouTermos: true }),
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
        body: JSON.stringify({ propertyId: imovel.id, aceitouTermos: true }),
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
        aria-haspopup="dialog"
        onClick={(event) => {
          event.stopPropagation();
          setErro('');
          setAceitouTermos(false);
          setMostrarPlanos(true);
        }}
        className={triggerClassName ?? 'rounded-lg bg-[#E87722] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#d16617]'}
      >
        <span className="min-w-0">{triggerLabel}</span>
        {showChevron && (
          <svg
            aria-hidden="true"
            className="h-3.5 w-3.5 shrink-0"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="m7 4 6 6-6 6" />
          </svg>
        )}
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
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#155E75]">Ativação de imóvel</p>
                <h2 id="ativar-imovel-titulo" className="mt-1 text-xl font-bold text-slate-950">
                  Escolha como ativar
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Selecione a modalidade de cobrança para publicar este anúncio.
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
              <article className="flex flex-col rounded-2xl border border-slate-200 p-5">
                <h3 className="font-bold text-slate-900">
                  Mensal · {formatarMoeda(PROPERTY_MONTHLY_PRICE)}/mês por imóvel
                </h3>
                <p className="mt-2 text-2xl font-bold text-slate-950">
                  {formatarMoeda(PROPERTY_MONTHLY_PRICE)}
                </p>
                <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">
                  0% de comissão por reserva. O plano só ativa após o webhook confirmar o pagamento. Até lá, este imóvel permanece no plano atual ou sem plano.
                </p>
                <button
                  type="button"
                  onClick={() => void handlePlanoMensal()}
                  disabled={gerando || !aceitouTermos}
                  className="mt-5 rounded-xl bg-[#155E75] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#104b5e] disabled:cursor-wait disabled:opacity-60"
                >
                  {gerando ? 'Conectando...' : 'Continuar para pagamento'}
                </button>
              </article>

              <article className="flex flex-col rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5">
                <h3 className="font-bold text-slate-900">Parceiro · 5% por reserva</h3>
                <p className="mt-2 text-2xl font-bold text-slate-950">
                  5% <span className="text-sm font-medium text-slate-500">por reserva</span>
                </p>
                <p className="mt-2 flex-1 text-sm leading-6 text-slate-600">
                  Sem mensalidade fixa. O imóvel é ativado imediatamente; a comissão de 5% incide somente sobre as diárias. A taxa de limpeza é 100% do anfitrião.
                </p>
                <button
                  type="button"
                  onClick={() => void handlePlanoParceiro()}
                  disabled={gerando || !aceitouTermos}
                  className="mt-5 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
                >
                  {gerando ? 'Ativando...' : 'Ativar plano parceiro'}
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
