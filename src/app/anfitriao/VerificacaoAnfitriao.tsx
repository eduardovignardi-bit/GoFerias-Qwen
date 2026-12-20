'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

function extensao(arquivo: File): string {
  return ({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
  } as Record<string, string>)[arquivo.type] || '';
}

export default function VerificacaoAnfitriao() {
  const [token, setToken] = useState('');
  const [nome, setNome] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [documento, setDocumento] = useState<File | null>(null);
  const [consentimento, setConsentimento] = useState(false);
  const [status, setStatus] = useState('loading');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let ativo = true;
    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (!ativo) return;
      if (error || !data.session) {
        setErro('Entre novamente para consultar a verificação.');
        setStatus('error');
        return;
      }
      setToken(data.session.access_token);
      setNome(String(data.session.user.user_metadata?.full_name || ''));
      try {
        const resposta = await fetch('/api/verificacao-anfitriao', {
          headers: { Authorization: `Bearer ${data.session.access_token}` },
        });
        const resultado: unknown = await resposta.json().catch(() => null);
        if (!resposta.ok || typeof resultado !== 'object' || resultado === null || !('status' in resultado) || typeof resultado.status !== 'string') {
          throw new Error('Não foi possível consultar sua verificação.');
        }
        if (ativo) setStatus(resultado.status);
      } catch (falha) {
        if (ativo) {
          setErro(falha instanceof Error ? falha.message : 'Falha ao consultar verificação.');
          setStatus('error');
        }
      }
    });
    return () => {
      ativo = false;
    };
  }, []);

  const enviar = async () => {
    setErro('');
    if (!foto || !documento || !consentimento || nome.trim().length < 2) {
      setErro('Informe nome, foto, documento e aceite o consentimento LGPD.');
      return;
    }
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(foto.type) || foto.size > 5 * 1024 * 1024 ||
      !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(documento.type) ||
      documento.size > 8 * 1024 * 1024
    ) {
      setErro('Foto: JPG/PNG/WEBP até 5 MB. Documento: imagem/PDF até 8 MB.');
      return;
    }

    setCarregando(true);
    try {
      const { data: sessao, error: erroSessao } = await supabase.auth.getSession();
      if (erroSessao || !sessao.session) throw new Error('Sessão inválida. Entre novamente.');
      const userId = sessao.session.user.id;
      const fotoPath = `${userId}/${crypto.randomUUID()}-foto.${extensao(foto)}`;
      const documentoPath = `${userId}/${crypto.randomUUID()}-documento.${extensao(documento)}`;
      const [resultadoFoto, resultadoDocumento] = await Promise.all([
        supabase.storage.from('host-verifications').upload(fotoPath, foto, { contentType: foto.type }),
        supabase.storage.from('host-verifications').upload(documentoPath, documento, { contentType: documento.type }),
      ]);
      if (resultadoFoto.error) throw resultadoFoto.error;
      if (resultadoDocumento.error) throw resultadoDocumento.error;

      const resposta = await fetch('/api/verificacao-anfitriao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ nome: nome.trim(), foto: fotoPath, documento: documentoPath, consentimento: true }),
      });
      const dados: unknown = await resposta.json().catch(() => null);
      if (!resposta.ok) {
        const mensagem = typeof dados === 'object' && dados !== null && 'error' in dados && typeof dados.error === 'string'
          ? dados.error
          : 'Não foi possível enviar os documentos.';
        throw new Error(mensagem);
      }
      setStatus('pending');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : 'Falha ao enviar documentos.');
    } finally {
      setCarregando(false);
    }
  };

  if (status === 'loading') return <p role="status">Verificando estado da identidade...</p>;
  if (status === 'approved') {
    return <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">Identidade aprovada manualmente.</p>;
  }
  if (status === 'pending') {
    return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">Documentos enviados. Aguardando aprovação manual do administrador.</p>;
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-bold text-slate-900">Verificação de identidade</h2>
      <p className="mt-1 text-sm text-slate-600">Envie uma foto de perfil e seu RG ou CNH. A aprovação é manual.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-semibold text-slate-700">
          Nome do anfitrião
          <input value={nome} onChange={(event) => setNome(event.target.value)} maxLength={100} className="mt-1 w-full rounded-lg border px-3 py-2 text-sm" />
        </label>
        <label className="text-xs font-semibold text-slate-700">
          Foto (JPG, PNG, WEBP; até 5 MB)
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFoto(event.target.files?.[0] || null)} className="mt-1 block w-full text-xs" />
        </label>
        <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
          Documento RG/CNH (imagem ou PDF; até 8 MB)
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => setDocumento(event.target.files?.[0] || null)} className="mt-1 block w-full text-xs" />
        </label>
      </div>
      <label className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-700">
        <input type="checkbox" checked={consentimento} onChange={(event) => setConsentimento(event.target.checked)} className="mt-1" />
        <span>Autorizo o tratamento da foto e do documento exclusivamente para verificação manual de identidade, conforme a LGPD. O documento ficará privado e não será exibido publicamente.</span>
      </label>
      {erro && <p className="mt-3 text-sm text-rose-700" role="alert">{erro}</p>}
      <button type="button" disabled={carregando} onClick={() => void enviar()} className="mt-4 rounded-lg bg-[#155E75] px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
        {carregando ? 'Enviando...' : 'Enviar para aprovação manual'}
      </button>
    </section>
  );
}
