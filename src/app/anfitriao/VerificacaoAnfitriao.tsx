'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

function extensao(arquivo: File): string {
  return ({
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
  } as Record<string, string>)[arquivo.type] || '';
}

function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type CampoArquivoProps = {
  titulo: string;
  descricao: string;
  accept: string;
  arquivo: File | null;
  previaUrl: string;
  aoSelecionar: (arquivo: File | null) => void;
};

function CampoArquivo({ titulo, descricao, accept, arquivo, previaUrl, aoSelecionar }: CampoArquivoProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div>
      <p className="text-sm font-semibold text-slate-800">{titulo}</p>
      <p className="mt-0.5 text-xs text-slate-500">{descricao}</p>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(event) => {
          aoSelecionar(event.target.files?.[0] || null);
          event.target.value = '';
        }}
      />
      {arquivo ? (
        <div className="mt-2 flex items-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3">
          {previaUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previaUrl} alt="Prévia do arquivo selecionado" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white text-2xl" aria-hidden="true">📄</span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{arquivo.name}</p>
            <p className="text-xs text-slate-500">{tamanhoLegivel(arquivo.size)} · pronto para enviar</p>
          </div>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Trocar
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="mt-2 flex w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center transition hover:border-[#155E75] hover:bg-cyan-50"
        >
          <span className="text-2xl" aria-hidden="true">⬆️</span>
          <span className="text-sm font-bold text-[#155E75]">Clique para selecionar</span>
          <span className="text-xs text-slate-500">{descricao}</span>
        </button>
      )}
    </div>
  );
}

export default function VerificacaoAnfitriao() {
  const [token, setToken] = useState('');
  const [nome, setNome] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [documento, setDocumento] = useState<File | null>(null);
  const [fotoPrevia, setFotoPrevia] = useState('');
  const [documentoPrevia, setDocumentoPrevia] = useState('');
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
        if (ativo) {
          setStatus(resultado.status);
          if ('nome' in resultado && typeof resultado.nome === 'string' && resultado.nome) {
            setNome(resultado.nome);
          }
        }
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

  useEffect(() => {
    if (!foto) {
      setFotoPrevia('');
      return;
    }
    const url = URL.createObjectURL(foto);
    setFotoPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [foto]);

  useEffect(() => {
    if (!documento || !documento.type.startsWith('image/')) {
      setDocumentoPrevia('');
      return;
    }
    const url = URL.createObjectURL(documento);
    setDocumentoPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [documento]);

  const enviar = async () => {
    setErro('');
    if (nome.trim().length < 2) {
      setErro('Informe seu nome completo.');
      return;
    }
    if (!foto) {
      setErro('Selecione sua foto de perfil.');
      return;
    }
    if (!documento) {
      setErro('Selecione seu RG ou CNH.');
      return;
    }
    if (!consentimento) {
      setErro('Marque a autorização de tratamento dos dados (LGPD).');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(foto.type) || foto.size > 5 * 1024 * 1024) {
      setErro('A foto precisa ser JPG, PNG ou WEBP de até 5 MB.');
      return;
    }
    if (
      !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(documento.type) ||
      documento.size > 8 * 1024 * 1024
    ) {
      setErro('O documento precisa ser imagem ou PDF de até 8 MB.');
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
    return <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800">✅ Identidade aprovada manualmente.</p>;
  }
  if (status === 'pending') {
    return <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm font-semibold text-amber-900">Documentos enviados. Aguardando aprovação manual do administrador.</p>;
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="text-lg font-bold text-slate-900">Verificação de identidade</h2>
      <p className="mt-1 text-sm text-slate-600">
        Envie uma foto de perfil e seu RG ou CNH. A aprovação é manual e o selo de anfitrião verificado aparece nos seus anúncios.
      </p>

      <label className="mt-5 block text-sm font-semibold text-slate-800">
        Nome completo do anfitrião
        <input
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          maxLength={100}
          placeholder="Ex.: Maria Silva"
          className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-normal outline-none focus:border-[#155E75] focus:ring-2 focus:ring-cyan-100"
        />
      </label>

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <CampoArquivo
          titulo="1. Foto de perfil"
          descricao="JPG, PNG ou WEBP, até 5 MB"
          accept="image/jpeg,image/png,image/webp"
          arquivo={foto}
          previaUrl={fotoPrevia}
          aoSelecionar={setFoto}
        />
        <CampoArquivo
          titulo="2. Documento RG ou CNH"
          descricao="Imagem ou PDF, até 8 MB"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          arquivo={documento}
          previaUrl={documentoPrevia}
          aoSelecionar={setDocumento}
        />
      </div>

      <label className="mt-5 flex items-start gap-2.5 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-700">
        <input
          type="checkbox"
          checked={consentimento}
          onChange={(event) => setConsentimento(event.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0"
        />
        <span>Autorizo o tratamento da foto e do documento exclusivamente para verificação manual de identidade, conforme a LGPD. O documento ficará privado e não será exibido publicamente.</span>
      </label>

      {erro && (
        <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-semibold text-rose-700" role="alert">
          {erro}
        </p>
      )}

      <button
        type="button"
        disabled={carregando}
        onClick={() => void enviar()}
        className="mt-5 w-full rounded-lg bg-[#155E75] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#0e4a5c] disabled:opacity-50 sm:w-auto sm:px-6"
      >
        {carregando ? 'Enviando...' : 'Enviar para aprovação manual'}
      </button>
    </section>
  );
}