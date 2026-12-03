import Link from 'next/link';
import { notFound } from 'next/navigation';

const documentos = {
  termos: {
    titulo: 'Termos de Uso',
    introducao: 'Este resumo explica as regras essenciais para usar o GoFérias.',
    itens: [
      'Use informações corretas ao criar sua conta, anunciar um imóvel ou solicitar uma reserva.',
      'Consulte a descrição, as regras do imóvel, os valores e a disponibilidade antes de confirmar uma solicitação.',
      'A reserva depende da confirmação do anfitrião e das condições apresentadas no fluxo de reserva.',
      'Em caso de dúvida sobre uma reserva, entre em contato com o suporte do GoFérias.',
    ],
  },
  privacidade: {
    titulo: 'Política de Privacidade',
    introducao: 'O GoFérias usa os dados necessários para operar contas, anúncios, reservas e atendimento.',
    itens: [
      'Os dados de contato e da reserva podem ser compartilhados com o anfitrião e com os provedores necessários para concluir o serviço.',
      'Informações de pagamento são tratadas pelo provedor de pagamento indicado durante a transação.',
      'Você pode solicitar informações sobre seus dados ou exercer seus direitos de privacidade pelos canais de suporte.',
      'Não envie dados pessoais sensíveis em mensagens públicas ou em campos que não os solicitem.',
    ],
  },
  cancelamento: {
    titulo: 'Política de Cancelamento',
    introducao: 'As condições de cancelamento podem variar conforme o imóvel e a reserva.',
    itens: [
      'Confira a política e os prazos exibidos para o imóvel antes de confirmar a reserva.',
      'Solicitações de cancelamento devem ser feitas pelos canais disponíveis na plataforma o quanto antes.',
      'Eventuais reembolsos seguem as condições da reserva e as regras aplicáveis.',
      'Se precisar de ajuda, fale com o suporte do GoFérias pelo WhatsApp.',
    ],
  },
};

type Documento = keyof typeof documentos;

function documentoValido(slug: string): slug is Documento {
  return slug in documentos;
}

export function generateStaticParams() {
  return Object.keys(documentos).map((documento) => ({ documento }));
}

export default async function PaginaInstitucional({
  params,
}: {
  params: Promise<{ documento: string }>;
}) {
  const { documento: slug } = await params;
  if (!documentoValido(slug)) notFound();

  const documento = documentos[slug];

  return (
    <main className="mx-auto min-h-[60vh] w-full max-w-3xl flex-1 px-4 py-12 sm:px-6">
      <Link href="/" className="text-sm font-semibold text-[#155E75] hover:underline">
        ← Voltar para o GoFérias
      </Link>
      <article className="mt-6 rounded-2xl border border-gray-200 bg-white p-6 shadow-sm sm:p-9">
        <h1 className="text-3xl font-extrabold tracking-tight text-gray-900">{documento.titulo}</h1>
        <p className="mt-4 leading-7 text-gray-600">{documento.introducao}</p>
        <ul className="mt-6 list-disc space-y-3 pl-5 leading-7 text-gray-700">
          {documento.itens.map((item) => <li key={item}>{item}</li>)}
        </ul>
        <p className="mt-8 border-t border-gray-100 pt-5 text-sm text-gray-500">
          Para dúvidas ou solicitações, use o link de suporte via WhatsApp no rodapé.
        </p>
      </article>
    </main>
  );
}
