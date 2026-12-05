import { NextResponse } from 'next/server';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';
import { ADDITIONAL_PROPERTY_MONTHLY_PRICE } from '@/lib/billing';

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

    const accessToken = process.env.MP_ACCESS_TOKEN?.trim();
    if (!accessToken) {
      return NextResponse.json(
        { error: 'MP_ACCESS_TOKEN não está configurado no servidor.' },
        { status: 503 }
      );
    }

    const supabase = createAuthenticatedSupabaseClient(token);
    const { data: { user }, error: erroSessao } = await supabase.auth.getUser(token);
    if (erroSessao || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }
    if (!user.email) {
      return NextResponse.json({ error: 'Sua conta precisa ter um e-mail para assinar o plano.' }, { status: 400 });
    }

    const { data: imovel, error: erroImovel } = await supabase
      .from('properties')
      .select('id, title, owner_id, is_active, plan_type')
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
        { error: 'Use a vaga gratuita para ativar seu primeiro imóvel.' },
        { status: 409 }
      );
    }

    const urlBase = (
      process.env.NEXT_PUBLIC_SITE_URL?.trim() || new URL(request.url).origin
    ).replace(/\/$/, '');
    const assinatura = {
      reason: `Plano mensal GoFérias - ${String(imovel.title || 'imóvel adicional').slice(0, 100)}`,
      external_reference: propertyId,
      payer_email: user.email,
      back_url: `${urlBase}/anfitriao?pagamento=retorno`,
      notification_url: `${urlBase}/api/webhook/mercadopago`,
      auto_recurring: {
        frequency: 1,
        frequency_type: 'months',
        transaction_amount: ADDITIONAL_PROPERTY_MONTHLY_PRICE,
        currency_id: 'BRL',
      },
    };

    const respostaMp = await fetch('https://api.mercadopago.com/preapproval', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(assinatura),
    });
    const textoMp = await respostaMp.text();
    const dadosMp = parsearRespostaMercadoPago(textoMp);

    if (!respostaMp.ok || !dadosMp?.init_point) {
      const mensagem = mensagemErroMercadoPago(dadosMp, textoMp);
      console.error('Erro Mercado Pago ao criar assinatura:', mensagem);
      return NextResponse.json({ error: mensagem }, { status: 502 });
    }

    const { data: planoSalvo, error: erroPlano } = await supabase
      .from('properties')
      .update({ plan_type: 'monthly_fixed', is_paid_slot: true })
      .eq('id', propertyId)
      .eq('owner_id', user.id)
      .select('id')
      .maybeSingle();
    if (erroPlano || !planoSalvo) {
      console.error('Não foi possível gravar o plano mensal do imóvel:', erroPlano);
      if (dadosMp.id) {
        await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(dadosMp.id)}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`,
          },
          body: JSON.stringify({ status: 'paused' }),
        }).catch((erro: unknown) => console.error('Não foi possível pausar a assinatura sem plano salvo:', erro));
      }
      throw new Error(
        `Assinatura criada, mas o plano não foi salvo no imóvel: ${erroPlano?.message || 'atualização sem registro retornado.'}`
      );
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
