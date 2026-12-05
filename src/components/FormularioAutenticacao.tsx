'use client';

import { FormEvent, useState } from 'react';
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

export default function FormularioAutenticacao({
  redirecionarAposAutenticar = true,
  aoAutenticar,
}: FormularioAutenticacaoProps) {
  const router = useRouter();
  const [modoCadastro, setModoCadastro] = useState(false);
  const [tipoUsuario, setTipoUsuario] = useState<TipoUsuario>('guest');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');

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
      if (modoCadastro) {
        const { data, error } = await supabase.auth.signUp({ email, password: senha });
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
          concluir(tipoUsuario);
        } else {
          setAviso('Conta criada. Verifique seu e-mail para confirmar o cadastro e entrar.');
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

      concluir(perfil?.role === 'host' ? 'host' : 'guest');
    } catch (erroAutenticacao) {
      setErro(mensagemErro(erroAutenticacao));
    } finally {
      setCarregando(false);
    }
  };

  return (
    <div>
      <p className="mb-6 text-center text-sm text-gray-500">
        {modoCadastro
          ? 'Crie sua conta gratuita para viajar ou anunciar'
          : 'Entre na sua conta para continuar'}
      </p>

      {modoCadastro && (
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

        <div>
          <label htmlFor="auth-senha" className="mb-1 block text-xs font-semibold text-gray-700">
            Senha
          </label>
          <input
            id="auth-senha"
            type="password"
            autoComplete={modoCadastro ? 'new-password' : 'current-password'}
            required
            minLength={6}
            value={senha}
            onChange={(evento) => setSenha(evento.target.value)}
            placeholder="Mínimo de 6 caracteres"
            className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm transition focus:border-[#155E75] focus:outline-none"
          />
        </div>

        {erro && <p className="text-sm text-red-700" role="alert">{erro}</p>}
        {aviso && <p className="text-sm text-[#155E75]" role="status">{aviso}</p>}

        <button
          type="submit"
          disabled={carregando}
          className="w-full rounded-xl bg-[#E87722] py-3.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#d16617] disabled:bg-gray-300"
        >
          {carregando
            ? 'Carregando...'
            : modoCadastro
              ? 'Criar conta gratuita'
              : 'Entrar na Plataforma'}
        </button>
      </form>

      <div className="mt-6 border-t border-gray-100 pt-5 text-center">
        <button
          type="button"
          onClick={() => {
            setModoCadastro(!modoCadastro);
            setErro('');
            setAviso('');
          }}
          className="text-sm font-semibold text-[#155E75] hover:underline"
        >
          {modoCadastro
            ? 'Já tem uma conta? Faça login aqui'
            : 'Ainda não tem conta? Cadastre-se grátis'}
        </button>
      </div>
    </div>
  );
}
