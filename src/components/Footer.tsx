'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

const NUMERO_WHATSAPP_SUPORTE = '5548991497313';
const CNPJ_EMPRESA =
  process.env.NEXT_PUBLIC_CNPJ?.trim() || '41.868.650/0001-30';
const MENSAGEM_WHATSAPP_SUPORTE = encodeURIComponent(
  'Olá! Estou no GoFérias e gostaria de ajuda.'
);
const URL_WHATSAPP_SUPORTE =
  `https://wa.me/${NUMERO_WHATSAPP_SUPORTE}?text=${MENSAGEM_WHATSAPP_SUPORTE}`;

const CONTEUDO_INSTITUCIONAL = {
  termos: {
    titulo: 'Termos de Uso',
    introducao:
      'O GoFérias conecta viajantes e anfitriões para facilitar a busca e a solicitação de reservas de temporada na Grande Florianópolis e região.',
    secoes: [
      {
        titulo: '1. Papel da plataforma',
        paragrafos: [
          'O GoFérias atua como plataforma de intermediação e divulgação. O anfitrião é responsável pelas informações do anúncio, pelas condições do imóvel, pela disponibilidade e pelo cumprimento da estadia.',
          'A plataforma não substitui o contrato ou as condições específicas acordadas entre viajante e anfitrião.',
        ],
      },
      {
        titulo: '2. Cadastro e uso da conta',
        paragrafos: [
          'Ao usar a plataforma, você se compromete a fornecer informações verdadeiras, manter seus dados de acesso protegidos e utilizar os serviços de forma lícita e respeitosa.',
          'A conta é pessoal. Avise o suporte se suspeitar de acesso não autorizado.',
        ],
      },
      {
        titulo: '3. Anúncios, valores e reservas',
        paragrafos: [
          'Confira descrição, capacidade, regras, datas, valores e eventuais cobranças antes de enviar uma solicitação. Os valores apresentados para a reserva devem ser conferidos antes da confirmação.',
          'Uma solicitação só é considerada confirmada quando esse status for informado pela plataforma. O anfitrião deve manter o anúncio atualizado e cumprir as condições confirmadas.',
        ],
      },
      {
        titulo: '4. Responsabilidades durante a estadia',
        paragrafos: [
          'O viajante deve respeitar as regras do imóvel, a capacidade informada e os horários combinados de check-in e check-out. O anfitrião deve disponibilizar o imóvel conforme o anúncio e prestar as orientações necessárias para a chegada.',
        ],
      },
      {
        titulo: '5. Cancelamentos e suporte',
        paragrafos: [
          'As condições de cancelamento podem variar por anúncio e devem ser consultadas antes da reserva. Em caso de divergência, dificuldade de acesso ou problema durante a estadia, contate o anfitrião e o suporte do GoFérias.',
        ],
      },
    ],
  },
  privacidade: {
    titulo: 'Política de Privacidade (LGPD)',
    introducao:
      'Esta política resume como os dados pessoais podem ser tratados para operar o GoFérias, em conformidade com a legislação brasileira de proteção de dados.',
    secoes: [
      {
        titulo: '1. Dados tratados',
        paragrafos: [
          'Podemos tratar dados de cadastro e contato, informações necessárias para anúncios e reservas, comunicações com o suporte e dados técnicos básicos de acesso à plataforma.',
          'Dados de pagamento são processados pelos provedores de pagamento apresentados durante a transação; não informe dados de cartão em mensagens ou campos que não os solicitem.',
        ],
      },
      {
        titulo: '2. Finalidades e bases legais',
        paragrafos: [
          'Os dados são utilizados para criar e proteger contas, publicar anúncios, encaminhar e administrar solicitações de reserva, prestar suporte, prevenir fraude e cumprir obrigações legais.',
          'O tratamento ocorre conforme a finalidade e a base legal aplicável, incluindo execução de contrato ou procedimentos relacionados, cumprimento de obrigação legal, legítimo interesse ou consentimento quando necessário.',
        ],
      },
      {
        titulo: '3. Compartilhamento e retenção',
        paragrafos: [
          'Quando necessário para a reserva, dados pertinentes podem ser compartilhados com o anfitrião, provedores de pagamento, fornecedores que operam a plataforma e autoridades quando houver obrigação legal.',
          'Os dados são mantidos pelo período necessário às finalidades informadas e às obrigações legais aplicáveis, com medidas razoáveis de proteção.',
        ],
      },
      {
        titulo: '4. Seus direitos',
        paragrafos: [
          'Nos termos da LGPD, você pode solicitar confirmação de tratamento, acesso, correção, anonimização, bloqueio ou eliminação de dados, portabilidade e informações sobre compartilhamento, observadas as exceções legais.',
          'Para exercer seus direitos ou tirar dúvidas, contate o suporte pelo WhatsApp indicado neste rodapé. Poderemos solicitar informações para confirmar sua identidade.',
        ],
      },
    ],
  },
  cancelamento: {
    titulo: 'Política de Cancelamento',
    introducao:
      'As regras aplicáveis dependem do anúncio e das condições exibidas para cada reserva. Consulte-as antes de concluir sua solicitação.',
    secoes: [
      {
        titulo: '1. Antes de reservar',
        paragrafos: [
          'Verifique no anúncio os prazos, condições de cancelamento e eventuais consequências financeiras. Se alguma condição não estiver clara, pergunte ao anfitrião ou ao suporte antes de confirmar.',
        ],
      },
      {
        titulo: '2. Solicitar cancelamento',
        paragrafos: [
          'Se precisar cancelar, faça a solicitação pelos meios disponíveis na plataforma ou fale com o suporte e o anfitrião o quanto antes. A data e a hora em que o pedido é recebido podem ser relevantes para aplicar a política do anúncio.',
          'O cancelamento não deve ser considerado concluído até que seu status seja confirmado pela plataforma.',
        ],
      },
      {
        titulo: '3. Reembolsos',
        paragrafos: [
          'Quando houver reembolso, o valor e a elegibilidade seguem as condições informadas para a reserva e a legislação aplicável. O prazo para o crédito pode depender do meio de pagamento e do respectivo provedor.',
        ],
      },
      {
        titulo: '4. Check-in e check-out',
        paragrafos: [
          'Os horários são os informados no anúncio ou combinados com o anfitrião. Combine previamente qualquer alteração; entrada antecipada ou saída tardia depende de autorização do anfitrião.',
          'Se não conseguir acessar o imóvel no horário combinado, contate o anfitrião e o suporte imediatamente para registrar e resolver a situação.',
        ],
      },
    ],
  },
} as const;

type DocumentoInstitucional = keyof typeof CONTEUDO_INSTITUCIONAL;

function ModalInstitucional({
  documento,
  aoFechar,
}: {
  documento: DocumentoInstitucional;
  aoFechar: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const conteudo = CONTEUDO_INSTITUCIONAL[documento];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const fechar = () => {
    dialogRef.current?.close();
    aoFechar();
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="modal-institucional-titulo"
      aria-describedby="modal-institucional-introducao"
      onCancel={(evento) => {
        evento.preventDefault();
        fechar();
      }}
      onClick={(evento) => {
        if (evento.target === evento.currentTarget) fechar();
      }}
      className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border-0 bg-white p-0 text-gray-800 shadow-2xl backdrop:bg-slate-950/60"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-gray-100 bg-white px-5 py-4 sm:px-7">
        <h2 id="modal-institucional-titulo" className="text-xl font-extrabold text-[#155E75] sm:text-2xl">
          {conteudo.titulo}
        </h2>
        <button
          type="button"
          onClick={fechar}
          aria-label="Fechar janela"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-2xl leading-none text-gray-500 transition hover:bg-gray-100 hover:text-gray-900"
        >
          ×
        </button>
      </div>
      <div className="space-y-6 px-5 py-5 sm:px-7 sm:py-6">
        <p id="modal-institucional-introducao" className="text-sm leading-6 text-gray-600">
          {conteudo.introducao}
        </p>
        {conteudo.secoes.map((secao) => (
          <section key={secao.titulo}>
            <h3 className="mb-2 text-sm font-bold text-gray-900">{secao.titulo}</h3>
            <div className="space-y-2 text-sm leading-6 text-gray-600">
              {secao.paragrafos.map((paragrafo) => <p key={paragrafo}>{paragrafo}</p>)}
            </div>
          </section>
        ))}
      </div>
      <div className="sticky bottom-0 border-t border-gray-100 bg-white px-5 py-4 text-right sm:px-7">
        <button
          type="button"
          onClick={fechar}
          className="rounded-full bg-[#155E75] px-5 py-2.5 text-sm font-bold text-white transition hover:bg-[#104b5e]"
        >
          Entendi
        </button>
      </div>
    </dialog>
  );
}

export default function Footer() {
  const [documentoAberto, setDocumentoAberto] = useState<DocumentoInstitucional | null>(null);
  const [anoAtual, setAnoAtual] = useState(2026);

  useEffect(() => {
    const timer = window.setTimeout(() => setAnoAtual(new Date().getFullYear()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const abrirDocumento = (documento: DocumentoInstitucional) => {
    setDocumentoAberto(documento);
  };

  return (
    <>
      <footer className="border-t border-gray-200 bg-slate-950 text-white">
        <div className="mx-auto grid max-w-7xl gap-9 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_1.2fr_1fr] lg:py-12">
          <div>
            <p className="text-xl font-extrabold tracking-tight">
              <span className="text-cyan-300">Go</span>
              <span className="text-orange-400">Férias</span>
            </p>
            <p className="mt-2 max-w-sm text-sm leading-6 text-slate-300">
              Aluguel por temporada direto com o anfitrião, com suporte para sua viagem.
            </p>
          </div>

          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-300">Conte com a gente</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-xl border border-slate-700 bg-slate-900 p-3">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="mt-0.5 h-6 w-6 shrink-0 text-emerald-300">
                  <path d="M12 3 19 6v5c0 4.7-3 8-7 10-4-2-7-5.3-7-10V6l7-3Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                  <path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <div>
                  <p className="text-sm font-bold text-white">Reserva Direta e Segura</p>
                  <p className="mt-1 text-xs leading-5 text-slate-300">Negociação transparente com o anfitrião.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-slate-700 bg-slate-900 p-3">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="mt-0.5 h-6 w-6 shrink-0 text-orange-300">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.8" />
                  <path d="m7.5 12.5 3 3 6-7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <div>
                  <p className="text-sm font-bold text-white">Sem Taxas Escondidas</p>
                  <p className="mt-1 text-xs leading-5 text-slate-300">Preço final claro antes de reservar.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-slate-700 bg-slate-900 p-3 sm:col-span-2">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="mt-0.5 h-6 w-6 shrink-0 text-cyan-300">
                  <path d="M20 11.5c0 4.1-3.6 7.5-8 7.5-1.2 0-2.4-.2-3.4-.7L4 20l1.2-3.7A7.1 7.1 0 0 1 4 12c0-4.1 3.6-7.5 8-7.5s8 2.9 8 7Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                  <path d="M8 12h.01M12 12h.01M16 12h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
                <div>
                  <p className="text-sm font-bold text-white">Suporte Humanizado</p>
                  <p className="mt-1 text-xs leading-5 text-slate-300">Atendimento rápido via WhatsApp.</p>
                </div>
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-sm font-bold uppercase tracking-wide text-slate-300">Institucional</h2>
            <div className="mt-3 flex flex-col items-start gap-2 text-sm">
              <button type="button" onClick={() => abrirDocumento('termos')} className="text-slate-200 underline-offset-4 hover:text-white hover:underline">
                Termos de Uso
              </button>
              <button type="button" onClick={() => abrirDocumento('privacidade')} className="text-slate-200 underline-offset-4 hover:text-white hover:underline">
                Política de Privacidade (LGPD)
              </button>
              <button type="button" onClick={() => abrirDocumento('cancelamento')} className="text-slate-200 underline-offset-4 hover:text-white hover:underline">
                Política de Cancelamento
              </button>
              <Link
                href="/institucional/termos-anfitriao"
                className="text-slate-200 underline-offset-4 hover:text-white hover:underline"
              >
                Termos do Anfitrião
              </Link>
              <a
                className="mt-2 inline-flex items-center justify-center rounded-full bg-[#E87722] px-4 py-2.5 font-bold text-white transition hover:bg-[#d16617]"
                href={URL_WHATSAPP_SUPORTE}
                target="_blank"
                rel="noreferrer"
              >
                Falar com o suporte
              </a>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800 px-4 py-4 text-center text-xs text-slate-400">
          <span>© {anoAtual} GoFérias · CNPJ: {CNPJ_EMPRESA} · Todos os direitos reservados</span>
        </div>
      </footer>
      {documentoAberto && (
        <ModalInstitucional
          documento={documentoAberto}
          aoFechar={() => setDocumentoAberto(null)}
        />
      )}
    </>
  );
}
