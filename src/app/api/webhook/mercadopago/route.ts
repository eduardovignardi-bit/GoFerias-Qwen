import { NextResponse } from 'next/server';
import { MercadoPagoConfig, Payment, PreApproval } from 'mercadopago';
import { createClient } from '@supabase/supabase-js';
import {
  PARTNER_COMMISSION_RATE,
  PLATFORM_COMMISSION_RATE,
  PROPERTY_MONTHLY_PRICE,
} from '@/lib/billing';

function obterSupabaseAdmin() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!serviceRoleKey) throw new Error('Credencial administrativa do Supabase ausente no servidor.');
  return createClient(supabaseUrl, serviceRoleKey);
}

export async function POST(request: Request) {
  try {
    const url = new URL(request.url);
    const body = await request.json().catch(() => ({}));

    const paymentId =
      url.searchParams.get('data.id') ||
      url.searchParams.get('id') ||
      body?.data?.id;

    const topic =
      url.searchParams.get('type') ||
      url.searchParams.get('topic') ||
      body?.type;

    if (!paymentId || !['payment', 'preapproval', 'subscription_preapproval'].includes(topic)) {
      return NextResponse.json({ recebido: true }, { status: 200 });
    }

    const token = (process.env.MP_ACCESS_TOKEN || '').trim();
    if (!token || token.length < 15) {
      throw new Error('MP_ACCESS_TOKEN ausente ou inválido.');
    }

    const client = new MercadoPagoConfig({ accessToken: token });
    const supabaseAdmin = obterSupabaseAdmin();

    // 1. NOTIFICAÇÃO DE PAGAMENTO AVULSO (RESERVA OU COBRANÇA ÚNICA)
    if (topic === 'payment') {
      const payment = new Payment(client);
      const dadosPagamento = await payment.get({ id: String(paymentId) });

      const referencia = dadosPagamento.external_reference;
      const statusPgto = dadosPagamento.status;
      const valorPagoCentavos = Math.round((Number(dadosPagamento.transaction_amount) || 0) * 100);

      if (!referencia || dadosPagamento.currency_id !== 'BRL') {
        return NextResponse.json({ recebido: true }, { status: 200 });
      }

      // Verifica se o external_reference é o ID de uma Reserva (tabela bookings)
      const { data: reserva } = await supabaseAdmin
        .from('bookings')
        .select('id, property_id, guest_id, total_price, status')
        .eq('id', referencia)
        .maybeSingle();

      if (reserva) {
        const valorReservaCentavos = Math.round((Number(reserva.total_price) || 0) * 100);

        if (statusPgto === 'approved' && valorPagoCentavos >= valorReservaCentavos) {
          const { error: erroReserva } = await supabaseAdmin
            .from('bookings')
            .update({ status: 'confirmed' })
            .eq('id', reserva.id);

          if (erroReserva) throw erroReserva;
          if (!['confirmed', 'paid'].includes(String(reserva.status || '').toLowerCase())) {
            const serviceRoleKey =
              process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
            if (serviceRoleKey) {
              try {
                const respostaNotificacao = await fetch(
                  new URL('/api/notificar-reserva', request.url),
                  {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      'x-internal-notification-token': serviceRoleKey,
                    },
                    body: JSON.stringify({
                      bookingId: reserva.id,
                      evento: 'pagamento_confirmado',
                    }),
                    signal: AbortSignal.timeout(7000),
                  }
                );
                if (!respostaNotificacao.ok) {
                  console.error('Não foi possível solicitar os e-mails de pagamento confirmado:', respostaNotificacao.status);
                }
              } catch (error) {
                console.error('Falha ao solicitar e-mails de pagamento confirmado:', error);
              }
            }
          }
        } else if (['cancelled', 'rejected', 'refunded', 'charged_back'].includes(statusPgto || '')) {
          await supabaseAdmin
            .from('bookings')
            .update({ status: 'cancelled' })
            .eq('id', reserva.id);
        }

        return NextResponse.json({ recebido: true, tipo: 'reserva' }, { status: 200 });
      }

      const { data: trocaPendente, error: erroTrocaPendente } = await supabaseAdmin
        .from('properties')
        .select('id, plan_type')
        .eq('pending_plan_token', referencia)
        .maybeSingle();
      if (erroTrocaPendente) throw erroTrocaPendente;
      if (trocaPendente) {
        if (
          statusPgto === 'approved' &&
          valorPagoCentavos === Math.round(PROPERTY_MONTHLY_PRICE * 100)
        ) {
          const taxaComissaoAnterior =
            trocaPendente.plan_type === 'commission_5'
              ? PARTNER_COMMISSION_RATE
              : PLATFORM_COMMISSION_RATE;
          const { error: erroReservas } = await supabaseAdmin
            .from('bookings')
            .update({ commission_rate: taxaComissaoAnterior })
            .eq('property_id', trocaPendente.id)
            .is('commission_rate', null);
          if (erroReservas) throw erroReservas;

          const { error: erroAtivacao } = await supabaseAdmin
            .from('properties')
            .update({
              is_active: true,
              is_paid_slot: true,
              plan_type: 'monthly_fixed',
              pending_plan_token: null,
              pending_subscription_id: null,
            })
            .eq('id', trocaPendente.id)
            .eq('pending_plan_token', referencia);
          if (erroAtivacao) throw erroAtivacao;
        } else if (['cancelled', 'rejected', 'refunded', 'charged_back', 'expired'].includes(statusPgto || '')) {
          const { error: erroLimpar } = await supabaseAdmin
            .from('properties')
            .update({ pending_plan_token: null, pending_subscription_id: null })
            .eq('id', trocaPendente.id)
            .eq('pending_plan_token', referencia);
          if (erroLimpar) throw erroLimpar;
        }
        return NextResponse.json({ recebido: true, tipo: 'pagamento_plano_pendente' }, { status: 200 });
      }

      // Se não é reserva, verifica se é pagamento avulso de Assinatura de Imóvel Adicional
      const valorAssinaturaCentavos = Math.round(PROPERTY_MONTHLY_PRICE * 100);
      if (statusPgto === 'approved' && valorPagoCentavos === valorAssinaturaCentavos) {
        const { error: erroImovel } = await supabaseAdmin
          .from('properties')
          .update({ is_active: true, is_paid_slot: true, plan_type: 'monthly_fixed' })
          .eq('id', referencia);

        if (erroImovel) throw erroImovel;
      }

      return NextResponse.json({ recebido: true, tipo: 'pagamento_imovel' }, { status: 200 });
    }

    // 2. NOTIFICAÇÃO DE ASSINATURA RECORRENTE (PREAPPROVAL)
    const preApproval = new PreApproval(client);
    const assinatura = await preApproval.get({ id: String(paymentId) });
    const imovelId = assinatura.external_reference;
    const valorAssinaturaCentavos = Math.round(
      (Number(assinatura.auto_recurring?.transaction_amount) || 0) * 100
    );
    const valorEsperadoCentavos = Math.round(PROPERTY_MONTHLY_PRICE * 100);

    const { data: trocaPendente, error: erroTrocaPendente } = imovelId
      ? await supabaseAdmin
          .from('properties')
          .select('id, plan_type, pending_subscription_id')
          .eq('pending_plan_token', imovelId)
          .maybeSingle()
      : { data: null, error: null };
    if (erroTrocaPendente) throw erroTrocaPendente;

    if (trocaPendente) {
      const assinaturaCorresponde =
        !trocaPendente.pending_subscription_id ||
        trocaPendente.pending_subscription_id === String(paymentId);
      const planoValido =
        assinatura.auto_recurring?.currency_id === 'BRL' &&
        valorAssinaturaCentavos === Math.round(PROPERTY_MONTHLY_PRICE * 100);

      if (assinatura.status === 'authorized' && assinaturaCorresponde && planoValido) {
        const taxaComissaoAnterior =
          trocaPendente.plan_type === 'commission_5'
            ? PARTNER_COMMISSION_RATE
            : PLATFORM_COMMISSION_RATE;
        const { error: erroReservas } = await supabaseAdmin
          .from('bookings')
          .update({ commission_rate: taxaComissaoAnterior })
          .eq('property_id', trocaPendente.id)
          .is('commission_rate', null);
        if (erroReservas) throw erroReservas;

        const { error: erroAtivacao } = await supabaseAdmin
          .from('properties')
          .update({
            is_active: true,
            is_paid_slot: true,
            plan_type: 'monthly_fixed',
            pending_plan_token: null,
            pending_subscription_id: null,
          })
          .eq('id', trocaPendente.id)
          .eq('pending_plan_token', imovelId);
        if (erroAtivacao) throw erroAtivacao;
      } else if (
        ['paused', 'cancelled', 'expired'].includes(assinatura.status || '') ||
        (assinatura.status === 'authorized' && (!assinaturaCorresponde || !planoValido))
      ) {
        const { error: erroLimpar } = await supabaseAdmin
          .from('properties')
          .update({ pending_plan_token: null, pending_subscription_id: null })
          .eq('id', trocaPendente.id)
          .eq('pending_plan_token', imovelId);
        if (erroLimpar) throw erroLimpar;
      }

      return NextResponse.json({ recebido: true, tipo: 'troca_plano' }, { status: 200 });
    }

    if (
      imovelId &&
      ['authorized', 'paused', 'cancelled', 'pending'].includes(assinatura.status || '') &&
      assinatura.auto_recurring?.currency_id === 'BRL' &&
      valorAssinaturaCentavos === valorEsperadoCentavos
    ) {
      const ativarImovel = assinatura.status === 'authorized';
      const { error: erroAssinatura } = await supabaseAdmin
        .from('properties')
        .update({ is_active: ativarImovel, is_paid_slot: true, plan_type: 'monthly_fixed' })
        .eq('id', imovelId);

      if (erroAssinatura) throw erroAssinatura;
    }

    return NextResponse.json({ recebido: true, tipo: 'assinatura' }, { status: 200 });
  } catch (error) {
    console.error('Erro no Webhook Mercado Pago:', error);
    return NextResponse.json({ error: 'Falha ao processar webhook' }, { status: 500 });
  }
}
