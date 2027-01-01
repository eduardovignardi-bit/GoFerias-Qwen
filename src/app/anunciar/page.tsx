import type { Metadata } from 'next';
import Link from 'next/link';
import LogoGoFerias from '@/components/LogoGoFerias';
import { formatarMoeda } from '@/lib/currency';
import { PROPERTY_MONTHLY_PRICE } from '@/lib/billing';

export const metadata: Metadata = {
  title: 'Anuncie seu imóvel na Grande Florianópolis | GoFérias',
  description: 'Anuncie seu imóvel na Grande Florianópolis e região com os planos transparentes do GoFérias.',
};

export default function AnunciarPage() {
  const linkAnunciar = '/login?redirect=/anfitriao';

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 text-slate-900 sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between">
          <Link href="/" aria-label="GoFérias - página inicial">
            <LogoGoFerias />
          </Link>
          <Link href={linkAnunciar} className="text-sm font-semibold text-[#155E75] hover:underline">
            Entrar / cadastrar
          </Link>
        </header>

        <section className="py-14 text-center sm:py-20">
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-[#E87722]">
            Para anfitriões
          </p>
          <h1 className="mx-auto mt-3 max-w-3xl text-3xl font-extrabold tracking-tight text-[#123c49] sm:text-5xl">
            Anuncie seu imóvel na Grande Florianópolis
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-slate-600">
            Anuncie para viajantes da Grande Florianópolis e região e escolha uma modalidade por imóvel: comissão apenas quando alugar ou mensalidade fixa sem comissão.
          </p>

          <div className="mt-10 grid gap-5 text-left md:grid-cols-2">
            <article className="relative flex flex-col rounded-3xl border-2 border-[#155E75] bg-white p-6 shadow-lg sm:p-8">
              <span className="absolute -top-3 left-6 rounded-full bg-[#155E75] px-3 py-1 text-xs font-bold uppercase tracking-wide text-white">
                SEM MENSALIDADE
              </span>
              <h2 className="mt-2 text-xl font-bold">Parceiro · 5% por reserva</h2>
              <p className="mt-5 text-3xl font-extrabold text-[#123c49]">
                {formatarMoeda(0)}<span className="text-base font-semibold text-slate-500">/mês</span>
              </p>
              <p className="mt-3 flex-1 leading-7 text-slate-600">
                5% de comissão somente sobre o valor das diárias quando receber uma reserva. A taxa de limpeza fica 100% com o anfitrião.
              </p>
            </article>

            <article className="flex flex-col rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
              <h2 className="mt-2 text-xl font-bold">
                Mensal · {formatarMoeda(PROPERTY_MONTHLY_PRICE)}/mês por imóvel
              </h2>
              <p className="mt-5 text-3xl font-extrabold text-[#123c49]">
                {formatarMoeda(PROPERTY_MONTHLY_PRICE)}
              </p>
              <p className="mt-3 flex-1 leading-7 text-slate-600">
                0% de comissão por reserva. A taxa de limpeza continua integralmente com o anfitrião.
              </p>
            </article>
          </div>

          <ul className="mt-7 grid gap-3 text-left sm:grid-cols-3">
            <li className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700">
              Reserva direta com o anfitrião
            </li>
            <li className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700">
              Zero taxa para o hóspede
            </li>
            <li className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700">
              Anfitrião verificado com foto/documento e aprovação manual
            </li>
          </ul>

          <Link
            href={linkAnunciar}
            className="mt-9 inline-flex min-h-12 items-center justify-center rounded-full bg-[#E87722] px-7 py-3 text-base font-bold text-white shadow-sm transition hover:bg-[#d16617]"
          >
            Anunciar meu imóvel agora
          </Link>
          <p className="mt-4 text-sm text-slate-500">
            Antes de ativar um imóvel, leia os{' '}
            <Link
              href="/institucional/termos-anfitriao"
              className="font-semibold text-[#155E75] underline underline-offset-2 hover:text-[#104b5e]"
            >
              Termos do Anfitrião
            </Link>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
