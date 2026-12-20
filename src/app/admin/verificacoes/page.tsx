'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { supabase } from '@/lib/supabase';

type Verificacao = {
  userId: string;
  nome: string;
  fotoUrl: string;
  documentoUrl: string;
};

export default function PaginaVerificacoes() {
  const [token, setToken] = useState('');
  const [verificacoes, setVerificacoes] = useState<Verificacao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [processando, setProcessando] = useState<string | null>(null);
  const [erro, setErro] = useState('');

  const carregar = useCallback(async (accessToken: string) => {
    setErro('');
    const resposta = await fetch('/api/admin/verificacoes', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const dados: unknown = await resposta.json().catch(() => null);
    if (!resposta.ok) {
      const mensagem = typeof dados === 'object' && dados !== null && 'error' in dados && typeof dados.error === 'string'
        ? dados.error
        : 'Não foi possível carregar as verificações pendentes.';
      throw new Error(mensagem);
    }
    if (typeof dados !== 'object' || dados === null || !('verificacoes' in dados) || !Array.isArray(dados.verificacoes)) {
      throw new Error('A resposta de verificações é inválida.');
    }
    setVerificacoes(dados.verificacoes as Verificacao[]);
  }, []);

  useEffect(() => {
    let ativo = true;
    void supabase.auth.getSession().then(async ({ data, error: erroSessao }) => {
      if (!ativo) return;
      if (erroSessao) {
        setErro('Não foi possível verificar sua sessão.');
        setCarregando(false);
        return;
      }
      const accessToken = data.session?.access_token || '';
      setToken(accessToken);
      if (!accessToken) {
        setErro('Entre com a conta administradora para revisar documentos.');
        setCarregando(false);
        return;
      }
      try {
        await carregar(accessToken);
      } catch (falha) {
        if (ativo) setErro(falha instanceof Error ? falha.message : 'Falha ao carregar verificações.');
      } finally {
        if (ativo) setCarregando(false);
      }
    });
    return () => {
      ativo = false;
    };
  }, [carregar]);

  const decidir = async (item: Verificacao, decision: 'approved' | 'rejected') => {
    setProcessando(item.userId);
    setErro('');
    try {
      const resposta = await fetch('/api/admin/verificacoes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ userId: item.userId, decision }),
      });
      const dados: unknown = await resposta.json().catch(() => null);
      if (!resposta.ok) {
        const mensagem = typeof dados === 'object' && dados !== null && 'error' in dados && typeof dados.error === 'string'
          ? dados.error
          : 'Não foi possível registrar a decisão.';
        throw new Error(mensagem);
      }
      await carregar(token);
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Falha ao revisar documento.');
    } finally {
      setProcessando(null);
    }
  };

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-5 py-10">
      <header className="mb-8 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Verificação de anfitriões</h1>
          <p className="mt-1 text-sm text-slate-600">Revise manualmente a foto e o documento de identidade.</p>
        </div>
        <Link href="/admin/importar" className="text-sm font-semibold text-cyan-800 underline">Administração</Link>
      </header>

      {erro && <p className="mb-5 rounded-lg bg-rose-50 p-3 text-sm text-rose-800" role="alert">{erro}</p>}
      {carregando ? (
        <p role="status">Carregando verificações...</p>
      ) : verificacoes.length === 0 ? (
        <p className="rounded-xl border border-slate-200 p-6 text-slate-600">Não há verificações pendentes.</p>
      ) : (
        <div className="space-y-5">
          {verificacoes.map((item) => (
            <article key={item.userId} className="grid gap-5 rounded-2xl border border-slate-200 p-5 md:grid-cols-[180px_1fr]">
              <Image
                src={item.fotoUrl}
                alt={`Foto de ${item.nome}`}
                width={360}
                height={320}
                unoptimized
                className="h-44 w-full rounded-xl object-cover"
              />
              <div>
                <h2 className="text-lg font-bold text-slate-900">{item.nome}</h2>
                <p className="mt-1 text-xs text-slate-500">Consentimento LGPD registrado</p>
                <a
                  href={item.documentoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-block text-sm font-semibold text-cyan-800 underline"
                >
                  Abrir documento privado
                </a>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    disabled={processando === item.userId}
                    onClick={() => void decidir(item, 'approved')}
                    className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                  >
                    Aprovar identidade
                  </button>
                  <button
                    type="button"
                    disabled={processando === item.userId}
                    onClick={() => void decidir(item, 'rejected')}
                    className="rounded-lg border border-rose-300 px-4 py-2 text-sm font-bold text-rose-800 disabled:opacity-50"
                  >
                    Rejeitar
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
