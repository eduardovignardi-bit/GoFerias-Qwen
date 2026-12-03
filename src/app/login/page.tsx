import FormularioAutenticacao from '@/components/FormularioAutenticacao';
import LogoGoFerias from '@/components/LogoGoFerias';
import Link from 'next/link';

export default function PaginaLogin() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gray-50 p-4 font-sans text-[#222222]">
      <div className="w-full max-w-md rounded-3xl border border-gray-200 bg-white p-8 shadow-xl">
        <Link href="/" className="mb-3 flex justify-center" aria-label="Voltar para a página inicial">
          <LogoGoFerias />
        </Link>
        <FormularioAutenticacao />
      </div>
    </main>
  );
}
