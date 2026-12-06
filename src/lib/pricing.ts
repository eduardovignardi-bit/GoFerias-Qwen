export type TarifaSazonal = {
  label?: string | null;
  start_date: string;
  end_date: string;
  nightly_price: number | string;
};

export type NoiteCalculada = {
  data: string;
  valor: number;
  tipo: 'normal' | 'especial';
  periodo?: string;
};

export type ResultadoDiarias = {
  totalDiarias: number;
  mediaPorNoite: number;
  noitesNormais: number;
  noitesEspeciais: number;
  detalhamento: NoiteCalculada[];
};

function dataEmUtc(data: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
    throw new RangeError(`Data inválida: ${data}`);
  }
  const timestamp = Date.parse(`${data}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== data) {
    throw new RangeError(`Data inválida: ${data}`);
  }
  return timestamp;
}

function isoEmUtc(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

export function calcularDiariasPorPeriodo({
  checkIn,
  checkOut,
  precoBase,
  tarifasSazonais,
}: {
  checkIn: string;
  checkOut: string;
  precoBase: number;
  tarifasSazonais: TarifaSazonal[];
}): ResultadoDiarias {
  const inicio = dataEmUtc(checkIn);
  const fim = dataEmUtc(checkOut);
  if (fim <= inicio) {
    throw new RangeError('A data de check-out deve ser posterior ao check-in.');
  }
  if (!Number.isFinite(precoBase) || precoBase <= 0) {
    throw new RangeError('O preço base da diária deve ser maior que zero.');
  }

  const tarifasValidas = tarifasSazonais
    .map((tarifa) => ({
      ...tarifa,
      inicio: dataEmUtc(tarifa.start_date),
      fim: dataEmUtc(tarifa.end_date),
      preco: Number(tarifa.nightly_price),
    }))
    .filter((tarifa) => tarifa.fim >= tarifa.inicio && Number.isFinite(tarifa.preco) && tarifa.preco > 0);

  const detalhamento: NoiteCalculada[] = [];
  let noitesNormais = 0;
  let noitesEspeciais = 0;

  for (let timestamp = inicio; timestamp < fim; timestamp += 86_400_000) {
    const data = isoEmUtc(timestamp);
    const tarifa = tarifasValidas
      .filter((item) => timestamp >= item.inicio && timestamp <= item.fim)
      .sort((a, b) => b.preco - a.preco || String(a.label || '').localeCompare(String(b.label || '')))[0];
    if (tarifa) {
      noitesEspeciais += 1;
      detalhamento.push({
        data,
        valor: tarifa.preco,
        tipo: 'especial',
        ...(tarifa.label ? { periodo: tarifa.label } : {}),
      });
    } else {
      noitesNormais += 1;
      detalhamento.push({ data, valor: precoBase, tipo: 'normal' });
    }
  }

  const totalDiarias = detalhamento.reduce((total, noite) => total + noite.valor, 0);
  return {
    totalDiarias: Math.round(totalDiarias * 100) / 100,
    mediaPorNoite: Math.round((totalDiarias / detalhamento.length) * 100) / 100,
    noitesNormais,
    noitesEspeciais,
    detalhamento,
  };
}
