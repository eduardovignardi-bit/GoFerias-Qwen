import { NextResponse } from 'next/server';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

export async function POST(request: Request) {
  try {
    const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '').trim();
    if (!token) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const propertyId = typeof body?.propertyId === 'string' ? body.propertyId.trim() : '';
    if (!propertyId) {
      return NextResponse.json({ error: 'Informe o imóvel que deseja ativar.' }, { status: 400 });
    }

    const supabase = createAuthenticatedSupabaseClient(token);
    const { data: { user }, error: erroSessao } = await supabase.auth.getUser(token);
    if (erroSessao || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const { data: imovel, error: erroImovel } = await supabase
      .from('properties')
      .select('id, is_active')
      .eq('id', propertyId)
      .eq('owner_id', user.id)
      .maybeSingle();
    if (erroImovel) throw new Error(`Não foi possível verificar o imóvel: ${erroImovel.message}`);
    if (!imovel) {
      return NextResponse.json({ error: 'Imóvel não encontrado ou sem permissão para ativá-lo.' }, { status: 404 });
    }
    if (imovel.is_active) {
      return NextResponse.json({ error: 'Este imóvel já está ativo.' }, { status: 409 });
    }

    const { count, error: erroAtivos } = await supabase
      .from('properties')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', user.id)
      .eq('is_active', true);
    if (erroAtivos) throw new Error(`Não foi possível verificar os imóveis ativos: ${erroAtivos.message}`);
    if (!count) {
      return NextResponse.json(
        { error: 'Seu primeiro imóvel deve usar a vaga gratuita.' },
        { status: 409 }
      );
    }

    const { data, error: erroAtivacao } = await supabase
      .from('properties')
      .update({ is_active: true, is_paid_slot: true, plan_type: 'commission_5' })
      .eq('id', propertyId)
      .eq('owner_id', user.id)
      .select('id')
      .maybeSingle();
    if (erroAtivacao) throw new Error(`Não foi possível ativar o plano parceiro: ${erroAtivacao.message}`);
    if (!data) throw new Error('O imóvel não foi atualizado. Atualize a página e tente novamente.');

    return NextResponse.json({ success: true, planType: 'commission_5' });
  } catch (error) {
    console.error('Erro ao ativar plano parceiro:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Não foi possível ativar o plano parceiro.' },
      { status: 500 }
    );
  }
}
