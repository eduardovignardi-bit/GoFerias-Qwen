import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

type EventoNotificacao = 'nova_solicitacao' | 'reserva_aprovada' | 'pagamento_confirmado';
const eventosNotificacao: readonly string[] = [
  'nova_solicitacao',
  'reserva_aprovada',
  'pagamento_confirmado',
];

function ehEventoNotificacao(valor: string): valor is EventoNotificacao {
  return eventosNotificacao.includes(valor);
}

function escaparHtml(valor: unknown): string {
  return String(valor ?? '').replace(/[&<>"']/g, (caractere) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[caractere] || caractere);
}

function formatarData(valor: unknown): string {
  const data = typeof valor === 'string' ? new Date(`${valor.slice(0, 10)}T12:00:00`) : null;
  return data && Number.isFinite(data.getTime())
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(data)
    : 'Data não informada';
}

function formatarTelefone(valor: unknown): string {
  const telefone = String(valor || '').replace(/\D/g, '');
  if (telefone.length < 10 || telefone.length > 15) return '';
  return telefone.startsWith('55') ? telefone : `55${telefone}`;
}

function linkWhatsApp(telefone: string, mensagem: string): string {
  return `https://wa.me/${telefone}?text=${encodeURIComponent(mensagem)}`;
}

function emailSeguroParaLog(email: string): string {
  const [usuario, dominio] = email.split('@');
  if (!usuario || !dominio) return 'inválido';
  return `${usuario.slice(0, 1)}***@${dominio}`;
}

function obterUrlBase(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, '') ||
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ||
    'https://www.goferias.com.br'
  );
}

async function obterSessao(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '')?.[1]?.trim();
  if (!token) return null;

  const supabaseUser = createAuthenticatedSupabaseClient(token);
  const { data: { user }, error } = await supabaseUser.auth.getUser(token);
  return error || !user ? null : user;
}

async function enviarEmail(
  apiKey: string,
  remetente: string,
  destinatario: string,
  assunto: string,
  html: string
): Promise<boolean> {
  try {
    console.log('[Notificar] Enviando para Resend:', {
      destinatario: emailSeguroParaLog(destinatario),
      assunto,
    });
    const resposta = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: remetente, to: [destinatario], subject: assunto, html }),
      signal: AbortSignal.timeout(6000),
    });

    const respostaTexto = await resposta.text();
    console.log('[Notificar] Resposta HTTP do Resend:', resposta.status, respostaTexto);
    if (!resposta.ok) {
      console.error('[Notificar Erro] Resend recusou o e-mail:', resposta.status, respostaTexto);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[Notificar Erro] Falha no fetch do Resend:', error);
    return false;
  }
}

export async function GET(request: Request) {
  try {
    const user = await obterSessao(request);
    if (!user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const bookingId = new URL(request.url).searchParams.get('bookingId')?.trim() || '';
    if (!bookingId) {
      return NextResponse.json({ error: 'Informe a reserva para gerar o contato.' }, { status: 400 });
    }

    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    if (!serviceRoleKey) {
      return NextResponse.json({ error: 'Contato do anfitrião indisponível no momento.' }, { status: 503 });
    }

    const supabaseAdmin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey);
    const { data: reserva, error: erroReserva } = await supabaseAdmin
      .from('bookings')
      .select('id, property_id, guest_id, check_in, check_out, status')
      .eq('id', bookingId)
      .maybeSingle();

    if (erroReserva) throw erroReserva;
    if (!reserva) return NextResponse.json({ error: 'Reserva não encontrada.' }, { status: 404 });
    if (reserva.guest_id !== user.id) {
      return NextResponse.json({ error: 'Você não tem acesso a esta reserva.' }, { status: 403 });
    }
    if (!['confirmed', 'paid'].includes(String(reserva.status || '').toLowerCase())) {
      return NextResponse.json({ error: 'O contato fica disponível após a confirmação do pagamento.' }, { status: 403 });
    }

    const { data: imovel, error: erroImovel } = await supabaseAdmin
      .from('properties')
      .select('title, owner_id')
      .eq('id', reserva.property_id)
      .maybeSingle();
    if (erroImovel) throw erroImovel;
    if (!imovel?.owner_id) {
      return NextResponse.json({ error: 'Anfitrião não encontrado para esta reserva.' }, { status: 404 });
    }

    const { data: perfil, error: erroPerfil } = await supabaseAdmin
      .from('profiles')
      .select('whatsapp')
      .eq('id', imovel.owner_id)
      .maybeSingle();
    if (erroPerfil) throw erroPerfil;

    const telefone = formatarTelefone(perfil?.whatsapp);
    if (!telefone) {
      return NextResponse.json({ error: 'O anfitrião ainda não cadastrou um WhatsApp de contato.' }, { status: 404 });
    }

    const urlBase = obterUrlBase();
    const mensagem = `Olá! Já efetuei o pagamento da minha reserva no GoFérias para "${imovel.title || 'o imóvel'}", de ${formatarData(reserva.check_in)} a ${formatarData(reserva.check_out)}. Estou enviando o comprovante. ${urlBase}/viagens`;

    return NextResponse.json({ whatsappUrl: linkWhatsApp(telefone, mensagem) });
  } catch (error) {
    console.error('Erro ao preparar contato WhatsApp da reserva:', error);
    return NextResponse.json({ error: 'Não foi possível preparar o contato com o anfitrião.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  console.log('[Notificar] Início da rota POST.');
  console.log('[Notificar] RESEND_API_KEY configurada:', Boolean(process.env.RESEND_API_KEY?.trim()));

  try {
    const body: unknown = await request.json().catch(() => null);
    if (typeof body !== 'object' || body === null) {
      return NextResponse.json({ error: 'Dados da notificação inválidos.' }, { status: 400 });
    }

    const bookingId =
      'bookingId' in body && typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
    const evento =
      'evento' in body && typeof body.evento === 'string' ? body.evento : '';
    if (!bookingId || !ehEventoNotificacao(evento)) {
      console.error('[Notificar Erro] bookingId ou evento inválido.');
      return NextResponse.json({ error: 'Informe a reserva e um evento válido.' }, { status: 400 });
    }
    console.log('[Notificar] Evento recebido:', { evento, bookingId });

    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    console.log('[Notificar] SUPABASE_SERVICE_ROLE_KEY configurada:', Boolean(serviceRoleKey));
    const internalToken = request.headers.get('x-internal-notification-token') || '';
    const chamadaInterna = Boolean(serviceRoleKey && internalToken === serviceRoleKey);

    let user: Awaited<ReturnType<typeof obterSessao>> = null;
    if (evento === 'pagamento_confirmado') {
      if (!chamadaInterna) {
        console.error('[Notificar Erro] Evento de pagamento sem autorização interna.');
        return NextResponse.json({ error: 'Notificação de pagamento não autorizada.' }, { status: 401 });
      }
    } else {
      user = await obterSessao(request);
      if (!user) {
        console.error('[Notificar Erro] Sessão ausente ou inválida.');
        return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
      }
    }

    if (!serviceRoleKey) {
      console.error('[Notificar Erro] Chave administrativa do Supabase ausente.');
      return NextResponse.json({ notificado: false, aviso: 'Serviço de dados indisponível.' });
    }

    const supabaseAdmin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey);
    const { data: reserva, error: erroReserva } = await supabaseAdmin
      .from('bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();

    if (erroReserva) throw erroReserva;
    if (!reserva) {
      console.error('[Notificar Erro] Reserva não encontrada:', bookingId);
      return NextResponse.json({ error: 'Reserva não encontrada.' }, { status: 404 });
    }

    const { data: imovel, error: erroImovel } = await supabaseAdmin
      .from('properties')
      .select('*')
      .eq('id', reserva.property_id)
      .maybeSingle();
    if (erroImovel) throw erroImovel;
    if (!imovel) {
      console.error('[Notificar Erro] Imóvel da reserva não encontrado:', reserva.property_id);
      return NextResponse.json({ error: 'Imóvel da reserva não encontrado.' }, { status: 404 });
    }

    if (evento === 'nova_solicitacao' && reserva.guest_id !== user?.id) {
      console.error('[Notificar Erro] Hóspede não é dono da solicitação.');
      return NextResponse.json({ error: 'Você não tem permissão para notificar esta reserva.' }, { status: 403 });
    }
    if (evento === 'reserva_aprovada' && imovel.owner_id !== user?.id) {
      console.error('[Notificar Erro] Usuário não é anfitrião do imóvel.');
      return NextResponse.json({ error: 'Você não tem permissão para notificar esta reserva.' }, { status: 403 });
    }

    const [resultadoAnfitriao, resultadoHospede, resultadoPerfil] = await Promise.all([
      imovel.owner_id
        ? supabaseAdmin.auth.admin.getUserById(imovel.owner_id)
        : Promise.resolve({ data: { user: null }, error: null }),
      reserva.guest_id
        ? supabaseAdmin.auth.admin.getUserById(reserva.guest_id)
        : Promise.resolve({ data: { user: null }, error: null }),
      imovel.owner_id
        ? supabaseAdmin.from('profiles').select('email, whatsapp').eq('id', imovel.owner_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    if (resultadoPerfil.error) throw resultadoPerfil.error;

    const emailAnfitriao =
      resultadoAnfitriao.data.user?.email?.trim() ||
      (typeof resultadoPerfil.data?.email === 'string' && resultadoPerfil.data.email.trim()) ||
      'eduardovignardi@gmail.com';
    const emailHospede = resultadoHospede.data.user?.email?.trim() || '';
    if (resultadoAnfitriao.error) {
      console.error('[Notificar Erro] Não foi possível consultar e-mail do anfitrião em auth.users:', resultadoAnfitriao.error);
    }
    if (resultadoHospede.error) {
      console.error('[Notificar Erro] Não foi possível consultar e-mail do hóspede em auth.users:', resultadoHospede.error);
    }
    console.log('[Notificar] Destinatários encontrados:', {
      anfitriao: emailSeguroParaLog(emailAnfitriao),
      anfitriaoEncontradoEmAuth: Boolean(resultadoAnfitriao.data.user?.email),
      hospede: emailHospede ? emailSeguroParaLog(emailHospede) : 'não encontrado',
      evento,
    });
    const titulo = String(imovel.title || 'Imóvel GoFérias');
    const checkIn = formatarData(reserva.check_in);
    const checkOut = formatarData(reserva.check_out);
    const total = Number(reserva.total_price) || 0;
    const totalFormatado = total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const urlBase = obterUrlBase();
    const tituloHtml = escaparHtml(titulo);
    const checkInHtml = escaparHtml(checkIn);
    const checkOutHtml = escaparHtml(checkOut);
    const totalHtml = escaparHtml(totalFormatado);
    const urlAnfitriao = `${urlBase}/anfitriao`;
    const urlViagens = `${urlBase}/viagens`;
    const enderecoCompleto = [
      imovel.street,
      imovel.street_number,
      imovel.neighborhood,
      imovel.city,
      imovel.state,
      imovel.zip_code,
    ].filter(Boolean).join(', ');

    let assunto = '';
    let htmlHospede = '';
    let htmlAnfitriao = '';
    const reservaInstantanea =
      evento === 'nova_solicitacao' &&
      String(reserva.status || '').toLowerCase() === 'approved';

    if (evento === 'nova_solicitacao') {
      assunto = reservaInstantanea
        ? `Nova reserva instantânea: ${titulo}`
        : `Nova solicitação de reserva: ${titulo}`;
      htmlAnfitriao = `
        <h2>${reservaInstantanea ? 'Nova reserva instantânea' : 'Nova solicitação de reserva'}</h2>
        <p>O imóvel <strong>${tituloHtml}</strong> ${reservaInstantanea ? 'recebeu uma reserva instantânea.' : 'recebeu uma solicitação.'}</p>
        <p><strong>Check-in:</strong> ${checkInHtml}<br><strong>Check-out:</strong> ${checkOutHtml}<br><strong>Total:</strong> ${totalHtml}</p>
        <p><a href="${escaparHtml(urlAnfitriao)}">Acessar painel do anfitrião</a></p>`;
    } else if (evento === 'reserva_aprovada') {
      assunto = `Sua reserva foi aprovada: ${titulo}`;
      htmlHospede = `
        <h2>Sua reserva foi aprovada!</h2>
        <p>O anfitrião aprovou sua estadia em <strong>${tituloHtml}</strong>, de ${checkInHtml} a ${checkOutHtml}.</p>
        <p>Acesse suas viagens para concluir o pagamento.</p>
        <p><a href="${escaparHtml(urlViagens)}">Ir para Minhas Viagens e pagar</a></p>`;
    } else {
      assunto = `Pagamento confirmado: ${titulo}`;
      htmlHospede = `
        <h2>Pagamento confirmado</h2>
        <p>Sua reserva em <strong>${tituloHtml}</strong> está confirmada, de ${checkInHtml} a ${checkOutHtml}.</p>
        <p><strong>Endereço do imóvel:</strong> ${escaparHtml(enderecoCompleto || 'Consulte os detalhes da reserva em Minhas Viagens.')}</p>
        <p><a href="${escaparHtml(urlViagens)}">Ver detalhes da viagem</a></p>`;
      htmlAnfitriao = `
        <h2>Pagamento de reserva confirmado</h2>
        <p>O pagamento da reserva em <strong>${tituloHtml}</strong> foi confirmado.</p>
        <p><strong>Check-in:</strong> ${checkInHtml}<br><strong>Check-out:</strong> ${checkOutHtml}<br><strong>Total:</strong> ${totalHtml}</p>
        <p><a href="${escaparHtml(urlAnfitriao)}">Acessar painel do anfitrião</a></p>`;
    }

    let whatsappUrl: string | null = null;
    if (evento === 'nova_solicitacao' && resultadoPerfil.data?.whatsapp) {
      const telefone = formatarTelefone(resultadoPerfil.data.whatsapp);
      if (telefone) {
        whatsappUrl = linkWhatsApp(
          telefone,
          reservaInstantanea
            ? `Olá! Acabei de fazer uma reserva instantânea no GoFérias para "${titulo}" (${checkIn} até ${checkOut}, total ${totalFormatado}).`
            : `Olá! Acabei de solicitar uma reserva no GoFérias para "${titulo}" (${checkIn} até ${checkOut}, total ${totalFormatado}). Poderia confirmar a disponibilidade? ${urlAnfitriao}`
        );
      }
    }

    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (!resendKey) {
      console.error('[Notificar Erro] RESEND_API_KEY ausente; e-mail não enviado.');
      return NextResponse.json({ notificado: false, whatsappUrl });
    }

    const remetente = process.env.RESEND_FROM_EMAIL?.trim() || 'GoFérias <onboarding@resend.dev>';
    const envios: Promise<boolean>[] = [];
    if (htmlAnfitriao) {
      const destinatariosAnfitriao = [...new Set([emailAnfitriao, 'eduardovignardi@gmail.com'])];
      envios.push(...destinatariosAnfitriao.map((email) =>
        enviarEmail(resendKey, remetente, email, assunto, htmlAnfitriao)
      ));
    }
    if (htmlHospede && emailHospede) {
      envios.push(enviarEmail(resendKey, remetente, emailHospede, assunto, htmlHospede));
    } else if (htmlHospede) {
      console.error('E-mail do hóspede não encontrado para notificação de reserva.');
    }

    const resultados = await Promise.all(envios);
    console.log('[Notificar] Resultado dos envios:', {
      total: resultados.length,
      enviados: resultados.filter(Boolean).length,
    });
    return NextResponse.json({ notificado: resultados.some(Boolean), whatsappUrl });
  } catch (error) {
    console.error('[Notificar Erro] Falha inesperada na rota:', error);
    return NextResponse.json({ notificado: false, whatsappUrl: null });
  }
}
