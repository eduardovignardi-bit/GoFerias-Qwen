'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

type TipoUsuario = 'guest' | 'host';

type FormularioAutenticacaoProps = {
  redirecionarAposAutenticar?: boolean;
  aoAutenticar?: () => void;
};

function mensagemErro(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'Erro ao acessar sua conta.';
}

function extensaoArquivo(arquivo: File): string {
  const extensoes: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
  };
  return extensoes[arquivo.type] || '';
}

async function enviarArquivosVerificacao(
  userId: string,
  accessToken: string,
  nome: string,
  foto: File,
  documento: File
) {
  const fotoPath = `${userId}/${crypto.randomUUID()}-foto.${extensaoArquivo(foto)}`;
  const documentoPath = `${userId}/${crypto.randomUUID()}-documento.${extensaoArquivo(documento)}`;
  const [resultadoFoto, resultadoDocumento] = await Promise.all([
    supabase.storage.from('host-verifications').upload(fotoPath, foto, { contentType: foto.type }),
    supabase.storage.from('host-verifications').upload(documentoPath, documento, { contentType: documento.type }),
  ]);
  if (resultadoFoto.error) throw resultadoFoto.error;
  if (resultadoDocumento.error) throw resultadoDocumento.error;

  const resposta = await fetch('/api/verificacao-anfitriao', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      nome,
      foto: fotoPath,
      documento: documentoPath,
      consentimento: true,
    }),
  });
  const dados: unknown = await resposta.json().catch(() => null);
  if (!resposta.ok) {
    const mensagem = typeof dados === 'object' && dados !== null && 'error' in dados && typeof dados.error === 'string'
      ? dados.error
      : 'Não foi possível enviar os documentos para análise.';
    throw new Error(mensagem);
  }
}

export default function FormularioAutenticacao({
  redirecionarAposAutenticar = true,
  aoAutenticar,
}: FormularioAutenticacaoProps) {
  const router = useRouter();
  const [modoCadastro, setModoCadastro] = useState(false);
  const [modoRecuperacao, setModoRecuperacao] = useState(false);
  const [redefinindoSenha, setRedefinindoSenha] = useState(false);
  const [tipoUsuario, setTipoUsuario] = useState<TipoUsuario>('guest');
  const [nomeAnfitriao, setNomeAnfitriao] = useState('');
  const [fotoPerfil, setFotoPerfil] = useState<File | null>(null);
  const [documentoIdentidade, setDocumentoIdentidade] = useState<File | null>(null);
  const [consentimentoLgpd, setConsentimentoLgpd] = useState(false);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    let temporizador: number | undefined;
    if (new URLSearchParams(window.location.search).get('redefinir-senha') === '1') {
      temporizador = window.setTimeout(() => setRedefinindoSenha(true), 0);
    }
    const { data: listener } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === 'PASSWORD_RECOVERY') setRedefinindoSenha(true);
    });
    return () => {
      if (temporizador !== undefined) window.clearTimeout(temporizador);
      listener.subscription.unsubscribe();
    };
  }, []);

  const concluir = (tipo: TipoUsuario) => {
    if (redirecionarAposAutenticar) {
      const redirectSolicitado = new URLSearchParams(window.location.search).get('redirect');
      const destino = redirectSolicitado === '/anfitriao'
        ? redirectSolicitado
        : tipo === 'host'
          ? '/anfitriao'
          : '/marketplace';
      router.replace(destino);
      return;
    }
    aoAutenticar?.();
  };

  const handleAutenticacao = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setCarregando(true);
    setErro('');
    setAviso('');

    try {
      if (modoRecuperacao) {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/login?redefinir-senha=1`,
        });
        if (error) throw error;
        setAviso('Enviamos um link de recuperação para seu e-mail.');
        return;
      }

      if (redefinindoSenha) {
        const { error } = await supabase.auth.updateUser({ password: senha });
        if (error) throw error;
        setRedefinindoSenha(false);
        setModoRecuperacao(false);
        setAviso('Senha atualizada. Você já pode entrar com a nova senha.');
        window.history.replaceState({}, '', '/login');
        return;
      }

      if (modoCadastro) {
        if (tipoUsuario === 'host') {
          if (nomeAnfitriao.trim().length < 2 || !fotoPerfil || !documentoIdentidade || !consentimentoLgpd) {
            throw new Error('Para anunciar, informe seu nome, envie sua foto e documento e aceite o consentimento LGPD.');
          }
          if (
            !['image/jpeg', 'image/png', 'image/webp'].includes(fotoPerfil.type) ||
            fotoPerfil.size > 5 * 1024 * 1024 ||
            !['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(documentoIdentidade.type) ||
            documentoIdentidade.size > 8 * 1024 * 1024
          ) {
            throw new Error('Use foto JPG, PNG ou WEBP (até 5 MB) e documento em JPG, PNG, WEBP ou PDF (até 8 MB).');
          }
        }

        const { data, error } = await supabase.auth.signUp({
          email,
          password: senha,
          options: {
            data: {
              full_name: tipoUsuario === 'host' ? nomeAnfitriao.trim() : '',
              role: tipoUsuario,
            },
          },
        });
        if (error) throw error;

        if (!data.user) throw new Error('Não foi possível criar sua conta.');

        if (data.session) {
          const { error: erroPerfil } = await supabase.from('profiles').upsert([
            {
              id: data.user.id,
              email,
              role: tipoUsuario,
            },
          ]);
          if (erroPerfil) throw erroPerfil;
          if (tipoUsuario === 'host' && fotoPerfil && documentoIdentidade) {
            await enviarArquivosVerificacao(
              data.user.id,
              data.session.access_token,
              nomeAnfitriao.trim(),
              fotoPerfil,
              documentoIdentidade
            );
            setAviso('Cadastro enviado. A verificação de identidade depende de aprovação manual.');
          }
          concluir(tipoUsuario);
        } else {
          setAviso(
            tipoUsuario === 'host'
              ? 'Conta criada. Confirme seu e-mail e entre para enviar a foto e o documento ao painel do anfitrião.'
              : 'Conta criada. Verifique seu e-mail para confirmar o cadastro e entrar.'
          );
        }
        return;
      }

      const { data, error } = await supabase.auth.signInWithPassword({ email, password: senha });
      if (error) throw error;
      if (!data.user) throw new Error('Não foi possível autenticar sua conta.');

      const { data: perfil, error: erroPerfil } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', data.user.id)
        .maybeSingle();
      if (erroPerfil) throw erroPerfil;

      concluir(perfil?.role === 'host' || data.user.user_metadata?.role === 'host' ? 'host' : 'guest');
    } catch (erroAutenticacao) {
      setErro(mensagemErro(erroAutenticacao));
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div>
      <p className="mb-6 text-center text-sm text-gray-500">
        {redefinindoSenha
          ? 'Defina uma nova senha para sua conta'
          : modoRecuperacao
            ? 'Informe seu e-mail para receber o link de recuperação'
            : modoCadastro
              ? 'Crie sua conta gratuita para viajar ou anunciar'
              : 'Entre na sua conta para continuar'}
      </p>

      {modoCadastro && !modoRecuperacao && (
        <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl bg-gray-100 p-1">
          <button
            type="button"
            onClick={() => setTipoUsuario('guest')}
            aria-pressed={tipoUsuario === 'guest'}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              tipoUsuario === 'guest'
                ? 'bg-white text-[#155E75] shadow-xs'
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Sou Viajante
          </button>
          <button
            type="button"
            onClick={() => setTipoUsuario('host')}
            aria-pressed={tipoUsuario === 'host'}
            className={`rounded-lg py-2 text-xs font-bold transition ${
              tipoUsuario === 'host'
                ? 'bg-white text-[#E87722] shadow-xs'
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Sou Anfitrião
          </button>
        </div>
      )}

      <form onSubmit={handleAutenticacao} className="space-y-4">
        {!redefinindoSenha && (
        <div>
          <label htmlFor="auth-email" className="mb-1 block text-xs font-semibold text-gray-700">
            E-mail
          </label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(evento) => setEmail(evento.target.value)}
            placeholder="seuemail@exemplo.com"
            className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm transition focus:border-[#155E75] focus:outline-none"
          />
        </div>
        )}

        {!modoRecuperacao && (
        <div>
          <label htmlFor="auth-senha" className="mb-1 block text-xs font-semibold text-gray-700">
            Senha
          </label>
          <input
            id="auth-senha"
            type="password"
            autoComplete={modoCadastro || redefinindoSenha ? 'new-password' : 'current-password'}
            required
            minLength={6}
            value={senha}
            onChange={(evento) => setSenha(evento.target.value)}
            placeholder="Mínimo de 6 caracteres"
            className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm transition focus:border-[#155E75] focus:outline-none"
          />
        </div>
        )}

        {modoCadastro && tipoUsuario === 'host' && (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <label className="block text-xs font-semibold text-gray-700">
              Nome do anfitrião
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={nomeAnfitriao}
                onChange={(evento) => setNomeAnfitriao(evento.target.value)}
                className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-gray-700">
              Foto de perfil (JPG, PNG ou WEBP; até 5 MB)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                required
                onChange={(evento) => setFotoPerfil(evento.target.files?.[0] || null)}
                className="mt-1 block w-full text-xs"
              />
            </label>
            <label className="block text-xs font-semibold text-gray-700">
              Documento de identidade (RG ou CNH; imagem/PDF até 8 MB)
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                required
                onChange={(evento) => setDocumentoIdentidade(evento.target.files?.[0] || null)}
                className="mt-1 block w-full text-xs"
              />
            </label>
            <label className="flex items-start gap-2 text-xs leading-5 text-gray-700">
              <input
                type="checkbox"
                required
                checked={consentimentoLgpd}
                onChange={(evento) => setConsentimentoLgpd(evento.target.checked)}
                className="mt-1"
              />
              <span>
                Autorizo o tratamento da minha foto e do documento exclusivamente para verificação manual de identidade, conforme a LGPD. O documento ficará privado e não será exibido publicamente.
              </span>
            </label>
          </div>
        )}

        {erro && <p className="text-sm text-red-700" role="alert">{erro}</p>}
        {aviso && <p className="text-sm text-[#155E75]" role="status">{aviso}</p>}

        <button
          type="submit"
          disabled={carregando}
          className="w-full rounded-xl bg-[#E87722] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#d16617] disabled:bg-gray-300"
        >
          {carregando
            ? 'Carregando...'
            : redefinindoSenha
              ? 'Salvar nova senha'
              : modoRecuperacao
                ? 'Enviar link de recuperação'
                : modoCadastro
              ? 'Criar conta gratuita'
              : 'Entrar na Plataforma'}
        </button>
      </form>

      {!modoCadastro && !modoRecuperacao && !redefinindoSenha && (
        <button
          type="button"
          onClick={() => {
            setModoRecuperacao(true);
            setErro('');
            setAviso('');
          }}
          className="mt-4 block w-full text-center text-sm font-semibold text-[#155E75] hover:underline"
        >
          Esqueci minha senha
        </button>
      )}

      <div className="mt-6 border-t border-gray-100 pt-5 text-center">
        <button
          type="button"
          onClick={() => {
            setModoCadastro(!modoCadastro);
            setErro('');
            setAviso('');
            setModoRecuperacao(false);
            setRedefinindoSenha(false);
          }}
          hidden={redefinindoSenha || modoRecuperacao}
          className="text-sm font-semibold text-[#155E75] hover:underline"
        >
          {modoRecuperacao
            ? 'Voltar para o login'
            : redefinindoSenha
              ? 'Voltar para o login'
              : modoCadastro
            ? 'Já tem uma conta? Faça login aqui'
            : 'Ainda não tem conta? Cadastre-se grátis'}
        </button>
        {(modoRecuperacao || redefinindoSenha) && (
          <button
            type="button"
            onClick={() => {
              setModoRecuperacao(false);
              setRedefinindoSenha(false);
              setErro('');
              setAviso('');
            }}
            className="text-sm font-semibold text-[#155E75] hover:underline"
          >
            Voltar ao login
          </button>
        )}
      </div>
    </div>
  );
}
