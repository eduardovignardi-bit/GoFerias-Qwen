'use client';
import { LISTA_COMODIDADES } from '@/lib/comodidades';
import { formatarMoeda as formatarValorMoeda } from '@/lib/currency';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { limparTituloImovel } from '@/lib/property-title';
import { formatarPlural } from '@/lib/plural';
import { PARTNER_COMMISSION_RATE, PLATFORM_COMMISSION_RATE } from '@/lib/billing';
import GaleriaEditor from './GaleriaEditor';
import CamposEndereco from './CamposEndereco';

type Imovel = {
  id: string;
  title?: string | null;
  description?: string | null;
  location?: string | null;
  cep?: string | null;
  street?: string | null;
  street_number?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  guests?: number | string | null;
  bedrooms?: number | string | null;
  beds?: number | string | null;
  bathrooms?: number | string | null;
  price_per_night?: number | string | null;
  cleaning_fee?: number | string | null;
  images?: unknown;
  image_url?: string | null;
  instant_book?: boolean | null;
  plan_type?: 'free' | 'monthly_fixed' | 'commission_5' | 'admin_override' | null;
  ical_url?: string | null;
  external_ical_url?: string | null;
  ical_last_synced_at?: string | null;
};

type FormularioImovel = {
  id: string;
  title: string;
  description: string;
  amenities: string;
  cep: string;
  street: string;
  street_number: string;
  neighborhood: string;
  city: string;
  state: string;
  guests: string;
  bedrooms: string;
  beds: string;
  bathrooms: string;
  price_per_night: string;
  cleaning_fee: string;
  images: string[];
  instant_book: boolean;
};

type AbaFormulario = 'basicas' | 'localizacao' | 'fotos' | 'precos' | 'sincronizacao';
type AcaoAssistente = 'descricao' | 'proximidades';
type TarifaSazonalFormulario = {
  id: string;
  label: string;
  start_date: string;
  end_date: string;
  nightly_price: string;
};

type DadosPrecificacao = {
  baseSugerida: number;
  fimSemanaSugerido: number;
  feriadoAltaTemporadaSugerido: number;
  comparaveis: {
    imoveisGoFerias: number;
    referenciasAirbnb: number;
    total: number;
    metodo: string;
  };
};

const marcacaoComodidades = '\n\nComodidades informadas: ';
const TARIFA_VAZIA = { label: '', start_date: '', end_date: '', nightly_price: '' };

const formatarMoeda = (centavos: number) => formatarValorMoeda(centavos / 100);

function separarComodidades(descricao: string) {
  const indice = descricao.lastIndexOf(marcacaoComodidades);
  if (indice >= 0) {
    return {
      descricao: descricao.slice(0, indice).trimEnd(),
      amenities: descricao.slice(indice + marcacaoComodidades.length).trim(),
    };
  }

  const marcadorGerado = 'Diferenciais e comodidades:';
  const indiceGerado = descricao.lastIndexOf(marcadorGerado);
  if (indiceGerado < 0) return { descricao, amenities: '' };

  const inicioComodidades = indiceGerado + marcadorGerado.length;
  const fimSentenca = descricao.indexOf('. ', inicioComodidades);
  const fimComodidades = fimSentenca < 0 ? descricao.length : fimSentenca;
  const continuacao = fimSentenca < 0 ? '' : descricao.slice(fimSentenca + 2).trim();

  return {
    descricao: [descricao.slice(0, indiceGerado).trim(), continuacao].filter(Boolean).join(' '),
    amenities: descricao.slice(inicioComodidades, fimComodidades).trim().replace(/\.$/, ''),
  };
}

function obterFotos(imovel: Imovel) {
  const imagens = Array.isArray(imovel.images)
    ? imovel.images.filter((imagem): imagem is string => typeof imagem === 'string' && !!imagem.trim())
    : [];
  if (imagens.length) return imagens;
  return imovel.image_url ? [imovel.image_url] : [];
}

function formatarDataIso(data: Date): string {
  return data.toISOString().slice(0, 10);
}

function calcularPascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

function obterAtalhoFeriado(nome: string, ano: number): { label: string; inicio: string; fim: string } {
  const pascoa = calcularPascoa(ano);
  const deslocarDias = (data: Date, dias: number) =>
    new Date(data.getTime() + dias * 86_400_000);
  const data = (mes: number, dia: number) => new Date(Date.UTC(ano, mes - 1, dia));

  switch (nome) {
    case 'Natal / Réveillon':
      return {
        label: nome,
        inicio: formatarDataIso(data(12, 24)),
        fim: formatarDataIso(new Date(Date.UTC(ano + 1, 0, 1))),
      };
    case 'Carnaval':
      return {
        label: nome,
        inicio: formatarDataIso(deslocarDias(pascoa, -50)),
        fim: formatarDataIso(deslocarDias(pascoa, -46)),
      };
    case 'Semana Santa':
      return {
        label: nome,
        inicio: formatarDataIso(deslocarDias(pascoa, -2)),
        fim: formatarDataIso(pascoa),
      };
    case 'Tiradentes':
      return { label: nome, inicio: formatarDataIso(data(4, 21)), fim: formatarDataIso(data(4, 21)) };
    case 'Independência':
      return { label: nome, inicio: formatarDataIso(data(9, 7)), fim: formatarDataIso(data(9, 7)) };
    default:
      return { label: nome, inicio: formatarDataIso(data(11, 15)), fim: formatarDataIso(data(11, 15)) };
  }
}

export default function ModalEditarImovel({
  imovel,
  onClose,
  onSalvo,
  onIcalSincronizado,
}: {
  imovel: Imovel;
  onClose: () => void;
  onSalvo: () => void;
  onIcalSincronizado?: () => void;
}) {
  const descricaoSalva = separarComodidades(imovel.description || '');
  const [form, setForm] = useState<FormularioImovel>({
    id: imovel.id,
    title: limparTituloImovel(imovel.title),
    description: descricaoSalva.descricao,
    amenities: descricaoSalva.amenities,
    cep: imovel.cep || '',
    street: imovel.street || '',
    street_number: imovel.street_number || '',
    neighborhood: imovel.neighborhood || '',
    city: imovel.city || '',
    state: imovel.state || '',
    guests: String(imovel.guests ?? 2),
    bedrooms: String(imovel.bedrooms ?? 1),
    beds: String(imovel.beds ?? 1),
    bathrooms: String(imovel.bathrooms ?? 1),
    price_per_night: String(imovel.price_per_night ?? ''),
    cleaning_fee: String(imovel.cleaning_fee ?? 0),
    images: obterFotos(imovel),
    instant_book: imovel.instant_book ?? false,
  });
  const [abaAtiva, setAbaAtiva] = useState<AbaFormulario>('basicas');
  const [salvando, setSalvando] = useState(false);
  const [salvoComSucesso, setSalvoComSucesso] = useState(false);
  const [carregandoDadosImovel, setCarregandoDadosImovel] = useState(Boolean(imovel.id));
  const [dadosImovelCarregados, setDadosImovelCarregados] = useState(!imovel.id);
  const [erroCarregamentoImovel, setErroCarregamentoImovel] = useState('');
  const [tentativaCarregamentoImovel, setTentativaCarregamentoImovel] = useState(0);
  const [acaoIA, setAcaoIA] = useState<AcaoAssistente | null>(null);
  const [sugestoes, setSugestoes] = useState<string[]>([]);
  const [icalUrl, setIcalUrl] = useState(imovel.ical_url || imovel.external_ical_url || '');
  const [ultimaSincronizacao, setUltimaSincronizacao] = useState(imovel.ical_last_synced_at || '');
  const [sincronizandoIcal, setSincronizandoIcal] = useState(false);
  const [statusIcal, setStatusIcal] = useState('');
  const [erro, setErro] = useState('');
  const [precificacao, setPrecificacao] = useState<DadosPrecificacao | null>(null);
  const [buscandoPreco, setBuscandoPreco] = useState(false);
  const [tarifasSazonais, setTarifasSazonais] = useState<TarifaSazonalFormulario[]>([]);
  const [carregandoTarifas, setCarregandoTarifas] = useState(Boolean(imovel.id));
  const [tarifasCarregadas, setTarifasCarregadas] = useState(false);
  const [erroCarregamentoTarifas, setErroCarregamentoTarifas] = useState('');
  const [tentativaCarregamentoTarifas, setTentativaCarregamentoTarifas] = useState(0);
  const [novaTarifa, setNovaTarifa] = useState(TARIFA_VAZIA);
  const [anoFeriados, setAnoFeriados] = useState(new Date().getFullYear());
  const [salvandoTarifa, setSalvandoTarifa] = useState(false);
  const [tarifaEmEdicao, setTarifaEmEdicao] = useState<string | null>(null);
  const [tarifaEmRemocao, setTarifaEmRemocao] = useState<string | null>(null);

  useEffect(() => {
    if (!imovel.id) return;

    let ativo = true;
    const carregarDadosImovel = async () => {
      setCarregandoDadosImovel(true);
      setDadosImovelCarregados(false);
      setErroCarregamentoImovel('');
      try {
        const { data, error } = await supabase
          .from('properties')
          .select('id, title, description, guests, bedrooms, beds, bathrooms, instant_book')
          .eq('id', imovel.id)
          .maybeSingle();

        if (error) throw error;
        if (!data) throw new Error('O anúncio não foi encontrado.');
        if (!ativo) return;

        const descricao = separarComodidades(data.description || '');
        setForm((atual) => ({
          ...atual,
          id: data.id,
          title: limparTituloImovel(data.title),
          description: descricao.descricao,
          amenities: descricao.amenities,
          guests: String(data.guests ?? 2),
          bedrooms: String(data.bedrooms ?? 1),
          beds: String(data.beds ?? 1),
          bathrooms: String(data.bathrooms ?? 1),
          instant_book: data.instant_book ?? false,
        }));
        setDadosImovelCarregados(true);
      } catch (error) {
        console.error('Erro ao carregar dados do anúncio para edição:', error);
        if (ativo) setErroCarregamentoImovel('Não foi possível carregar os dados atuais do anúncio.');
      } finally {
        if (ativo) setCarregandoDadosImovel(false);
      }
    };

    void carregarDadosImovel();
    return () => {
      ativo = false;
    };
  }, [imovel.id, tentativaCarregamentoImovel]);

  useEffect(() => {
    if (!imovel.id) return;
    let ativo = true;
    const carregarCalendarioPrivado = async () => {
      const { data, error } = await supabase.rpc('get_property_owner_calendar', {
        p_property_id: imovel.id,
      });
      if (!ativo) return;
      if (error) {
        console.error('Erro ao carregar configuração privada do calendário:', error);
        setErro('Não foi possível carregar a sincronização iCal deste imóvel.');
        return;
      }
      const calendario = Array.isArray(data) ? data[0] : null;
      if (calendario) {
        setIcalUrl(calendario.ical_url || calendario.external_ical_url || '');
        setUltimaSincronizacao(calendario.ical_last_synced_at || '');
      }
    };
    const carregarEnderecoPrivado = async () => {
      const { data, error } = await supabase.rpc('get_property_private_address', {
        p_property_id: imovel.id,
      });
      if (!ativo) return;
      if (error) {
        console.error('Erro ao carregar endereço privado do imóvel:', error);
        setErro('Não foi possível carregar o endereço completo deste imóvel.');
        return;
      }
      const endereco = Array.isArray(data) ? data[0] : null;
      if (endereco) {
        setForm((atual) => ({
          ...atual,
          street: endereco.street || '',
          street_number: endereco.street_number || '',
          cep: endereco.cep || '',
        }));
      }
    };
    void carregarCalendarioPrivado();
    void carregarEnderecoPrivado();
    return () => {
      ativo = false;
    };
  }, [imovel.id]);

  useEffect(() => {
    if (!imovel.id) return;
    let ativo = true;

    const carregarTarifas = async () => {
      setCarregandoTarifas(true);
      setTarifasCarregadas(false);
      setErroCarregamentoTarifas('');
      try {
        const { data, error } = await supabase
          .from('property_seasonal_rates')
          .select('id, label, start_date, end_date, nightly_price')
          .eq('property_id', imovel.id)
          .order('start_date', { ascending: true });
        if (error) throw error;
        if (!ativo) return;
        setTarifasSazonais((data || []).map((tarifa) => ({
          id: String(tarifa.id),
          label: String(tarifa.label || ''),
          start_date: String(tarifa.start_date),
          end_date: String(tarifa.end_date),
          nightly_price: String(tarifa.nightly_price),
        })));
        setTarifasCarregadas(true);
      } catch (error) {
        console.error('Erro ao carregar tarifas sazonais:', error);
        if (ativo) setErroCarregamentoTarifas('Não foi possível carregar as tarifas por data.');
      } finally {
        if (ativo) setCarregandoTarifas(false);
      }
    };
    void carregarTarifas();
    return () => {
      ativo = false;
    };
  }, [imovel.id, tentativaCarregamentoTarifas]);

  const consultarPrecoRegiao = async () => {
    setBuscandoPreco(true);
    setPrecificacao(null);
    setErro('');
    try {
      if (!form.city.trim()) {
        throw new Error('Informe a cidade do imóvel antes de sugerir o preço.');
      }
      const resposta = await fetch('/api/precificacao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propertyId: imovel.id,
          city: form.city.trim(),
          bedrooms: Number(form.bedrooms),
          bathrooms: Number(form.bathrooms),
          precoBase: Number(form.price_per_night),
        }),
      });
      const dados: unknown = await resposta.json().catch(() => null);
      if (!resposta.ok) {
        const mensagem =
          typeof dados === 'object' && dados !== null && 'error' in dados && typeof dados.error === 'string'
            ? dados.error
            : 'Não foi possível sugerir preços para esta cidade.';
        throw new Error(mensagem);
      }
      if (
        typeof dados !== 'object' || dados === null ||
        !('baseSugerida' in dados) || typeof dados.baseSugerida !== 'number' ||
        !('fimSemanaSugerido' in dados) || typeof dados.fimSemanaSugerido !== 'number' ||
        !('feriadoAltaTemporadaSugerido' in dados) || typeof dados.feriadoAltaTemporadaSugerido !== 'number' ||
        !('comparaveis' in dados) || typeof dados.comparaveis !== 'object' || dados.comparaveis === null
      ) {
        throw new Error('A resposta de precificação veio em um formato inválido.');
      }
      const comparaveis = dados.comparaveis;
      if (
        !('imoveisGoFerias' in comparaveis) || typeof comparaveis.imoveisGoFerias !== 'number' ||
        !('referenciasAirbnb' in comparaveis) || typeof comparaveis.referenciasAirbnb !== 'number' ||
        !('total' in comparaveis) || typeof comparaveis.total !== 'number' ||
        !('metodo' in comparaveis) || typeof comparaveis.metodo !== 'string'
      ) {
        throw new Error('A resposta de precificação veio em um formato inválido.');
      }
      setPrecificacao({
        baseSugerida: dados.baseSugerida,
        fimSemanaSugerido: dados.fimSemanaSugerido,
        feriadoAltaTemporadaSugerido: dados.feriadoAltaTemporadaSugerido,
        comparaveis: {
          imoveisGoFerias: comparaveis.imoveisGoFerias,
          referenciasAirbnb: comparaveis.referenciasAirbnb,
          total: comparaveis.total,
          metodo: comparaveis.metodo,
        },
      });
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Erro ao consultar preços comparáveis.');
    } finally {
      setBuscandoPreco(false);
    }
  };

    const salvarNovaTarifa = async () => {
      setErro('');
      if (!imovel.id || !tarifasCarregadas) return;
      const preco = Number(novaTarifa.nightly_price);
      if (
        !novaTarifa.label.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(novaTarifa.start_date) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(novaTarifa.end_date) ||
        novaTarifa.end_date < novaTarifa.start_date ||
        !Number.isFinite(preco) || preco <= 0
      ) {
        setErro('Informe nome, período válido e uma diária maior que zero para a tarifa sazonal.');
        return;
      }
      if (tarifasSazonais.some((tarifa) =>
        novaTarifa.start_date <= tarifa.end_date && novaTarifa.end_date >= tarifa.start_date
      )) {
        setErro('Este período se sobrepõe a outra tarifa. Ajuste as datas antes de salvar.');
        return;
      }

      setSalvandoTarifa(true);
      try {
        const { data, error } = await supabase
          .from('property_seasonal_rates')
          .insert({
            property_id: imovel.id,
            label: novaTarifa.label.trim(),
            start_date: novaTarifa.start_date,
            end_date: novaTarifa.end_date,
            nightly_price: preco,
          })
          .select('id, label, start_date, end_date, nightly_price')
          .single();
        if (error) throw error;
        setTarifasSazonais((atuais) => [...atuais, {
          id: String(data.id),
          label: String(data.label || ''),
          start_date: String(data.start_date),
          end_date: String(data.end_date),
          nightly_price: String(data.nightly_price),
        }].sort((a, b) => a.start_date.localeCompare(b.start_date)));
        setNovaTarifa(TARIFA_VAZIA);
      } catch (error) {
        console.error('Erro ao adicionar tarifa sazonal:', error);
        setErro(error instanceof Error ? error.message : 'Não foi possível adicionar a tarifa sazonal.');
      } finally {
        setSalvandoTarifa(false);
      }
    };

    const atualizarTarifaSazonal = async (tarifa: TarifaSazonalFormulario) => {
      setErro('');
      if (!imovel.id || !tarifasCarregadas) return;
      const preco = Number(tarifa.nightly_price);
      if (
        !tarifa.label.trim() ||
        !/^\d{4}-\d{2}-\d{2}$/.test(tarifa.start_date) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(tarifa.end_date) ||
        tarifa.end_date < tarifa.start_date ||
        !Number.isFinite(preco) || preco <= 0
      ) {
        setErro('Revise o nome, as datas e o valor da tarifa sazonal.');
        return;
      }
      if (tarifasSazonais.some((existente) =>
        existente.id !== tarifa.id &&
        tarifa.start_date <= existente.end_date &&
        tarifa.end_date >= existente.start_date
      )) {
        setErro('Este período se sobrepõe a outra tarifa. Ajuste as datas antes de salvar.');
        return;
      }

      setTarifaEmEdicao(tarifa.id);
      try {
        const { data, error } = await supabase
          .from('property_seasonal_rates')
          .update({
            label: tarifa.label.trim(),
            start_date: tarifa.start_date,
            end_date: tarifa.end_date,
            nightly_price: preco,
          })
          .eq('id', tarifa.id)
          .eq('property_id', imovel.id)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Tarifa não encontrada ou sem permissão para editá-la.');
        setTarifasSazonais((atuais) => [...atuais].sort((a, b) => a.start_date.localeCompare(b.start_date)));
      } catch (error) {
        console.error('Erro ao atualizar tarifa sazonal:', error);
        setErro(error instanceof Error ? error.message : 'Não foi possível atualizar a tarifa sazonal.');
      } finally {
        setTarifaEmEdicao(null);
      }
    };

    const removerTarifaSazonal = async (id: string) => {
      setErro('');
      if (!imovel.id || !tarifasCarregadas) return;
      setTarifaEmRemocao(id);
      try {
        const { data, error } = await supabase
          .from('property_seasonal_rates')
          .delete()
          .eq('id', id)
          .eq('property_id', imovel.id)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Tarifa não encontrada ou sem permissão para removê-la.');
        setTarifasSazonais((atuais) => atuais.filter((tarifa) => tarifa.id !== id));
      } catch (error) {
        console.error('Erro ao remover tarifa sazonal:', error);
        setErro(error instanceof Error ? error.message : 'Não foi possível remover a tarifa sazonal.');
      } finally {
        setTarifaEmRemocao(null);
      }
    };

  const valores = useMemo(() => {
    const diaria = Number(form.price_per_night);
    const limpeza = Number(form.cleaning_fee);
    const diariaCentavos = Number.isFinite(diaria) ? Math.round(diaria * 100) : 0;
    const limpezaCentavos = Number.isFinite(limpeza) ? Math.max(0, Math.round(limpeza * 100)) : 0;
    const taxaComissao =
      imovel.plan_type === 'commission_5' ? PARTNER_COMMISSION_RATE : PLATFORM_COMMISSION_RATE;
    const comissaoCentavos = Math.round(diariaCentavos * taxaComissao);
    return {
      diariaCentavos,
      limpezaCentavos,
      comissaoCentavos,
      taxaComissao,
      totalHospedeCentavos: diariaCentavos + limpezaCentavos,
      liquidoAnfitriaoCentavos: diariaCentavos - comissaoCentavos + limpezaCentavos,
    };
  }, [form.price_per_night, form.cleaning_fee, imovel.plan_type]);

  const atualizarCampo = <K extends keyof FormularioImovel>(campo: K, valor: FormularioImovel[K]) => {
    setForm((atual) => ({ ...atual, [campo]: valor }));
  };

    const executarAssistente = async (acao: AcaoAssistente) => {
    if (!form.title.trim() || !form.city.trim()) {
      setErro('Preencha o título e a cidade antes de usar o assistente.');
      setAbaAtiva(!form.title.trim() ? 'basicas' : 'localizacao');
      return;
    }

    setErro('');
    setAcaoIA(acao);

    try {
      if (acao === 'descricao') {
        const local = [form.neighborhood.trim(), form.city.trim(), form.state.trim()]
          .filter(Boolean)
          .join(', ');
        const detalhes = [
          Number(form.bedrooms) > 0 ? `${form.bedrooms} ${formatarPlural(Number(form.bedrooms), 'quarto', 'quartos')}` : '',
          Number(form.guests) > 0 ? `acomoda até ${form.guests} ${formatarPlural(Number(form.guests), 'hóspede', 'hóspedes')}` : '',
          Number(form.bathrooms) > 0 ? `${form.bathrooms} ${formatarPlural(Number(form.bathrooms), 'banheiro', 'banheiros')}` : '',
        ].filter(Boolean).join(', ');

        const textoGerado = [
          `Aproveite sua estadia em ${form.title.trim()}${local ? `, localizado em ${local}` : ''}.`,
          detalhes ? `O espaço conta com ${detalhes}, oferecendo conforto e praticidade para sua viagem.` : '',
          form.amenities.trim() ? `Diferenciais e comodidades: ${form.amenities.trim()}.` : '',
          'Consulte as datas disponíveis e faça sua reserva com segurança pelo GoFérias.',
        ].filter(Boolean).join('\n\n');

        atualizarCampo('description', textoGerado);
        return;
      }

      const enderecoBusca = [form.neighborhood, form.city, form.state, 'Brasil']
        .filter((parte) => Boolean(parte && parte.trim()))
        .join(', ');
      const parametrosMapa = new URLSearchParams({
        bairro: form.neighborhood.trim(),
        cidade: form.city.trim(),
        estado: form.state.trim(),
      });

      const respMapa = await fetch(`/api/mapa?${parametrosMapa.toString()}`);
      const dadosMapa: unknown = await respMapa.json();

      if (!respMapa.ok) {
        const mensagem =
          typeof dadosMapa === 'object' &&
          dadosMapa !== null &&
          'error' in dadosMapa &&
          typeof dadosMapa.error === 'string'
            ? dadosMapa.error
            : `Não foi possível achar coordenadas para: ${enderecoBusca}`;
        throw new Error(mensagem);
      }

      if (
        typeof dadosMapa !== 'object' ||
        dadosMapa === null ||
        !('lat' in dadosMapa) ||
        !('lon' in dadosMapa)
      ) {
        throw new Error(`Não foi possível achar coordenadas para: ${enderecoBusca}`);
      }

      const latitude = Number(dadosMapa.lat);
      const longitude = Number(dadosMapa.lon);
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        throw new Error('O serviço de mapas retornou coordenadas inválidas.');
      }

      const params = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
      });

      const resposta = await fetch(`/api/proximidades?${params.toString()}`);
      const dados = await resposta.json();
      if (!resposta.ok) {
        throw new Error(
          dados && typeof dados.error === 'string'
            ? dados.error
            : 'Não foi possível buscar locais próximos.'
        );
      }

      if (dados && Array.isArray(dados.locais) && dados.locais.length > 0) {
        const textos = dados.locais.map(
          (l: { nome: string; categoria: string; distancia: string }) =>
            `${l.nome} (${l.categoria} — ${l.distancia})`
        );
        setSugestoes(textos);
      } else {
        setErro(`Mapa localizado (${dadosMapa.lat}, ${dadosMapa.lon}), mas sem comércios cadastrados nesse ponto.`);
      }
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível buscar locais próximos.');
    } finally {
      setAcaoIA(null);
    }
  };

  const adicionarSugestoesNaDescricao = () => {
    const bloco = `Pontos de interesse para conferir nas proximidades:\n${sugestoes.map((item) => `• ${item}`).join('\n')}`;
    atualizarCampo('description', [form.description.trim(), bloco].filter(Boolean).join('\n\n'));
    setSugestoes([]);
    setAbaAtiva('basicas');
  };

  const sincronizarIcal = async () => {
    setErro('');
    setStatusIcal('');
    let url: URL;
    try {
      url = new URL(icalUrl.trim());
    } catch {
      setErro('Informe um link iCal válido.');
      return;
    }
    if (url.protocol !== 'https:') {
      setErro('Por segurança, o link iCal deve começar com HTTPS.');
      return;
    }

    setSincronizandoIcal(true);
    try {
      const { data: { session }, error: erroSessao } = await supabase.auth.getSession();
      if (erroSessao) throw erroSessao;
      if (!session) throw new Error('Sua sessão expirou. Entre novamente para sincronizar o calendário.');

      const resposta = await fetch('/api/sincronizar-ical', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer '.concat(session.access_token),
        },
        body: JSON.stringify({ property_id: imovel.id, ical_url: url.toString() }),
      });
      const dados: unknown = await resposta.json();
      if (!resposta.ok) {
        const mensagem =
          typeof dados === 'object' && dados !== null && 'error' in dados && typeof dados.error === 'string'
            ? dados.error
            : 'Não foi possível sincronizar o calendário.';
        throw new Error(mensagem);
      }

      const sincronizadoEm =
        typeof dados === 'object' && dados !== null && 'sincronizadoEm' in dados &&
        typeof dados.sincronizadoEm === 'string'
          ? dados.sincronizadoEm
          : '';
      const importados =
        typeof dados === 'object' && dados !== null && 'importados' in dados &&
        typeof dados.importados === 'number'
          ? dados.importados
          : 0;
      const removidos =
        typeof dados === 'object' && dados !== null && 'removidos' in dados &&
        typeof dados.removidos === 'number'
          ? dados.removidos
          : 0;
      setIcalUrl(url.toString());
      setUltimaSincronizacao(sincronizadoEm);
      setStatusIcal(`Sincronização concluída. ${importados} ${formatarPlural(importados, 'bloqueio importado', 'bloqueios importados')}; ${removidos} ${formatarPlural(removidos, 'cancelamento removido', 'cancelamentos removidos')}.`);
      onIcalSincronizado?.();
    } catch (error) {
      console.error('Erro ao sincronizar calendário iCal:', error);
      setErro(error instanceof Error ? error.message : 'Não foi possível sincronizar o calendário.');
    } finally {
      setSincronizandoIcal(false);
    }
  };

  const handleSalvar = async (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setErro('');
    if (imovel.id && (!dadosImovelCarregados || carregandoDadosImovel)) {
      setErro('Aguarde o carregamento dos dados atuais do anúncio antes de salvar.');
      return;
    }

    const diaria = Number(form.price_per_night);
    if (!form.title.trim()) {
      setErro('Informe o título do anúncio.');
      setAbaAtiva('basicas');
      return;
    }
    if (!form.city.trim()) {
      setErro('Informe a cidade do imóvel.');
      setAbaAtiva('localizacao');
      return;
    }
    if (!form.price_per_night.trim() || !Number.isFinite(diaria) || diaria <= 0) {
      setErro('Informe um valor válido para a diária.');
      setAbaAtiva('precos');
      return;
    }
    const limpeza = Number(form.cleaning_fee);
    if (!Number.isFinite(limpeza) || limpeza < 0) {
      setErro('Informe uma taxa de limpeza válida ou deixe o valor em zero.');
      setAbaAtiva('precos');
      return;
    }

    setSalvando(true);
    setSalvoComSucesso(false);
    const descricao = [
      form.description.trim(),
      form.amenities.trim() ? `Comodidades informadas: ${form.amenities.trim()}` : '',
    ].filter(Boolean).join('\n\n');
    const fotos = form.images.filter((imagem) => !!imagem.trim());

    try {
      const { data: { session }, error: erroSessao } = await supabase.auth.getSession();
      if (erroSessao) throw erroSessao;
      if (!session) throw new Error('Sua sessão expirou. Entre novamente para salvar o imóvel.');

      const { data, error: erroSalvar } = await supabase
        .from('properties')
        .update({
          title: limparTituloImovel(form.title),
          cep: form.cep,
          street: form.street,
          street_number: form.street_number,
          neighborhood: form.neighborhood,
          city: form.city.trim(),
          state: form.state.trim().toUpperCase(),
          location: form.city.trim() && form.state.trim()
            ? `${form.city.trim()}, ${form.state.trim().toUpperCase()}`
            : form.city.trim(),
          guests: Number(form.guests) || 1,
          bedrooms: Number(form.bedrooms) || 0,
          beds: Number(form.beds) || 1,
          bathrooms: Number(form.bathrooms) || 1,
          price_per_night: diaria,
          cleaning_fee: Math.max(0, Number(form.cleaning_fee) || 0),
          image_url: fotos[0] || '',
          images: fotos,
          description: descricao,
          ical_url: icalUrl.trim() || null,
          instant_book: form.instant_book,
        })
        .eq('id', form.id)
        .eq('owner_id', session.user.id)
        .select('id')
        .maybeSingle();

      if (erroSalvar) throw erroSalvar;
      if (!data) throw new Error('Imóvel não encontrado ou você não tem permissão para editá-lo.');
      setSalvoComSucesso(true);
      onSalvo();
    } catch (error) {
      console.error('Erro ao salvar imóvel:', error);
      setErro(error instanceof Error ? error.message : 'Não foi possível salvar o imóvel.');
    } finally {
      setSalvando(false);
    };
};
  const abas: { id: AbaFormulario; titulo: string; passo: string }[] = [
    { id: 'basicas', titulo: 'Informações básicas', passo: '01' },
    { id: 'localizacao', titulo: 'Localização', passo: '02' },
    { id: 'fotos', titulo: 'Fotos', passo: '03' },
    { id: 'precos', titulo: 'Preços & regras', passo: '04' },
    { id: 'sincronizacao', titulo: 'Sincronização iCal', passo: '05' },
  ];
  const indiceAbaAtiva = abas.findIndex((aba) => aba.id === abaAtiva);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="editar-imovel-titulo"
        className="flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
      >
        <header className="flex items-start justify-between border-b border-slate-100 px-5 py-4 sm:px-8 sm:py-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#155E75]">Seu espaço, do seu jeito</p>
            <h2 id="editar-imovel-titulo" className="mt-1 text-xl font-bold tracking-tight text-slate-900">
              Editar anúncio
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar edição"
            className="flex h-10 w-10 items-center justify-center rounded-full text-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            ×
          </button>
        </header>

        <nav aria-label="Etapas do cadastro" className="grid grid-cols-2 gap-2 border-b border-slate-100 px-4 py-3 sm:grid-cols-3 sm:px-8 lg:grid-cols-5">
          {abas.map((aba) => {
            const ativa = abaAtiva === aba.id;
            return (
              <button
                key={aba.id}
                type="button"
                role="tab"
                aria-selected={ativa}
                onClick={() => setAbaAtiva(aba.id)}
                className={`flex min-h-12 items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold transition sm:text-sm ${
                  ativa ? 'bg-[#155E75] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span className={`text-[10px] ${ativa ? 'text-white/70' : 'text-slate-400'}`}>{aba.passo}</span>
                <span>{aba.titulo}</span>
              </button>
            );
          })}
        </nav>

        <form onSubmit={handleSalvar} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-8">
            {imovel.id && carregandoDadosImovel && (
              <p role="status" className="mb-5 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-900">
                Carregando os dados atuais do anúncio...
              </p>
            )}
            {imovel.id && erroCarregamentoImovel && (
              <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <span>{erroCarregamentoImovel}</span>
                <button
                  type="button"
                  onClick={() => setTentativaCarregamentoImovel((tentativa) => tentativa + 1)}
                  className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-bold hover:bg-rose-100"
                >
                  Tentar novamente
                </button>
              </div>
            )}
            {erro && (
              <div role="alert" className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                {erro}
              </div>
            )}

            {abaAtiva === 'basicas' && (
              <section aria-labelledby="informacoes-basicas">
                <div className="mb-5">
                  <h3 id="informacoes-basicas" className="text-lg font-bold text-slate-900">Apresente seu espaço</h3>
                  <p className="mt-1 text-sm text-slate-500">Conte o que torna sua hospedagem especial.</p>
                </div>
                <div className="space-y-5">
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-semibold text-slate-700">Título do anúncio <span className="text-rose-600">*</span></span>
                    <input
                      type="text"
                      maxLength={120}
                      value={form.title}
                      onChange={(evento) => atualizarCampo('title', evento.target.value)}
                      placeholder="Ex.: Refúgio charmoso perto da praia"
                      className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#155E75] focus:ring-4 focus:ring-[#155E75]/10"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {([
                      ['guests', 'Hóspedes'],
                      ['bedrooms', 'Quartos'],
                      ['beds', 'Camas'],
                      ['bathrooms', 'Banheiros'],
                    ] as const).map(([campo, titulo]) => (
                      <label key={campo} className="block">
                        <span className="mb-1.5 block text-xs font-semibold text-slate-600">{titulo}</span>
                        <input
                          type="number"
                          min={campo === 'bedrooms' ? 0 : 1}
                          value={form[campo]}
                          onChange={(evento) => atualizarCampo(campo, evento.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-[#155E75] focus:ring-4 focus:ring-[#155E75]/10"
                        />
                      </label>
                    ))}
                  </div>

                  <label
                    htmlFor="instant-book"
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition ${
                      form.instant_book
                        ? 'border-amber-300 bg-amber-50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      id="instant-book"
                      type="checkbox"
                      checked={form.instant_book}
                      onChange={(evento) =>
                        setForm((atual) => ({ ...atual, instant_book: evento.target.checked }))
                      }
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                    />
                    <span>
                      <span className="block text-sm font-bold text-slate-900">Reserva Instantânea</span>
                      <span className="mt-1 block text-xs leading-5 text-slate-600">
                        O hóspede paga na hora sem precisar de aprovação manual.
                      </span>
                    </span>
                  </label>

                  <div>
                    <span className="mb-2 block text-sm font-semibold text-slate-700">
                      O que esse lugar oferece
                    </span>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {LISTA_COMODIDADES.map((item) => {
                        const listaAtual = form.amenities
                          .split(/[,;\n]+/)
                          .map((s) => s.trim())
                          .filter(Boolean);
                        const marcado = listaAtual.some(
                          (c) => c.toLowerCase() === item.nome.toLowerCase()
                        );

                        const alternarItem = () => {
                          const novaLista = marcado
                            ? listaAtual.filter((c) => c.toLowerCase() !== item.nome.toLowerCase())
                            : [...listaAtual, item.nome];
                          atualizarCampo('amenities', novaLista.join(', '));
                        };

                        return (
                          <label
                            key={item.id}
                            className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm transition ${
                              marcado
                                ? 'border-[#155E75] bg-cyan-50/60 font-medium text-slate-900'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={marcado}
                              onChange={alternarItem}
                              className="h-4 w-4 rounded border-slate-300 text-[#155E75] focus:ring-[#155E75]"
                            />
                            <span>{item.nome}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 rounded-2xl border border-violet-100 bg-violet-50/70 p-4 sm:flex-row sm:items-center">
                    <div className="flex-1">
                      <p className="text-sm font-bold text-slate-900">Sugestão gratuita de descrição</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600">A descrição é gerada com os dados do imóvel, sem depender de um serviço externo, e pode ser editada antes de salvar.</p>
                    </div>
                    <button
                      type="button"
                      disabled={!!acaoIA}
                      onClick={() => void executarAssistente('descricao')}
                      className="shrink-0 rounded-xl bg-violet-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-violet-800 disabled:cursor-wait disabled:opacity-60"
                    >
                      {acaoIA === 'descricao' ? 'Gerando...' : '✦ Gerar descrição atrativa'}
                    </button>
                  </div>

                  <label className="block">
                    <span className="mb-1.5 block text-sm font-semibold text-slate-700">Descrição do espaço</span>
                    <textarea
                      rows={6}
                      maxLength={4000}
                      value={form.description}
                      onChange={(evento) => atualizarCampo('description', evento.target.value)}
                      placeholder="Descreva o espaço, a experiência e os detalhes importantes para seus hóspedes."
                      className="w-full resize-y rounded-xl border border-slate-300 px-4 py-3 text-sm leading-relaxed outline-none transition focus:border-[#155E75] focus:ring-4 focus:ring-[#155E75]/10"
                    />
                  </label>
                </div>
              </section>
            )}

            {abaAtiva === 'localizacao' && (
              <section aria-labelledby="localizacao-imovel">
                <div className="mb-5">
                  <h3 id="localizacao-imovel" className="text-lg font-bold text-slate-900">Onde fica o imóvel?</h3>
                  <p className="mt-1 text-sm text-slate-500">A cidade é obrigatória. Os demais dados ajudam o hóspede a se localizar.</p>
                </div>
                <CamposEndereco
                  form={form}
                  onChange={(alteracoes) => setForm((atual) => ({ ...atual, ...alteracoes }))}
                />
                <div className="mt-6 rounded-2xl border border-cyan-100 bg-cyan-50/70 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">Enriqueça o anúncio</h4>
                      <p className="mt-1 text-xs text-slate-600">Busque comércios e atrações reais próximos ao imóvel no OpenStreetMap.</p>
                    </div>
                    <button
                      type="button"
                      disabled={!!acaoIA}
                      onClick={() => void executarAssistente('proximidades')}
                      className="shrink-0 rounded-xl border border-cyan-800 bg-white px-4 py-2.5 text-xs font-bold text-cyan-900 transition hover:bg-cyan-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      {acaoIA === 'proximidades' ? 'Buscando locais...' : 'Buscar locais próximos'}
                    </button>
                  </div>
                  {sugestoes.length > 0 && (
                    <div className="mt-4 border-t border-cyan-200 pt-4">
                      <ul className="space-y-2 text-sm text-slate-700">
                        {sugestoes.map((sugestao, indice) => <li key={`${indice}-${sugestao}`}>• {sugestao}</li>)}
                      </ul>
                      <p className="mt-3 text-xs text-slate-500">Confira nomes e distâncias antes de publicar; os dados são colaborativos e podem estar desatualizados.</p>
                      <button
                        type="button"
                        onClick={adicionarSugestoesNaDescricao}
                        className="mt-3 rounded-lg bg-cyan-900 px-3 py-2 text-xs font-bold text-white transition hover:bg-cyan-950"
                      >
                        Adicionar à descrição
                      </button>
                    </div>
                  )}
                </div>
              </section>
            )}

            {abaAtiva === 'fotos' && (
              <section aria-labelledby="fotos-imovel">
                <div className="mb-5">
                  <h3 id="fotos-imovel" className="text-lg font-bold text-slate-900">Fotos que dão vontade de viajar</h3>
                  <p className="mt-1 text-sm text-slate-500">Escolha a capa e organize a galeria na ordem que seus hóspedes verão.</p>
                </div>
                <GaleriaEditor
                  imovelId={imovel.id}
                  imagens={form.images}
                  onChange={(imagens: string[]) => atualizarCampo('images', imagens)}
                />
              </section>
            )}

            {abaAtiva === 'precos' && (
              <section aria-labelledby="precos-imovel">
                <div className="mb-5">
                  <h3 id="precos-imovel" className="text-lg font-bold text-slate-900">Defina seus valores</h3>
                  <p className="mt-1 text-sm text-slate-500">Veja com clareza quanto o hóspede paga e quanto você recebe.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-semibold text-slate-700">Valor da diária <span className="text-rose-600">*</span></span>
                    <div className="flex items-center rounded-xl border border-slate-300 px-3 focus-within:border-[#155E75] focus-within:ring-4 focus-within:ring-[#155E75]/10">
                      <span className="text-sm text-slate-500">R$</span>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        value={form.price_per_night}
                        onChange={(evento) => atualizarCampo('price_per_night', evento.target.value)}
                        placeholder="0,00"
                        className="w-full border-0 px-2 py-3 text-sm outline-none"
                      />
                    </div>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-semibold text-slate-700">Taxa de limpeza</span>
                    <div className="flex items-center rounded-xl border border-slate-300 px-3 focus-within:border-[#155E75] focus-within:ring-4 focus-within:ring-[#155E75]/10">
                      <span className="text-sm text-slate-500">R$</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        value={form.cleaning_fee}
                        onChange={(evento) => atualizarCampo('cleaning_fee', evento.target.value)}
                        placeholder="0,00"
                        className="w-full border-0 px-2 py-3 text-sm outline-none"
                      />
                    </div>
                  </label>
                </div>

                <section className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/60 p-5" aria-labelledby="tarifas-sazonais">
                  <div className="mb-4">
                    <h4 id="tarifas-sazonais" className="font-bold text-slate-900">Tarifas por Data / Feriados</h4>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Defina preços especiais por noite. As datas inicial e final são inclusivas.
                    </p>
                  </div>

                  <div className="mb-4 rounded-xl border border-amber-200 bg-white p-3">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-700">Preencher período de feriado</span>
                      <label className="flex items-center gap-2 text-xs text-slate-600">
                        Ano
                        <select
                          value={anoFeriados}
                          onChange={(evento) => setAnoFeriados(Number(evento.target.value))}
                          className="rounded-lg border border-slate-300 px-2 py-1.5"
                        >
                          {[anoFeriados - 1, anoFeriados, anoFeriados + 1, anoFeriados + 2].map((ano) => (
                            <option key={ano} value={ano}>{ano}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {['Natal / Réveillon', 'Carnaval', 'Semana Santa', 'Tiradentes', 'Independência', 'Proclamação da República'].map((nome) => (
                        <button
                          key={nome}
                          type="button"
                          onClick={() => {
                            const periodo = obterAtalhoFeriado(nome, anoFeriados);
                            const precoBase = Number(form.price_per_night);
                            setNovaTarifa((atual) => ({
                              ...atual,
                              label: periodo.label,
                              start_date: periodo.inicio,
                              end_date: periodo.fim,
                              ...(Number.isFinite(precoBase) && precoBase > 0
                                ? { nightly_price: (precoBase * 1.35).toFixed(2) }
                                : {}),
                            }));
                          }}
                          className="rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          {nome}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold text-slate-600">
                      Nome do período
                      <input
                        value={novaTarifa.label}
                        onChange={(evento) => setNovaTarifa((atual) => ({ ...atual, label: evento.target.value }))}
                        maxLength={100}
                        placeholder="Ex.: Férias de julho"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">
                      Valor da diária (R$)
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={novaTarifa.nightly_price}
                        onChange={(evento) => setNovaTarifa((atual) => ({ ...atual, nightly_price: evento.target.value }))}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">
                      Data início
                      <input
                        type="date"
                        value={novaTarifa.start_date}
                        onChange={(evento) => setNovaTarifa((atual) => ({ ...atual, start_date: evento.target.value }))}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">
                      Data fim
                      <input
                        type="date"
                        value={novaTarifa.end_date}
                        onChange={(evento) => setNovaTarifa((atual) => ({ ...atual, end_date: evento.target.value }))}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal text-slate-900"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={salvandoTarifa || carregandoTarifas || !tarifasCarregadas || !imovel.id}
                      onClick={() => void salvarNovaTarifa()}
                      className="rounded-lg bg-amber-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-amber-800 disabled:opacity-60 sm:col-span-2"
                    >
                      {salvandoTarifa ? 'Salvando período...' : 'Adicionar período'}
                    </button>
                  </div>

                  <div className="mt-4 space-y-3">
                    {carregandoTarifas ? (
                      <p role="status" className="text-xs text-slate-500">Carregando tarifas cadastradas...</p>
                    ) : erroCarregamentoTarifas ? (
                      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
                        <span>{erroCarregamentoTarifas}</span>
                        <button
                          type="button"
                          onClick={() => setTentativaCarregamentoTarifas((tentativa) => tentativa + 1)}
                          className="rounded-lg border border-rose-300 px-3 py-1.5 font-bold hover:bg-rose-100"
                        >
                          Tentar novamente
                        </button>
                      </div>
                    ) : !imovel.id ? (
                      <p className="text-xs text-slate-500">Salve o imóvel antes de configurar tarifas por data.</p>
                    ) : tarifasSazonais.length === 0 ? (
                      <p className="text-xs text-slate-500">Nenhum período especial cadastrado.</p>
                    ) : tarifasSazonais.map((tarifa) => (
                      <div key={tarifa.id} className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2">
                        <input
                          aria-label="Nome do período sazonal"
                          value={tarifa.label}
                          onChange={(evento) => setTarifasSazonais((atuais) => atuais.map((item) =>
                            item.id === tarifa.id ? { ...item, label: evento.target.value } : item
                          ))}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <input
                          aria-label="Valor da diária sazonal"
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={tarifa.nightly_price}
                          onChange={(evento) => setTarifasSazonais((atuais) => atuais.map((item) =>
                            item.id === tarifa.id ? { ...item, nightly_price: evento.target.value } : item
                          ))}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <input
                          aria-label="Início do período sazonal"
                          type="date"
                          value={tarifa.start_date}
                          onChange={(evento) => setTarifasSazonais((atuais) => atuais.map((item) =>
                            item.id === tarifa.id ? { ...item, start_date: evento.target.value } : item
                          ))}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <input
                          aria-label="Fim do período sazonal"
                          type="date"
                          value={tarifa.end_date}
                          onChange={(evento) => setTarifasSazonais((atuais) => atuais.map((item) =>
                            item.id === tarifa.id ? { ...item, end_date: evento.target.value } : item
                          ))}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <div className="flex gap-2 sm:col-span-2">
                          <button
                            type="button"
                            disabled={tarifaEmEdicao === tarifa.id || !tarifasCarregadas}
                            onClick={() => void atualizarTarifaSazonal(tarifa)}
                            className="flex-1 rounded-lg bg-[#155E75] px-3 py-2 text-xs font-bold text-white disabled:opacity-60"
                          >
                            {tarifaEmEdicao === tarifa.id ? 'Salvando...' : 'Salvar período'}
                          </button>
                          <button
                            type="button"
                            disabled={tarifaEmRemocao === tarifa.id || !tarifasCarregadas}
                            onClick={() => void removerTarifaSazonal(tarifa.id)}
                            className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-bold text-rose-700 disabled:opacity-60"
                          >
                            {tarifaEmRemocao === tarifa.id ? 'Removendo...' : 'Remover'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                <div className="mt-6 rounded-2xl border border-cyan-100 bg-cyan-50/70 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="font-bold text-slate-900">Precificação Inteligente</h4>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Sugestão pela mediana de imóveis GoFérias e referências Airbnb da cidade, com quartos semelhantes.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={buscandoPreco}
                      onClick={() => void consultarPrecoRegiao()}
                      className="rounded-xl bg-[#155E75] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#104b5e] disabled:opacity-60"
                    >
                      {buscandoPreco ? 'Analisando...' : '✨ Sugerir Preço Inteligente'}
                    </button>
                  </div>

                  {precificacao && (
                    <div className="mt-4 border-t border-cyan-200/60 pt-4">
                      <p className="mb-3 text-xs font-semibold text-cyan-900">
                        {precificacao.comparaveis.total > 0
                          ? `Comparados: ${precificacao.comparaveis.imoveisGoFerias} ${formatarPlural(precificacao.comparaveis.imoveisGoFerias, 'imóvel GoFérias', 'imóveis GoFérias')} e ${precificacao.comparaveis.referenciasAirbnb} ${formatarPlural(precificacao.comparaveis.referenciasAirbnb, 'referência Airbnb', 'referências Airbnb')}.`
                          : 'Sem comparáveis cadastrados; a sugestão usa seu preço-base atual.'}
                      </p>
                      <div className="grid gap-3 sm:grid-cols-3">
                        {[
                          { rotulo: 'Dias comuns', preco: precificacao.baseSugerida, desc: 'Mediana dos comparáveis' },
                          { rotulo: 'Finais de semana', preco: precificacao.fimSemanaSugerido, desc: '+15% sugerido' },
                          { rotulo: 'Feriados / alta temporada', preco: precificacao.feriadoAltaTemporadaSugerido, desc: '+35% sugerido' },
                        ].map((item) => (
                          <div key={item.rotulo} className="rounded-xl border border-white bg-white p-3 shadow-sm">
                            <span className="text-xs font-medium text-slate-500">{item.rotulo}</span>
                            <strong className="mt-1 block text-base text-slate-900">
                              {formatarMoeda(Math.round(item.preco * 100))}
                            </strong>
                            <span className="block text-[11px] text-slate-400">{item.desc}</span>
                            <button
                              type="button"
                              onClick={() => atualizarCampo('price_per_night', item.preco.toFixed(2))}
                              className="mt-2.5 w-full rounded-lg bg-slate-100 py-1.5 text-xs font-bold text-[#155E75] transition hover:bg-cyan-100"
                            >
                              Aplicar valor
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <h4 className="font-bold text-slate-900">Prévia de 1 diária</h4>
                  <div className="mt-4 space-y-3 text-sm">
                    <div className="flex justify-between gap-4 text-slate-600">
                      <span>Diária</span>
                      <span>{formatarMoeda(valores.diariaCentavos)}</span>
                    </div>
                    <div className="flex justify-between gap-4 text-slate-600">
                      <span>Taxa de limpeza</span>
                      <span>{formatarMoeda(valores.limpezaCentavos)}</span>
                    </div>
                    <div className="flex justify-between gap-4 border-t border-slate-200 pt-3 font-semibold text-slate-900">
                      <span>Total pago pelo hóspede</span>
                      <span>{formatarMoeda(valores.totalHospedeCentavos)}</span>
                    </div>
                    <div className="flex justify-between gap-4 rounded-xl bg-emerald-50 px-3 py-3 font-bold text-emerald-800">
                      <span>Você recebe ({Math.round(valores.taxaComissao * 100)}% sobre diárias)</span>
                      <span>{formatarMoeda(valores.liquidoAnfitriaoCentavos)}</span>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-500">
                    A comissão do plano incide somente sobre as diárias; a taxa de limpeza é repassada integralmente.
                  </p>
                </div>
              </section>
            )}

            {abaAtiva === 'sincronizacao' && (
              <section aria-labelledby="sincronizacao-imovel">
                <div className="mb-5">
                  <h3 id="sincronizacao-imovel" className="text-lg font-bold text-slate-900">Sincronize seus calendários</h3>
                  <p className="mt-1 text-sm text-slate-500">Importe bloqueios de disponibilidade do Airbnb ou Booking por um link iCal HTTPS.</p>
                </div>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">Link do calendário externo (.ics)</span>
                  <input
                    type="url"
                    value={icalUrl}
                    onChange={(evento) => {
                      setIcalUrl(evento.target.value);
                      setStatusIcal('');
                      setErro('');
                    }}
                    placeholder="https://www.airbnb.com/calendar/ical/..."
                    autoComplete="url"
                    className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none transition focus:border-[#155E75] focus:ring-4 focus:ring-[#155E75]/10"
                  />
                </label>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => void sincronizarIcal()}
                    disabled={sincronizandoIcal || !icalUrl.trim()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#155E75] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#104b5e] disabled:cursor-wait disabled:opacity-60"
                  >
                    {sincronizandoIcal && <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                    {sincronizandoIcal ? 'Sincronizando...' : 'Sincronizar iCal'}
                  </button>
                  <p className="text-xs text-slate-500">Os períodos importados serão adicionados como bloqueios de disponibilidade.</p>
                </div>
                {statusIcal && (
                  <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                    {statusIcal}
                  </p>
                )}
                <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                  <span className="font-semibold text-slate-700">Última sincronização: </span>
                  <span className="text-slate-600">
                    {ultimaSincronizacao
                      ? new Date(ultimaSincronizacao).toLocaleString('pt-BR')
                      : 'Ainda não sincronizado'}
                  </span>
                </div>
              </section>
            )}
          </div>

          <footer className="flex items-center justify-between gap-3 border-t border-slate-100 bg-white px-5 py-4 sm:px-8">
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-100">
              Cancelar
            </button>
            <div className="flex gap-2">
              {indiceAbaAtiva > 0 && (
                <button
                  type="button"
                  onClick={() => setAbaAtiva(abas[indiceAbaAtiva - 1].id)}
                  className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Voltar
                </button>
              )}
              {indiceAbaAtiva < abas.length - 1 && (
                <button
                  type="button"
                  onClick={() => setAbaAtiva(abas[indiceAbaAtiva + 1].id)}
                  className="rounded-xl border border-[#155E75] px-4 py-2.5 text-sm font-bold text-[#155E75] transition hover:bg-cyan-50"
                >
                  Continuar
                </button>
              )}
              <button
                type="submit"
                disabled={salvando || (Boolean(imovel.id) && (!dadosImovelCarregados || carregandoDadosImovel))}
                className="inline-flex min-w-36 items-center justify-center gap-2 rounded-xl bg-[#E87722] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#d16617] disabled:cursor-wait disabled:opacity-60"
              >
                {salvando && <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
                {salvando ? 'Salvando...' : salvoComSucesso ? 'Salvo com sucesso' : 'Salvar imóvel'}
              </button>
            </div>
          </footer>
        </form>
      </div>
    </div>
  );
 }
