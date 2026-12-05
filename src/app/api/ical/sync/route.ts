import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

const TAMANHO_MAXIMO_ICS = 2 * 1024 * 1024;
const TAMANHO_PAGINA_BOOKINGS = 1000;
const MAX_REDIRECTS = 3;
const DOMINIOS_ICAL_PERMITIDOS = ['airbnb.com', 'booking.com'];

function validarUrlIcal(valor: string) {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    throw new Error('Informe um link iCal válido do Airbnb ou Booking.');
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const dominioPermitido = DOMINIOS_ICAL_PERMITIDOS.some(
    (dominio) => host === dominio || host.endsWith(`.${dominio}`)
  );
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    !dominioPermitido
  ) {
    throw new Error('Use um link HTTPS válido do Airbnb ou Booking.');
  }

  return url;
}

async function baixarCalendario(urlInicial: URL) {
  let urlAtual = urlInicial;

  for (let redirecionamentos = 0; redirecionamentos <= MAX_REDIRECTS; redirecionamentos++) {
    const resposta = await fetch(urlAtual, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: { Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.1' },
    });

    if (resposta.status >= 300 && resposta.status < 400) {
      const localizacao = resposta.headers.get('location');
      if (!localizacao || redirecionamentos === MAX_REDIRECTS) {
        throw new Error('O link iCal excedeu o limite de redirecionamentos.');
      }
      urlAtual = validarUrlIcal(new URL(localizacao, urlAtual).toString());
      continue;
    }

    if (!resposta.ok) throw new Error('Não foi possível ler o link iCal informado.');
    const tamanhoInformado = Number(resposta.headers.get('content-length'));
    if (Number.isFinite(tamanhoInformado) && tamanhoInformado > TAMANHO_MAXIMO_ICS) {
      throw new Error('O arquivo iCal excede o limite permitido de 2 MB.');
    }

    const leitor = resposta.body?.getReader();
    if (!leitor) throw new Error('O link iCal não retornou um arquivo legível.');
    const partes: Uint8Array[] = [];
    let tamanhoTotal = 0;
    while (true) {
      const { done, value } = await leitor.read();
      if (done) break;
      tamanhoTotal += value.byteLength;
      if (tamanhoTotal > TAMANHO_MAXIMO_ICS) {
        await leitor.cancel();
        throw new Error('O arquivo iCal excede o limite permitido de 2 MB.');
      }
      partes.push(value);
    }
    const bytes = new Uint8Array(tamanhoTotal);
    let deslocamento = 0;
    for (const parte of partes) {
      bytes.set(parte, deslocamento);
      deslocamento += parte.byteLength;
    }
    const conteudo = new TextDecoder().decode(bytes);
    if (!conteudo.includes('BEGIN:VCALENDAR')) {
      throw new Error('O endereço informado não retornou um calendário iCal válido.');
    }
    return conteudo;
  }

  throw new Error('Não foi possível seguir os redirecionamentos do calendário.');
}

function dataIcalValida(valor: string) {
  const ano = Number(valor.slice(0, 4));
  const mes = Number(valor.slice(4, 6));
  const dia = Number(valor.slice(6, 8));
  const data = new Date(Date.UTC(ano, mes - 1, dia));
  if (
    data.getUTCFullYear() !== ano ||
    data.getUTCMonth() !== mes - 1 ||
    data.getUTCDate() !== dia
  ) {
    return null;
  }
  return `${valor.slice(0, 4)}-${valor.slice(4, 6)}-${valor.slice(6, 8)}`;
}

function extrairEventosIcal(texto: string) {
  const conteudo = texto.replace(/\r?\n[ \t]/g, '');
  const expressaoEvento = /BEGIN:VEVENT([\s\S]*?)END:VEVENT/gi;
  const eventos = new Map<string, { checkIn: string; checkOut: string }>();
  let blocosLidos = 0;
  let eventosInvalidos = 0;
  let bloco: RegExpExecArray | null;

  while ((bloco = expressaoEvento.exec(conteudo)) !== null) {
    blocosLidos++;
    const inicio = bloco[1].match(/(?:^|\r?\n)DTSTART(?:;[^:\r\n]*)?:(\d{8})/i);
    const fim = bloco[1].match(/(?:^|\r?\n)DTEND(?:;[^:\r\n]*)?:(\d{8})/i);
    const checkIn = inicio ? dataIcalValida(inicio[1]) : null;
    const checkOut = fim ? dataIcalValida(fim[1]) : null;

    if (!checkIn || !checkOut || checkOut <= checkIn) {
      eventosInvalidos++;
      continue;
    }

    eventos.set(`${checkIn}/${checkOut}`, { checkIn, checkOut });
  }

  if (blocosLidos > 0 && eventos.size === 0) {
    throw new Error('O calendário contém eventos, mas as datas DTSTART/DTEND não puderam ser interpretadas.');
  }

  if (eventosInvalidos > 0) {
    console.warn(`Calendário iCal: ${eventosInvalidos} evento(s) sem datas válidas foram ignorados.`);
  }

  return [...eventos.values()];
}

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization') || '';
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!accessToken) {
    return NextResponse.json({ error: 'Entre na sua conta para sincronizar o calendário.' }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: 'Envie dados válidos para sincronização.' }, { status: 400 });
  }
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return NextResponse.json({ error: 'Dados incompletos para sincronização.' }, { status: 400 });
  }

  const dados = payload as Record<string, unknown>;
  const propertyId =
    typeof dados.property_id === 'string'
      ? dados.property_id.trim()
      : typeof dados.propertyId === 'string'
        ? dados.propertyId.trim()
        : '';
  const valorUrl =
    typeof dados.ical_url === 'string'
      ? dados.ical_url.trim()
      : typeof dados.icalUrl === 'string'
        ? dados.icalUrl.trim()
        : '';
  if (!propertyId || !valorUrl) {
    return NextResponse.json({ error: 'Informe o imóvel e o link iCal.' }, { status: 400 });
  }

  let urlIcal: URL;
  try {
    urlIcal = validarUrlIcal(valorUrl);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Link iCal inválido.' },
      { status: 400 }
    );
  }

  try {
    const supabaseAutenticado = createAuthenticatedSupabaseClient(accessToken);
    const { data: { user }, error: erroUsuario } = await supabaseAutenticado.auth.getUser(accessToken);
    if (erroUsuario || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    const { data: imovel, error: erroImovel } = await supabaseAutenticado
      .from('properties')
      .select('id')
      .eq('id', propertyId)
      .eq('owner_id', user.id)
      .maybeSingle();
    if (erroImovel) throw erroImovel;
    if (!imovel) {
      return NextResponse.json({ error: 'Imóvel não encontrado ou você não tem permissão para editá-lo.' }, { status: 404 });
    }

    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    const supabaseDados = serviceRoleKey
      ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey)
      : supabaseAutenticado;
    const eventos = extrairEventosIcal(await baixarCalendario(urlIcal));
    const chavesEventos = new Set(eventos.map(({ checkIn, checkOut }) => `${checkIn}/${checkOut}`));
    const reservasExistentes: {
      id: string;
      check_in: string;
      check_out: string;
      status: string | null;
    }[] = [];
    let inicioPagina = 0;

    while (true) {
      const { data, error } = await supabaseDados
        .from('bookings')
        .select('id, check_in, check_out, status')
        .eq('property_id', imovel.id)
        .range(inicioPagina, inicioPagina + TAMANHO_PAGINA_BOOKINGS - 1);
      if (error) throw error;

      const pagina = data || [];
      reservasExistentes.push(...pagina);
      if (pagina.length < TAMANHO_PAGINA_BOOKINGS) break;
      inicioPagina += TAMANHO_PAGINA_BOOKINGS;
    }

    const estadosCancelados = new Set(['cancelled', 'canceled', 'rejected']);
    const chavesAtivas = new Set(
      reservasExistentes
        .filter((reserva) => !estadosCancelados.has((reserva.status || '').toLowerCase()))
        .map((reserva) => `${reserva.check_in}/${reserva.check_out}`)
    );
    const bloqueiosAntigos = reservasExistentes.filter(
      (reserva) =>
        reserva.status === 'blocked_ical' &&
        !chavesEventos.has(`${reserva.check_in}/${reserva.check_out}`)
    );

    const paraInserir = eventos.filter(
      ({ checkIn, checkOut }) => !chavesAtivas.has(`${checkIn}/${checkOut}`)
    );
    if (paraInserir.length > 0) {
      const { error } = await supabaseDados.from('bookings').insert(
        paraInserir.map(({ checkIn, checkOut }) => ({
          property_id: imovel.id,
          guest_id: user.id,
          check_in: checkIn,
          check_out: checkOut,
          nights: Math.round(
            (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000
          ),
          cleaning_fee: 0,
          total_price: 0,
          status: 'blocked_ical',
        }))
      );
      if (error) throw error;
    }

    if (bloqueiosAntigos.length > 0) {
      const { error } = await supabaseDados
        .from('bookings')
        .delete()
        .eq('property_id', imovel.id)
        .eq('status', 'blocked_ical')
        .in('id', bloqueiosAntigos.map((reserva) => reserva.id));
      if (error) throw error;
    }

    const sincronizadoEm = new Date().toISOString();
    const { data: atualizado, error: erroAtualizacao } = await supabaseAutenticado
      .from('properties')
      .update({
        ical_url: urlIcal.toString(),
        ical_last_synced_at: sincronizadoEm,
      })
      .eq('id', imovel.id)
      .eq('owner_id', user.id)
      .select('id')
      .maybeSingle();
    if (erroAtualizacao) throw erroAtualizacao;
    if (!atualizado) throw new Error('Não foi possível salvar o status da sincronização.');

    return NextResponse.json({
      sucesso: true,
      importados: paraInserir.length,
      removidos: bloqueiosAntigos.length,
      eventos: eventos.length,
      sincronizadoEm,
    });
  } catch (error) {
    console.error('Erro no sync iCal:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Falha ao processar arquivo iCal.' },
      { status: 502 }
    );
  }
}
