import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

const BUCKET = 'host-verifications';

function obterToken(request: Request): string {
  return /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '')?.[1]?.trim() || '';
}

function caminhoValido(valor: unknown, userId: string, extensoes: string[]): valor is string {
  if (typeof valor !== 'string') return false;
  const partes = valor.split('/');
  return partes.length === 2 &&
    partes[0] === userId &&
    /^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|pdf)$/i.test(partes[1]) &&
    extensoes.includes(partes[1].split('.').pop()?.toLowerCase() || '');
}

function chaveServicoValida(chave: string | undefined): chave is string {
  if (!chave) return false;
  if (chave.startsWith('sb_secret_')) return true;
  const partes = chave.split('.');
  if (partes.length !== 3) return false;
  try {
    const payload = JSON.parse(
      Buffer.from(partes[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
    ) as { role?: unknown };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

function obterClienteDados(token: string) {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (chaveServicoValida(serviceRoleKey)) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey);
  }
  return createAuthenticatedSupabaseClient(token);
}

export async function GET(request: Request) {
  const token = obterToken(request);
  if (!token) return NextResponse.json({ error: 'Sessão inválida.' }, { status: 401 });
  const supabaseUsuario = createAuthenticatedSupabaseClient(token);
  const { data: { user }, error: erroUsuario } = await supabaseUsuario.auth.getUser(token);
  if (erroUsuario || !user) return NextResponse.json({ error: 'Sessão inválida.' }, { status: 401 });

  const dados = obterClienteDados(token);
  const { data, error } = await dados.from('host_verifications')
    .select('status, host_name')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) {
    console.error('Erro ao consultar estado da verificação do anfitrião:', error);
    return NextResponse.json({ error: 'Não foi possível consultar a verificação.' }, { status: 500 });
  }
  return NextResponse.json(
    { status: data?.status || 'not_submitted', nome: data?.host_name || '' },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}

export async function POST(request: Request) {
  try {
    const token = obterToken(request);
    if (!token) return NextResponse.json({ error: 'Sessão inválida.' }, { status: 401 });

    const supabaseUsuario = createAuthenticatedSupabaseClient(token);
    const { data: { user }, error: erroUsuario } = await supabaseUsuario.auth.getUser(token);
    if (erroUsuario || !user) return NextResponse.json({ error: 'Sessão inválida.' }, { status: 401 });

    const body: unknown = await request.json().catch(() => null);
    if (
      typeof body !== 'object' || body === null ||
      !('consentimento' in body) || body.consentimento !== true ||
      !('nome' in body) || typeof body.nome !== 'string' ||
      !('foto' in body) || !('documento' in body)
    ) {
      return NextResponse.json({ error: 'Informe o nome, os arquivos e o consentimento LGPD.' }, { status: 400 });
    }

    const nome = body.nome.trim();
    if (nome.length < 2 || nome.length > 100) {
      return NextResponse.json({ error: 'Informe um nome válido para o anfitrião.' }, { status: 400 });
    }
    if (
      !caminhoValido(body.foto, user.id, ['jpg', 'jpeg', 'png', 'webp']) ||
      !caminhoValido(body.documento, user.id, ['jpg', 'jpeg', 'png', 'webp', 'pdf'])
    ) {
      return NextResponse.json({ error: 'Os arquivos enviados não são válidos.' }, { status: 400 });
    }

    const dados = obterClienteDados(token);
    const [fotoExistente, documentoExistente] = await Promise.all([
      dados.storage.from(BUCKET).createSignedUrl(body.foto, 1),
      dados.storage.from(BUCKET).createSignedUrl(body.documento, 1),
    ]);
    if (fotoExistente.error || documentoExistente.error) {
      return NextResponse.json({ error: 'Não foi possível confirmar os arquivos enviados.' }, { status: 400 });
    }

    const { error } = await dados.from('host_verifications').upsert({
      user_id: user.id,
      host_name: nome,
      photo_path: body.foto,
      document_path: body.documento,
      consent_at: new Date().toISOString(),
      status: 'pending',
      reviewed_at: null,
    }, { onConflict: 'user_id' });
    if (error) throw error;

    return NextResponse.json({ success: true, status: 'pending' });
  } catch (error) {
    console.error('Erro ao registrar verificação do anfitrião:', error);
    return NextResponse.json({ error: 'Não foi possível enviar os dados para verificação.' }, { status: 500 });
  }
}