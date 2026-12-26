import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';
import { PROPERTY_MONTHLY_PRICE } from '@/lib/billing';

const ADMIN_EMAIL =
  (process.env.ADMIN_EMAIL || process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').trim().toLowerCase() ||
  'eduardovignardi@gmail.com';

type MercadoPagoError = {
  message?: string;
  error?: string;
  cause?: Array<{ description?: string; code?: string }>;
};

type MercadoPagoSubscriptionResponse = MercadoPagoError & {
  id?: string;
  init_point?: string;
  sandbox_init_point?: string;
};

function parsearRespostaMercadoPago(texto: string): MercadoPagoSubscriptionResponse | null {
  let valor: unknown;
  try {
    valor = JSON.parse(texto);
  } catch {
    return null;
  }
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null;

  const registro = valor as Record<string, unknown>;
  const causas = Array.isArray(registro.cause)
    ? registro.cause.flatMap((causa) => {
        if (typeof causa !== 'object' || causa === null || Array.isArray(causa)) return [];
        const item = causa as Record<string, unknown>;
        return [{
          description: typeof item.description === 'string' ? item.description : undefined,
          code: typeof item.code === 'string' ? item.code : undefined,
        }];
      })
    : undefined;

  return {
    message: typeof registro.message === 'string' ? registro.message : undefined,
    error: typeof registro.error === 'string' ? registro.error : undefined,
    cause: causas,
    id: typeof registro.id === 'string' ? registro.id : undefined,
    init_point: typeof registro.init_point === 'string' ? registro.init_point : undefined,
    sandbox_init_point:
      typeof registro.sandbox_init_point === 'string' ? registro.sandbox_init_point : undefined,
  };
}

function mensagemErroMercadoPago(dados: MercadoPagoError | null, texto: string) {
  const causas = Array.isArray(dados?.cause)
    ? dados.cause.map((causa) => causa.description || causa.code).filter(Boolean).join('; ')
    : '';
  const detalhes = [
    dados?.message,
    causas,
    dados?.error,
  ].filter((valor): valor is string => Boolean(valor));
  return [...new Set(detalhes)].join(' — ') || texto || 'Falha ao criar a assinatura no Mercado Pago.';
}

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
      return NextResponse.json({ error: 'Confirme a troca para o Plano Mensal.' }, { status: 400 });
    }

    const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
    if (!accessToken) {
      return NextResponse.json(
        { error: 'MP_ACCESS_TOKEN não está configurado no servidor.' },
        { status: 503 }
      );
    }

    const supabaseUsuario = createAuthenticatedSupabaseClient(token);
    const { data: { user }, error: erroSessao } = await supabaseUsuario.auth.getUser(token);
    if (erroSessao || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }
    if (!user.email) {
      return NextResponse.json({ error: 'Sua conta precisa ter um e-mail para assinar o plano.' }, { status: 400 });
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
      .select('id, title, owner_id, is_active, is_paid_slot, plan_type, pending_plan_token')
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
      return NextResponse.json({ error: 'Este imóvel já está no Plano Mensal.' }, { status: 409 });
    }

    const pendingPlanToken = randomUUID();
    const { data: planoPendente, error: erroPlanoPendente } = await supabaseAdmin
      .from('properties')
      .update({ pending_plan_token: pendingPlanToken, pending_subscription_id: null })
      .eq('id', propertyId)
      .is('pending_plan_token', null)
      .select('id')
      .maybeSingle();
    if (erroPlanoPendente) throw new Error(`Não foi possível registrar a troca pendente: ${erroPlanoPendente.message}`);
    if (!planoPendente) {
      return NextResponse.json({ error: 'O plano deste imóvel acabou de ser alterado. Atualize a página.' }, { status: 409 });
    }

    const limparTrocaPendente = async () => {
      const { error } = await supabaseAdmin
        .from('properties')
        .update({ pending_plan_token: null, pending_subscription_id: null })
        .eq('id', propertyId)
        .eq('pending_plan_token', pendingPlanToken);
      if (error) throw new Error(`Não foi possível limpar a troca pendente: ${error.message}`);
    };

    const urlBase = (
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || new URL(request.url).origin
    ).replace(/\/$/, '');
    const assinatura = {
      reason: `Plano mensal GoFérias - ${String(imovel.title || 'imóvel').slice(0, 100)}`,
      external_reference: pendingPlanToken,
      payer_email: user.email,
      back_url: `${urlBase}/anfitriao?pagamento=retorno`,
      notification_url: `${urlBase}/api/webhook/mercadopago`,
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        transaction_amount: PROPERTY_MONTHLY_PRICE,
        currency_id: 'BRL',
      },
    };

    let respostaMp: Response;
    try {
      respostaMp = await fetch('https://api.mercadopago.com/preapproval', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(assinatura),
      });
    } catch (error) {
      await limparTrocaPendente();
      throw error;
    }
    const textoMp = await respostaMp.text();
    const dadosMp = parsearRespostaMercadoPago(textoMp);

    if (!respostaMp.ok || !dadosMp?.id || !dadosMp.init_point) {
      const mensagem = mensagemErroMercadoPago(dadosMp, textoMp);
      await limparTrocaPendente();
      console.error('Erro Mercado Pago ao criar assinatura:', mensagem);
      return NextResponse.json({ error: mensagem }, { status: 502 });
    }

    const pausarAssinatura = async () => {
      try {
        const resposta = await fetch(
          `https://api.mercadopago.com/preapproval/${encodeURIComponent(dadosMp.id!)}`,
          {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ status: 'paused' }),
          }
        );
        if (!resposta.ok) {
          console.error('Não foi possível pausar a assinatura sem troca pendente:', resposta.status);
        }
      } catch (error) {
        console.error('Não foi possível pausar a assinatura sem troca pendente:', error);
      }
    };

    const { data: planoSalvo, error: erroPlano } = await supabaseAdmin
      .from('properties')
      .update({ pending_subscription_id: dadosMp.id })
      .eq('id', propertyId)
      .eq('pending_plan_token', pendingPlanToken)
      .select('id')
      .maybeSingle();
    if (erroPlano) {
      console.error('Não foi possível gravar o plano mensal do imóvel:', erroPlano);
      await pausarAssinatura();
      await limparTrocaPendente();
      throw new Error(
        `Assinatura criada, mas a troca pendente não foi salva no imóvel: ${erroPlano.message}`
      );
    }

    if (!planoSalvo) {
      const { data: estadoAtual, error: erroEstado } = await supabaseAdmin
        .from('properties')
        .select('plan_type')
        .eq('id', propertyId)
        .maybeSingle();
      if (erroEstado || estadoAtual?.plan_type !== 'monthly_fixed') {
        await pausarAssinatura();
        await limparTrocaPendente();
        throw new Error('A troca pendente foi encerrada antes de associar a assinatura. Tente novamente.');
      }
    }

    const checkoutUrl =
      accessToken.startsWith('TEST-') && dadosMp.sandbox_init_point
        ? dadosMp.sandbox_init_point
        : dadosMp.init_point;
    return NextResponse.json({ checkoutUrl, subscriptionId: dadosMp.id });
  } catch (error) {
    console.error('Erro em /api/checkout:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Erro interno ao iniciar a assinatura.' },
      { status: 500 }
    );
  }
}
