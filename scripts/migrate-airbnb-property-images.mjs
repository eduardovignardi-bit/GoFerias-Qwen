import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

const BUCKET = 'imoveis-fotos';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MIME_EXTENSIONS = new Map([
  ['image/avif', 'avif'],
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const confirmProduction = args.includes('--confirm-production');
const propertyIds = args.filter((arg) => !arg.startsWith('--'));

if (propertyIds.length !== 2 || new Set(propertyIds).size !== 2) {
  throw new Error('Informe exatamente os IDs dos dois imóveis a revisar.');
}
if (apply && !confirmProduction) {
  throw new Error('Para gravar, use --apply --confirm-production após aprovar a migração.');
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('Defina NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente do script.');
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function isAirbnbPhoto(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      (url.hostname === 'muscache.com' || url.hostname.endsWith('.muscache.com'));
  } catch {
    return false;
  }
}

async function downloadPhoto(sourceUrl) {
  const response = await fetch(sourceUrl, {
    headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Download falhou (HTTP ${response.status}).`);

  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const extension = MIME_EXTENSIONS.get(contentType);
  if (!extension) throw new Error(`Tipo de imagem não aceito: ${contentType || 'desconhecido'}.`);
  const declaredSize = Number(response.headers.get('content-length'));
  if (Number.isFinite(declaredSize) && declaredSize > MAX_FILE_SIZE) {
    throw new Error('A imagem excede o limite de 10 MB.');
  }
  if (!response.body) throw new Error('A resposta não contém arquivo de imagem.');

  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_FILE_SIZE) {
        await reader.cancel();
        throw new Error('A imagem excede o limite de 10 MB.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return { data: Buffer.concat(chunks), contentType, extension };
}

const { data: properties, error: propertyError } = await supabase
  .from('properties')
  .select('id, image_url, images')
  .in('id', propertyIds);
if (propertyError) throw propertyError;
if (properties.length !== 2) {
  throw new Error(`Esperados dois imóveis; encontrados ${properties.length}. Nenhum dado foi alterado.`);
}

for (const property of properties) {
  const images = Array.isArray(property.images) ? property.images : [];
  const sources = [...new Set([
    ...(isAirbnbPhoto(property.image_url) ? [property.image_url] : []),
    ...images.filter(isAirbnbPhoto),
  ])];
  console.log(`${property.id}: ${sources.length} foto(s) Airbnb para migrar.`);
}

if (!apply) {
  console.log('Dry-run: nenhuma foto foi baixada e nenhuma alteração foi gravada.');
  console.log('Após aprovação explícita, repita com --apply --confirm-production.');
  process.exit(0);
}

for (const property of properties) {
  const images = Array.isArray(property.images) ? property.images : [];
  const sources = [...new Set([
    ...(isAirbnbPhoto(property.image_url) ? [property.image_url] : []),
    ...images.filter(isAirbnbPhoto),
  ])];
  if (sources.length === 0) continue;

  const uploaded = new Map();
  const paths = [];
  try {
    for (const source of sources) {
      const { data: bytes, contentType, extension } = await downloadPhoto(source);
      const path = `${property.id}/migration-${randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(path, bytes, { contentType, cacheControl: '31536000', upsert: false });
      if (uploadError) throw uploadError;
      paths.push(path);
      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      uploaded.set(source, data.publicUrl);
    }

    const nextImages = images.map((image) =>
      typeof image === 'string' ? uploaded.get(image) || image : image
    );
    const nextImageUrl = uploaded.get(property.image_url) || property.image_url;
    const { data: updated, error: updateError } = await supabase
      .from('properties')
      .update({ images: nextImages, image_url: nextImageUrl })
      .eq('id', property.id)
      .select('id')
      .maybeSingle();
    if (updateError) throw updateError;
    if (!updated) throw new Error('O imóvel não foi atualizado.');
    console.log(`${property.id}: URLs atualizadas; fotos antigas preservadas.`);
  } catch (error) {
    if (paths.length > 0) {
      const { error: cleanupError } = await supabase.storage.from(BUCKET).remove(paths);
      if (cleanupError) console.error(`${property.id}: falha limpando uploads incompletos:`, cleanupError);
    }
    throw error;
  }
}
