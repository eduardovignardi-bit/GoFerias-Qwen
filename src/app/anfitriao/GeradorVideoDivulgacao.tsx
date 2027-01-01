'use client';

import { useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { formatarPlural } from '@/lib/plural';

type Props = {
  imovelId: string;
  titulo: string;
  cidade: string;
  diariaFormatada: string;
};

const LARGURA = 1080;
const ALTURA = 1920;
const DURACAO_TOTAL_MS = 15000;
const MAX_FOTOS = 5;
const TIMEOUT_FOTO_MS = 6000;

function carregarImagem(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const imagem = new Image();
    const temporizador = window.setTimeout(() => {
      imagem.src = '';
      reject(new Error('Uma foto demorou demais para carregar.'));
    }, TIMEOUT_FOTO_MS);
    imagem.crossOrigin = 'anonymous';
    imagem.onload = () => {
      window.clearTimeout(temporizador);
      resolve(imagem);
    };
    imagem.onerror = () => {
      window.clearTimeout(temporizador);
      reject(new Error('Não foi possível carregar uma foto do imóvel.'));
    };
    imagem.src = url;
  });
}

function desenharFotoCobertura(
  ctx: CanvasRenderingContext2D,
  imagem: HTMLImageElement,
  zoom: number,
  deslocamentoX: number,
) {
  const escala = Math.max(LARGURA / imagem.naturalWidth, ALTURA / imagem.naturalHeight) * zoom;
  const largura = imagem.naturalWidth * escala;
  const altura = imagem.naturalHeight * escala;
  const x = (LARGURA - largura) / 2 + deslocamentoX;
  const y = (ALTURA - altura) / 2;
  ctx.drawImage(imagem, x, y, largura, altura);
}

function quebrarTexto(ctx: CanvasRenderingContext2D, texto: string, larguraMaxima: number): string[] {
  const palavras = texto.split(/\s+/).filter(Boolean);
  const linhas: string[] = [];
  let atual = '';
  for (const palavra of palavras) {
    const tentativa = atual ? `${atual} ${palavra}` : palavra;
    if (ctx.measureText(tentativa).width <= larguraMaxima || !atual) {
      atual = tentativa;
    } else {
      linhas.push(atual);
      atual = palavra;
    }
  }
  if (atual) linhas.push(atual);
  return linhas.slice(0, 3);
}

function desenharQuadro(
  ctx: CanvasRenderingContext2D,
  imagens: HTMLImageElement[],
  tempoMs: number,
  titulo: string,
  cidade: string,
  diariaFormatada: string,
) {
  const duracaoFoto = DURACAO_TOTAL_MS / imagens.length;
  const indice = Math.min(imagens.length - 1, Math.floor(tempoMs / duracaoFoto));
  const progressoFoto = (tempoMs - indice * duracaoFoto) / duracaoFoto;
  const imagem = imagens[indice];

  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  const zoom = 1.04 + progressoFoto * 0.07;
  const deslocamentoX = (progressoFoto - 0.5) * 36 * (indice % 2 === 0 ? 1 : -1);
  desenharFotoCobertura(ctx, imagem, zoom, deslocamentoX);

  const transicaoMs = 450;
  const tempoNaFoto = tempoMs - indice * duracaoFoto;
  if (indice > 0 && tempoNaFoto < transicaoMs) {
    ctx.save();
    ctx.globalAlpha = 1 - tempoNaFoto / transicaoMs;
    desenharFotoCobertura(ctx, imagens[indice - 1], 1.11, 0);
    ctx.restore();
  }

  const gradiente = ctx.createLinearGradient(0, ALTURA * 0.48, 0, ALTURA);
  gradiente.addColorStop(0, 'rgba(2,6,23,0)');
  gradiente.addColorStop(0.55, 'rgba(2,6,23,0.55)');
  gradiente.addColorStop(1, 'rgba(2,6,23,0.92)');
  ctx.fillStyle = gradiente;
  ctx.fillRect(0, 0, LARGURA, ALTURA);

  const gradienteTopo = ctx.createLinearGradient(0, 0, 0, 340);
  gradienteTopo.addColorStop(0, 'rgba(2,6,23,0.72)');
  gradienteTopo.addColorStop(1, 'rgba(2,6,23,0)');
  ctx.fillStyle = gradienteTopo;
  ctx.fillRect(0, 0, LARGURA, 340);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 64px Arial, sans-serif';
  ctx.fillText('Go', 64, 118);
  const larguraGo = ctx.measureText('Go').width;
  ctx.fillStyle = '#E87722';
  ctx.fillText('Férias', 64 + larguraGo + 8, 118);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '600 34px Arial, sans-serif';
  ctx.fillText('Reserva direta com o anfitrião', 64, 172);

  const margem = 64;
  const larguraTexto = LARGURA - margem * 2;
  let y = ALTURA - 470;

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 72px Arial, sans-serif';
  for (const linha of quebrarTexto(ctx, titulo, larguraTexto)) {
    ctx.fillText(linha, margem, y);
    y += 84;
  }

  ctx.font = '600 44px Arial, sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.94)';
  ctx.fillText(cidade, margem, y + 8);
  y += 92;

  ctx.font = '800 58px Arial, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`Diárias a partir de ${diariaFormatada}`, margem, y);
  y += 78;

  ctx.font = '700 42px Arial, sans-serif';
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('Zero taxa para o hóspede', margem, y);
  y += 76;

  ctx.font = '800 46px Arial, sans-serif';
  ctx.fillStyle = '#E87722';
  ctx.fillText('goferias.com.br', margem, y);

  const larguraBarra = LARGURA - margem * 2;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(margem, ALTURA - 54, larguraBarra, 8);
  ctx.fillStyle = '#E87722';
  ctx.fillRect(margem, ALTURA - 54, larguraBarra * Math.min(1, tempoMs / DURACAO_TOTAL_MS), 8);
}

export default function GeradorVideoDivulgacao({ imovelId, titulo, cidade, diariaFormatada }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gerando, setGerando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [status, setStatus] = useState('');
  const [erro, setErro] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [nomeArquivo, setNomeArquivo] = useState('goferias-imovel-15s.webm');

  const gerar = async () => {
    setErro('');
    setVideoUrl('');
    setProgresso(0);
    setStatus('Buscando as fotos do imóvel...');
    setGerando(true);
    try {
      const { data, error } = await supabase
        .from('properties')
        .select('images, image_url, neighborhood, city, state')
        .eq('id', imovelId)
        .single();
      if (error) throw error;

      const urls: string[] = Array.isArray(data?.images)
        ? data.images.filter((item: unknown): item is string => typeof item === 'string' && item.length > 0)
        : [];
      if (urls.length === 0 && typeof data?.image_url === 'string' && data.image_url) {
        urls.push(data.image_url);
      }
      if (urls.length === 0) throw new Error('Este imóvel ainda não tem fotos para gerar o vídeo.');

      const selecionadas = urls.slice(0, MAX_FOTOS);
      setStatus(`Carregando ${selecionadas.length} ${formatarPlural(selecionadas.length, 'foto', 'fotos')}...`);
      const resultados = await Promise.allSettled(selecionadas.map(carregarImagem));
      const imagens = resultados
        .filter((item): item is PromiseFulfilledResult<HTMLImageElement> => item.status === 'fulfilled')
        .map((item) => item.value);
      if (imagens.length === 0) {
        throw new Error('Não foi possível carregar as fotos do imóvel. Verifique sua conexão e tente de novo.');
      }
      const local = [data?.neighborhood, data?.city, data?.state].filter(Boolean).join(', ') || cidade;

      const canvas = canvasRef.current;
      if (!canvas) throw new Error('Não foi possível preparar o vídeo.');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Não foi possível preparar o vídeo.');

      const tipos = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/mp4',
        'video/webm;codecs=vp9',
        'video/webm',
      ];
      const tipo = tipos.find((item) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(item));
      if (!tipo) throw new Error('Este navegador não suporta gerar vídeo. Tente no Chrome atualizado.');

      const extensaoArquivo = tipo.startsWith('video/mp4') ? 'mp4' : 'webm';
      setNomeArquivo(`goferias-imovel-15s.${extensaoArquivo}`);

      const stream = canvas.captureStream(30);
      const gravador = new MediaRecorder(stream, { mimeType: tipo, videoBitsPerSecond: 8_000_000 });
      const partes: BlobPart[] = [];
      gravador.ondataavailable = (evento) => {
        if (evento.data.size > 0) partes.push(evento.data);
      };
      const concluido = new Promise<Blob>((resolve, reject) => {
        gravador.onstop = () => resolve(new Blob(partes, { type: tipo }));
        gravador.onerror = () => reject(new Error('Falha ao gerar o vídeo.'));
      });

      setStatus('Gerando o vídeo de 15 segundos...');
      desenharQuadro(ctx, imagens, 0, titulo, local, diariaFormatada);
      gravador.start(250);
      const inicio = performance.now();

      await new Promise<void>((resolve) => {
        const intervalo = window.setInterval(() => {
          const tempo = performance.now() - inicio;
          desenharQuadro(ctx, imagens, Math.min(tempo, DURACAO_TOTAL_MS), titulo, local, diariaFormatada);
          setProgresso(Math.min(100, Math.round((tempo / DURACAO_TOTAL_MS) * 100)));
          if (tempo >= DURACAO_TOTAL_MS) {
            window.clearInterval(intervalo);
            resolve();
          }
        }, 33);
      });

      gravador.stop();
      const blob = await concluido;
      if (blob.size === 0) throw new Error('O vídeo saiu vazio. Tente de novo.');
      setVideoUrl(URL.createObjectURL(blob));
      setProgresso(100);
      setStatus('Vídeo pronto.');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Falha ao gerar o vídeo.');
      setStatus('');
    } finally {
      setGerando(false);
    }
  };

  return (
    <div className="mt-6 rounded-2xl border border-orange-200 bg-orange-50 p-4">
      <p className="text-sm font-bold text-slate-900">Vídeo de divulgação de 15 segundos</p>
      <p className="mt-1 text-sm text-slate-600">
        Vertical 1080×1920, com as fotos do imóvel, diária e chamada da GoFérias. Pronto para Instagram, TikTok e WhatsApp.
      </p>
      <canvas ref={canvasRef} width={LARGURA} height={ALTURA} className="hidden" />
      <button
        type="button"
        disabled={gerando}
        onClick={() => void gerar()}
        className="mt-3 w-full rounded-xl bg-[#E87722] px-4 py-3 text-sm font-bold text-white hover:bg-[#cf6414] disabled:opacity-50"
      >
        {gerando ? `Gerando vídeo... ${progresso}%` : '🎬 Gerar vídeo de 15s'}
      </button>
      {gerando && (
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-white">
          <div className="h-full bg-[#E87722] transition-all" style={{ width: `${progresso}%` }} />
        </div>
      )}
      {status && <p className="mt-2 text-sm font-semibold text-slate-700">{status}</p>}
      {erro && <p role="alert" className="mt-3 text-sm font-semibold text-rose-700">{erro}</p>}
      {videoUrl && (
        <div className="mt-4">
          <video src={videoUrl} controls playsInline className="mx-auto max-h-[420px] rounded-xl bg-black" />
          <a
            href={videoUrl}
            download={nomeArquivo}
            className="mt-3 block rounded-xl bg-[#155E75] px-4 py-3 text-center text-sm font-bold text-white hover:bg-[#104b5e]"
          >
            Baixar vídeo
          </a>
        </div>
      )}
    </div>
  );
}