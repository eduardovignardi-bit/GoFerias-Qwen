import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { createAuthenticatedSupabaseClient } from '@/lib/supabase';

const BUCKET = 'host-verifications';
const ADMIN_EMAIL =
  (process.env.ADMIN_EMAIL || process.env.NEXT_PUBLIC_ADMIN_EMAIL || '').trim().toLowerCase() ||
  'eduardovignardi@gmail.com';

function chaveServicoValida(chave: string | undefined): chave is string {
  if (!chave) return false;
  if (chave.startsWith('sb_secret_')) return true;
  const partes = chave.split('.');
  if (partes.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(partes[1], 'base64url').toString('utf8'));
    return payload?.role === 'service_role';
  } catch {
    return false;
  }
}

async function obterAdmin(request: Request) {
  const token = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '')?.[1]?.trim();
  if (!token) return { response: NextResponse.json({ error: 'Entre com uma conta administradora.' }, { status: 401 }) };
  const supabase = createAuthenticatedSupabaseClient(token);
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return { response: NextResponse.json({ error: 'Sessão inválida.' }, { status: 401 }) };
  if (user.email?.trim().toLowerCase() !== ADMIN_EMAIL) {
    return { response: NextResponse.json({ error: 'Acesso restrito ao administrador.' }, { status: 403 }) };
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  const admin = chaveServicoValida(serviceRoleKey)
    ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey)
    : supabase;
  return { admin };
}

export async function GET(request: Request) {
  try {
    const acesso = await obterAdmin(request);
    if ('response' in acesso) return acesso.response;
    const { data, error } = await acesso.admin
      .from('host_verifications')
      .select('user_id, host_name, photo_path, document_path, status, consent_at, created_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: true });
    if (error) throw error;

    const verificacoes = await Promise.all((data || []).map(async (item) => {
      const [foto, documento] = await Promise.all([
        acesso.admin.storage.from(BUCKET).createSignedUrl(item.photo_path, 600),
        acesso.admin.storage.from(BUCKET).createSignedUrl(item.document_path, 600),
      ]);
      if (foto.error || documento.error) {
        throw new Error('Não foi possível gerar acesso privado aos documentos pendentes.');
      }
      return {
        userId: item.user_id,
        nome: item.host_name,
        fotoUrl: foto.data.signedUrl,
        documentoUrl: documento.data.signedUrl,
        consentimentoEm: item.consent_at,
      };
    }));
    return NextResponse.json(
      { verificacoes },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    console.error('Erro ao listar verificações de anfitrião:', error);
    return NextResponse.json({ error: 'Não foi possível carregar as verificações pendentes.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const acesso = await obterAdmin(request);
    if ('response' in acesso) return acesso.response;
    const body: unknown = await request.json().catch(() => null);
    const decision =
      typeof body === 'object' && body !== null && 'decision' in body
        ? body.decision === 'approved' ? 'approved' : body.decision === 'rejected' ? 'rejected' : null
        : null;
    if (
      typeof body !== 'object' || body === null ||
      !('userId' in body) || typeof body.userId !== 'string' ||
      !decision
    ) {
      return NextResponse.json({ error: 'Informe uma decisão válida para a verificação.' }, { status: 400 });
    }
    const { data, error } = await acesso.admin
      .from('host_verifications')
      .update({ status: decision, reviewed_at: new Date().toISOString() })
      .eq('user_id', body.userId)
      .eq('status', 'pending')
      .select('user_id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return NextResponse.json({ error: 'A verificação não está mais pendente.' }, { status: 409 });
    return NextResponse.json({ success: true, status: decision });
  } catch (error) {
    console.error('Erro ao atualizar verificação de anfitrião:', error);
    return NextResponse.json({ error: 'Não foi possível registrar a decisão.' }, { status: 500 });
  }
}