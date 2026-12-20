import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

const BUCKET = 'host-verifications';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!serviceRoleKey) {
    return NextResponse.json({ error: 'Informações de verificação indisponíveis.' }, { status: 503 });
  }

  try {
    const { id } = await params;
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey);
    const { data: property, error: propertyError } = await admin
      .from('properties')
      .select('owner_id')
      .eq('id', id)
      .maybeSingle();
    if (propertyError) throw propertyError;
    if (!property?.owner_id) return NextResponse.json({});

    const { data: verification, error: verificationError } = await admin
      .from('host_verifications')
      .select('host_name, photo_path')
      .eq('user_id', property.owner_id)
      .eq('status', 'approved')
      .maybeSingle();
    if (verificationError) throw verificationError;
    if (!verification) return NextResponse.json({});

    const { data: foto, error: fotoError } = await admin.storage
      .from(BUCKET)
      .createSignedUrl(verification.photo_path, 3600);
    if (fotoError) throw fotoError;

    return NextResponse.json(
      { nome: verification.host_name, foto: foto.signedUrl },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    console.error('Erro ao carregar anfitrião verificado:', error);
    return NextResponse.json({ error: 'Não foi possível carregar a verificação do anfitrião.' }, { status: 500 });
  }
}
