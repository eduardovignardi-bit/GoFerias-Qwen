import { NextResponse } from 'next/server';
import { qwenClient } from '@/lib/openai';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';
import { removerFotosImportadas, salvarFotosImportadas } from '@/lib/server/property-images';
import { extrairDadosAirbnbDoTexto } from '@/lib/airbnb-text-extractor';
import { limparTituloImovel } from '@/lib/property-title';

const HOSTS_AIRBNB = new Set(['airbnb.com.br', 'www.airbnb.com.br', 'airbnb.com', 'www.airbnb.com']);

type DadosImovel = {
  titulo?: string;
  descricao?: string;
  localizacao?: string;
  preco_noite?: number;
  cidade?: string;
  estado?: string;
  bairro?: string;
  hospedes?: number;
  quartos?: number;
  camas?: number;
  banheiros?: number;
};

function isRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function normalizarUrlAirbnb(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.length > 2048) return null;

  try {
    const url = new URL(valor);
    const id = /^\/rooms\/(\d+)(?:\/|$)/.exec(url.pathname)?.[1];
    if (
      url.protocol !== 'https:' ||
      !HOSTS_AIRBNB.has(url.hostname.toLowerCase()) ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443') ||
      !id
    ) {
      return null;
    }

    return `https://www.airbnb.com.br/rooms/${id}`;
  } catch {
    return null;
  }
}

function obterMetadado(html: string, nome: string): string {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const identificador = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1];
    if (identificador?.toLowerCase() !== nome.toLowerCase()) continue;
    return tag.match(/\bcontent\s*=\s*["']([^"']*)["']/i)?.[1] || '';
  }
  return '';
}

function lerDadosImovel(valor: unknown): DadosImovel | null {
  if (!isRegistro(valor)) return null;

  const { titulo, descricao, localizacao, preco_noite: precoNoite } = valor;
  const dados: DadosImovel = {
    ...(typeof titulo === 'string' ? { titulo } : {}),
    ...(typeof descricao === 'string' ? { descricao } : {}),
    ...(typeof localizacao === 'string' ? { localizacao } : {}),
    ...(typeof precoNoite === 'number' && Number.isFinite(precoNoite) ? { preco_noite: precoNoite } : {}),
    ...(typeof valor.cidade === 'string' ? { cidade: valor.cidade } : {}),
    ...(typeof valor.estado === 'string' ? { estado: valor.estado } : {}),
    ...(typeof valor.bairro === 'string' ? { bairro: valor.bairro } : {}),
    ...(typeof valor.hospedes === 'number' && Number.isFinite(valor.hospedes) ? { hospedes: valor.hospedes } : {}),
    ...(typeof valor.quartos === 'number' && Number.isFinite(valor.quartos) ? { quartos: valor.quartos } : {}),
    ...(typeof valor.camas === 'number' && Number.isFinite(valor.camas) ? { camas: valor.camas } : {}),
    ...(typeof valor.banheiros === 'number' && Number.isFinite(valor.banheiros) ? { banheiros: valor.banheiros } : {}),
  };
  return Object.keys(dados).length > 0 ? dados : null;
}

function respostaPreenchimentoManual() {
  return NextResponse.json(
    {
      bloqueioAirbnb: true,
      error:
        'Não foi possível importar este anúncio automaticamente. O Airbnb pode bloquear a leitura; cole a descrição do anúncio no campo manual para continuar.',
    },
    { status: 422 }
  );
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get('authorization') || '';
    const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!accessToken) {
      return NextResponse.json({ error: 'Usuário não autenticado. Faça login novamente.' }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Envie os dados da importação em JSON válido.' }, { status: 400 });
    }
    if (!isRegistro(body)) {
      return NextResponse.json({ error: 'Dados da importação inválidos.' }, { status: 400 });
    }

    const url = normalizarUrlAirbnb(body.url);
    if (!url) {
      return NextResponse.json(
        { error: 'Informe uma URL HTTPS válida de anúncio Airbnb (/rooms/...).' },
        { status: 400 }
      );
    }
    const textoManual =
      typeof body.textoManual === 'string' ? body.textoManual.trim().slice(0, 10_000) : '';

    const supabaseAutenticado = createAuthenticatedSupabaseClient(accessToken);
    const {
      data: { user },
      error: erroUsuario,
    } = await supabaseAutenticado.auth.getUser(accessToken);
    if (erroUsuario || !user) {
      return NextResponse.json({ error: 'Sessão inválida. Entre novamente.' }, { status: 401 });
    }

    let fotoCapa = '';
    let tituloOriginal = '';
    let descricaoOriginal = '';

    if (!textoManual) {
      let html: string;
      try {
        const htmlRes = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
          },
          signal: AbortSignal.timeout(10_000),
          cache: 'no-store',
        });
        if (!htmlRes.ok) throw new Error(`Resposta HTTP ${htmlRes.status}`);
        const tipoConteudo = htmlRes.headers.get('content-type') || '';
        if (!tipoConteudo.toLowerCase().includes('text/html')) {
          throw new Error('O link não retornou uma página HTML.');
        }
        html = await htmlRes.text();
        if (html.length > 2 * 1024 * 1024) throw new Error('A página é grande demais para leitura automática.');
      } catch (error) {
        console.warn('Leitura automática do Airbnb indisponível:', error);
        return respostaPreenchimentoManual();
      }

      fotoCapa = obterMetadado(html, 'og:image');
      tituloOriginal = obterMetadado(html, 'og:title');
      descricaoOriginal = obterMetadado(html, 'og:description');
      if (!tituloOriginal && !descricaoOriginal) return respostaPreenchimentoManual();
    }

    let dadosImovel: DadosImovel;
    if (textoManual) {
      const dadosExtraidos = extrairDadosAirbnbDoTexto(textoManual);
      const precoExtraido = Number(dadosExtraidos.pricePerNight);
      dadosImovel = {
        titulo: dadosExtraidos.title || tituloOriginal || 'Imóvel Importado',
        descricao: dadosExtraidos.description || textoManual,
        localizacao: [dadosExtraidos.neighborhood, dadosExtraidos.city, dadosExtraidos.state]
          .filter(Boolean)
          .join(', ') || 'Brasil',
        preco_noite: Number.isFinite(precoExtraido) && precoExtraido > 0 ? precoExtraido : 350,
        ...(dadosExtraidos.city ? { cidade: dadosExtraidos.city } : {}),
        ...(dadosExtraidos.state ? { estado: dadosExtraidos.state } : {}),
        ...(dadosExtraidos.neighborhood ? { bairro: dadosExtraidos.neighborhood } : {}),
        ...(dadosExtraidos.guests ? { hospedes: Number(dadosExtraidos.guests) } : {}),
        ...(dadosExtraidos.bedrooms ? { quartos: Number(dadosExtraidos.bedrooms) } : {}),
        ...(dadosExtraidos.beds ? { camas: Number(dadosExtraidos.beds) } : {}),
        ...(dadosExtraidos.bathrooms ? { banheiros: Number(dadosExtraidos.bathrooms) } : {}),
      };
    } else {
      try {
        const completion = await qwenClient.chat.completions.create({
          model: process.env.IA_MODEL || 'qwen2.5:3b',
          messages: [
            {
              role: 'system',
              content:
                'Você é um extrator de dados imobiliários. Leia APENAS as informações reais fornecidas. É PROIBIDO inventar cidades, bairros ou características. Devolva APENAS um objeto JSON com as chaves "titulo", "descricao", "localizacao" e "preco_noite". Use "Não informada" para localização desconhecida e 0 para preço não encontrado.',
            },
            {
              role: 'user',
              content: `URL: ${url}\nTítulo: ${tituloOriginal}\nDescrição: ${descricaoOriginal}`,
            },
          ],
        });

        const respostaBruta = completion.choices[0]?.message?.content;
        if (!respostaBruta) throw new Error('O serviço de extração não retornou dados.');
        const jsonLimpo = respostaBruta.replace(/```json/gi, '').replace(/```/g, '').trim();
        const resultado = lerDadosImovel(JSON.parse(jsonLimpo));
        if (!resultado) {
          throw new Error('A resposta do serviço de extração é inválida.');
        }
        dadosImovel = resultado;
      } catch (error) {
        console.warn('Extração automática indisponível:', error);
        return respostaPreenchimentoManual();
      }
    }

    const fotosImportadas = await salvarFotosImportadas(fotoCapa ? [fotoCapa] : [], user.id);
    const { data: novoImovel, error: insertError } = await supabaseAutenticado
      .from('properties')
      .insert([
        {
          owner_id: user.id,
          title: limparTituloImovel(dadosImovel.titulo || tituloOriginal || 'Imóvel Importado') || 'Imóvel Importado',
          description: dadosImovel.descricao || descricaoOriginal || textoManual || 'Descrição importada.',
          location: dadosImovel.localizacao || 'Brasil',
          price_per_night: dadosImovel.preco_noite || 350,
          city: dadosImovel.cidade,
          state: dadosImovel.estado,
          neighborhood: dadosImovel.bairro,
          guests: dadosImovel.hospedes,
          bedrooms: dadosImovel.quartos,
          beds: dadosImovel.camas,
          bathrooms: dadosImovel.banheiros,
          airbnb_url: url,
          image_url: fotosImportadas[0]?.url || '',
          images: fotosImportadas.map((foto) => foto.url),
          is_active: false,
        },
      ])
      .select()
      .single();

    if (insertError) {
      await removerFotosImportadas(fotosImportadas.map((foto) => foto.path));
      throw insertError;
    }

    return NextResponse.json({
      sucesso: true,
      imovel: novoImovel,
      precisaAtivar: true,
    });
  } catch (error: unknown) {
    console.error('Erro na importação:', error);
    return NextResponse.json(
      { error: 'Não foi possível salvar o imóvel importado. Tente novamente.' },
      { status: 500 }
    );
  }
}
