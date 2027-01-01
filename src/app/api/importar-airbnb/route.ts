import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';
import { removerFotosImportadas, salvarFotosImportadas } from '@/lib/server/property-images';
import { limparTituloImovel } from '@/lib/property-title';

const EMAIL_ADMIN =
  (process.env.ADMIN_EMAIL || process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').trim().toLowerCase() ||
  'eduardovignardi@gmail.com';
const HOSTS_AIRBNB = new Set(['airbnb.com.br', 'www.airbnb.com.br', 'airbnb.com', 'www.airbnb.com']);
const TAMANHO_MAXIMO_HTML = 2 * 1024 * 1024;
const USER_AGENT_IMPORTADOR = 'Mozilla/5.0';

type Registro = Record<string, unknown>;

function isRegistro(valor: unknown): valor is Registro {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

function validarUrlAirbnb(valor: unknown): URL | null {
  if (typeof valor !== 'string' || valor.length > 2048) return null;

  try {
    const url = new URL(valor);
    if (
      url.protocol !== 'https:' ||
      !HOSTS_AIRBNB.has(url.hostname.toLowerCase()) ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443') ||
      !/^\/rooms\/\d+(?:\/|$)/.test(url.pathname)
    ) {
      return null;
    }

    url.search = '';
    url.hash = '';
    return url;
  } catch {
    return null;
  }
}

function decodificarEntidadesHtml(valor: string): string {
  const nomes: Record<string, string> = {
    amp: '&',
    apos: "'",
    gt: '>',
    lt: '<',
    nbsp: ' ',
    quot: '"',
  };

  return valor
    .replace(/&#(?:x([0-9a-f]{1,6})|([0-9]{1,7}));?/gi, (_match, hexadecimal: string | undefined, decimal: string | undefined) => {
      const codePoint = hexadecimal
        ? Number.parseInt(hexadecimal, 16)
        : Number.parseInt(decimal || '', 10);
      return Number.isInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : '';
    })
    .replace(/&([a-z]+);/gi, (match, nome: string) => nomes[nome.toLowerCase()] ?? match)
    .trim();
}

function lerAtributos(tag: string): Map<string, string> {
  const atributos = new Map<string, string>();
  const regex = /([^\s=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let correspondencia: RegExpExecArray | null;

  while ((correspondencia = regex.exec(tag)) !== null) {
    const valor = correspondencia[2] ?? correspondencia[3] ?? correspondencia[4] ?? '';
    atributos.set(correspondencia[1].toLowerCase(), decodificarEntidadesHtml(valor));
  }

  return atributos;
}

function obterMeta(html: string, nome: string): string {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    const atributos = lerAtributos(tag);
    const identificador = (atributos.get('property') || atributos.get('name') || '').toLowerCase();
    if (identificador === nome.toLowerCase()) return atributos.get('content') || '';
  }
  return '';
}

function coletarNosJsonLd(valor: unknown, nos: Registro[], profundidade = 0): void {
  if (profundidade > 10 || nos.length >= 200) return;
  if (Array.isArray(valor)) {
    for (const item of valor) coletarNosJsonLd(item, nos, profundidade + 1);
    return;
  }
  if (!isRegistro(valor)) return;

  nos.push(valor);
  for (const item of Object.values(valor)) {
    coletarNosJsonLd(item, nos, profundidade + 1);
  }
}

function obterTexto(valor: unknown): string {
  return typeof valor === 'string' ? decodificarEntidadesHtml(valor) : '';
}

function obterImagemJsonLd(valor: unknown): string {
  const opcoes = Array.isArray(valor) ? valor : [valor];
  for (const opcao of opcoes) {
    if (typeof opcao === 'string') return opcao;
    if (isRegistro(opcao)) {
      const url = obterTexto(opcao.url) || obterTexto(opcao.contentUrl);
      if (url) return url;
    }
  }
  return '';
}

function extrairDadosJsonLd(html: string) {
  const nos: Registro[] = [];
  const regexScript = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  let correspondencia: RegExpExecArray | null;

  while ((correspondencia = regexScript.exec(html)) !== null) {
    const atributos = lerAtributos(correspondencia[1]);
    if ((atributos.get('type') || '').split(';')[0].trim().toLowerCase() !== 'application/ld+json') {
      continue;
    }

    try {
      coletarNosJsonLd(JSON.parse(correspondencia[2]), nos);
    } catch (erro) {
      console.warn('JSON-LD inválido no anúncio do Airbnb:', erro);
    }
  }

  const entidade = nos.find((no) => obterTexto(no.name) || obterTexto(no.description));
  const endereco = nos
    .map((no) => no.address)
    .find((valor): valor is Registro => isRegistro(valor));

  return {
    title: obterTexto(entidade?.name),
    description: obterTexto(entidade?.description),
    image: entidade ? obterImagemJsonLd(entidade.image) : '',
    city: obterTexto(endereco?.addressLocality),
    state: obterTexto(endereco?.addressRegion),
    neighborhood: obterTexto(endereco?.addressNeighborhood),
  };
}

function urlImagemSegura(valor: string, urlBase: URL): string {
  if (!valor) return '';
  try {
    const url = new URL(valor, urlBase);
    return url.protocol === 'https:' ? url.toString() : '';
  } catch {
    return '';
  }
}

async function lerHtmlLimitado(resposta: Response): Promise<string> {
  const tamanhoDeclarado = Number(resposta.headers.get('content-length'));
  if (Number.isFinite(tamanhoDeclarado) && tamanhoDeclarado > TAMANHO_MAXIMO_HTML) {
    throw new Error('A página é grande demais para leitura automática.');
  }

  if (!resposta.body) throw new Error('A página não retornou conteúdo HTML.');
  const leitor = resposta.body.getReader();
  const decodificador = new TextDecoder();
  let html = '';
  let tamanho = 0;

  try {
    while (true) {
      const { done, value } = await leitor.read();
      if (done) break;
      tamanho += value.byteLength;
      if (tamanho > TAMANHO_MAXIMO_HTML) {
        await leitor.cancel();
        throw new Error('A página é grande demais para leitura automática.');
      }
      html += decodificador.decode(value, { stream: true });
    }
    html += decodificador.decode();
  } finally {
    leitor.releaseLock();
  }

  return html;
}

async function buscarHtmlAirbnb(urlInicial: URL): Promise<string> {
  let urlAtual = urlInicial;

  for (let tentativa = 0; tentativa < 4; tentativa++) {
    const resposta = await fetch(urlAtual, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'pt-BR,pt;q=0.9',
        'User-Agent': USER_AGENT_IMPORTADOR,
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
      cache: 'no-store',
    });

    if ([301, 302, 303, 307, 308].includes(resposta.status)) {
      const localizacao = resposta.headers.get('location');
      await resposta.body?.cancel();
      if (!localizacao) throw new Error('Redirecionamento sem destino.');
      const destino = validarUrlAirbnb(new URL(localizacao, urlAtual).toString());
      if (!destino) throw new Error('O Airbnb redirecionou para uma página não permitida.');
      urlAtual = destino;
      continue;
    }

    if (!resposta.ok) throw new Error(`Resposta HTTP ${resposta.status}`);
    const tipoConteudo = resposta.headers.get('content-type') || '';
    if (!tipoConteudo.toLowerCase().includes('text/html')) {
      throw new Error('O link não retornou uma página HTML.');
    }

    return lerHtmlLimitado(resposta);
  }

  throw new Error('O Airbnb redirecionou muitas vezes.');
}

async function autenticarAdmin(request: Request) {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return { erro: NextResponse.json({ error: 'Entre com uma conta administradora.' }, { status: 401 }) };
  }

  const supabase = createAuthenticatedSupabaseClient(token);
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) {
    return { erro: NextResponse.json({ error: 'Sua sessão expirou. Entre novamente.' }, { status: 401 }) };
  }
  if (user.email?.toLowerCase().trim() !== EMAIL_ADMIN) {
    return { erro: NextResponse.json({ error: 'A importação está disponível apenas para administradores.' }, { status: 403 }) };
  }

  return { supabase, user };
}

function textoValidado(valor: unknown, maximo: number): string | null {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  return texto && texto.length <= maximo ? texto : null;
}

function numeroValido(valor: unknown, minimo: number, maximo: number): number | null {
  if (
    (typeof valor !== 'number' && typeof valor !== 'string') ||
    (typeof valor === 'string' && valor.trim() === '')
  ) {
    return null;
  }
  const numero = typeof valor === 'number' ? valor : Number(valor);
  return Number.isFinite(numero) && numero >= minimo && numero <= maximo ? numero : null;
}

function validarImagem(valor: unknown): string | null {
  if (valor === '' || valor == null) return '';
  if (typeof valor !== 'string') return null;
  try {
    const url = new URL(valor);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function validarImagens(valor: unknown, imagemPrincipal: string): string[] | null {
  if (valor !== undefined && !Array.isArray(valor)) return null;
  const valores = valor === undefined ? [] : valor;
  if (valores.length > 10) return null;

  const imagens = valores.map(validarImagem);
  if (imagens.some((imagem) => imagem === null)) return null;

  return Array.from(
    new Set([imagemPrincipal, ...imagens].filter((imagem): imagem is string => Boolean(imagem)))
  ).slice(0, 8);
}

export async function POST(request: Request) {
  try {
    const admin = await autenticarAdmin(request);
    if ('erro' in admin) return admin.erro;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Envie os dados da importação em JSON válido.' }, { status: 400 });
    }
    if (!isRegistro(body)) {
      return NextResponse.json({ error: 'Dados da importação inválidos.' }, { status: 400 });
    }

    const acao = body.action;
    const urlAirbnb = validarUrlAirbnb(body.url);
    if (!urlAirbnb) {
      return NextResponse.json({ error: 'Informe uma URL HTTPS válida de anúncio Airbnb (/rooms/...).' }, { status: 400 });
    }

    if (acao === 'preview') {
      let html: string;
      try {
        html = await buscarHtmlAirbnb(urlAirbnb);
      } catch (erro) {
        console.warn('Leitura automática do Airbnb indisponível:', erro);
        return NextResponse.json(
          {
            error: 'Não foi possível ler o anúncio automaticamente. O Airbnb pode bloquear a leitura; preencha ou ajuste os campos manualmente.',
          },
          { status: 422 }
        );
      }

      const jsonLd = extrairDadosJsonLd(html);
      const tituloHtml = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || '';
      const title = limparTituloImovel(
        (obterMeta(html, 'og:title') || jsonLd.title || decodificarEntidadesHtml(tituloHtml))
          .replace(/\s*[-|•]\s*Airbnb.*$/i, '')
          .trim()
          .slice(0, 120)
      );
      const description = (
        obterMeta(html, 'og:description') ||
        jsonLd.description ||
        obterMeta(html, 'description')
      ).slice(0, 3500);
      const image =
        urlImagemSegura(obterMeta(html, 'og:image'), urlAirbnb) ||
        urlImagemSegura(jsonLd.image, urlAirbnb);
      const city = jsonLd.city.slice(0, 100);
      const state = jsonLd.state.slice(0, 2).toUpperCase();
      const neighborhood = jsonLd.neighborhood.slice(0, 100);

      if (!title && !description && !image) {
        return NextResponse.json(
          {
            error: 'O anúncio não expôs metadados para importação automática. Preencha os campos manualmente.',
          },
          { status: 422 }
        );
      }

      return NextResponse.json({ title, description, image, city, state, neighborhood });
    }

    if (acao !== 'save') {
      return NextResponse.json({ error: 'Ação inválida.' }, { status: 400 });
    }
    if (body.autorizado !== true) {
      return NextResponse.json(
        { error: 'Confirme que você tem autorização do anfitrião para reutilizar estes dados.' },
        { status: 400 }
      );
    }

    const title = limparTituloImovel(textoValidado(body.title, 120)) || null;
    const description = textoValidado(body.description, 5000);
    const city = textoValidado(body.city, 100);
    const state = body.state === '' || body.state == null
      ? ''
      : textoValidado(body.state, 2)?.toUpperCase() || null;
    const neighborhood = body.neighborhood === '' || body.neighborhood == null
      ? ''
      : textoValidado(body.neighborhood, 100);
    const image = validarImagem(body.image);
    const images = image === null ? null : validarImagens(body.images, image);
    const pricePerNight = numeroValido(body.pricePerNight, 0.01, 1_000_000);
    const cleaningFee = numeroValido(body.cleaningFee, 0, 1_000_000);
    const guests = numeroValido(body.guests, 1, 50);
    const bedrooms = numeroValido(body.bedrooms, 0, 50);
    const beds = numeroValido(body.beds, 0, 100);
    const bathrooms = numeroValido(body.bathrooms, 0, 50);

    if (
      !title ||
      description === null ||
      !city ||
      state === null ||
      neighborhood === null ||
      image === null ||
      images === null ||
      pricePerNight === null ||
      cleaningFee === null ||
      guests === null ||
      bedrooms === null ||
      beds === null ||
      bathrooms === null
    ) {
      return NextResponse.json(
        { error: 'Revise os campos: título, descrição, cidade, preço, imagem e características do imóvel.' },
        { status: 400 }
      );
    }

    const location = [neighborhood, city, state].filter(Boolean).join(', ');
    const fotosImportadas = await salvarFotosImportadas(images, admin.user.id);
    const { data: imovel, error } = await admin.supabase
      .from('properties')
      .insert({
        owner_id: admin.user.id,
        title,
        description,
        city,
        state: state || null,
        neighborhood: neighborhood || null,
        location,
        price_per_night: pricePerNight,
        cleaning_fee: cleaningFee,
        guests,
        bedrooms,
        beds,
        bathrooms,
        image_url: fotosImportadas[0]?.url || '',
        images: fotosImportadas.map((foto) => foto.url),
        is_active: false,
      })
      .select('id, title')
      .single();

    if (error) {
      await removerFotosImportadas(fotosImportadas.map((foto) => foto.path));
      console.error('Erro ao salvar imóvel importado do Airbnb:', error);
      return NextResponse.json(
        { error: 'Os dados foram revisados, mas o imóvel não pôde ser salvo. Confira as permissões de gravação e as colunas da tabela properties.' },
        { status: 500 }
      );
    }

    const serviceRoleKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
    const clienteReferencias = serviceRoleKey
      ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey)
      : admin.supabase;
    const { error: erroReferencia } = await clienteReferencias
      .from('market_references')
      .insert({
        city,
        bedrooms,
        bathrooms,
        nightly_price: pricePerNight,
        source: 'Airbnb',
        external_url: urlAirbnb.toString(),
      });
    if (erroReferencia) {
      console.error('Imóvel salvo, mas não foi possível registrar a referência de mercado Airbnb:', erroReferencia);
    }

    return NextResponse.json({
      success: true,
      propertyId: imovel.id,
      title: imovel.title,
      marketReferenceSaved: !erroReferencia,
      message: erroReferencia
        ? 'Imóvel salvo como rascunho, mas a referência de mercado não foi registrada. Verifique as permissões da tabela market_references.'
        : 'Imóvel salvo como rascunho na conta administradora. Transfira-o ao anfitrião parceiro após a revisão.',
    });
  } catch (error) {
    console.error('Erro inesperado na importação Airbnb:', error);
    return NextResponse.json(
      { error: 'Não foi possível concluir a importação. Tente novamente.' },
      { status: 500 }
    );
  }
}
