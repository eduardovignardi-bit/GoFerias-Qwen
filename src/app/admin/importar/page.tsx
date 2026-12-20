'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { extrairDadosAirbnbDoTexto } from '@/lib/airbnb-text-extractor';

type ResultadoItem = {
  identificador: string;
  status: 'sucesso' | 'erro';
  titulo?: string;
  motivo?: string;
};

type CamposImportacaoAirbnb = {
  title: string;
  description: string;
  image: string;
  city: string;
  state: string;
  neighborhood: string;
  pricePerNight: string;
  cleaningFee: string;
  guests: string;
  bedrooms: string;
  beds: string;
  bathrooms: string;
  images: string[];
};

type RespostaImportacaoAirbnb = {
  error?: string;
  title?: string;
  description?: string;
  image?: string;
  images?: string[];
  city?: string;
  state?: string;
  neighborhood?: string;
  propertyId?: string;
  message?: string;
};

const CAMPOS_AIRBNB_VAZIOS: CamposImportacaoAirbnb = {
  title: '',
  description: '',
  image: '',
  city: '',
  state: '',
  neighborhood: '',
  pricePerNight: '',
  cleaningFee: '0',
  guests: '',
  bedrooms: '',
  beds: '',
  bathrooms: '',
  images: [],
};

const BOOKMARKLET_HREF = `javascript:(function(){
var limpar=function(valor){try{var u=new URL(valor,window.location.href);var s=u.origin+u.pathname;if(u.protocol!=='https:'||s.indexOf('muscache.com/im/pictures')===-1||/\\/User|\\/profile/i.test(s))return'';return s}catch(e){return''}};
var fotos=[];
var adicionar=function(valor){var limpa=limpar(valor);if(limpa&&limpa.length<=900&&fotos.indexOf(limpa)===-1&&fotos.length<8)fotos.push(limpa)};
var doJson=document.body.innerHTML.match(/https:\\/\\/a0\\.muscache\\.com\\/im\\/pictures\\/[^"'\\s\\\\]+/g)||[];
doJson.forEach(adicionar);
Array.from(document.querySelectorAll('script')).forEach(function(s){
var encontrados=(s.textContent||'').match(/https?:\\\\?\\/\\\\?\\/a0\\.muscache\\.com\\\\?\\/im\\\\?\\/pictures\\\\?\\/[^"'\\s\\\\]+/g)||[];
encontrados.forEach(adicionar);
});
Array.from(document.querySelectorAll('img')).forEach(function(i){
adicionar(i.getAttribute('data-original-uri'));
adicionar(i.currentSrc);
adicionar(i.src);
var srcset=i.getAttribute('srcset')||'';
var candidatos=srcset.split(',').map(function(item){var p=item.trim().split(/\\s+/);var d=p[1]||'';var n=parseFloat(d)||1;return{src:p[0],res:d.slice(-1)==='w'?n:n*1000}}).filter(function(p){return!!p.src}).sort(function(a,b){return b.res-a.res});
if(candidatos.length)adicionar(candidatos[0].src);
});
var dados={titulo:(document.querySelector('h1')?.innerText||document.title).slice(0,200),descricao:(document.querySelector('meta[name="description"]')?.content||'').slice(0,1000),fotos:fotos,url:window.location.href.split('?')[0].slice(0,1500),texto:(document.body.innerText||'').replace(/[ \\t]+/g,' ').replace(/\\n{3,}/g,'\\n\\n').slice(0,1800)};
var serializado=encodeURIComponent(JSON.stringify(dados));
while(serializado.length>7000&&dados.fotos.length){dados.fotos.pop();serializado=encodeURIComponent(JSON.stringify(dados))}
while(serializado.length>7000&&dados.texto.length>200){dados.texto=dados.texto.slice(0,Math.floor(dados.texto.length/2));serializado=encodeURIComponent(JSON.stringify(dados))}
while(serializado.length>7000&&dados.descricao.length>100){dados.descricao=dados.descricao.slice(0,Math.floor(dados.descricao.length/2));serializado=encodeURIComponent(JSON.stringify(dados))}
window.location.href='https://www.goferias.com.br/admin/importar?dados='+serializado;
})()`;

function normalizarUrlAirbnb(valor: string): string | null {
  try {
    const url = new URL(valor);
    if (
      url.protocol !== 'https:' ||
      !['airbnb.com.br', 'www.airbnb.com.br', 'airbnb.com', 'www.airbnb.com'].includes(url.hostname.toLowerCase())
    ) {
      return null;
    }

    const id = /^\/rooms\/(\d+)(?:\/|$)/.exec(url.pathname)?.[1];
    return id ? `https://www.airbnb.com.br/rooms/${id}` : null;
  } catch {
    return null;
  }
}

function normalizarImagemAirbnb(valor: string): string | null {
  try {
    const url = new URL(valor);
    if (
      url.protocol !== 'https:' ||
      !url.hostname.toLowerCase().endsWith('.muscache.com') ||
      !url.pathname.includes('/im/pictures/') ||
      /\/User|\/profile/i.test(url.pathname)
    ) {
      return null;
    }
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

async function solicitarApiAirbnb(payload: Record<string, unknown>): Promise<RespostaImportacaoAirbnb> {
  const { data: { session }, error: erroSessao } = await supabase.auth.getSession();
  if (erroSessao) throw erroSessao;
  if (!session) throw new Error('Entre com a conta administradora para importar um anúncio.');

  const resposta = await fetch('/api/importar-airbnb', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(payload),
  });
  const dados = await resposta.json().catch(() => null) as RespostaImportacaoAirbnb | null;
  if (!resposta.ok) {
    throw new Error(dados?.error || 'Não foi possível concluir a importação.');
  }
  if (!dados) throw new Error('O servidor retornou uma resposta inválida.');
  return dados;
}

function ConteudoPaginaAdminImportar() {
  const searchParams = useSearchParams();
  const dadosParam = searchParams.get('dados');
  const [emailLogado, setEmailLogado] = useState<string | null>(null);
  const [sessaoVerificada, setSessaoVerificada] = useState(false);
  const [aba, setAba] = useState<'links' | 'csv'>('links');
  const [linksTexto, setLinksTexto] = useState('');
  const [cidade, setCidade] = useState('Florianópolis');
  const [estado, setEstado] = useState('SC');
  const [diariaPadrao, setDiariaPadrao] = useState('350');
  const [processando, setProcessando] = useState(false);
  const [erroGeral, setErroGeral] = useState('');
  const [resultados, setResultados] = useState<ResultadoItem[]>([]);

  const [meusImoveisAdmin, setMeusImoveisAdmin] = useState<{ id: string; title: string; neighborhood: string | null; city: string | null }[]>([]);
  const [imovelTransferindo, setImovelTransferindo] = useState<{ id: string; title: string } | null>(null);
  const [emailDestino, setEmailDestino] = useState('');
  const [transferindo, setTransferindo] = useState(false);
  const [urlAirbnbIndividual, setUrlAirbnbIndividual] = useState('');
  const [textoAirbnbColado, setTextoAirbnbColado] = useState('');
  const [camposAirbnb, setCamposAirbnb] = useState<CamposImportacaoAirbnb>(CAMPOS_AIRBNB_VAZIOS);
  const [autorizacaoAirbnb, setAutorizacaoAirbnb] = useState(false);
  const [buscandoAirbnb, setBuscandoAirbnb] = useState(false);
  const [salvandoAirbnb, setSalvandoAirbnb] = useState(false);
  const [erroAirbnb, setErroAirbnb] = useState('');
  const [mensagemAirbnb, setMensagemAirbnb] = useState('');
  const bookmarkletRef = useRef<HTMLAnchorElement>(null);
  const ehAdmin = emailLogado?.toLowerCase().trim() === 'eduardovignardi@gmail.com';

  useEffect(() => {
    let ativo = true;
    const atualizarEmail = (email: string | undefined) => {
      setEmailLogado(email?.toLowerCase().trim() || null);
      setSessaoVerificada(true);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_evento, sessao) => {
      if (ativo) atualizarEmail(sessao?.user.email);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!ativo) return;
      if (error) {
        console.error('Erro ao verificar a sessão administrativa:', error);
        atualizarEmail(undefined);
        return;
      }
      atualizarEmail(data.session?.user.email);
    }).catch((error: unknown) => {
      if (!ativo) return;
      console.error('Erro ao verificar a sessão administrativa:', error);
      atualizarEmail(undefined);
    });

    return () => {
      ativo = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    bookmarkletRef.current?.setAttribute('href', BOOKMARKLET_HREF);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!dadosParam) return;

      try {
        const dados: unknown = JSON.parse(dadosParam);
        if (typeof dados !== 'object' || dados === null || Array.isArray(dados)) {
          throw new Error('Os dados do atalho estão em formato inválido.');
        }

        const registro = dados as Record<string, unknown>;
        const fotosRecebidas = Array.isArray(registro.fotos)
          ? registro.fotos
          : Array.isArray(registro.images)
            ? registro.images
            : [];
        const fotos = Array.from(new Set(fotosRecebidas
              .filter((imagem): imagem is string => typeof imagem === 'string')
              .map(normalizarImagemAirbnb)
              .filter((imagem): imagem is string => imagem !== null))).slice(0, 10);
        const imagemPrincipal = fotos[0] || '';
        const url = typeof registro.url === 'string' ? normalizarUrlAirbnb(registro.url) : null;
        const titulo =
          typeof registro.titulo === 'string'
            ? registro.titulo
            : typeof registro.title === 'string'
              ? registro.title
              : '';
        const descricao =
          typeof registro.descricao === 'string'
            ? registro.descricao
            : typeof registro.description === 'string'
              ? registro.description
              : '';
        const textoPagina =
          typeof registro.texto === 'string'
            ? registro.texto.slice(0, 10_000)
            : `${titulo}\n${descricao}`;
        const extraidos = extrairDadosAirbnbDoTexto(textoPagina);

        setCamposAirbnb((atuais) => ({
          ...atuais,
          title: (titulo || extraidos.title).slice(0, 120) || atuais.title,
          description: (descricao || extraidos.description).slice(0, 5000) || atuais.description,
          image: imagemPrincipal || atuais.image,
          images: fotos.length > 0 ? fotos : atuais.images,
          guests: extraidos.guests || atuais.guests,
          bedrooms: extraidos.bedrooms || atuais.bedrooms,
          beds: extraidos.beds || atuais.beds,
          bathrooms: extraidos.bathrooms || atuais.bathrooms,
          pricePerNight: extraidos.pricePerNight || atuais.pricePerNight,
          city: extraidos.city || atuais.city,
          state: extraidos.state || atuais.state,
          neighborhood: extraidos.neighborhood || atuais.neighborhood,
        }));
        setTextoAirbnbColado(textoPagina);
        if (url) setUrlAirbnbIndividual(url);
        setMensagemAirbnb('Dados e fotos recebidos do atalho. Revise e complete os campos antes de salvar.');
      } catch (erro) {
        console.error('Não foi possível ler os dados do atalho Airbnb:', erro);
        setErroAirbnb('Os dados recebidos pelo atalho estão inválidos. Tente capturá-los novamente.');
      } finally {
        const urlLimpa = new URL(window.location.href);
        urlLimpa.searchParams.delete('dados');
        window.history.replaceState(null, '', `${urlLimpa.pathname}${urlLimpa.search}${urlLimpa.hash}`);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [dadosParam]);

  const atualizarCampoAirbnb = (campo: keyof CamposImportacaoAirbnb, valor: string) => {
    setCamposAirbnb((atuais) => ({
      ...atuais,
      [campo]: valor,
      ...(campo === 'image'
        ? { images: valor ? Array.from(new Set([valor, ...atuais.images.filter((imagem) => imagem !== atuais.image)])) : [] }
        : {}),
    }));
  };

  const preencherComTextoColado = () => {
    const extraidos = extrairDadosAirbnbDoTexto(textoAirbnbColado);
    const encontrouDados = Object.values(extraidos).some(Boolean);
    if (!encontrouDados) {
      setErroAirbnb('Não encontrei dados reconhecíveis no texto. Confira se copiou o conteúdo do anúncio.');
      return;
    }

    setCamposAirbnb((atuais) => ({
      ...atuais,
      title: extraidos.title || atuais.title,
      description: extraidos.description || atuais.description,
      guests: extraidos.guests || atuais.guests,
      bedrooms: extraidos.bedrooms || atuais.bedrooms,
      beds: extraidos.beds || atuais.beds,
      bathrooms: extraidos.bathrooms || atuais.bathrooms,
      pricePerNight: extraidos.pricePerNight || atuais.pricePerNight,
      city: extraidos.city || atuais.city,
      state: extraidos.state || atuais.state,
      neighborhood: extraidos.neighborhood || atuais.neighborhood,
    }));
    setErroAirbnb('');
    setMensagemAirbnb('Dados reconhecidos localmente. Revise os campos e complete os que não foram identificados.');
  };

  const copiarBookmarklet = async () => {
    try {
      await navigator.clipboard.writeText(BOOKMARKLET_HREF);
      setMensagemAirbnb('Código do atalho copiado. Crie um favorito no Chrome e cole o código no campo URL.');
      setErroAirbnb('');
    } catch (erro) {
      console.error('Não foi possível copiar o código do atalho:', erro);
      setErroAirbnb('Não foi possível copiar automaticamente. Selecione e copie o código exibido abaixo.');
    }
  };

  const puxarDadosAirbnb = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setErroAirbnb('');
    setMensagemAirbnb('');
    setBuscandoAirbnb(true);

    try {
      const urlNormalizada = normalizarUrlAirbnb(urlAirbnbIndividual);
      if (!urlNormalizada) throw new Error('Informe uma URL HTTPS válida de anúncio Airbnb (/rooms/...).');
      setUrlAirbnbIndividual(urlNormalizada);
      const dados = await solicitarApiAirbnb({ action: 'preview', url: urlNormalizada });
      setCamposAirbnb((atuais) => ({
        ...atuais,
        title: dados.title || atuais.title,
        description: dados.description || atuais.description,
        image: dados.image || atuais.image,
        images: dados.images?.length ? dados.images : dados.image ? [dados.image] : atuais.images,
        city: dados.city || atuais.city,
        state: dados.state || atuais.state,
        neighborhood: dados.neighborhood || atuais.neighborhood,
      }));
      setMensagemAirbnb('Dados encontrados. Revise todos os campos e complete as informações que não vieram do anúncio.');
    } catch (erro) {
      setErroAirbnb(erro instanceof Error ? erro.message : 'Não foi possível ler o anúncio. Preencha os campos manualmente.');
    } finally {
      setBuscandoAirbnb(false);
    }
  };

  const salvarImportacaoAirbnb = async (evento: React.FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setErroAirbnb('');
    setMensagemAirbnb('');
    setSalvandoAirbnb(true);

    try {
      const urlNormalizada = normalizarUrlAirbnb(urlAirbnbIndividual);
      if (!urlNormalizada) throw new Error('Informe uma URL HTTPS válida de anúncio Airbnb (/rooms/...).');
      setUrlAirbnbIndividual(urlNormalizada);
      const dados = await solicitarApiAirbnb({
        action: 'save',
        url: urlNormalizada,
        autorizado: autorizacaoAirbnb,
        ...camposAirbnb,
        pricePerNight: Number(camposAirbnb.pricePerNight),
        cleaningFee: Number(camposAirbnb.cleaningFee),
        guests: Number(camposAirbnb.guests),
        bedrooms: Number(camposAirbnb.bedrooms),
        beds: Number(camposAirbnb.beds),
        bathrooms: Number(camposAirbnb.bathrooms),
        images: camposAirbnb.images,
      });
      setMensagemAirbnb(dados.message || `Imóvel salvo como rascunho (ID ${dados.propertyId || 'gerado'}).`);
      setUrlAirbnbIndividual('');
      setTextoAirbnbColado('');
      setCamposAirbnb(CAMPOS_AIRBNB_VAZIOS);
      setAutorizacaoAirbnb(false);
    } catch (erro) {
      setErroAirbnb(erro instanceof Error ? erro.message : 'Não foi possível salvar o imóvel.');
    } finally {
      setSalvandoAirbnb(false);
    }
  };

  const baixarModeloCsv = () => {
    const cabecalho = 'titulo;cidade;estado;diaria;limpeza;hospedes;quartos;imagem;ical_url;descricao';
    const exemplo =
      'Casa Pé na Areia Campeche;Florianópolis;SC;450;180;6;3;https://exemplo.com completa a 100m da praia com Wi-Fi e churrasqueira.';
    const conteudo = `\uFEFF${cabecalho}\n${exemplo}`;
    const blob = new Blob([conteudo], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'modelo-importacao-goferias.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importarPorLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    setErroGeral('');
    setResultados([]);

    const urls = linksTexto
      .split('\n')
      .map((linha) => linha.trim())
      .filter((linha) => linha.startsWith('http'));

    if (urls.length === 0) {
      setErroGeral('Cole pelo menos uma URL válida começando com http:// ou https://.');
      return;
    }

    setProcessando(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Você precisa estar logado como administrador.');

      const resp = await fetch('/api/admin/importar-lote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          modo: 'urls',
          urls,
          cidade,
          estado,
          diariaPadrao: Number(diariaPadrao) || 350,
        }),
      });

      const dados = await resp.json();
      if (!resp.ok) throw new Error(dados.error || 'Falha na importação.');

      setResultados(dados.resultados || []);
      setLinksTexto('');
    } catch (err) {
      setErroGeral(err instanceof Error ? err.message : 'Erro inesperado.');
    } finally {
      setProcessando(false);
    }
  };

  const processarArquivoCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0];
    if (!arquivo) return;

    setErroGeral('');
    setResultados([]);
    setProcessando(true);

    try {
      const texto = await arquivo.text();
      const linhas = texto
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (linhas.length < 2) {
        throw new Error('O arquivo CSV precisa ter o cabeçalho e pelo menos uma linha de imóvel.');
      }

      const separador = linhas[0].includes(';') ? ';' : ',';
      const itens = linhas.slice(1).map((linha) => {
        const colunas = linha.split(separador).map((c) => c.trim().replace(/^"|"$/g, ''));
        return {
          titulo: colunas[0] || '',
          cidade: colunas[1] || 'Florianópolis',
          estado: colunas[2] || 'SC',
          diaria: Number(colunas[3]) || 350,
          limpeza: Number(colunas[4]) || 150,
          hospedes: Number(colunas[5]) || 4,
          quartos: Number(colunas[6]) || 2,
          imagem: colunas[7] || '',
          icalUrl: colunas[8] || '',
          descricao: colunas[9] || '',
        };
      });

      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Você precisa estar logado como administrador.');

      const resp = await fetch('/api/admin/importar-lote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ modo: 'csv', itens }),
      });

      const dados = await resp.json();
      if (!resp.ok) throw new Error(dados.error || 'Falha ao importar planilha.');

      setResultados(dados.resultados || []);
    } catch (err) {
      setErroGeral(err instanceof Error ? err.message : 'Erro ao ler o arquivo CSV.');
    } finally {
      setProcessando(false);
      e.target.value = '';
    }
  };

  const carregarImoveisAdmin = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const { data } = await supabase
      .from('properties')
      .select('id, title, neighborhood, city')
      .eq('owner_id', session.user.id)
      .order('created_at', { ascending: false });
    if (data) setMeusImoveisAdmin(data);
  };

  const confirmarTransferencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!imovelTransferindo || !emailDestino.trim()) return;
    setTransferindo(true);
    setErroGeral('');

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Sessão expirada.');

      const resp = await fetch('/api/admin/transferir-imovel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          propertyId: imovelTransferindo.id,
          emailProprietario: emailDestino.trim(),
        }),
      });

      const dados = await resp.json();
      if (!resp.ok) throw new Error(dados.error || 'Erro ao transferir.');

      alert(dados.mensagem);
      setImovelTransferindo(null);
      setEmailDestino('');
      await carregarImoveisAdmin();
    } catch (err) {
      setErroGeral(err instanceof Error ? err.message : 'Falha na transferência.');
    } finally {
      setTransferindo(false);
    }
  };

  return (
    <main className="mx-auto min-h-screen max-w-4xl px-6 py-10">
      <div className="mb-5 text-sm text-slate-600" aria-live="polite">
        {emailLogado ? (
          <span>
            {ehAdmin ? 'Acesso de administrador' : 'Conta conectada'}:{' '}
            <strong className="text-slate-900">{emailLogado}</strong>
          </span>
        ) : sessaoVerificada ? (
          <span>
            Nenhuma sessão ativa.{' '}
            <Link href="/login?redirect=/admin/importar" className="font-semibold text-[#155E75] underline">
              Fazer login
            </Link>
          </span>
        ) : (
          <span>Verificando sessão...</span>
        )}
      </div>
      <div className="mb-6">
        <span className="text-xs font-bold uppercase tracking-wider text-[#E87722]">
          Painel Administrativo
        </span>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Importação em Lote de Anúncios
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Importe imóveis por link direto ou via planilha CSV/Excel.
        </p>
      </div>

      <section className="mb-8 rounded-2xl border border-[#155E75]/20 bg-white p-6 shadow-sm">
        <div className="mb-5">
          <h2 className="text-lg font-bold text-slate-900">Importar anúncio do Airbnb</h2>
          <p className="mt-1 text-sm text-slate-600">
            A leitura automática usa apenas os dados públicos que o anúncio disponibiliza. Se não funcionar,
            preencha os campos manualmente. O imóvel será criado como rascunho inativo para revisão.
          </p>
        </div>

        <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <h3 className="mb-2 text-sm font-semibold text-slate-800">
            Importar via Texto Copiado (Ctrl+A / Ctrl+C)
          </h3>
          <label htmlFor="texto-airbnb-colado" className="mb-2 block text-sm font-semibold text-slate-800">
            Ou cole o conteúdo copiado da página do anúncio
          </label>
          <textarea
            id="texto-airbnb-colado"
            rows={5}
            value={textoAirbnbColado}
            onChange={(evento) => setTextoAirbnbColado(evento.target.value)}
            placeholder="Cole aqui o texto copiado do anúncio. Os dados são extraídos localmente, sem IA ou serviço externo."
            className="w-full rounded-xl border border-slate-300 bg-white p-3 text-sm outline-none focus:border-[#155E75]"
          />
          <button
            type="button"
            onClick={preencherComTextoColado}
            disabled={!textoAirbnbColado.trim() || buscandoAirbnb || salvandoAirbnb}
            className="mt-3 rounded-lg border border-[#155E75] px-4 py-2 text-sm font-semibold text-[#155E75] transition hover:bg-cyan-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Extrair Dados do Texto
          </button>
        </div>

        <form onSubmit={puxarDadosAirbnb} className="flex flex-col gap-3 sm:flex-row">
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold text-slate-700">URL pública do anúncio</span>
            <input
              type="url"
              required
              placeholder="https://www.airbnb.com.br/rooms/..."
              value={urlAirbnbIndividual}
              onChange={(evento) => setUrlAirbnbIndividual(evento.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
            />
          </label>
          <button
            type="submit"
            disabled={buscandoAirbnb || salvandoAirbnb}
            className="self-end rounded-xl bg-[#155E75] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#104b5e] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {buscandoAirbnb ? 'Buscando...' : 'Puxar Dados'}
          </button>
        </form>

        {(erroAirbnb || mensagemAirbnb) && (
          <div
            role={erroAirbnb ? 'alert' : 'status'}
            className={`mt-4 rounded-xl border p-3 text-sm ${
              erroAirbnb
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}
          >
            {erroAirbnb || mensagemAirbnb}
          </div>
        )}

        <form onSubmit={salvarImportacaoAirbnb} className="mt-6 space-y-4 border-t border-slate-100 pt-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Título</span>
              <input
                required
                maxLength={120}
                value={camposAirbnb.title}
                onChange={(evento) => atualizarCampoAirbnb('title', evento.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Descrição</span>
              <textarea
                required
                maxLength={5000}
                rows={4}
                value={camposAirbnb.description}
                onChange={(evento) => atualizarCampoAirbnb('description', evento.target.value)}
                className="w-full resize-y rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label className="sm:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-slate-700">URL da foto principal (opcional)</span>
              <input
                type="url"
                value={camposAirbnb.image}
                onChange={(evento) => atualizarCampoAirbnb('image', evento.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-700">Cidade</span>
              <input
                required
                maxLength={100}
                value={camposAirbnb.city}
                onChange={(evento) => atualizarCampoAirbnb('city', evento.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-700">Estado (UF, opcional)</span>
              <input
                maxLength={2}
                value={camposAirbnb.state}
                onChange={(evento) => atualizarCampoAirbnb('state', evento.target.value.toUpperCase())}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm uppercase outline-none focus:border-[#155E75]"
              />
            </label>
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-700">Bairro (opcional)</span>
              <input
                maxLength={100}
                value={camposAirbnb.neighborhood}
                onChange={(evento) => atualizarCampoAirbnb('neighborhood', evento.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-700">Diária (R$)</span>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={camposAirbnb.pricePerNight}
                onChange={(evento) => atualizarCampoAirbnb('pricePerNight', evento.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label>
              <span className="mb-1 block text-xs font-semibold text-slate-700">Taxa de limpeza (R$)</span>
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={camposAirbnb.cleaningFee}
                onChange={(evento) => atualizarCampoAirbnb('cleaningFee', evento.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            {([
              ['guests', 'Hóspedes', 1],
              ['bedrooms', 'Quartos', 0],
              ['beds', 'Camas', 0],
              ['bathrooms', 'Banheiros', 0],
            ] as const).map(([campo, rotulo, minimo]) => (
              <label key={campo}>
                <span className="mb-1 block text-xs font-semibold text-slate-700">{rotulo}</span>
                <input
                  required
                  type="number"
                  min={minimo}
                  step={campo === 'bathrooms' ? '0.5' : '1'}
                  value={camposAirbnb[campo]}
                  onChange={(evento) => atualizarCampoAirbnb(campo, evento.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
                />
              </label>
            ))}
          </div>

          {camposAirbnb.image && (
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
              <Image
                src={camposAirbnb.image}
                alt="Prévia da foto principal"
                width={96}
                height={64}
                unoptimized
                className="h-16 w-24 rounded-lg object-cover"
              />
              <span className="text-xs text-slate-600">
                Prévia da foto principal{camposAirbnb.images.length > 1 ? ` · ${camposAirbnb.images.length} fotos capturadas` : ''}
              </span>
            </div>
          )}

          <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <input
              required
              type="checkbox"
              checked={autorizacaoAirbnb}
              onChange={(evento) => setAutorizacaoAirbnb(evento.target.checked)}
              className="mt-0.5 accent-[#155E75]"
            />
            <span>
              Confirmo que tenho autorização do anfitrião para reutilizar o texto e as fotos informados e publicar
              este anúncio no GoFérias.
            </span>
          </label>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500">
              O rascunho ficará na conta administradora até ser revisado e transferido ao anfitrião.
            </p>
            <button
              type="submit"
              disabled={salvandoAirbnb || buscandoAirbnb}
              className="rounded-xl bg-[#E87722] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#c96318] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {salvandoAirbnb ? 'Salvando...' : 'Salvar como rascunho'}
            </button>
          </div>
        </form>
      </section>

      <section className="mb-8 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
        <details>
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">
            Atalho Rápido para Chrome (Importar com Fotos)
          </summary>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Exiba a barra de favoritos do Chrome (Ctrl+Shift+B) e arraste o botão abaixo para ela. No Airbnb,
            clique no favorito para enviar título, descrição e até 10 fotos para esta tela.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <a
              ref={bookmarkletRef}
              href="#bookmarklet"
              draggable
              className="inline-flex cursor-grab items-center rounded-full bg-[#155E75] px-4 py-2 text-xs font-bold text-white active:cursor-grabbing"
            >
              Enviar para GoFérias
            </a>
            <button
              type="button"
              onClick={copiarBookmarklet}
              className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Copiar código
            </button>
          </div>
          <code className="mt-3 block max-h-24 overflow-auto break-all rounded-lg bg-white p-3 text-[10px] text-slate-600">
            {BOOKMARKLET_HREF}
          </code>
        </details>
      </section>

      <div className="mb-6 flex gap-2 border-b border-slate-200">
        <button
          type="button"
          onClick={() => { setAba('links'); setErroGeral(''); setResultados([]); }}
          className={`border-b-2 px-4 py-2.5 text-sm font-bold transition ${
            aba === 'links'
              ? 'border-[#155E75] text-[#155E75]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          1. Importar por Links
        </button>
        <button
          type="button"
          onClick={() => { setAba('csv'); setErroGeral(''); setResultados([]); }}
          className={`border-b-2 px-4 py-2.5 text-sm font-bold transition ${
            aba === 'csv'
              ? 'border-[#155E75] text-[#155E75]'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          2. Importar Planilha CSV / Excel
        </button>
      </div>
      {erroGeral && (
        <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {erroGeral}
        </div>
      )}

      {aba === 'links' ? (
        <form onSubmit={importarPorLinks} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Cidade padrão</span>
              <input
                type="text"
                value={cidade}
                onChange={(e) => setCidade(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Estado (UF)</span>
              <input
                type="text"
                maxLength={2}
                value={estado}
                onChange={(e) => setEstado(e.target.value.toUpperCase())}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">Diária base (R$)</span>
              <input
                type="number"
                value={diariaPadrao}
                onChange={(e) => setDiariaPadrao(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-slate-700">
              Links dos anúncios (um link por linha, máximo 15 por vez)
            </span>
            <textarea
              rows={6}
              value={linksTexto}
              onChange={(e) => setLinksTexto(e.target.value)}
              placeholder={'https://airbnb.com.br\nhttps://temporadalivre.com...'}
              className="w-full rounded-xl border border-slate-300 p-4 font-mono text-xs leading-relaxed outline-none focus:border-[#155E75]"
            />
          </label>

          <button
            type="submit"
            disabled={processando}
            className="rounded-xl bg-[#155E75] px-6 py-3 text-sm font-bold text-white transition hover:bg-[#104b5e] disabled:opacity-60"
          >
            {processando ? 'Importando anúncios...' : 'Importar para o Marketplace'}
          </button>
        </form>
      ) : (
        <div className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col justify-between gap-4 rounded-xl bg-slate-50 p-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-sm font-bold text-slate-900">1. Baixe a planilha modelo</h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Preencha no Excel com os dados dos imóveis e salve como CSV.
              </p>
            </div>
            <button
              type="button"
              onClick={baixarModeloCsv}
              className="shrink-0 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-100"
            >
              Baixar modelo CSV
            </button>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold text-slate-900">2. Envie o arquivo CSV preenchido</h3>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/60 p-8 text-center transition hover:border-[#155E75] hover:bg-cyan-50/30">
              <span className="text-sm font-semibold text-slate-800">
                {processando ? 'Processando planilha...' : 'Clique para selecionar o arquivo .csv'}
              </span>
              <span className="mt-1 text-xs text-slate-500">
                Máximo de 50 imóveis por envio
              </span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={processando}
                onChange={processarArquivoCsv}
                className="hidden"
              />
            </label>
          </div>
        </div>
      )}

      {resultados.length > 0 && (
        <div className="mt-8 space-y-3">
          <h2 className="text-base font-bold text-slate-900">Resultado da importação</h2>
          {resultados.map((res, idx) => (
            <div
              key={idx}
              className={`flex items-center justify-between rounded-xl border p-4 text-sm ${
                res.status === 'sucesso'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="truncate pr-4">
                <p className="font-bold">{res.status === 'sucesso' ? res.titulo : 'Falha na importação'}</p>
                <p className="truncate text-xs opacity-75">{res.identificador}</p>
              </div>
              <span className="shrink-0 text-xs font-semibold">
                {res.status === 'sucesso' ? '✓ Publicado' : res.motivo}
              </span>
            </div>
          ))}
        </div>
      )}

      <section className="mt-12 border-t border-slate-200 pt-8">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Transferir Anúncios para Proprietários</h2>
            <p className="text-xs text-slate-600">
              Passe a titularidade de um anúncio importado para a conta do anfitrião real.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void carregarImoveisAdmin()}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Carregar meus anúncios
          </button>
        </div>

        {meusImoveisAdmin.length > 0 && (
          <div className="space-y-2.5">
            {meusImoveisAdmin.map((imv) => (
              <div key={imv.id} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4">
                <div>
                  <p className="text-sm font-bold text-slate-900">{imv.title}</p>
                  <p className="text-xs text-slate-500">{[imv.neighborhood, imv.city].filter(Boolean).join(', ')}</p>
                </div>
                <button
                  type="button"
                  onClick={() => { setImovelTransferindo(imv); setEmailDestino(''); }}
                  className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  Transferir dono
                </button>
              </div>
            ))}
          </div>
        )}

        {imovelTransferindo && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <form onSubmit={confirmarTransferencia} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <h3 className="text-lg font-bold text-slate-900">Transferir Anúncio</h3>
              <p className="mt-1 text-xs text-slate-600">
                Você está transferindo <strong>{imovelTransferindo.title}</strong>. O novo proprietário já deve ter criado uma conta no GoFérias.
              </p>

              <label className="mt-4 block">
                <span className="mb-1 block text-xs font-semibold text-slate-700">E-mail da conta do proprietário</span>
                <input
                  type="email"
                  required
                  value={emailDestino}
                  onChange={(e) => setEmailDestino(e.target.value)}
                  placeholder="proprietario@email.com"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-[#155E75]"
                />
              </label>

              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImovelTransferindo(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={transferindo}
                  className="rounded-xl bg-[#E87722] px-4 py-2 text-xs font-bold text-white hover:bg-[#d16617] disabled:opacity-60"
                >
                  {transferindo ? 'Transferindo...' : 'Confirmar transferência'}
                </button>
              </div>
            </form>
          </div>
        )}
      </section>
    </main>
  );
}

export default function PaginaAdminImportar() {
  return (
    <Suspense fallback={<main className="mx-auto min-h-screen max-w-4xl px-6 py-10">Carregando painel...</main>}>
      <ConteudoPaginaAdminImportar />
    </Suspense>
  );
}
