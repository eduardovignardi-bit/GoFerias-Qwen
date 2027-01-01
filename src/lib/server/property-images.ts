import 'server-only';

import { createClient } from '@supabase/supabase-js';

const BUCKET = 'imoveis-fotos';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_IMAGES = 10;
const ALLOWED_IMAGE_HOSTS = [
  'muscache.com',
  'bstatic.com',
  'trvl-media.com',
  'vrbo.com',
  'homeaway.com',
  'expedia.com',
  'temporadalivre.com',
  'olx.com.br',
];
const IMAGE_TYPES: Record<string, string> = {
  'image/avif': 'avif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

type UploadedPhoto = { path: string; url: string };

function obterClienteStorage() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('Configure as credenciais Supabase server-side para importar fotos.');
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function validarUrlFoto(valor: string): URL {
  let url: URL;
  try {
    url = new URL(valor);
  } catch {
    throw new Error('Uma URL de foto importada é inválida.');
  }

  const hostname = url.hostname.toLowerCase();
  const hostPermitido = ALLOWED_IMAGE_HOSTS.some(
    (dominio) => hostname === dominio || hostname.endsWith(`.${dominio}`)
  );
  if (
    url.protocol !== 'https:' ||
    !hostPermitido ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443')
  ) {
    throw new Error('A origem de uma foto não está na lista permitida para importação.');
  }
  return url;
}

async function baixarImagem(url: URL): Promise<{ bytes: Buffer; contentType: string; extension: string }> {
  const resposta = await fetch(url, {
    headers: { Accept: 'image/avif,image/webp,image/png,image/jpeg' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!resposta.ok) throw new Error(`Não foi possível baixar uma foto (HTTP ${resposta.status}).`);

  const contentType = (resposta.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const extension = IMAGE_TYPES[contentType];
  if (!extension) throw new Error('Uma origem retornou conteúdo que não é um formato de imagem aceito.');

  const tamanhoDeclarado = Number(resposta.headers.get('content-length'));
  if (Number.isFinite(tamanhoDeclarado) && tamanhoDeclarado > MAX_FILE_SIZE) {
    throw new Error('Uma foto importada excede o limite de 10 MB.');
  }
  if (!resposta.body) throw new Error('Uma foto importada veio sem conteúdo.');

  const leitor = resposta.body.getReader();
  const partes: Uint8Array[] = [];
  let tamanho = 0;
  try {
    while (true) {
      const { done, value } = await leitor.read();
      if (done) break;
      tamanho += value.byteLength;
      if (tamanho > MAX_FILE_SIZE) {
        await leitor.cancel();
        throw new Error('Uma foto importada excede o limite de 10 MB.');
      }
      partes.push(value);
    }
  } finally {
    leitor.releaseLock();
  }
  return { bytes: Buffer.concat(partes), contentType, extension };
}

export async function salvarFotosImportadas(
  urls: string[],
  ownerId: string
): Promise<UploadedPhoto[]> {
  const urlUnicas = Array.from(new Set(urls.filter(Boolean)));
  if (urlUnicas.length > MAX_IMAGES) {
    throw new Error(`É possível importar no máximo ${MAX_IMAGES} fotos por imóvel.`);
  }
  if (urlUnicas.length === 0) return [];
  if (!/^[0-9a-f-]{36}$/i.test(ownerId)) throw new Error('O proprietário do imóvel é inválido.');

  const supabase = obterClienteStorage();
  const carregadas: UploadedPhoto[] = [];
  try {
    for (const valor of urlUnicas) {
      const { bytes, contentType, extension } = await baixarImagem(validarUrlFoto(valor));
      const path = `${ownerId}/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(path, bytes, {
          cacheControl: '31536000',
          contentType,
          upsert: false,
        });
      if (error) throw new Error(`Não foi possível salvar uma foto no Storage: ${error.message}`);

      const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
      if (!data.publicUrl) throw new Error('O Storage não retornou a URL pública da foto.');
      carregadas.push({ path, url: data.publicUrl });
    }
    return carregadas;
  } catch (error) {
    await removerFotosImportadas(carregadas.map((foto) => foto.path));
    throw error;
  }
}

export async function removerFotosImportadas(paths: string[]): Promise<void> {
  if (paths.length === 0) return;
  const { error } = await obterClienteStorage().storage.from(BUCKET).remove(paths);
  if (error) console.error('Não foi possível limpar as fotos temporárias do Storage:', error);
}
