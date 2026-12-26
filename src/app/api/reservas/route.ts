import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';
import { calcularDiariasPorPeriodo } from '@/lib/pricing';
import { PARTNER_COMMISSION_RATE, PLATFORM_COMMISSION_RATE } from '@/lib/billing';

function dataIsoValida(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const timestamp = Date.parse(`${valor}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === valor;
}

function obterClienteDados(token: string) {
  const supabaseUsuario = createAuthenticatedSupabaseClient(token);
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  const supabaseDados = serviceRoleKey
    ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey)
    : supabaseUsuario;
  return { supabaseUsuario, supabaseDados };
}

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '')?.[1]?.trim();
    if (!token) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const { supabaseUsuario, supabaseDados } = obterClienteDados(token);
    const { data: { user }, error: erroUsuario } = await supabaseUsuario.auth.getUser(token);
    if (erroUsuario || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== 'object' || body === null) {
      return NextResponse.json({ error: 'Dados da reserva inválidos.' }, { status: 400 });
    }
    const propertyId = 'propertyId' in body && typeof body.propertyId === 'string'
      ? body.propertyId.trim()
      : '';
    const checkIn = 'checkIn' in body ? body.checkIn : null;
    const checkOut = 'checkOut' in body ? body.checkOut : null;
    const guests = 'guests' in body && typeof body.guests === 'number' ? body.guests : 1;

    if (!propertyId || !dataIsoValida(checkIn) || !dataIsoValida(checkOut) || checkOut <= checkIn) {
      return NextResponse.json({ error: 'Informe um período de estadia válido.' }, { status: 400 });
    }
    if (checkIn < new Date().toISOString().slice(0, 10)) {
      return NextResponse.json({ error: 'A data de check-in não pode estar no passado.' }, { status: 400 });
    }

    const { data: imovel, error: erroImovel } = await supabaseDados
      .from('properties')
      .select('id, owner_id, is_active, instant_book, price_per_night, cleaning_fee, guests, plan_type')
      .eq('id', propertyId)
      .maybeSingle();
    if (erroImovel) throw new Error(`Não foi possível verificar o imóvel: ${erroImovel.message}`);
    if (!imovel || !imovel.is_active || imovel.instant_book === true) {
      return NextResponse.json(
        { error: 'Este imóvel não está disponível para solicitação de reserva.' },
        { status: 409 }
      );
    }
    if (imovel.owner_id === user.id) {
      return NextResponse.json({ error: 'Você não pode reservar o seu próprio imóvel.' }, { status: 403 });
    }

    const maxHospedes = Math.max(1, Number(imovel.guests) || 10);
    if (!Number.isInteger(guests) || guests < 1 || guests > maxHospedes) {
      return NextResponse.json({ error: 'A quantidade de hóspedes excede a capacidade do imóvel.' }, { status: 400 });
    }

    const { data: conflitos, error: erroConflitos } = await supabaseDados
      .from('bookings')
      .select('id, status')
      .eq('property_id', propertyId)
      .lt('check_in', checkOut)
      .gt('check_out', checkIn);
    if (erroConflitos) throw new Error(`Não foi possível verificar a disponibilidade: ${erroConflitos.message}`);

    const periodoOcupado = (conflitos || []).some(
      (reserva) => !['cancelled', 'canceled', 'rejected'].includes(String(reserva.status || '').toLowerCase())
    );
    if (periodoOcupado) {
      return NextResponse.json(
        { error: 'Estas datas acabaram de ser ocupadas. Escolha outro período.' },
        { status: 409 }
      );
    }

    const precoBase = Number(imovel.price_per_night);
    if (!Number.isFinite(precoBase) || precoBase <= 0) {
      return NextResponse.json({ error: 'O valor da diária deste imóvel é inválido.' }, { status: 400 });
    }
    const { data: tarifasSazonais, error: erroTarifas } = await supabaseDados
      .from('property_seasonal_rates')
      .select('label, start_date, end_date, nightly_price')
      .eq('property_id', propertyId)
      .order('start_date', { ascending: true });
    if (erroTarifas) throw new Error(`Não foi possível consultar tarifas por data: ${erroTarifas.message}`);

    const calculoDiarias = calcularDiariasPorPeriodo({
      checkIn,
      checkOut,
      precoBase,
      tarifasSazonais: tarifasSazonais || [],
    });
    const noites = calculoDiarias.noitesNormais + calculoDiarias.noitesEspeciais;
    const taxaLimpeza = Math.max(0, Number(imovel.cleaning_fee) || 0);
    const total = Math.round((calculoDiarias.totalDiarias + taxaLimpeza) * 100) / 100;

    const { data: reserva, error: erroCriacao } = await supabaseDados
      .from('bookings')
      .insert({
        property_id: propertyId,
        guest_id: user.id,
        check_in: checkIn,
        check_out: checkOut,
        nights: noites,
        cleaning_fee: taxaLimpeza,
        total_price: total,
        commission_rate: imovel.plan_type === 'commission_5'
          ? PARTNER_COMMISSION_RATE
          : PLATFORM_COMMISSION_RATE,
        status: 'pending',
      })
      .select('id')
      .single();
    if (erroCriacao) throw new Error(`Não foi possível criar a solicitação de reserva: ${erroCriacao.message}`);

    return NextResponse.json({ bookingId: reserva.id, totalPrice: total, nights: noites });
  } catch (error) {
    console.error('Erro ao criar solicitação de reserva:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Não foi possível criar a reserva.' },
      { status: 500 }
    );
  }
}
