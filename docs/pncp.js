/* Cliente direto do navegador para a API pública do PNCP (CORS habilitado) */

window.PNCPClient = (() => {
  const SEARCH_URL = "https://pncp.gov.br/api/search/";
  const API_BASE = "https://pncp.gov.br/api/pncp/v1";
  const PUBLIC_EDITAL_BASE = "https://pncp.gov.br/app/editais";

  const BRAZIL_UFS = [
    "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO",
    "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
    "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
  ];

  const MODALIDADES = [
    { id: "6", name: "Pregão - Eletrônico" },
    { id: "8", name: "Dispensa" },
    { id: "4", name: "Concorrência - Eletrônica" },
    { id: "9", name: "Inexigibilidade" },
    { id: "7", name: "Pregão - Presencial" },
    { id: "5", name: "Concorrência - Presencial" },
    { id: "12", name: "Credenciamento" },
    { id: "2", name: "Diálogo Competitivo" },
    { id: "3", name: "Concurso" },
  ];

  function safeStr(val) {
    if (val === null || val === undefined) return "";
    if (Array.isArray(val)) return val.filter((v) => v !== null && v !== undefined).join(", ").trim();
    return String(val).trim();
  }

  function safeNum(val) {
    if (val === null || val === undefined || val === "") return null;
    const n = Number(val);
    return Number.isNaN(n) ? null : n;
  }

  function parseIds(raw) {
    let cnpj = safeStr(raw.orgao_cnpj);
    let ano = safeStr(raw.ano);
    let seq = safeStr(raw.numero_sequencial);
    if (cnpj && ano && seq) return { cnpj, ano, seq };
    const parts = safeStr(raw.item_url).split("/").filter(Boolean);
    if (parts.length >= 4 && parts[0] === "compras") {
      return { cnpj: parts[1], ano: parts[2], seq: parts[3] };
    }
    return { cnpj, ano, seq };
  }

  function normalizeItem(raw, matchedQuery) {
    const { cnpj, ano, seq } = parseIds(raw);
    let pncpId = safeStr(raw.numero_controle_pncp) || safeStr(raw.id);
    if (!pncpId && cnpj && ano && seq) {
      pncpId = `${cnpj}-1-${seq.padStart(6, "0")}/${ano}`;
    }

    const linkPncp =
      cnpj && ano && seq
        ? `${PUBLIC_EDITAL_BASE}/${cnpj}/${ano}/${seq}`
        : "https://pncp.gov.br/app/editais?pagina=1";

    const dataInicio =
      safeStr(raw.data_inicio_recebimento_propostas) || safeStr(raw.data_inicio_vigencia);
    const dataFim =
      safeStr(raw.data_fim_recebimento_propostas) || safeStr(raw.data_fim_vigencia);

    const objeto = safeStr(raw.description);
    const infoComp = safeStr(raw.informacao_complementar);
    const analysis = window.SoftwareFilter.analyzeTender(objeto, infoComp);

    return {
      pncp_id: pncpId,
      title: safeStr(raw.title),
      objeto,
      informacao_complementar: infoComp,
      orgao_cnpj: cnpj,
      orgao_nome: safeStr(raw.orgao_nome),
      unidade_nome: safeStr(raw.unidade_nome),
      esfera_nome: safeStr(raw.esfera_nome),
      uf: safeStr(raw.uf).toUpperCase(),
      municipio: safeStr(raw.municipio_nome),
      ano,
      sequencial: seq,
      modalidade_id: safeStr(raw.modalidade_licitacao_id),
      modalidade_nome: safeStr(raw.modalidade_licitacao_nome),
      modo_disputa: safeStr(raw.modo_disputa_nome),
      situacao_nome: safeStr(raw.situacao_nome),
      cancelado: Boolean(raw.cancelado),
      srp: Boolean(raw.srp),
      orcamento_sigiloso: Boolean(raw.indicador_orcamento_sigiloso),
      valor_estimado: safeNum(raw.valor_total_estimado),
      criterio_julgamento: safeStr(raw.criterio_julgamento_nome),
      data_publicacao: safeStr(raw.data_publicacao_pncp),
      data_abertura: dataInicio,
      data_encerramento: dataFim,
      usuario_nome: safeStr(raw.usuario_nome),
      link_pncp: linkPncp,
      link_sistema_origem: safeStr(raw.link_sistema_origem),
      matched_queries: [matchedQuery],
      ...analysis,
      synced_at: new Date().toISOString(),
    };
  }

  async function fetchJson(url, retries = 2) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(url, {
          method: "GET",
          headers: { Accept: "application/json" },
        });
        if (res.status === 204) return [];
        if (res.status === 429 && attempt < retries) {
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
          continue;
        }
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return await res.json();
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        }
      }
    }
    throw lastErr || new Error("Erro de rede");
  }

  async function searchEditais({
    queries = [],
    status = "recebendo_proposta",
    uf = "",
    pagesPerQuery = 1,
    pageSize = 40,
    onProgress = null,
  }) {
    const cleanQueries = queries.map((q) => q.trim()).filter(Boolean);
    const list = cleanQueries.length ? cleanQueries : ["desenvolvimento de software"];
    const dedup = new Map();
    const errors = [];
    let rawFetched = 0;
    let doneQueries = 0;

    const concurrency = 3;
    let index = 0;

    async function worker() {
      while (index < list.length) {
        const q = list[index++];
        for (let page = 1; page <= pagesPerQuery; page++) {
          const params = new URLSearchParams({
            tipos_documento: "edital",
            ordenacao: "-data",
            pagina: String(page),
            tam_pagina: String(pageSize),
            status,
            q,
          });
          if (uf) params.set("ufs", uf.toUpperCase());

          try {
            const payload = await fetchJson(`${SEARCH_URL}?${params.toString()}`);
            const items = payload && Array.isArray(payload.items) ? payload.items : [];
            if (!items.length) break;
            rawFetched += items.length;

            for (const raw of items) {
              const norm = normalizeItem(raw, q);
              if (uf && norm.uf && norm.uf !== uf.toUpperCase()) continue;
              if (dedup.has(norm.pncp_id)) {
                const existing = dedup.get(norm.pncp_id);
                if (!existing.matched_queries.includes(q)) {
                  existing.matched_queries.push(q);
                }
              } else {
                dedup.set(norm.pncp_id, norm);
              }
            }

            const totalForQ = (payload && Number(payload.total)) || 0;
            if (page * pageSize >= totalForQ) break;
          } catch (err) {
            errors.push(`"${q}" (pág. ${page}): ${err.message}`);
            break;
          }
        }
        doneQueries += 1;
        if (onProgress) onProgress(doneQueries, list.length, dedup.size);
      }
    }

    await Promise.all(Array.from({ length: Math.min(concurrency, list.length) }, worker));

    return {
      items: Array.from(dedup.values()),
      meta: {
        queries_executed: list,
        raw_fetched: rawFetched,
        unique_fetched: dedup.size,
        errors,
      },
    };
  }

  async function fetchPurchaseDetails(cnpj, ano, sequencial) {
    const arquivosUrl = `${API_BASE}/orgaos/${cnpj}/compras/${ano}/${sequencial}/arquivos`;
    const itensUrl = `${API_BASE}/orgaos/${cnpj}/compras/${ano}/${sequencial}/itens?pagina=1&tamanhoPagina=100`;

    const [arqRes, itensRes] = await Promise.allSettled([
      fetchJson(arquivosUrl),
      fetchJson(itensUrl),
    ]);

    const arquivos = [];
    if (arqRes.status === "fulfilled" && Array.isArray(arqRes.value)) {
      for (const doc of arqRes.value) {
        if (!doc || doc.statusAtivo === false) continue;
        arquivos.push({
          titulo: safeStr(doc.titulo) || "Documento",
          tipo: safeStr(doc.tipoDocumentoNome || doc.tipoDocumentoDescricao),
          url: safeStr(doc.url || doc.uri),
          data_publicacao: safeStr(doc.dataPublicacaoPncp),
        });
      }
    }

    const itens = [];
    if (itensRes.status === "fulfilled" && Array.isArray(itensRes.value)) {
      for (const it of itensRes.value) {
        if (!it) continue;
        itens.push({
          numero: it.numeroItem,
          descricao: safeStr(it.descricao),
          informacao_complementar: safeStr(it.informacaoComplementar),
          tipo: safeStr(it.materialOuServicoNome),
          quantidade: safeNum(it.quantidade),
          unidade_medida: safeStr(it.unidadeMedida),
          valor_unitario: safeNum(it.valorUnitarioEstimado),
          valor_total: safeNum(it.valorTotal),
          orcamento_sigiloso: Boolean(it.orcamentoSigiloso),
        });
      }
    }

    const errors = [];
    if (arqRes.status === "rejected") errors.push(`Arquivos: ${arqRes.reason.message}`);
    if (itensRes.status === "rejected") errors.push(`Itens: ${itensRes.reason.message}`);

    return { arquivos, itens, errors };
  }

  return {
    BRAZIL_UFS,
    MODALIDADES,
    searchEditais,
    fetchPurchaseDetails,
  };
})();
