'use client';

import { useState } from 'react';
import { limparContagemCamasDoTitulo, limparTituloImovel } from '@/lib/property-title';
import GeradorVideoDivulgacao from './GeradorVideoDivulgacao';

type ImovelDivulgacao = {
  id: string;
  title: string;
  city?: string | null;
  price_per_night: number | string;
};

export default function ModalDivulgarImovel({
  imovel,
  onClose,
}: {
  imovel: ImovelDivulgacao;
  origem: string;
  onClose: () => void;
}) {
  const titulo = limparContagemCamasDoTitulo(limparTituloImovel(imovel.title)) || 'Imóvel para temporada';
  const cidade = imovel.city?.trim() || 'Brasil';
  const diaria = Number(imovel.price_per_night);
  const diariaFormatada = Number.isFinite(diaria) && diaria > 0
    ? diaria.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    : 'Consulte as diárias';
  const link = `https://www.goferias.com.br/divulgar/${encodeURIComponent(imovel.id)}`;
  const legenda = `${titulo} em ${cidade}\nDiárias a partir de ${diariaFormatada}\nReserva direta com o anfitrião. Zero taxa para o hóspede.\n${link}`;
  const [feedback, setFeedback] = useState('');

  const copiar = async (texto: string, item: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Área de transferência indisponível.');
      await navigator.clipboard.writeText(texto);
      setFeedback(`${item} copiado.`);
    } catch (error) {
      console.error(`Erro ao copiar ${item.toLowerCase()}:`, error);
      setFeedback('Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-5">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="divulgar-imovel-titulo"
        className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#E87722]">Compartilhe seu anúncio</p>
            <h2 id="divulgar-imovel-titulo" className="mt-1 text-xl font-bold text-slate-950">
              Divulgar imóvel
            </h2>
          </div>
          <button
            type="button"
            aria-label="Fechar divulgação"
            onClick={onClose}
            className="rounded-full px-3 py-1 text-2xl leading-none text-slate-500 hover:bg-slate-100"
          >
            ×
          </button>
        </div>

        <label className="mt-6 block text-sm font-semibold text-slate-800">
          Link da landing page
          <input
            readOnly
            value={link}
            onFocus={(evento) => evento.currentTarget.select()}
            className="mt-2 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-700"
          />
        </label>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => void copiar(link, 'Link')}
            className="rounded-xl bg-[#155E75] px-3 py-2.5 text-sm font-bold text-white hover:bg-[#104b5e]"
          >
            Copiar link
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(legenda)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-center text-sm font-bold text-emerald-800 hover:bg-emerald-100"
          >
            Compartilhar no WhatsApp
          </a>
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-xl border border-slate-300 px-3 py-2.5 text-center text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            Abrir landing
          </a>
        </div>

        <GeradorVideoDivulgacao
          imovelId={imovel.id}
          titulo={titulo}
          cidade={cidade}
          diariaFormatada={diariaFormatada}
        />

        <label className="mt-6 block text-sm font-semibold text-slate-800">
          Legenda pronta
          <textarea
            readOnly
            rows={5}
            value={legenda}
            onFocus={(evento) => evento.currentTarget.select()}
            className="mt-2 w-full resize-y rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-sm font-normal leading-relaxed text-slate-700"
          />
        </label>
        <button
          type="button"
          onClick={() => void copiar(legenda, 'Legenda')}
          className="mt-3 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
        >
          Copiar legenda
        </button>
        {feedback && <p role="status" className="mt-3 text-sm text-slate-600">{feedback}</p>}
      </section>
    </div>
  );
}