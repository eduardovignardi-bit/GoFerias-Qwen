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
  const supabaseUser = createAuthenticatedSupabaseClient(token);
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  const supabaseDados = serviceRoleKey
    ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey)
    : supabaseUser;
  return { supabaseUser, supabaseDados };
}

async function obterSessao(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '')?.[1]?.trim();
  if (!token) return null;

  const { supabaseUser, supabaseDados } = obterClienteDados(token);
  const { data: { user }, error } = await supabaseUser.auth.getUser(token);
  if (error || !user) return null;
  return { user, supabaseDados };
}

export async function POST(request: Request) {
  try {
    const sessao = await obterSessao(request);
    if (!sessao) {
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

    const { data: imovel, error: erroImovel } = await sessao.supabaseDados
      .from('properties')
      .select('id, owner_id, is_active, instant_book, price_per_night, cleaning_fee, guests, plan_type')
      .eq('id', propertyId)
      .maybeSingle();
    if (erroImovel) throw new Error(`Não foi possível verificar o imóvel: ${erroImovel.message}`);
    if (!imovel || !imovel.is_active || imovel.instant_book !== true) {
      return NextResponse.json(
        { error: 'Este imóvel não está disponível para reserva instantânea.' },
        { status: 409 }
      );
    }
    if (imovel.owner_id === sessao.user.id) {
      return NextResponse.json({ error: 'Você não pode reservar o seu próprio imóvel.' }, { status: 403 });
    }

    const maxHospedes = Math.max(1, Number(imovel.guests) || 10);
    if (!Number.isInteger(guests) || guests < 1 || guests > maxHospedes) {
      return NextResponse.json({ error: 'A quantidade de hóspedes excede a capacidade do imóvel.' }, { status: 400 });
    }

    const { data: conflitos, error: erroConflitos } = await sessao.supabaseDados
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
      return NextResponse.json({ error: 'Estas datas acabaram de ser ocupadas. Escolha outro período.' }, { status: 409 });
    }

    const diaria = Number(imovel.price_per_night);
    const limpeza = Math.max(0, Number(imovel.cleaning_fee) || 0);
    if (!Number.isFinite(diaria) || diaria <= 0) {
      return NextResponse.json({ error: 'O valor da diária deste imóvel é inválido.' }, { status: 400 });
    }

    const { data: tarifasSazonais, error: erroTarifas } = await sessao.supabaseDados
      .from('property_seasonal_rates')
      .select('label, start_date, end_date, nightly_price')
      .eq('property_id', propertyId)
      .order('start_date', { ascending: true });
    if (erroTarifas) {
      throw new Error(`Não foi possível consultar tarifas por data: ${erroTarifas.message}`);
    }

    const calculoDiarias = calcularDiariasPorPeriodo({
      checkIn,
      checkOut,
      precoBase: diaria,
      tarifasSazonais: tarifasSazonais || [],
    });
    const noites = calculoDiarias.noitesNormais + calculoDiarias.noitesEspeciais;

    const { data: reserva, error: erroCriacao } = await sessao.supabaseDados
      .from('bookings')
      .insert({
        property_id: propertyId,
        guest_id: sessao.user.id,
        check_in: checkIn,
        check_out: checkOut,
        nights: noites,
        cleaning_fee: limpeza,
        total_price: Math.round((calculoDiarias.totalDiarias + limpeza) * 100) / 100,
        commission_rate: imovel.plan_type === 'commission_5'
          ? PARTNER_COMMISSION_RATE
          : PLATFORM_COMMISSION_RATE,
        status: 'approved',
      })
      .select('id')
      .single();
    if (erroCriacao) throw new Error(`Não foi possível criar a reserva instantânea: ${erroCriacao.message}`);

    return NextResponse.json({ bookingId: reserva.id });
  } catch (error) {
    console.error('Erro ao criar reserva instantânea:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Não foi possível criar a reserva instantânea.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const sessao = await obterSessao(request);
    if (!sessao) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const body: unknown = await request.json().catch(() => null);
    const bookingId =
      typeof body === 'object' && body !== null && 'bookingId' in body &&
      typeof body.bookingId === 'string'
        ? body.bookingId.trim()
        : '';
    if (!bookingId) {
      return NextResponse.json({ error: 'Informe a reserva que deseja cancelar.' }, { status: 400 });
    }

    const { data: reserva, error } = await sessao.supabaseDados
      .from('bookings')
      .update({ status: 'cancelled' })
      .eq('id', bookingId)
      .eq('guest_id', sessao.user.id)
      .eq('status', 'approved')
      .select('id')
      .maybeSingle();

    if (error) throw new Error(`Não foi possível liberar a reserva sem pagamento: ${error.message}`);
    if (!reserva) {
      return NextResponse.json({ error: 'A reserva não foi encontrada ou não pode ser cancelada.' }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Erro ao cancelar reserva instantânea sem pagamento:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Não foi possível cancelar a reserva.' },
      { status: 500 }
    );
  }
}
