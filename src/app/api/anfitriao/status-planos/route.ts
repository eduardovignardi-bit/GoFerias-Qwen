import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

export async function GET(request: Request) {
  const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '').trim();

  try {
    if (!token) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const supabaseUsuario = createAuthenticatedSupabaseClient(token);
    const { data: { user }, error: erroSessao } = await supabaseUsuario.auth.getUser(token);
    if (erroSessao || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'Serviço de planos indisponível no servidor.' }, { status: 503 });
    }

    const supabaseAdmin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey);
    const { data: imoveis, error: erroImoveis } = await supabaseAdmin
      .from('properties')
      .select('id, pending_plan_token')
      .eq('owner_id', user.id)
      .not('pending_plan_token', 'is', null);

    if (erroImoveis) {
      throw new Error(`Não foi possível carregar o status dos planos: ${erroImoveis.message}`);
    }

    return NextResponse.json(
      { pendingPropertyIds: (imoveis || []).map((imovel) => imovel.id) },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Erro ao carregar status dos planos do anfitrião:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Não foi possível carregar o status dos planos.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
