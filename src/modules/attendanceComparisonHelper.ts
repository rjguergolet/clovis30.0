// ============================================================================
// Comparativo de Presença: SED vs Mapão de Fechamento de Notas
// EE Clóvis de Lucca - Gestão Escolar PEI
// ============================================================================

export interface AttendanceComparisonResult {
  sedFreq: number | null; // Percentual SED (0 - 100) ou null se não houver
  sedFaltas: number | null; // Total de faltas no SED (se disponível)
  mapaoFreq: number | null; // Percentual Mapão (0 - 100) ou null se não houver
  mapaoFaltas: number | null; // Faltas totais no Mapão
  mapaoBimestre: string | null; // '1BIM' | '2BIM' | '3BIM' | '4BIM' | 'FINAL' ou null
  diff: number | null; // sedFreq - mapaoFreq (+ = SED maior/mais complacente, - = Mapão maior)
  status: 'divergente_critico' | 'divergente_alerta' | 'alinhado' | 'sem_mapao' | 'sem_sed' | 'sem_dados';
  mensagem: string;
  ajusteManual: boolean; // Indica se a frequência SED foi ajustada manualmente pela Direção
  motivoAjuste: string | null; // Motivo do caso especial / amparo legal
  justificativaAjuste: string | null;
}

/**
 * Normaliza um número percentual para o intervalo 0 - 100
 */
function parsePercentual(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') {
    if (isNaN(val)) return null;
    return Math.min(100, Math.max(0, val));
  }
  const limpo = String(val).replace('%', '').replace(',', '.').trim();
  const n = parseFloat(limpo);
  if (isNaN(n)) return null;
  return Math.min(100, Math.max(0, n));
}

/**
 * Normaliza número inteiro de faltas
 */
function parseFaltas(val: any): number | null {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') {
    if (isNaN(val)) return null;
    return Math.max(0, Math.round(val));
  }
  const num = parseInt(String(val).replace(/\D/g, ''), 10);
  if (isNaN(num)) return null;
  return Math.max(0, num);
}

/**
 * Verifica se um fechamento bimestral do Mapão possui dados acadêmicos reais
 * (notas nas disciplinas, menções, média geral calculada ou avaliações).
 * Conforme regra da escola: NÃO se deve considerar a frequência do Mapão
 * quando não há nenhum outro dado; isso significa que o estudante foi transferido
 * após o fechamento do bimestre e não consta no Mapão da nossa escola.
 */
export function temDadosReaisNoMapao(bData: any): boolean {
  if (!bData || typeof bData !== 'object') return false;

  // 1. Situação explícita de transferência/remanejamento/cancelamento
  const situacao = String(bData.situacao || '').toUpperCase().trim();
  const isTransferido = situacao.includes('TRANSF') || 
                        situacao.includes('REMANEJ') || 
                        situacao.includes('CESSAD') || 
                        situacao.includes('CANCEL') ||
                        situacao.includes('NÃO CONSTA') ||
                        situacao.includes('NAO CONSTA');

  // 2. Média geral válida
  const hasMediaGeral = bData.mediaGeral !== null && 
                        bData.mediaGeral !== undefined && 
                        bData.mediaGeral !== '' && 
                        bData.mediaGeral !== '—' && 
                        !isNaN(Number(bData.mediaGeral));

  // 3. Disciplinas com notas ou menções registradas
  let hasDisciplinasComNotas = false;
  if (bData.disciplinas && typeof bData.disciplinas === 'object') {
    const listaDiscs = Object.values(bData.disciplinas);
    if (listaDiscs.length > 0) {
      hasDisciplinasComNotas = listaDiscs.some((d: any) => {
        if (!d) return false;
        const n = d.notaNum !== undefined ? d.notaNum : (d.nota !== undefined ? d.nota : d.valor);
        if (n !== null && n !== undefined && !isNaN(Number(n))) return true;
        if (d.mencaoNota && d.mencaoNota !== '—' && d.mencaoNota !== '' && d.mencaoNota !== 'N/A' && d.mencaoNota !== '-') return true;
        if (d.faltas !== undefined && d.faltas !== null && Number(d.faltas) > 0) return true;
        if (d.ausenciaCompensada && Number(d.ausenciaCompensada) > 0) return true;
        if (d.abaixoBasico === true) return true;
        return false;
      });
    }
  }

  // 4. Quantidade abaixo do básico ou lista de notas
  const hasOutrasNotas = (typeof bData.qtdAbaixoBasico === 'number' && bData.qtdAbaixoBasico > 0) ||
                         (Array.isArray(bData.notas) && bData.notas.some((nt: any) => nt !== null && nt !== undefined && nt !== '—' && nt !== ''));

  // Se for marcado como transferido e não tiver notas/disciplinas válidas, desconsiderar
  if (isTransferido && !hasMediaGeral && !hasDisciplinasComNotas && !hasOutrasNotas) {
    return false;
  }

  // DEVE possuir ao menos outro dado acadêmico no Mapão
  return hasMediaGeral || hasDisciplinasComNotas || hasOutrasNotas;
}

/**
 * Compara a presença registrada via SED com o Mapão de Fechamento de Notas para um estudante.
 */
export function compararFrequenciaAluno(aluno: any): AttendanceComparisonResult {
  const ajusteManual = !!(aluno?.frequencia_ajustada_direcao || aluno?.frequencia_atual?.ajuste_manual);
  const motivoAjuste = aluno?.motivo_ajuste_frequencia || aluno?.frequencia_atual?.motivo_ajuste || null;
  const justificativaAjuste = aluno?.justificativa_ajuste_frequencia || aluno?.frequencia_atual?.justificativa || null;

  if (!aluno) {
    return {
      sedFreq: null,
      sedFaltas: null,
      mapaoFreq: null,
      mapaoFaltas: null,
      mapaoBimestre: null,
      diff: null,
      status: 'sem_dados',
      mensagem: 'Aluno inválido ou sem registro',
      ajusteManual: false,
      motivoAjuste: null,
      justificativaAjuste: null
    };
  }

  // 1. Extrair frequência do SED
  let sedFreq: number | null = null;
  let sedFaltas: number | null = null;

  if (aluno.frequencia_atual && typeof aluno.frequencia_atual === 'object') {
    sedFreq = parsePercentual(
      aluno.frequencia_atual.presenca_percentual ??
      aluno.frequencia_atual.presenca ??
      aluno.frequencia_atual.porcentagem ??
      aluno.frequencia_atual.frequencia
    );
    sedFaltas = parseFaltas(
      aluno.frequencia_atual.faltas ??
      aluno.frequencia_atual.total_faltas ??
      aluno.frequencia_atual.faltas_total
    );
  }

  if (sedFreq === null) {
    sedFreq = parsePercentual(
      aluno.presenca_atual ??
      aluno.presenca_anual ??
      aluno.presenca_26_06 ??
      aluno.presenca ??
      aluno.frequencia
    );
  }

  if (sedFaltas === null) {
    sedFaltas = parseFaltas(
      aluno.total_faltas ??
      aluno.faltas ??
      aluno.faltasTotalAno ??
      aluno.faltas_ano
    );
  }

  // 2. Extrair presença do Mapão (exatamente a média dos bimestres que constam no módulo Boletim do Dossiê)
  let mapaoFreq: number | null = null;
  let mapaoFaltas: number | null = null;
  let mapaoBimestre: string | null = null;

  let fn = aluno.fechamento_notas || aluno.fechamentos || aluno.notas || aluno.boletim || {};
  if (typeof fn === 'string') {
    try {
      fn = JSON.parse(fn);
    } catch {
      fn = {};
    }
  }

  if (fn && typeof fn === 'object') {
    // Bimestres padrão mapeados no fechamento/boletim (1B, 2B, 3B, 4B)
    const bimestresConfig = [
      { keys: ['1B', '1BIM', '1ºB', '1bim', '1', '1º'], label: '1ºB' },
      { keys: ['2B', '2BIM', '2ºB', '2bim', '2', '2º'], label: '2ºB' },
      { keys: ['3B', '3BIM', '3ºB', '3bim', '3', '3º'], label: '3ºB' },
      { keys: ['4B', '4BIM', '4ºB', '4bim', '4', '4º'], label: '4ºB' }
    ];

    const bimestresValidos: { label: string; freq: number; faltas: number }[] = [];

    for (const cfg of bimestresConfig) {
      let bData: any = null;
      for (const k of cfg.keys) {
        if (fn[k]) {
          bData = fn[k];
          break;
        }
      }

      if (bData && typeof bData === 'object') {
        // REGRA CRÍTICA: Não considerar a frequência do Mapão quando não há nenhum outro dado.
        // Isso significa que o estudante foi transferido após o fechamento do bimestre e não consta no Mapão.
        if (!temDadosReaisNoMapao(bData)) {
          continue;
        }

        // Campo oficial do fechamento: frequenciaBimestre (ex: "95,0%" ou "95%"),
        // com fallbacks para frequenciaTotalAno, frequencia, presenca, freq
        const freqRaw = bData.frequenciaBimestre ?? bData.frequenciaTotalAno ?? bData.frequencia ?? bData.presenca ?? bData.freq ?? bData.porcentagem;
        let freqVal = parsePercentual(freqRaw);

        // Fallback: calcular a partir do total de aulas e faltas do bimestre se a porcentagem não vier explícita
        if (freqVal === null && bData.totalAulasDadas && bData.totalAulasDadas > 0 && bData.totalFaltas !== undefined) {
          const f = parseFaltas(bData.totalFaltas) || 0;
          freqVal = Math.max(0, Math.min(100, Math.round((1 - (f / bData.totalAulasDadas)) * 1000) / 10));
        }

        const faltasRaw = bData.totalFaltas ?? bData.faltas ?? bData.faltasTotalAno;
        const faltasVal = parseFaltas(faltasRaw) || 0;

        if (freqVal !== null) {
          bimestresValidos.push({ label: cfg.label, freq: freqVal, faltas: faltasVal });
        }
      }
    }

    const bFinal = fn['FINAL'] || fn['final'] || fn['Final'] || fn['Conselho Final'] || fn['CONSELHO_FINAL'];

    // Se encontramos bimestres com presença no boletim, calculamos a MÉDIA
    if (bimestresValidos.length > 0) {
      const somaFreq = bimestresValidos.reduce((acc, curr) => acc + curr.freq, 0);
      mapaoFreq = Math.round((somaFreq / bimestresValidos.length) * 10) / 10;
      mapaoBimestre = bimestresValidos.length > 1
        ? `Média (${bimestresValidos.map(b => b.label).join(', ')})`
        : bimestresValidos[0].label;

      // Faltas: exatamente a lógica do Boletim do Dossiê:
      // se houver faltas acumuladas no bFinal, utiliza; senão, soma dos bimestres
      const faltasFinal = (bFinal && temDadosReaisNoMapao(bFinal)) ? parseFaltas(bFinal.totalFaltas ?? bFinal.faltasTotalAno ?? bFinal.faltas) : null;
      if (faltasFinal !== null && faltasFinal > 0) {
        mapaoFaltas = faltasFinal;
      } else {
        mapaoFaltas = bimestresValidos.reduce((acc, curr) => acc + curr.faltas, 0);
      }
    } else if (bFinal && typeof bFinal === 'object' && temDadosReaisNoMapao(bFinal)) {
      // Se não há 1B..4B mas há fechamento FINAL com dados reais
      const freqFinalRaw = bFinal.frequenciaBimestre ?? bFinal.frequenciaTotalAno ?? bFinal.frequencia ?? bFinal.presenca ?? bFinal.freq;
      const freqFinalVal = parsePercentual(freqFinalRaw);
      if (freqFinalVal !== null) {
        mapaoFreq = freqFinalVal;
        mapaoBimestre = 'Final';
        mapaoFaltas = parseFaltas(bFinal.totalFaltas ?? bFinal.faltasTotalAno ?? bFinal.faltas);
      }
    } else if (Object.keys(fn).length > 0) {
      // Varredura dinâmica para outras estruturas de chaves no fechamento
      const bimsDinamicos: { label: string; freq: number; faltas: number }[] = [];
      Object.entries(fn).forEach(([k, bData]: [string, any]) => {
        if (bData && typeof bData === 'object' && k !== 'FINAL' && k !== 'final') {
          // Ignorar se não possuir nenhum outro dado acadêmico no Mapão
          if (!temDadosReaisNoMapao(bData)) return;

          const freqRaw = bData.frequenciaBimestre ?? bData.frequenciaTotalAno ?? bData.frequencia ?? bData.presenca ?? bData.freq;
          const freqVal = parsePercentual(freqRaw);
          if (freqVal !== null) {
            bimsDinamicos.push({
              label: bData.bimestre ? `${bData.bimestre}ºB` : k,
              freq: freqVal,
              faltas: parseFaltas(bData.totalFaltas ?? bData.faltas) || 0
            });
          }
        }
      });

      if (bimsDinamicos.length > 0) {
        const soma = bimsDinamicos.reduce((acc, curr) => acc + curr.freq, 0);
        mapaoFreq = Math.round((soma / bimsDinamicos.length) * 10) / 10;
        mapaoBimestre = bimsDinamicos.length > 1
          ? `Média (${bimsDinamicos.map(b => b.label).join(', ')})`
          : bimsDinamicos[0].label;
        mapaoFaltas = bimsDinamicos.reduce((acc, curr) => acc + curr.faltas, 0);
      }
    }
  }

  // 3. Calcular Diferença e Classificação de Risco
  if (sedFreq === null && mapaoFreq === null) {
    return {
      sedFreq: null,
      sedFaltas,
      mapaoFreq: null,
      mapaoFaltas,
      mapaoBimestre,
      diff: null,
      status: 'sem_dados',
      mensagem: 'Sem dados de frequência da SED e do Mapão',
      ajusteManual,
      motivoAjuste,
      justificativaAjuste
    };
  }

  if (sedFreq === null) {
    return {
      sedFreq: null,
      sedFaltas,
      mapaoFreq,
      mapaoFaltas,
      mapaoBimestre,
      diff: null,
      status: 'sem_sed',
      mensagem: 'Presente no Mapão, porém sem carga recente da SED',
      ajusteManual,
      motivoAjuste,
      justificativaAjuste
    };
  }

  if (mapaoFreq === null) {
    return {
      sedFreq,
      sedFaltas,
      mapaoFreq: null,
      mapaoFaltas,
      mapaoBimestre,
      diff: null,
      status: 'sem_mapao',
      mensagem: 'Presença SED disponível; não consta no Mapão da escola (estudante transferido após o fechamento ou sem notas registradas)',
      ajusteManual,
      motivoAjuste,
      justificativaAjuste
    };
  }

  // Diferença: SED - Mapão
  // Ex: SED = 85%, Mapão = 70% -> diff = +15% (Atenção: SED muito mais alto que o fechamento real do professor)
  const diff = Math.round((sedFreq - mapaoFreq) * 10) / 10;
  const absDiff = Math.abs(diff);

  let status: AttendanceComparisonResult['status'] = 'alinhado';
  let mensagem = 'Presenças alinhadas entre SED e Mapão';

  if (absDiff >= 15) {
    status = 'divergente_critico';
    mensagem = diff > 0 
      ? `SED (${sedFreq}%) está +${absDiff}% superior ao Mapão (${mapaoFreq}%)`
      : `Mapão (${mapaoFreq}%) está +${absDiff}% superior ao SED (${sedFreq}%)`;
  } else if (absDiff >= 5) {
    status = 'divergente_alerta';
    mensagem = diff > 0 
      ? `SED (${sedFreq}%) diverge +${absDiff}% do Mapão (${mapaoFreq}%)`
      : `Mapão (${mapaoFreq}%) diverge +${absDiff}% do SED (${sedFreq}%)`;
  }

  return {
    sedFreq,
    sedFaltas,
    mapaoFreq,
    mapaoFaltas,
    mapaoBimestre,
    diff,
    status,
    mensagem,
    ajusteManual,
    motivoAjuste,
    justificativaAjuste
  };
}

// ============================================================================
// Auditoria de Bimestres / Mapão Não Exportado (Estudantes Transferidos)
// ============================================================================

export const BIMESTRES_MAPAO_CONFIG = [
  { key: '1B', label: '1ºB', nome: '1º Bimestre', aliases: ['1B', '1BIM', '1ºB', '1bim', '1', '1º'] },
  { key: '2B', label: '2ºB', nome: '2º Bimestre', aliases: ['2B', '2BIM', '2ºB', '2bim', '2', '2º'] },
  { key: '3B', label: '3ºB', nome: '3º Bimestre', aliases: ['3B', '3BIM', '3ºB', '3bim', '3', '3º'] },
  { key: '4B', label: '4ºB', nome: '4º Bimestre', aliases: ['4B', '4BIM', '4ºB', '4bim', '4', '4º'] },
];

export interface StatusBimestreAluno {
  bimestreKey: string;
  label: string;
  nome: string;
  exportado: boolean;
  motivo?: string;
  mediaGeral?: number | null;
  frequencia?: number | null;
  faltas?: number | null;
}

export interface AnaliseMapaoTransferidoResult {
  aluno: any;
  ra: string;
  nome: string;
  turma: string;
  tutor: string;
  comparison: AttendanceComparisonResult;
  bimestresStatus: StatusBimestreAluno[];
  bimestresExportados: string[]; // labels, ex: ['2ºB']
  bimestresFaltando: string[]; // labels, ex: ['1ºB']
  bimestresEsperados: string[]; // labels esperados
  temPendencia: boolean;
  motivoDiagnostico: string;
  isProvavelTransferido: boolean;
  bimestreSugeridoParaDigitacao: string; // '1B', '2B', etc.
}

/**
 * Analisa a integridade dos bimestres do Mapão para um estudante específico,
 * identificando bimestres não exportados, ausentes ou pendentes de fechamento
 * (comum em estudantes matriculados via transferência no meio do ano).
 */
export function analisarBimestresAluno(
  aluno: any,
  bimestresEsperadosKeys: string[],
  comparison?: AttendanceComparisonResult
): AnaliseMapaoTransferidoResult {
  const comp = comparison || compararFrequenciaAluno(aluno);
  const ra = String(aluno?.ra || aluno?.docId || aluno?.id || '-');
  const nome = String(aluno?.nome || 'Aluno Sem Nome');
  const turma = String(aluno?.turma || '-').toUpperCase();
  const tutor = String(aluno?.tutor_2026 || aluno?.tutor || 'Não atribuído');

  let fn = aluno?.fechamento_notas || aluno?.fechamentos || aluno?.notas || aluno?.boletim || {};
  if (typeof fn === 'string') {
    try {
      fn = JSON.parse(fn);
    } catch {
      fn = {};
    }
  }

  const bimestresStatus: StatusBimestreAluno[] = [];
  const bimestresExportados: string[] = [];
  const bimestresFaltando: string[] = [];

  // Avaliar os bimestres esperados para a turma/escola
  for (const cfg of BIMESTRES_MAPAO_CONFIG) {
    if (!bimestresEsperadosKeys.includes(cfg.key)) {
      continue;
    }

    let bData: any = null;
    for (const alias of cfg.aliases) {
      if (fn && fn[alias]) {
        bData = fn[alias];
        break;
      }
    }

    const temDados = temDadosReaisNoMapao(bData);
    if (temDados) {
      const mediaRaw = bData.mediaGeral !== undefined && bData.mediaGeral !== null && bData.mediaGeral !== '—' 
        ? Number(bData.mediaGeral) 
        : null;
      const freqRaw = bData.frequenciaBimestre ?? bData.frequenciaTotalAno ?? bData.frequencia ?? bData.presenca ?? bData.freq;
      const faltasRaw = bData.totalFaltas ?? bData.faltas ?? bData.faltasTotalAno;

      bimestresStatus.push({
        bimestreKey: cfg.key,
        label: cfg.label,
        nome: cfg.nome,
        exportado: true,
        mediaGeral: mediaRaw !== null && !isNaN(mediaRaw) ? Math.round(mediaRaw * 10) / 10 : null,
        frequencia: parsePercentual(freqRaw),
        faltas: parseFaltas(faltasRaw)
      });
      bimestresExportados.push(cfg.label);
    } else {
      let motivo = 'Não consta no Mapão da turma';
      if (bData && typeof bData === 'object') {
        const sit = String(bData.situacao || '').toUpperCase();
        if (sit.includes('TRANSF') || sit.includes('TRANSFER')) {
          motivo = 'Marcado como transferido no fechamento';
        } else if (sit.includes('NÃO CONSTA') || sit.includes('NAO CONSTA')) {
          motivo = 'Consta como "Não Consta" na planilha';
        } else if (sit.includes('CESSAD') || sit.includes('REMANEJ')) {
          motivo = 'Matrícula remanejada/cessada';
        } else {
          motivo = 'Sem notas ou menções lançadas';
        }
      }

      bimestresStatus.push({
        bimestreKey: cfg.key,
        label: cfg.label,
        nome: cfg.nome,
        exportado: false,
        motivo,
        mediaGeral: null,
        frequencia: null,
        faltas: null
      });
      bimestresFaltando.push(cfg.label);
    }
  }

  // Verificar se há indicação explícita ou padrão de estudante transferido
  const textoStatus = String(aluno?.situacao || aluno?.status_matricula || aluno?.historico || aluno?.observacoes || '').toUpperCase();
  const temFlagTransferido = textoStatus.includes('TRANSF') || textoStatus.includes('REMANEJ') || textoStatus.includes('MUDOU') || textoStatus.includes('VEIO');

  const semNenhumMapao = bimestresExportados.length === 0;
  const temPendencia = bimestresFaltando.length > 0 || comp.status === 'sem_mapao';
  const isProvavelTransferido = temFlagTransferido || semNenhumMapao || (bimestresExportados.length > 0 && bimestresFaltando.length > 0);

  // Diagnóstico pedagógico contextualizado
  let motivoDiagnostico = '';
  if (semNenhumMapao) {
    motivoDiagnostico = 'Sem nenhum Mapão exportado no ano letivo (apenas frequência SED — provável transferência escolar ou aguardando digitação de histórico)';
  } else if (bimestresExportados.includes('2ºB') && bimestresFaltando.includes('1ºB')) {
    motivoDiagnostico = 'Sem Mapão do 1º Bimestre — Provável transferência externa matriculado a partir do 2º Bimestre';
  } else if (bimestresExportados.includes('1ºB') && bimestresFaltando.includes('2ºB')) {
    motivoDiagnostico = 'Sem Mapão do 2º Bimestre — Transferência recente, remanejamento ou pendência de fechamento docente';
  } else if (bimestresFaltando.length > 0) {
    motivoDiagnostico = `Pendente nos bimestres: ${bimestresFaltando.join(', ')} (turma possui fechamento exportado)`;
  } else {
    motivoDiagnostico = 'Todos os bimestres disponíveis foram consolidados no Mapão';
  }

  const primeiroFaltando = bimestresStatus.find(b => !b.exportado);
  const bimestreSugeridoParaDigitacao = primeiroFaltando ? primeiroFaltando.bimestreKey : '1B';

  const labelsEsperados = BIMESTRES_MAPAO_CONFIG
    .filter(c => bimestresEsperadosKeys.includes(c.key))
    .map(c => c.label);

  return {
    aluno,
    ra,
    nome,
    turma,
    tutor,
    comparison: comp,
    bimestresStatus,
    bimestresExportados,
    bimestresFaltando,
    bimestresEsperados: labelsEsperados,
    temPendencia,
    motivoDiagnostico,
    isProvavelTransferido,
    bimestreSugeridoParaDigitacao
  };
}

export interface MetricaMapao {
  percentual: number | null;
  percentualStr: string;
  faltas: number | null;
  bimestres: string;
  situacao: 'REGULAR' | 'RISCO_REPROVA' | 'SEM_DADOS';
  situacaoLabel: string;
  descricao: string;
}

export interface MetricaSPTotal {
  percentual: number | null;
  percentualStr: string;
  data: string;
  evolucaoStr: string;
  situacao: 'REGULAR' | 'ATENCAO' | 'CRITICO' | 'SEM_DADOS';
  descricao: string;
}

export interface MetricaSalaDoFuturo {
  percentual: number | null;
  percentualStr: string;
  aulasDadas: number;
  presencas: number;
  faltas: number;
  tendenciaStatus: 'PAROU_DE_FALTAR' | 'CONTINUA_FALTANDO' | 'OSCILANTE' | '100_PRESENTE' | 'SEM_DADOS';
  tendenciaLabel: string;
  tendenciaDesc: string;
  badgeClass: string;
  diasSeguidosPresente: number;
  diasSeguidosFaltando: number;
  ultimaData: string;
  mesesCount: number;
  meses: Record<string, any>;
  descricao: string;
}

export interface TresMetricasFrequencia {
  mapao: MetricaMapao;
  sptotal: MetricaSPTotal;
  salaDoFuturo: MetricaSalaDoFuturo;
}

/**
 * Consolida e retorna as 3 Frequências Oficiais do Aluno:
 * 1. Mapão (Oficial que define reprova)
 * 2. SPTOTAL (Oficial do aluno presente atualizado semanalmente)
 * 3. Sala do Futuro (Detalhamento diário com aulas dadas e selo de evolução)
 */
export function obterTresMetricasFrequencia(aluno: any): TresMetricasFrequencia {
  if (!aluno) {
    return {
      mapao: {
        percentual: null,
        percentualStr: '—',
        faltas: null,
        bimestres: 'Sem dados',
        situacao: 'SEM_DADOS',
        situacaoLabel: 'Sem registro',
        descricao: 'Oficial que define reprova'
      },
      sptotal: {
        percentual: null,
        percentualStr: '—',
        data: '—',
        evolucaoStr: 'Sem histórico',
        situacao: 'SEM_DADOS',
        descricao: 'Oficial semanal (Aluno Presente)'
      },
      salaDoFuturo: {
        percentual: null,
        percentualStr: '—',
        aulasDadas: 0,
        presencas: 0,
        faltas: 0,
        tendenciaStatus: 'SEM_DADOS',
        tendenciaLabel: 'Sem dados diários',
        tendenciaDesc: 'Nenhum relatório diário da Sala do Futuro importado.',
        badgeClass: 'bg-slate-100 text-slate-600 border-slate-300',
        diasSeguidosPresente: 0,
        diasSeguidosFaltando: 0,
        ultimaData: '—',
        mesesCount: 0,
        meses: {},
        descricao: 'Detalhamento diário (sem atestados)'
      }
    };
  }

  // 1. MAPÃO (Oficial - Define Reprova)
  const comp = compararFrequenciaAluno(aluno);
  let mapaoPerc = comp.mapaoFreq;
  let mapaoFaltas = comp.mapaoFaltas;
  let mapaoBims = comp.mapaoBimestre || 'Sem dados';
  let mapaoSit: 'REGULAR' | 'RISCO_REPROVA' | 'SEM_DADOS' = 'SEM_DADOS';
  let mapaoSitLabel = 'Sem dados';

  if (mapaoPerc !== null) {
    if (mapaoPerc < 75) {
      mapaoSit = 'RISCO_REPROVA';
      mapaoSitLabel = 'Risco de Reprovação (<75%)';
    } else {
      mapaoSit = 'REGULAR';
      mapaoSitLabel = 'Regular (>=75%)';
    }
  }

  const mapao: MetricaMapao = {
    percentual: mapaoPerc,
    percentualStr: mapaoPerc !== null ? `${mapaoPerc}%` : '—',
    faltas: mapaoFaltas,
    bimestres: mapaoBims,
    situacao: mapaoSit,
    situacaoLabel: mapaoSitLabel,
    descricao: 'Oficial que define reprova'
  };

  // 2. SPTOTAL (Oficial Semanal - Aluno Presente)
  let sptotalPerc: number | null = null;
  let sptotalData = '—';
  let evolucaoStr = 'Estável';

  if (aluno.sptotal && typeof aluno.sptotal === 'object') {
    sptotalPerc = parsePercentual(aluno.sptotal.percentual ?? aluno.sptotal.valor);
    sptotalData = aluno.sptotal.data || '—';
  }

  if (sptotalPerc === null) {
    if (aluno.frequencia_atual && typeof aluno.frequencia_atual === 'object') {
      sptotalPerc = parsePercentual(aluno.frequencia_atual.valor ?? aluno.frequencia_atual.presenca);
      sptotalData = aluno.frequencia_atual.data || '—';
    } else if (aluno.presenca_anual) {
      sptotalPerc = parsePercentual(aluno.presenca_anual);
      sptotalData = aluno.ultima_atualizacao_freq ? String(aluno.ultima_atualizacao_freq).slice(0, 10) : 'Base SED';
    }
  }

  // Evolução em relação à penúltima planilha
  if (aluno.frequencia_anterior && typeof aluno.frequencia_anterior === 'object') {
    const antPerc = parsePercentual(aluno.frequencia_anterior.valor ?? aluno.frequencia_anterior.presenca);
    if (sptotalPerc !== null && antPerc !== null) {
      const diff = Math.round((sptotalPerc - antPerc) * 10) / 10;
      if (diff > 0) evolucaoStr = `▲ +${diff}% vs anterior`;
      else if (diff < 0) evolucaoStr = `▼ ${diff}% vs anterior`;
      else evolucaoStr = `= Sem alteração`;
    }
  }

  let sptotalSit: 'REGULAR' | 'ATENCAO' | 'CRITICO' | 'SEM_DADOS' = 'SEM_DADOS';
  if (sptotalPerc !== null) {
    if (sptotalPerc < 75) sptotalSit = 'CRITICO';
    else if (sptotalPerc < 85) sptotalSit = 'ATENCAO';
    else sptotalSit = 'REGULAR';
  }

  const sptotal: MetricaSPTotal = {
    percentual: sptotalPerc,
    percentualStr: sptotalPerc !== null ? `${sptotalPerc}%` : '—',
    data: sptotalData,
    evolucaoStr,
    situacao: sptotalSit,
    descricao: 'Oficial semanal (Aluno Presente)'
  };

  // 3. SALA DO FUTURO (Diário Detalhado & Selo de Evolução)
  let sf = aluno.sala_do_futuro;
  if (typeof sf === 'string') {
    try { sf = JSON.parse(sf); } catch { sf = null; }
  }

  let sfPerc: number | null = null;
  let sfAulas = 0;
  let sfPres = 0;
  let sfFaltas = 0;
  let sfStatus: 'PAROU_DE_FALTAR' | 'CONTINUA_FALTANDO' | 'OSCILANTE' | '100_PRESENTE' | 'SEM_DADOS' = 'SEM_DADOS';
  let sfLabel = 'Sem dados diários';
  let sfDesc = 'Nenhum relatório diário da Sala do Futuro importado.';
  let sfBadge = 'bg-slate-100 text-slate-600 border-slate-300';
  let sfDiasPresente = 0;
  let sfDiasFaltando = 0;
  let sfUltimaData = '—';
  let sfMeses: Record<string, any> = {};

  if (sf && typeof sf === 'object') {
    sfAulas = Number(sf.totalAulasDadas || 0);
    sfPres = Number(sf.totalPresencas || 0);
    sfFaltas = Number(sf.totalFaltas || (sfAulas - sfPres));
    sfPerc = sf.pctPresenca !== undefined ? Number(sf.pctPresenca) : (sfAulas > 0 ? Math.round((sfPres / sfAulas) * 1000) / 10 : null);
    sfStatus = sf.tendenciaStatus || (aluno.parou_de_faltar ? 'PAROU_DE_FALTAR' : (aluno.continua_faltando ? 'CONTINUA_FALTANDO' : 'OSCILANTE'));
    sfLabel = sf.tendenciaLabel || (sfStatus === 'PAROU_DE_FALTAR' ? '✓ Parou de Faltar' : (sfStatus === 'CONTINUA_FALTANDO' ? '⚠️ Continua Faltando' : (sfStatus === '100_PRESENTE' ? '⭐ 100% Assíduo' : '⚡ Oscilante')));
    sfDesc = sf.tendenciaDesc || '';
    sfDiasPresente = Number(sf.diasSeguidosPresente || 0);
    sfDiasFaltando = Number(sf.diasSeguidosFaltando || 0);
    sfUltimaData = sf.ultimaData || sf.mesMaisRecente || 'Recente';
    sfMeses = sf.meses || {};

    if (sfStatus === 'PAROU_DE_FALTAR') {
      sfBadge = 'bg-teal-100 text-teal-900 border-teal-300 font-black';
    } else if (sfStatus === 'CONTINUA_FALTANDO') {
      sfBadge = 'bg-rose-100 text-rose-900 border-rose-300 font-black';
    } else if (sfStatus === '100_PRESENTE') {
      sfBadge = 'bg-emerald-100 text-emerald-900 border-emerald-300 font-black';
    } else {
      sfBadge = 'bg-amber-100 text-amber-900 border-amber-300 font-bold';
    }
  } else if (aluno.historico_frequencia_diaria || aluno.aulas_dadas_apuradas || aluno.parou_de_faltar || aluno.continua_faltando) {
    // Fallback de campos legados
    sfAulas = Number(aluno.aulas_dadas_apuradas || 0);
    sfFaltas = Number(aluno.total_faltas || 0);
    sfPres = Math.max(0, sfAulas - sfFaltas);
    sfPerc = parsePercentual(aluno.frequencia_atual || aluno.presenca_anual);
    sfStatus = aluno.parou_de_faltar ? 'PAROU_DE_FALTAR' : (aluno.continua_faltando ? 'CONTINUA_FALTANDO' : (aluno.tendencia_frequencia_status || 'OSCILANTE'));
    sfLabel = sfStatus === 'PAROU_DE_FALTAR' ? '✓ Parou de Faltar' : (sfStatus === 'CONTINUA_FALTANDO' ? '⚠️ Continua Faltando' : (sfStatus === '100_PRESENTE' ? '⭐ 100% Assíduo' : '⚡ Oscilante'));
    sfDiasPresente = Number(aluno.dias_seguidos_presente || 0);
    sfDiasFaltando = Number(aluno.dias_seguidos_faltando || 0);
    sfUltimaData = 'Auditoria Recente';

    if (sfStatus === 'PAROU_DE_FALTAR') {
      sfBadge = 'bg-teal-100 text-teal-900 border-teal-300 font-black';
    } else if (sfStatus === 'CONTINUA_FALTANDO') {
      sfBadge = 'bg-rose-100 text-rose-900 border-rose-300 font-black';
    } else if (sfStatus === '100_PRESENTE') {
      sfBadge = 'bg-emerald-100 text-emerald-900 border-emerald-300 font-black';
    } else {
      sfBadge = 'bg-amber-100 text-amber-900 border-amber-300 font-bold';
    }
  }

  const salaDoFuturo: MetricaSalaDoFuturo = {
    percentual: sfPerc,
    percentualStr: sfPerc !== null ? `${sfPerc}%` : '—',
    aulasDadas: sfAulas,
    presencas: sfPres,
    faltas: sfFaltas,
    tendenciaStatus: sfStatus,
    tendenciaLabel: sfLabel,
    tendenciaDesc: sfDesc,
    badgeClass: sfBadge,
    diasSeguidosPresente: sfDiasPresente,
    diasSeguidosFaltando: sfDiasFaltando,
    ultimaData: sfUltimaData,
    mesesCount: Object.keys(sfMeses).length,
    meses: sfMeses,
    descricao: 'Detalhamento diário (sem atestados)'
  };

  return {
    mapao,
    sptotal,
    salaDoFuturo
  };
}

// Tornar disponível globalmente para módulos legados
if (typeof window !== 'undefined') {
  (window as any).compararFrequenciaAluno = compararFrequenciaAluno;
  (window as any).analisarBimestresAluno = analisarBimestresAluno;
  (window as any).obterTresMetricasFrequencia = obterTresMetricasFrequencia;
}

