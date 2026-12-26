import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';
import { PARTNER_COMMISSION_RATE } from '@/lib/billing';

const ADMIN_EMAIL =
  (process.env.ADMIN_EMAIL || process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').trim().toLowerCase() ||
  'eduardovignardi@gmail.com';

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
    if (body?.aceitouTermos !== true) {
      return NextResponse.json(
        { error: 'É necessário aceitar o Termo de Adesão do Anfitrião para continuar.' },
        { status: 400 }
      );
    }
    if (body?.confirmouTroca !== true) {
      return NextResponse.json({ error: 'Confirme a troca para o Plano Parceiro.' }, { status: 400 });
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
    const administrador = user.email?.trim().toLowerCase() === ADMIN_EMAIL;
    const { data: imovel, error: erroImovel } = await supabaseAdmin
      .from('properties')
      .select('id, owner_id, is_active, is_paid_slot, plan_type, pending_plan_token')
      .eq('id', propertyId)
      .maybeSingle();
    if (erroImovel) throw new Error(`Não foi possível verificar o imóvel: ${erroImovel.message}`);
    if (!imovel || (!administrador && imovel.owner_id !== user.id)) {
      return NextResponse.json({ error: 'Imóvel não encontrado ou sem permissão para ativá-lo.' }, { status: 404 });
    }
    if (imovel.pending_plan_token) {
      return NextResponse.json({ error: 'Já existe uma troca de plano aguardando pagamento.' }, { status: 409 });
    }
    const planoAtual =
      imovel.plan_type === 'commission_5'
        ? 'commission_5'
        : imovel.plan_type === 'monthly_fixed' || imovel.is_paid_slot
          ? 'monthly_fixed'
          : imovel.plan_type || 'free';
    if (planoAtual === 'monthly_fixed') {
      return NextResponse.json(
        { error: 'Este imóvel já está no Plano Mensal. O sistema não registra o período pago para agendar a troca com segurança.' },
        { status: 409 }
      );
    }

    const taxaComissaoAnterior = imovel.plan_type === 'commission_5' ? PARTNER_COMMISSION_RATE : 0;
    const { error: erroReservas } = await supabaseAdmin
      .from('bookings')
      .update({ commission_rate: taxaComissaoAnterior })
      .eq('property_id', propertyId)
      .is('commission_rate', null);
    if (erroReservas) throw new Error(`Não foi possível preservar a comissão das reservas existentes: ${erroReservas.message}`);

    const { data, error: erroAtivacao } = await supabaseAdmin
      .from('properties')
      .update({ is_active: true, is_paid_slot: true, plan_type: 'commission_5' })
      .eq('id', propertyId)
      .is('pending_plan_token', null)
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
