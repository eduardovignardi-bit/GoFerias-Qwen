import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

function hojeNoBrasil(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const obterParte = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value || '';
  return `${obterParte('year')}-${obterParte('month')}-${obterParte('day')}`;
}

function nomePublicoDoHospede(user: {
  email?: string;
  user_metadata?: Record<string, unknown>;
}): string {
  const nome =
    (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
    (typeof user.user_metadata?.name === 'string' && user.user_metadata.name.trim());
  if (nome) return nome;

  const email = user.email?.trim() || '';
  const separador = email.lastIndexOf('@');
  if (separador < 1) return 'Hóspede';
  const usuario = email.slice(0, separador);
  const dominio = email.slice(separador + 1);
  const mascarado =
    usuario.length < 3
      ? `${usuario.slice(0, 1)}***`
      : `${usuario.slice(0, 1)}***${usuario.slice(-1)}`;
  return `${mascarado}@${dominio}`;
}

export async function POST(request: Request) {
  try {
    const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '')?.[1]?.trim();
    if (!token) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const supabaseUser = createAuthenticatedSupabaseClient(token);
    const { data: { user }, error: erroSessao } = await supabaseUser.auth.getUser(token);
    if (erroSessao || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== 'object' || body === null) {
      return NextResponse.json({ error: 'Dados da avaliação inválidos.' }, { status: 400 });
    }
    const bookingId =
      'bookingId' in body && typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
    const rating = 'rating' in body && typeof body.rating === 'number' ? body.rating : 0;
    const comment =
      'comment' in body && typeof body.comment === 'string' ? body.comment.trim().slice(0, 2000) : '';

    if (!bookingId || !Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ error: 'Informe uma reserva e uma nota entre 1 e 5 estrelas.' }, { status: 400 });
    }

    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    const supabaseDados = serviceRoleKey
      ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey)
      : supabaseUser;

    const { data: reserva, error: erroReserva } = await supabaseDados
      .from('bookings')
      .select('id, property_id, guest_id, status, check_out')
      .eq('id', bookingId)
      .eq('guest_id', user.id)
      .maybeSingle();

    if (erroReserva) throw new Error(`Não foi possível verificar a estadia: ${erroReserva.message}`);
    if (!reserva) {
      return NextResponse.json({ error: 'Estadia não encontrada para esta conta.' }, { status: 404 });
    }
    if (!['confirmed', 'paid'].includes(String(reserva.status || '').toLowerCase())) {
      return NextResponse.json({ error: 'Somente estadias confirmadas e pagas podem ser avaliadas.' }, { status: 403 });
    }
    if (String(reserva.check_out).slice(0, 10) >= hojeNoBrasil()) {
      return NextResponse.json({ error: 'Você poderá avaliar a estadia após a data de check-out.' }, { status: 400 });
    }

    const { data: avaliacaoExistente, error: erroExistente } = await supabaseDados
      .from('reviews')
      .select('id')
      .eq('booking_id', bookingId)
      .maybeSingle();
    if (erroExistente) throw new Error(`Não foi possível verificar avaliações anteriores: ${erroExistente.message}`);
    if (avaliacaoExistente) {
      return NextResponse.json({ error: 'Esta estadia já foi avaliada.' }, { status: 409 });
    }

    const { data: avaliacao, error: erroInsercao } = await supabaseDados
      .from('reviews')
      .insert({
        property_id: reserva.property_id,
        booking_id: reserva.id,
        guest_id: user.id,
        guest_name: nomePublicoDoHospede(user),
        rating,
        comment,
      })
      .select('id')
      .single();

    if (erroInsercao?.code === '23505') {
      return NextResponse.json({ error: 'Esta estadia já foi avaliada.' }, { status: 409 });
    }
    if (erroInsercao) {
      throw new Error(`Não foi possível salvar a avaliação: ${erroInsercao.message}`);
    }

    return NextResponse.json({ success: true, reviewId: avaliacao.id });
  } catch (error) {
    console.error('Erro ao salvar avaliação:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Não foi possível salvar a avaliação.' },
      { status: 500 }
    );
  }
}
