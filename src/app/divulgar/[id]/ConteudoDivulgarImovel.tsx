'use client';

import Image from 'next/image';
import Link from 'next/link';
import ComodidadesImovel from '@/app/imovel/[id]/ComodidadesImovel';
import LogoGoFerias from '@/components/LogoGoFerias';
import { formatarMoeda } from '@/lib/currency';
import { extrairComodidadesDaDescricao } from '@/lib/property-description';

type ImovelDivulgacao = {
  id: string;
  title: string;
  description: string;
  comodidadesAtivas: string[];
  city: string | null;
  neighborhood: string | null;
  guests: number | null;
  bedrooms: number | null;
  beds: number | null;
  bathrooms: number | null;
  fotos: string[];
  price_per_night: number | string | null;
  cleaning_fee: number | string | null;
};

function moeda(valor: number | string | null): string {
  if (valor == null || String(valor).trim() === '') return 'Não informada';
  const numero = Number(valor);
  return Number.isFinite(numero) ? formatarMoeda(numero) : 'Não informada';
}

function limparDescricao(valor: string): string {
  return valor
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function ConteudoDivulgarImovel({ imovel }: { imovel: ImovelDivulgacao }) {
  const descricao = extrairComodidadesDaDescricao(imovel.description);
  const textoDescricao = limparDescricao(descricao.textoLimpo);
  const local = [imovel.neighborhood, imovel.city].filter((parte) => parte?.trim()).join(', ');
  const diaria = Number(imovel.price_per_night) || 0;
  const limpeza = Number(imovel.cleaning_fee) || 0;
  const metricas = [
    ['Hóspedes', imovel.guests],
    ['Quartos', imovel.bedrooms],
    ['Camas', imovel.beds],
    ['Banheiros', imovel.bathrooms],
  ] as const;

  return (
    <div className="min-h-screen bg-[#f7f8fa] font-sans text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" aria-label="GoFérias, página inicial"><LogoGoFerias /></Link>
          <span className="hidden text-sm font-semibold text-slate-500 sm:inline">Reserva direta com o anfitrião</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:px-6 sm:pb-12 sm:pt-9">
        <div className="mb-5">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#E87722]">Sem intermediários</p>
          <h1 className="mt-2 text-2xl font-bold leading-tight text-slate-950 sm:text-4xl">{imovel.title}</h1>
          {local && <p className="mt-2 text-sm font-medium text-slate-600 sm:text-base">{local}</p>}
        </div>

        <section
          aria-label="Fotos do imóvel"
          className={`grid grid-cols-1 gap-2 overflow-hidden rounded-2xl sm:rounded-3xl ${
            imovel.fotos.length > 1 ? 'md:grid-cols-5' : 'md:grid-cols-1'
          }`}
        >
          {imovel.fotos.length > 0 ? (
            <>
              <div className={`relative aspect-[4/3] overflow-hidden bg-slate-200 md:aspect-[16/9] ${
                imovel.fotos.length > 1 ? 'md:col-span-3' : ''
              }`}>
                <Image
                  src={imovel.fotos[0]}
                  alt={`Foto principal de ${imovel.title}`}
                  fill
                  priority
                  unoptimized
                  sizes="(max-width: 768px) 100vw, 60vw"
                  className="object-cover"
                />
              </div>
              {imovel.fotos.length > 1 && (
                <div className="grid grid-cols-2 gap-2 md:col-span-2 md:min-h-0 md:grid-cols-1 md:grid-rows-2">
                  {imovel.fotos.slice(1, 3).map((foto, indice) => (
                    <div key={foto} className="relative min-h-0 aspect-[4/3] overflow-hidden bg-slate-200 md:aspect-auto">
                      <Image
                        src={foto}
                        alt={`Foto ${indice + 2} de ${imovel.title}`}
                        fill
                        unoptimized
                        sizes="(max-width: 768px) 50vw, 35vw"
                        className="object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex aspect-[4/3] items-center justify-center bg-slate-200 text-sm text-slate-500 md:aspect-[16/9]">
              Fotos deste imóvel em breve
            </div>
          )}
        </section>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-10">
          <div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {metricas.map(([rotulo, valor]) => (
                <div key={rotulo} className="rounded-2xl border border-slate-200 bg-white px-4 py-4">
                  <p className="text-xs font-medium text-slate-500">{rotulo}</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{valor ?? '—'}</p>
                </div>
              ))}
            </div>

            <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
              <h2 className="text-lg font-bold text-slate-950">Reserva direta com o anfitrião</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Combine sua estadia diretamente, com transparência e sem taxa para o hóspede.
              </p>
              <p className="mt-4 inline-flex rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-bold text-emerald-800">
                Zero taxa para o hóspede
              </p>
            </section>

            {textoDescricao && (
              <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                <h2 className="text-lg font-bold text-slate-950">Sobre este espaço</h2>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-700">{textoDescricao}</p>
              </section>
            )}
            <div className="mt-6 rounded-2xl border border-slate-200 bg-white px-5 sm:px-6">
              <ComodidadesImovel comodidadesAtivas={imovel.comodidadesAtivas} />
            </div>
          </div>

          <aside className="h-fit rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-6 sm:p-6">
            <p className="text-sm font-medium text-slate-500">Diária</p>
            <p className="mt-1 text-2xl font-bold text-slate-950">{moeda(imovel.price_per_night)}</p>
            <div className="mt-4 border-t border-slate-100 pt-4">
              <p className="text-xs font-medium text-slate-500">Taxa de limpeza</p>
              <p className="mt-1 text-base font-bold text-slate-800">{moeda(imovel.cleaning_fee)}</p>
            </div>
            <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm">
              <p className="font-semibold text-slate-800">Exemplo para 1 noite</p>
              <p className="mt-1 leading-6 text-slate-600">
                {formatarMoeda(diaria)} × 1 noite + {formatarMoeda(limpeza)} taxa de limpeza = {formatarMoeda(diaria + limpeza)}
              </p>
              <p className="mt-2 text-xs font-semibold text-emerald-700">zero taxa GoFérias para o hóspede</p>
            </div>
            <Link
              href={`/imovel/${encodeURIComponent(imovel.id)}`}
              className="mt-5 flex min-h-12 items-center justify-center rounded-xl bg-[#E87722] px-4 py-3 text-center text-sm font-bold text-white shadow-sm transition hover:bg-[#d16617]"
            >
              Ver datas e reservar
            </Link>
            <p className="mt-3 text-center text-xs leading-relaxed text-slate-500">
              Veja disponibilidade e continue na página segura do imóvel.
            </p>
          </aside>
        </div>
      </main>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/95 p-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur sm:hidden">
        <Link
          href={`/imovel/${encodeURIComponent(imovel.id)}`}
          className="flex min-h-12 items-center justify-center rounded-xl bg-[#E87722] px-4 py-3 text-sm font-bold text-white"
        >
          Ver datas e reservar
        </Link>
      </div>
    </div>
  );
}
