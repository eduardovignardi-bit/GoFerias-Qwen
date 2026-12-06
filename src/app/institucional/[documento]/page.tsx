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
  'termos-anfitriao': {
    titulo: 'Termo de Adesão do Anfitrião',
    introducao:
      'Este termo regula a participação de anfitriões na plataforma GoFérias, operada sob o CNPJ 41.868.650/0001-30. Ao anunciar ou ativar um imóvel, o anfitrião declara que leu e aceita estas condições.',
    itens: [
      '1. Natureza da plataforma. O GoFérias oferece intermediação digital e divulgação de anúncios, conectando anfitriões e viajantes. A plataforma não é proprietária dos imóveis nem substitui as obrigações das partes na locação. As locações por temporada devem observar os arts. 48 a 50 da Lei nº 8.245/1991, inclusive o limite legal de até 90 dias.',
      '2. Modalidades de cobrança. Todo imóvel anunciado deve escolher uma modalidade, sem imóvel gratuito: Plano Parceiro, com mensalidade fixa de R$ 0,00 e comissão de 5% somente sobre o valor das diárias; ou Plano Mensal Fixo, no valor de R$ 69,96 por imóvel ao mês e sem comissão sobre reservas. Em ambos os planos, a taxa de limpeza é integralmente destinada ao anfitrião e não compõe a base da comissão de 5%.',
      '3. Anúncio e imóvel. O anfitrião é responsável pela exatidão e atualização das informações, preços, regras, capacidade, documentação e condições de uso do imóvel, bem como por possuir autorização para disponibilizá-lo e cumprir a legislação aplicável.',
      '4. Calendário e overbooking. O anfitrião deve manter a disponibilidade atualizada no GoFérias e nos demais canais em que anuncia o imóvel. Quando utilizar iCal, deve fornecer um endereço válido e acompanhar a sincronização, considerando que atualizações externas podem sofrer atraso. O anfitrião é responsável por prevenir reservas simultâneas e resolver conflitos de disponibilidade.',
      '5. Reservas e estadias. O anfitrião deve honrar as condições confirmadas, fornecer instruções de acesso, manter o imóvel em condições adequadas e atender o viajante durante a estadia. Cancelamentos, alterações e reembolsos devem respeitar as regras informadas ao viajante e a legislação aplicável.',
      '6. Tributos e obrigações individuais. Cada parte é responsável por apurar, declarar e recolher os tributos e encargos que lhe forem aplicáveis. O anfitrião responde pelas obrigações relacionadas à renda de locação, ao imóvel e à sua atividade; o GoFérias responde pelas obrigações próprias de sua operação.',
      '7. Imagens e divulgação. O anfitrião declara possuir os direitos e autorizações necessários sobre as fotos e demais materiais enviados. Concede ao GoFérias licença não exclusiva, gratuita e limitada à divulgação, operação e promoção do anúncio e da plataforma, durante a publicação do imóvel e pelo período necessário à manutenção de registros e materiais já distribuídos.',
      '8. Proteção de dados. As partes devem tratar dados pessoais somente para finalidades legítimas relacionadas ao anúncio, à reserva e à estadia, adotar medidas razoáveis de segurança e cumprir a Lei nº 13.709/2018 (LGPD). O anfitrião não deve usar dados do viajante para finalidades incompatíveis nem compartilhá-los sem base legal.',
      '9. Uso da plataforma. O GoFérias poderá solicitar correções, suspender ou remover anúncios que violem este termo, direitos de terceiros ou a legislação, sem afastar o dever de informar o anfitrião quando cabível.',
      '10. Foro. Fica eleito o foro da Comarca de Florianópolis/SC para dirimir controvérsias deste termo, ressalvadas as regras legais de competência e os direitos que não possam ser afastados por convenção.',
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
