import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const authHeader = request.headers.get('Authorization') || '';
    const token = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1]?.trim();
    if (!token) {
      return NextResponse.json({ error: 'Sessão inválida. Faça login novamente.' }, { status: 401 });
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;

    const supabaseUser = createAuthenticatedSupabaseClient(token);
    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Não autorizado.' }, { status: 401 });
    }
    const supabaseDados = supabaseUser;

    const body = await request.json();
    const reservaId = typeof body?.reservaId === 'string' ? body.reservaId.trim() : '';
    const decisao = body?.decisao === 'approved' ? 'approved' : body?.decisao === 'cancelled' ? 'cancelled' : '';

    if (!reservaId || !decisao) {
      return NextResponse.json({ error: 'Dados da solicitação inválidos.' }, { status: 400 });
    }

    const { data: reserva, error: erroReserva } = await supabaseDados
      .from('bookings')
      .select('id, property_id, status, check_in')
      .eq('id', reservaId)
      .maybeSingle();

    if (erroReserva) throw new Error(`Não foi possível consultar a reserva: ${erroReserva.message}`);
    if (!reserva) {
      return NextResponse.json({ error: 'Reserva não encontrada.' }, { status: 404 });
    }

    const { data: imovel, error: erroImovel } = await supabaseDados
      .from('properties')
      .select('owner_id')
      .eq('id', reserva.property_id)
      .maybeSingle();

    if (erroImovel) throw new Error(`Não foi possível verificar o imóvel: ${erroImovel.message}`);
    if (!imovel || imovel.owner_id !== user.id) {
      return NextResponse.json({ error: 'Você não tem permissão para alterar esta reserva.' }, { status: 403 });
    }
    if (String(reserva.status || '').toLowerCase() !== 'pending') {
  return NextResponse.json(
    { error: 'Esta solicitação já foi decidida e não pode ser alterada.' },
    { status: 409 }
  );
}

if (decisao === 'approved') {
  const hoje = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
  }).format(new Date());
  const checkIn = String(reserva.check_in || '').slice(0, 10);
  if (!checkIn || checkIn < hoje) {
    return NextResponse.json(
      { error: 'Esta solicitação venceu: a data de check-in já passou.' },
      { status: 409 }
    );
  }
}

    const { data: reservaAtualizada, error: erroUpdate } = await supabaseDados
      .from('bookings')
      .update({ status: decisao })
      .eq('id', reservaId)
      .select('id')
      .maybeSingle();

    if (erroUpdate) {
      throw new Error(erroUpdate.message);
    }
    if (!reservaAtualizada) {
      return NextResponse.json(
        { error: 'A política RLS do Supabase não permite atualizar esta reserva para o anfitrião.' },
        { status: 403 }
      );
    }

    if (
      decisao === 'approved' &&
      String(reserva.status || '').toLowerCase() !== 'approved'
    ) {
      try {
        const respostaNotificacao = await fetch(
          new URL('/api/notificar-reserva', request.url),
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ bookingId: reservaId, evento: 'reserva_aprovada' }),
            signal: AbortSignal.timeout(7000),
          }
        );
        if (!respostaNotificacao.ok) {
          console.error('Não foi possível solicitar o e-mail de aprovação:', respostaNotificacao.status);
        }
      } catch (error) {
        console.error('Falha ao solicitar e-mail de aprovação:', error);
      }
    }

    return NextResponse.json({ sucesso: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erro ao atualizar reserva.' },
      { status: 500 }
    );
  }
}
