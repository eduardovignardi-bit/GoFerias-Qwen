import Link from 'next/link';

const NUMERO_WHATSAPP_SUPORTE = '5548999999999';
const mensagemSuporte = encodeURIComponent('Olá, preciso de ajuda no GoFérias');
const urlSuporte = `https://wa.me/${NUMERO_WHATSAPP_SUPORTE}?text=${mensagemSuporte}`;

export default function Footer() {
  return (
    <footer className="border-t border-gray-200 bg-slate-950 text-white">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.2fr_1fr_1fr]">
        <div>
          <p className="text-xl font-extrabold tracking-tight">
            <span className="text-cyan-300">Go</span>
            <span className="text-orange-400">Férias</span>
          </p>
          <p className="mt-2 max-w-sm text-sm leading-6 text-slate-300">
            Aluguel por temporada direto com o anfitrião, com suporte para sua viagem.
          </p>
        </div>

        <nav aria-label="Informações institucionais">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-300">Informações</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link className="text-slate-200 hover:text-white hover:underline" href="/institucional/termos">Termos de Uso</Link></li>
            <li><Link className="text-slate-200 hover:text-white hover:underline" href="/institucional/privacidade">Política de Privacidade</Link></li>
            <li><Link className="text-slate-200 hover:text-white hover:underline" href="/institucional/cancelamento">Política de Cancelamento</Link></li>
            <li>
              <a
                className="text-slate-200 hover:text-white hover:underline"
                href={urlSuporte}
                target="_blank"
                rel="noreferrer"
              >
                Suporte via WhatsApp
              </a>
            </li>
          </ul>
        </nav>

        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-300">Conte com a gente</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-100">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5 text-emerald-300">
                <path d="M12 3 19 6v5c0 4.7-3 8-7 10-4-2-7-5.3-7-10V6l7-3Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                <path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Reserva Segura
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-100">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-5 w-5 text-orange-300">
                <path d="M20 11.5c0 4.1-3.6 7.5-8 7.5-1.2 0-2.4-.2-3.4-.7L4 20l1.2-3.7A7.1 7.1 0 0 1 4 12c0-4.1 3.6-7.5 8-7.5s8 2.9 8 7Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M8 12h.01M12 12h.01M16 12h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
              </svg>
              Atendimento Humanizado
            </div>
          </div>
        </div>
      </div>
      <div className="border-t border-slate-800 px-4 py-4 text-center text-xs text-slate-400">
        © GoFérias. Todos os direitos reservados.
      </div>
    </footer>
  );
}
