import Link from 'next/link';
import LogoGoFerias from '@/components/LogoGoFerias';

export default function NotFound() {
  return (
    <main className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <header className="absolute left-0 top-0 w-full border-b border-gray-100 bg-white">
        <div className="mx-auto flex h-20 max-w-7xl items-center px-6">
          <Link href="/" aria-label="GoFérias - página inicial">
            <LogoGoFerias />
          </Link>
        </div>
      </header>
      <p className="text-sm font-bold uppercase tracking-wide text-[#E87722]">Erro 404</p>
      <h1 className="mt-2 text-3xl font-extrabold text-[#123c49]">Página não encontrada</h1>
      <p className="mt-3 max-w-md text-gray-600">
        O endereço pode estar incorreto ou a página não está mais disponível.
      </p>
      <nav className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href="/" className="rounded-full bg-[#155E75] px-5 py-3 text-sm font-bold text-white hover:bg-[#104b5e]">
          Ir para a página inicial
        </Link>
        <Link href="/marketplace" className="rounded-full border border-[#155E75] px-5 py-3 text-sm font-bold text-[#155E75] hover:bg-[#155E75]/5">
          Explorar imóveis
        </Link>
      </nav>
    </main>
  );
}
