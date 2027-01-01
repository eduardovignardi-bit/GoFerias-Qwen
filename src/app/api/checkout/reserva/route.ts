import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { calcularDiariasPorPeriodo } from '@/lib/pricing';
import { formatarPlural } from '@/lib/plural';

export async function POST(request: Request) {
  try {
    const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
    if (!accessToken) {
      return NextResponse.json(
        { error: 'Chave MP_ACCESS_TOKEN não configurada no servidor.' },
        { status: 500 }
      );
    }

    const body = await request.json();
    const bookingId = typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
    const propertyId = typeof body?.propertyId === 'string' ? body.propertyId.trim() : '';

    if (!bookingId || !propertyId) {
      return NextResponse.json(
        { error: 'Dados da reserva incompletos para gerar o pagamento.' },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: reserva, error: erroReserva } = await supabase
      .from('bookings')
      .select('id, check_in, check_out, property_id, status')
      .eq('id', bookingId)
      .eq('property_id', propertyId)
      .single();

    if (erroReserva || !reserva) {
      return NextResponse.json(
        { error: 'Reserva não encontrada para pagamento.' },
        { status: 404 }
      );
    }

    if (['confirmed', 'paid'].includes(String(reserva.status || '').toLowerCase().trim())) {
      return NextResponse.json(
        { error: 'Esta reserva já está confirmada e paga.' },
        { status: 400 }
      );
    }

    const { data: imovel, error: erroImovel } = await supabase
      .from('properties')
      .select('title, price_per_night, cleaning_fee')
      .eq('id', propertyId)
      .single();

    if (erroImovel || !imovel) {
      return NextResponse.json({ error: 'Não foi possível validar os valores do imóvel.' }, { status: 500 });
    }

    const { data: tarifasSazonais, error: erroTarifas } = await supabase
      .from('property_seasonal_rates')
      .select('label, start_date, end_date, nightly_price')
      .eq('property_id', propertyId)
      .order('start_date', { ascending: true });
    if (erroTarifas) {
      console.error('Erro ao carregar tarifas sazonais no checkout:', erroTarifas);
      return NextResponse.json({ error: 'Não foi possível validar as tarifas deste imóvel.' }, { status: 500 });
    }

    let valorDiarias: number;
    let noites: number;
    try {
      const calculo = calcularDiariasPorPeriodo({
        checkIn: String(reserva.check_in),
        checkOut: String(reserva.check_out),
        precoBase: Number(imovel.price_per_night),
        tarifasSazonais: tarifasSazonais || [],
      });
      valorDiarias = calculo.totalDiarias;
      noites = calculo.noitesNormais + calculo.noitesEspeciais;
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : 'Período inválido para cálculo do checkout.' },
        { status: 400 }
      );
    }

    const taxaLimpeza = Math.max(0, Number(imovel.cleaning_fee) || 0);
    const valorTotal = Math.round((valorDiarias + taxaLimpeza) * 100) / 100;
    if (!Number.isFinite(valorTotal) || valorTotal <= 0) {
      return NextResponse.json(
        { error: 'Valor total da reserva inválido.' },
        { status: 400 }
      );
    }

    const { error: erroAtualizarValor } = await supabase
      .from('bookings')
      .update({ total_price: valorTotal, nights: noites, cleaning_fee: taxaLimpeza })
      .eq('id', bookingId)
      .eq('property_id', propertyId);
    if (erroAtualizarValor) {
      throw new Error(`Não foi possível salvar o total validado da reserva: ${erroAtualizarValor.message}`);
    }

    const urlBase =
      process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ||
      new URL(request.url).origin;

    const isLocalhost = urlBase.includes('localhost') || urlBase.includes('127.0.0.1');

    const tituloItem = imovel?.title
      ? `Reserva GoFérias: ${imovel.title} (${noites} ${formatarPlural(noites, 'noite', 'noites')})`
      : `Reserva de Hospedagem GoFérias (${noites} ${formatarPlural(noites, 'noite', 'noites')})`;

    const preferencia: Record<string, unknown> = {
      items: [
        {
          id: reserva.id,
          title: tituloItem.slice(0, 250),
          quantity: 1,
          currency_id: 'BRL',
          unit_price: Number(valorTotal.toFixed(2)),
        },
      ],
      external_reference: reserva.id,
      back_urls: {
        success: `${urlBase}/viagens?pagamento=sucesso&reserva=${reserva.id}`,
        pending: `${urlBase}/viagens?pagamento=pendente&reserva=${reserva.id}`,
        failure: `${urlBase}/imovel/${propertyId}?pagamento=falha`,
      },
      ...(isLocalhost
        ? {}
        : {
            auto_return: 'approved',
            notification_url: `${urlBase}/api/webhook/mercadopago`,
          }),
    };

    const respostaMp = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(preferencia),
    });

    const dadosMp = await respostaMp.json();

    if (!respostaMp.ok || !dadosMp?.init_point) {
      console.error('Erro Mercado Pago Checkout Reserva:', dadosMp);
      return NextResponse.json(
        { error: dadosMp?.message || 'Falha ao criar preferência de pagamento no Mercado Pago.' },
        { status: 502 }
      );
    }

    const isSandbox = accessToken.startsWith('TEST-');

    return NextResponse.json({
      init_point: isSandbox && dadosMp.sandbox_init_point ? dadosMp.sandbox_init_point : dadosMp.init_point,
      sandbox_init_point: dadosMp.sandbox_init_point,
      preference_id: dadosMp.id,
    });
  } catch (error) {
    console.error('Erro interno em /api/checkout/reserva:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erro interno ao processar pagamento.' },
      { status: 500 }
    );
  }
}
