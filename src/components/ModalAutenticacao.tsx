'use client';

import { useEffect } from 'react';
import FormularioAutenticacao from './FormularioAutenticacao';

type ModalAutenticacaoProps = {
  aberto: boolean;
  aoFechar: () => void;
  aoAutenticar: () => void;
};

export default function ModalAutenticacao({
  aberto,
  aoFechar,
  aoAutenticar,
}: ModalAutenticacaoProps) {
  useEffect(() => {
    if (!aberto) return;

    const fecharComEscape = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') aoFechar();
    };
    window.addEventListener('keydown', fecharComEscape);
    return () => window.removeEventListener('keydown', fecharComEscape);
  }, [aberto, aoFechar]);

  if (!aberto) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4">
      <button
        type="button"
        aria-label="Fechar autenticação"
        onClick={aoFechar}
        className="absolute inset-0 bg-slate-950/55"
      />
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-autenticacao-titulo"
        className="relative z-10 my-auto w-full max-w-md rounded-3xl bg-white p-7 shadow-2xl sm:p-8"
      >
        <button
          type="button"
          onClick={aoFechar}
          aria-label="Fechar"
          className="absolute right-4 top-4 rounded-full px-2 py-1 text-xl leading-none text-gray-500 hover:bg-gray-100"
        >
          ×
        </button>
        <h2 id="modal-autenticacao-titulo" className="pr-8 text-xl font-extrabold text-gray-900">
          Entre ou crie sua conta
        </h2>
        <FormularioAutenticacao
          redirecionarAposAutenticar={false}
          aoAutenticar={aoAutenticar}
        />
      </section>
    </div>
  );
}
