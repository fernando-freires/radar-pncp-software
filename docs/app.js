(() => {
  const { normalizeText, BUILTIN_PRESETS } = window.SoftwareFilter;
  const { BRAZIL_UFS, MODALIDADES, searchEditais, fetchPurchaseDetails } = window.PNCPClient;
  const Storage = window.RadarStorage;

  const state = {
    presets: [],
    triageStatus: "all",
    page: 1,
    pageSize: 20,
    totalPages: 1,
    filteredAll: [],
    currentItems: [],
    detailsCache: new Map(),
    activeDrawerId: null,
    syncing: false,
  };

  const el = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatBRL(value) {
    if (value === null || value === undefined || Number.isNaN(Number(value)) || Number(value) === 0) {
      return null;
    }
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
      maximumFractionDigits: 0,
    }).format(Number(value));
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
    return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
  }

  function formatDateTime(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function daysUntil(dateStr) {
    if (!dateStr) return null;
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return null;
    const today = new Date();
    const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const targetDay = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((targetDay - startToday) / 86400000);
  }

  let toastTimer = null;
  function showToast(msg) {
    const box = el("toast");
    box.textContent = msg;
    box.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.add("hidden"), 3400);
  }

  function populateSelects() {
    const syncUf = el("syncUf");
    const filterUf = el("filterUf");
    syncUf.innerHTML = `<option value="">Todo o Brasil</option>`;
    filterUf.innerHTML = `<option value="">Todas</option>`;
    for (const uf of BRAZIL_UFS) {
      syncUf.insertAdjacentHTML("beforeend", `<option value="${uf}">${uf}</option>`);
      filterUf.insertAdjacentHTML("beforeend", `<option value="${uf}">${uf}</option>`);
    }

    const filterMod = el("filterModalidade");
    filterMod.innerHTML = `<option value="">Todas</option>`;
    for (const m of MODALIDADES) {
      filterMod.insertAdjacentHTML("beforeend", `<option value="${m.id}">${escapeHtml(m.name)}</option>`);
    }
  }

  function loadPresets(selectId = null) {
    state.presets = [...BUILTIN_PRESETS, ...Storage.getCustomPresets()];
    const sel = el("presetSelect");
    const current = selectId || sel.value || state.presets[0].id;
    sel.innerHTML = "";
    for (const p of state.presets) {
      const tag = p.builtin ? "" : " (Salvo)";
      sel.insertAdjacentHTML(
        "beforeend",
        `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${tag}</option>`
      );
    }
    sel.value = state.presets.some((p) => p.id === current) ? current : state.presets[0].id;
    applyPresetToForm(sel.value);
  }

  function applyPresetToForm(presetId) {
    const preset = state.presets.find((p) => p.id === presetId);
    if (!preset) return;
    el("presetDesc").textContent = preset.description || "";
    el("syncQueries").value = (preset.queries || []).join("\n");
    el("syncUf").value = (preset.ufs && preset.ufs[0]) || "";
    el("filterHideOffShelf").checked = Boolean(preset.hide_off_the_shelf);
    el("filterMinScore").value = String(preset.min_score ?? 20);
    el("minScoreLabel").textContent = String(preset.min_score ?? 20);
    el("deletePresetBtn").classList.toggle("hidden", Boolean(preset.builtin));
    syncQuickChipsUI();
  }

  function syncQuickChipsUI() {
    const currentCat = el("filterCategory").value;
    document.querySelectorAll("#quickChips .chip[data-cat]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.cat === currentCat);
    });
    el("chipHideOffShelf").classList.toggle("active", el("filterHideOffShelf").checked);
  }

  function updateActiveFilterBadge() {
    let count = 0;
    if (el("filterCategory").value !== "all") count++;
    if (el("filterUf").value) count++;
    if (el("filterEsfera").value) count++;
    if (el("filterModalidade").value) count++;
    if (Number(el("filterMinScore").value) > 0) count++;
    if (el("filterMinVal").value.trim()) count++;
    if (el("filterMaxVal").value.trim()) count++;
    if (el("filterInclude").value.trim()) count++;
    if (el("filterExclude").value.trim()) count++;
    if (el("filterHideOffShelf").checked) count++;

    const pill = el("activeFilterCount");
    pill.textContent = String(count);
    pill.classList.toggle("hidden", count === 0);
  }

  function filterAndSort() {
    const all = Storage.getTenders();
    const normSearch = normalizeText(el("filterSearch").value);
    const category = el("filterCategory").value;
    const uf = el("filterUf").value.toUpperCase();
    const esfera = normalizeText(el("filterEsfera").value);
    const modalidade = el("filterModalidade").value;
    const minScore = Number(el("filterMinScore").value) || 0;
    const minVal = el("filterMinVal").value.trim() ? Number(el("filterMinVal").value) : null;
    const maxVal = el("filterMaxVal").value.trim() ? Number(el("filterMaxVal").value) : null;
    const hideOffShelf = el("filterHideOffShelf").checked;
    const onlyOpen = el("filterOnlyOpen").checked;
    const hideDiscarded = el("filterHideDiscarded").checked;
    const incList = el("filterInclude").value.split(",").map(normalizeText).filter(Boolean);
    const excList = el("filterExclude").value.split(",").map(normalizeText).filter(Boolean);
    const sort = el("filterSort").value;

    const filtered = [];
    for (const rawItem of all) {
      const item = { ...rawItem, days_left: daysUntil(rawItem.data_encerramento) };

      if (state.triageStatus !== "all") {
        if (item.triage_status !== state.triageStatus) continue;
      } else if (hideDiscarded && item.triage_status === "descartado") {
        continue;
      }

      if (onlyOpen) {
        if (item.cancelado) continue;
        const sit = normalizeText(item.situacao_nome);
        if (["revogad", "anulad", "suspens", "cancelad"].some((w) => sit.includes(w))) continue;
        if (item.days_left !== null && item.days_left < 0) continue;
      }

      if (hideOffShelf && item.is_off_the_shelf) continue;
      if (category !== "all" && item.category !== category) continue;
      if (uf && (item.uf || "").toUpperCase() !== uf) continue;
      if (modalidade && String(item.modalidade_id || "") !== modalidade) continue;
      if (esfera && normalizeText(item.esfera_nome) !== esfera) continue;

      const val = item.valor_estimado;
      if (minVal !== null && (val === null || val === undefined || val < minVal)) continue;
      if (maxVal !== null && (val === null || val === undefined || val > maxVal)) continue;

      const haystack = normalizeText(
        [
          item.title,
          item.objeto,
          item.informacao_complementar,
          item.orgao_nome,
          item.municipio,
          item.pncp_id,
          (item.matched_tags || []).join(" "),
        ].join(" ")
      );

      if (excList.length && excList.some((term) => haystack.includes(term))) continue;

      let effectiveScore = Number(item.relevance_score) || 0;
      if (incList.length) {
        const hits = incList.filter((term) => haystack.includes(term));
        if (!hits.length) continue;
        effectiveScore = Math.min(100, effectiveScore + 15 * hits.length);
        item.relevance_score = effectiveScore;
      }

      if (effectiveScore < minScore) continue;

      if (normSearch) {
        const tokens = normSearch.split(" ").filter(Boolean);
        if (!tokens.every((tok) => haystack.includes(tok))) continue;
      }

      filtered.push(item);
    }

    if (sort === "publicacao_desc") {
      filtered.sort((a, b) => (b.data_publicacao || "").localeCompare(a.data_publicacao || ""));
    } else if (sort === "encerramento_asc") {
      filtered.sort((a, b) => {
        const ae = a.data_encerramento || "9999-12-31";
        const be = b.data_encerramento || "9999-12-31";
        return ae.localeCompare(be);
      });
    } else if (sort === "valor_desc") {
      filtered.sort((a, b) => (Number(b.valor_estimado) || -1) - (Number(a.valor_estimado) || -1));
    } else if (sort === "valor_asc") {
      filtered.sort((a, b) => {
        const av = Number(a.valor_estimado) || Number.MAX_SAFE_INTEGER;
        const bv = Number(b.valor_estimado) || Number.MAX_SAFE_INTEGER;
        return av - bv;
      });
    } else {
      filtered.sort((a, b) => {
        if ((b.relevance_score || 0) !== (a.relevance_score || 0)) {
          return (b.relevance_score || 0) - (a.relevance_score || 0);
        }
        return (b.data_publicacao || "").localeCompare(a.data_publicacao || "");
      });
    }

    return { all, filtered };
  }

  function scoreBadgeClass(score) {
    if (score >= 40) return "score-high";
    if (score >= 20) return "score-mid";
    return "score-low";
  }

  function deadlineBadge(daysLeft, dateStr) {
    if (!dateStr) return "";
    if (daysLeft === null) return `<span class="badge badge-neutral">Encerra: ${formatDate(dateStr)}</span>`;
    if (daysLeft < 0) return `<span class="badge badge-neutral">Encerrado</span>`;
    if (daysLeft === 0) return `<span class="badge badge-urgent">Encerra HOJE</span>`;
    if (daysLeft <= 3) return `<span class="badge badge-urgent">Encerra em ${daysLeft}d</span>`;
    if (daysLeft <= 7) return `<span class="badge badge-soon">Encerra em ${daysLeft}d</span>`;
    return `<span class="badge badge-neutral">Encerra em ${daysLeft}d</span>`;
  }

  function render() {
    syncQuickChipsUI();
    updateActiveFilterBadge();

    const { all, filtered } = filterAndSort();
    state.filteredAll = filtered;
    state.totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
    if (state.page > state.totalPages) state.page = state.totalPages;

    const start = (state.page - 1) * state.pageSize;
    state.currentItems = filtered.slice(start, start + state.pageSize);

    // KPIs
    const highRel = all.filter(
      (t) => t.relevance_score >= 30 && !t.is_off_the_shelf && t.triage_status !== "descartado"
    ).length;
    const tracked = all.filter((t) =>
      ["favorito", "analisando", "proposta"].includes(t.triage_status)
    ).length;
    const pageSum = state.currentItems.reduce((acc, it) => acc + (Number(it.valor_estimado) || 0), 0);

    el("kpiFiltered").textContent = String(filtered.length);
    el("kpiCachedSub").textContent = `${all.length} em cache`;
    el("kpiHighRel").textContent = String(highRel);
    el("kpiTracked").textContent = String(tracked);
    el("kpiValue").textContent = formatBRL(pageSum) || "R$ 0";
    el("applySidebarBtn").textContent = `Ver ${filtered.length} editais`;

    const lastSync = Storage.getLastSync();
    el("lastSyncText").textContent = lastSync
      ? `Atualizado: ${formatDateTime(lastSync.synced_at)}`
      : "Pronto para sincronizar com o PNCP";

    // Cards
    const container = el("tenderList");
    const pag = el("pagination");

    if (!state.currentItems.length) {
      pag.classList.add("hidden");
      container.innerHTML = !all.length
        ? `
          <div class="empty-state">
            <h3>Buscando licitações de software...</h3>
            <p>
              Toque abaixo para consultar editais abertos de desenvolvimento de software agora mesmo no PNCP.
            </p>
            <button class="btn btn-primary" id="firstSyncBtn">Buscar editais no PNCP</button>
          </div>
        `
        : `
          <div class="empty-state">
            <h3>Nenhum edital encontrado com estes filtros</h3>
            <p>
              Experimente reduzir a relevância mínima, mudar a categoria ou sincronizar com outros termos.
            </p>
            <button class="btn btn-secondary" id="emptyResetBtn">Limpar filtros</button>
          </div>
        `;
      const fBtn = el("firstSyncBtn");
      if (fBtn) fBtn.addEventListener("click", runSync);
      const rBtn = el("emptyResetBtn");
      if (rBtn) rBtn.addEventListener("click", resetFilters);
      return;
    }

    container.innerHTML = state.currentItems
      .map((item) => {
        const valFormatted = item.orcamento_sigiloso
          ? "Orçamento sigiloso"
          : formatBRL(item.valor_estimado) || "Valor não informado";

        const tagsHtml = (item.matched_tags || [])
          .map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`)
          .join("");

        const loc = [item.municipio, item.uf].filter(Boolean).join("/") || "Brasil";
        const favActive = item.triage_status === "favorito" ? "active-fav" : "";
        const anaActive = item.triage_status === "analisando" ? "active-ana" : "";
        const descActive = item.triage_status === "descartado" ? "active-desc" : "";

        const noteHtml = item.notes
          ? `<div class="note-preview">Nota: ${escapeHtml(item.notes)}</div>`
          : "";

        return `
          <article class="tender-card" data-id="${escapeHtml(item.pncp_id)}">
            <div class="card-top">
              <div class="badges-row">
                <span class="badge ${scoreBadgeClass(item.relevance_score)}">Score ${item.relevance_score}</span>
                <span class="badge cat-${escapeHtml(item.category)}">${escapeHtml(item.category_label)}</span>
              </div>

              <div class="triage-quick">
                <button class="triage-btn ${favActive}" data-action="triage" data-status="favorito" title="Favoritar">&#9733;</button>
                <button class="triage-btn ${anaActive}" data-action="triage" data-status="analisando" title="Marcar como Analisando"><span class="triage-btn-label">Analisar</span><span class="triage-btn-icon">&#9998;</span></button>
                <button class="triage-btn ${descActive}" data-action="triage" data-status="descartado" title="Descartar">&times;</button>
              </div>
            </div>

            <div class="card-sub-badges">
              <span class="badge badge-neutral">${escapeHtml(loc)}</span>
              ${deadlineBadge(item.days_left, item.data_encerramento)}
            </div>

            <div class="card-orgao">${escapeHtml(item.orgao_nome)}${item.modalidade_nome ? ` · ${escapeHtml(item.modalidade_nome)}` : ""}</div>
            <h3 class="card-title" data-action="open">${escapeHtml(item.title || item.pncp_id)}</h3>
            <p class="card-objeto" data-action="open">${escapeHtml(item.objeto || "Sem descrição.")}</p>

            ${tagsHtml ? `<div class="tags-row">${tagsHtml}</div>` : ""}
            ${noteHtml}

            <div class="card-footer">
              <div class="meta-inline">
                <span>Estimado: <strong>${escapeHtml(valFormatted)}</strong></span>
                <span>Pub.: <strong>${formatDate(item.data_publicacao)}</strong></span>
                ${item.srp ? `<span><strong>SRP</strong></span>` : ""}
              </div>
              <div class="card-actions">
                <button class="btn btn-primary btn-sm" data-action="open">Itens e PDFs</button>
                <a class="btn btn-secondary btn-sm" href="${escapeHtml(item.link_pncp)}" target="_blank" rel="noopener">Abrir PNCP</a>
                ${item.link_sistema_origem ? `<a class="btn btn-secondary btn-sm desktop-only" href="${escapeHtml(item.link_sistema_origem)}" target="_blank" rel="noopener">Disputa</a>` : ""}
              </div>
            </div>
          </article>
        `;
      })
      .join("");

    pag.classList.toggle("hidden", state.totalPages <= 1);
    el("pageInfo").textContent = `Página ${state.page} de ${state.totalPages} (${filtered.length})`;
    el("prevPageBtn").disabled = state.page <= 1;
    el("nextPageBtn").disabled = state.page >= state.totalPages;
  }

  async function runSync() {
    if (state.syncing) return;
    state.syncing = true;
    el("syncBtn").disabled = true;
    el("mobileSyncBtn").disabled = true;
    el("syncSideBtn").disabled = true;
    el("syncSpinner").classList.remove("hidden");
    el("mobileSyncSpinner").classList.remove("hidden");
    el("syncBtnLabel").textContent = "Buscando...";
    el("mobileSyncLabel").textContent = "Buscando...";

    const queries = el("syncQueries")
      .value.split(/\n|,/)
      .map((q) => q.trim())
      .filter(Boolean);

    const uf = el("syncUf").value;
    const status = el("syncStatus").value;
    const pagesPerQuery = Number(el("syncPages").value) || 1;
    const presetObj = state.presets.find((p) => p.id === el("presetSelect").value);

    const banner = el("syncBanner");
    banner.textContent = `Consultando API do PNCP (0/${queries.length || 1} termos)...`;
    banner.classList.remove("hidden");

    closeSidebar();

    try {
      const { items, meta } = await searchEditais({
        queries,
        status,
        uf,
        pagesPerQuery,
        pageSize: 40,
        onProgress: (done, total, uniqueCount) => {
          banner.textContent = `Consultando PNCP (${done}/${total} termos · ${uniqueCount} editais encontrados)...`;
        },
      });

      Storage.mergeTenders(items);
      Storage.setLastSync({
        synced_at: new Date().toISOString(),
        preset_name: presetObj ? presetObj.name : "Busca personalizada",
        unique_fetched: meta.unique_fetched,
      });

      const warn = meta.errors.length ? ` · ${meta.errors.length} aviso(s)` : "";
      const msg = `Sincronizado: ${meta.unique_fetched} editais processados${warn}.`;
      banner.textContent = msg;
      showToast(msg);
      state.page = 1;
      render();
    } catch (err) {
      banner.textContent = `Erro ao consultar PNCP: ${err.message}. Tente novamente em alguns segundos.`;
      showToast("Falha na conexão com o PNCP.");
    } finally {
      state.syncing = false;
      el("syncBtn").disabled = false;
      el("mobileSyncBtn").disabled = false;
      el("syncSideBtn").disabled = false;
      el("syncSpinner").classList.add("hidden");
      el("mobileSyncSpinner").classList.add("hidden");
      el("syncBtnLabel").textContent = "Sincronizar";
      el("mobileSyncLabel").textContent = "Sincronizar PNCP";
    }
  }

  function quickTriage(pncpId, targetStatus) {
    const item = state.currentItems.find((x) => x.pncp_id === pncpId);
    const nextStatus = item && item.triage_status === targetStatus ? "novo" : targetStatus;
    Storage.setTriage(pncpId, { status: nextStatus });
    showToast(`Marcado como "${nextStatus}".`);
    render();
  }

  async function openDrawer(pncpId, forceRefresh = false) {
    state.activeDrawerId = pncpId;
    const item = Storage.getTenders().find((x) => x.pncp_id === pncpId);
    if (!item) return;

    const drawer = el("detailDrawer");
    const backdrop = el("drawerBackdrop");
    drawer.classList.remove("hidden");
    backdrop.classList.remove("hidden");
    drawer.setAttribute("aria-hidden", "false");
    document.body.classList.add("no-scroll");

    el("drawerTitle").textContent = item.title || item.pncp_id;
    el("drawerOrgao").textContent = `${item.orgao_nome} · ${item.municipio || ""}/${item.uf || ""}`;
    el("drawerBadges").innerHTML = `
      <span class="badge ${scoreBadgeClass(item.relevance_score)}">Score ${item.relevance_score}</span>
      <span class="badge cat-${escapeHtml(item.category)}">${escapeHtml(item.category_label)}</span>
    `;

    let details = !forceRefresh ? state.detailsCache.get(pncpId) : null;
    if (!details) {
      renderDrawerBody(item, null, true);
      if (item.orgao_cnpj && item.ano && item.sequencial) {
        details = await fetchPurchaseDetails(item.orgao_cnpj, item.ano, item.sequencial);
        state.detailsCache.set(pncpId, details);
      } else {
        details = { arquivos: [], itens: [], errors: [] };
      }
    }

    if (state.activeDrawerId === pncpId) {
      renderDrawerBody(item, details, false);
    }
  }

  function renderDrawerBody(t, details, loading) {
    const valStr = t.orcamento_sigiloso
      ? "Orçamento sigiloso"
      : formatBRL(t.valor_estimado) || "Não informado";

    const statuses = [
      ["novo", "Novo"],
      ["favorito", "Favorito"],
      ["analisando", "Analisando"],
      ["proposta", "Proposta"],
      ["descartado", "Descartado"],
    ];

    let arquivosHtml = `<p class="subtitle">Carregando anexos oficiais do PNCP...</p>`;
    let itensHtml = `<p class="subtitle">Carregando itens da licitação...</p>`;
    let arqCount = "...";
    let itCount = "...";

    if (!loading && details) {
      arqCount = details.arquivos.length;
      itCount = details.itens.length;

      arquivosHtml = details.arquivos.length
        ? `<div class="doc-list">${details.arquivos
            .map(
              (doc) => `
            <div class="doc-item">
              <div class="doc-item-info">
                <strong>${escapeHtml(doc.titulo)}</strong>
                <div class="subtitle">${escapeHtml(doc.tipo || "Arquivo")} · ${formatDate(doc.data_publicacao)}</div>
              </div>
              <a class="btn btn-primary btn-sm" href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">Baixar</a>
            </div>
          `
            )
            .join("")}</div>`
        : `<p class="subtitle">Nenhum arquivo retornado pela API para esta compra.</p>`;

      itensHtml = details.itens.length
        ? `<div class="items-cards">${details.itens
            .map(
              (it) => `
            <div class="item-card">
              <div class="item-card-head">
                <span>Item #${escapeHtml(it.numero ?? "")} · ${escapeHtml(it.quantidade ?? "—")} ${escapeHtml(it.unidade_medida || "")}</span>
                <strong>${it.orcamento_sigiloso ? "Sigiloso" : escapeHtml(formatBRL(it.valor_total) || "—")}</strong>
              </div>
              <div><strong>${escapeHtml(it.descricao)}</strong></div>
              ${it.informacao_complementar ? `<div class="helper-text">${escapeHtml(it.informacao_complementar)}</div>` : ""}
            </div>
          `
            )
            .join("")}</div>`
        : `<p class="subtitle">Nenhum item detalhado retornado pela API.</p>`;
    }

    el("drawerBody").innerHTML = `
      <div class="card-actions">
        <a class="btn btn-primary btn-sm" href="${escapeHtml(t.link_pncp)}" target="_blank" rel="noopener">Abrir no PNCP</a>
        ${t.link_sistema_origem ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(t.link_sistema_origem)}" target="_blank" rel="noopener">Portal de Disputa</a>` : ""}
        <button class="btn btn-ghost btn-sm" id="refreshDetailsBtn">Atualizar anexos</button>
      </div>

      <div class="detail-section">
        <h3>Objeto da Contratação</h3>
        <p style="margin:0;font-size:0.9rem">${escapeHtml(t.objeto || "—")}</p>
        ${t.informacao_complementar ? `<p class="helper-text" style="margin-top:8px">${escapeHtml(t.informacao_complementar)}</p>` : ""}
      </div>

      <div class="detail-section">
        <h3>Triagem &amp; Anotações</h3>
        <div class="status-pills" id="drawerStatusPills">
          ${statuses
            .map(
              ([val, label]) => `
            <button type="button" class="status-pill ${t.triage_status === val ? "selected" : ""}" data-val="${val}">
              ${label}
            </button>
          `
            )
            .join("")}
        </div>
        <textarea id="drawerNotes" class="input textarea" rows="3" placeholder="Anotações: stack exigida, atestado de capacidade, prazo, margem...">${escapeHtml(t.notes || "")}</textarea>
        <div style="margin-top:8px;display:flex;justify-content:flex-end">
          <button id="saveNotesBtn" class="btn btn-primary btn-sm">Salvar anotações</button>
        </div>
      </div>

      <div class="detail-section">
        <h3>Arquivos e Editais (${arqCount})</h3>
        ${arquivosHtml}
      </div>

      <div class="detail-section">
        <h3>Itens da Licitação (${itCount})</h3>
        ${itensHtml}
      </div>

      <div class="detail-section">
        <h3>Dados Gerais</h3>
        <dl class="detail-grid">
          <div><dt>Valor estimado</dt><dd>${escapeHtml(valStr)}</dd></div>
          <div><dt>Modalidade</dt><dd>${escapeHtml(t.modalidade_nome || "—")}</dd></div>
          <div><dt>Modo de disputa</dt><dd>${escapeHtml(t.modo_disputa || "—")}</dd></div>
          <div><dt>Critério</dt><dd>${escapeHtml(t.criterio_julgamento || "—")}</dd></div>
          <div><dt>Publicação</dt><dd>${formatDateTime(t.data_publicacao)}</dd></div>
          <div><dt>Encerramento</dt><dd>${formatDateTime(t.data_encerramento)}</dd></div>
          <div><dt>Plataforma</dt><dd>${escapeHtml(t.usuario_nome || "—")}</dd></div>
          <div><dt>Controle PNCP</dt><dd>${escapeHtml(t.pncp_id)}</dd></div>
        </dl>
      </div>
    `;

    el("refreshDetailsBtn").addEventListener("click", () => openDrawer(t.pncp_id, true));

    let selectedStatus = t.triage_status || "novo";
    el("drawerStatusPills").addEventListener("click", (ev) => {
      const btn = ev.target.closest(".status-pill");
      if (!btn) return;
      selectedStatus = btn.dataset.val;
      document.querySelectorAll("#drawerStatusPills .status-pill").forEach((b) => {
        b.classList.toggle("selected", b.dataset.val === selectedStatus);
      });
      Storage.setTriage(t.pncp_id, { status: selectedStatus, notes: el("drawerNotes").value });
      showToast(`Status salvo: "${selectedStatus}".`);
      render();
    });

    el("saveNotesBtn").addEventListener("click", () => {
      Storage.setTriage(t.pncp_id, { status: selectedStatus, notes: el("drawerNotes").value });
      showToast("Anotações salvas.");
      render();
    });
  }

  function closeDrawer() {
    state.activeDrawerId = null;
    el("detailDrawer").classList.add("hidden");
    el("drawerBackdrop").classList.add("hidden");
    el("detailDrawer").setAttribute("aria-hidden", "true");
    document.body.classList.remove("no-scroll");
  }

  function openSidebar() {
    el("sidebarDrawer").classList.add("open");
    el("sidebarBackdrop").classList.remove("hidden");
    document.body.classList.add("no-scroll");
  }

  function closeSidebar() {
    el("sidebarDrawer").classList.remove("open");
    el("sidebarBackdrop").classList.add("hidden");
    document.body.classList.remove("no-scroll");
  }

  function resetFilters() {
    el("filterSearch").value = "";
    el("filterCategory").value = "all";
    el("filterUf").value = "";
    el("filterEsfera").value = "";
    el("filterModalidade").value = "";
    el("filterMinVal").value = "";
    el("filterMaxVal").value = "";
    el("filterInclude").value = "";
    el("filterExclude").value = "";
    el("filterMinScore").value = "0";
    el("minScoreLabel").textContent = "0";
    el("filterHideOffShelf").checked = false;
    el("filterOnlyOpen").checked = true;
    el("filterHideDiscarded").checked = true;
    state.page = 1;
    render();
  }

  function exportCsv() {
    const items = state.filteredAll;
    if (!items.length) {
      showToast("Nenhum edital filtrado para exportar.");
      return;
    }
    const headers = [
      "Score", "Categoria", "Triagem", "UF", "Município", "Órgão", "Modalidade",
      "Título", "Objeto", "Valor Estimado (R$)", "Publicação", "Encerramento",
      "Tags", "Anotações", "Link PNCP", "Link Origem", "Número Controle PNCP",
    ];
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [headers.map(esc).join(";")];
    for (const t of items) {
      rows.push(
        [
          t.relevance_score ?? 0,
          t.category_label,
          t.triage_status,
          t.uf,
          t.municipio,
          t.orgao_nome,
          t.modalidade_nome,
          t.title,
          t.objeto,
          t.valor_estimado !== null && t.valor_estimado !== undefined ? Number(t.valor_estimado).toFixed(2) : "",
          t.data_publicacao,
          t.data_encerramento,
          (t.matched_tags || []).join(", "),
          t.notes,
          t.link_pncp,
          t.link_sistema_origem,
          t.pncp_id,
        ]
          .map(esc)
          .join(";")
      );
    }

    const blob = new Blob(["\ufeff" + rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `licitacoes_software_pncp_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`CSV exportado (${items.length} editais).`);
  }

  let debounceTimer = null;
  function scheduleRender() {
    state.page = 1;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(render, 150);
  }

  function bindEvents() {
    el("syncBtn").addEventListener("click", runSync);
    el("mobileSyncBtn").addEventListener("click", runSync);
    el("syncSideBtn").addEventListener("click", runSync);
    el("mobileFilterBtn").addEventListener("click", openSidebar);
    el("closeSidebarBtn").addEventListener("click", closeSidebar);
    el("applySidebarBtn").addEventListener("click", closeSidebar);
    el("sidebarBackdrop").addEventListener("click", closeSidebar);

    el("presetSelect").addEventListener("change", (ev) => {
      applyPresetToForm(ev.target.value);
      state.page = 1;
      render();
    });

    el("deletePresetBtn").addEventListener("click", () => {
      const id = el("presetSelect").value;
      if (!id.startsWith("custom_")) return;
      Storage.deleteCustomPreset(id);
      showToast("Perfil excluído.");
      loadPresets();
      render();
    });

    const closeModal = () => el("presetModalBackdrop").classList.add("hidden");
    el("savePresetBtn").addEventListener("click", () => {
      el("presetModalBackdrop").classList.remove("hidden");
      el("presetNameInput").focus();
    });
    el("closeModalBtn").addEventListener("click", closeModal);
    el("cancelModalBtn").addEventListener("click", closeModal);

    el("presetForm").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const queries = el("syncQueries")
        .value.split(/\n|,/)
        .map((q) => q.trim())
        .filter(Boolean);
      if (!queries.length) {
        showToast("Informe ao menos um termo de busca.");
        return;
      }
      const name = el("presetNameInput").value.trim();
      const uf = el("syncUf").value;
      const id = `custom_${Date.now()}`;
      Storage.saveCustomPreset({
        id,
        name,
        description: el("presetDescInput").value.trim(),
        queries,
        ufs: uf ? [uf] : [],
        hide_off_the_shelf: el("filterHideOffShelf").checked,
        min_score: Number(el("filterMinScore").value) || 20,
      });
      el("presetForm").reset();
      closeModal();
      loadPresets(id);
      showToast("Perfil salvo neste dispositivo!");
    });

    // Quick chips
    el("quickChips").addEventListener("click", (ev) => {
      const catBtn = ev.target.closest(".chip[data-cat]");
      if (catBtn) {
        el("filterCategory").value = catBtn.dataset.cat;
        state.page = 1;
        render();
        return;
      }
      if (ev.target.closest("#chipHideOffShelf")) {
        el("filterHideOffShelf").checked = !el("filterHideOffShelf").checked;
        state.page = 1;
        render();
      }
    });

    // Filtros
    [
      "filterCategory",
      "filterUf",
      "filterEsfera",
      "filterModalidade",
      "filterHideOffShelf",
      "filterOnlyOpen",
      "filterHideDiscarded",
      "filterSort",
    ].forEach((id) =>
      el(id).addEventListener("change", () => {
        state.page = 1;
        render();
      })
    );

    ["filterSearch", "filterMinVal", "filterMaxVal", "filterInclude", "filterExclude"].forEach((id) =>
      el(id).addEventListener("input", scheduleRender)
    );

    el("filterMinScore").addEventListener("input", (ev) => {
      el("minScoreLabel").textContent = ev.target.value;
      scheduleRender();
    });

    el("resetFiltersBtn").addEventListener("click", resetFilters);

    // Abas triagem
    el("triageTabs").addEventListener("click", (ev) => {
      const btn = ev.target.closest(".tab");
      if (!btn) return;
      state.triageStatus = btn.dataset.status;
      document.querySelectorAll("#triageTabs .tab").forEach((t) => t.classList.remove("active"));
      btn.classList.add("active");
      state.page = 1;
      render();
    });

    // Cards
    el("tenderList").addEventListener("click", (ev) => {
      const card = ev.target.closest(".tender-card");
      if (!card) return;
      const pncpId = card.dataset.id;

      const triageBtn = ev.target.closest("[data-action='triage']");
      if (triageBtn) {
        quickTriage(pncpId, triageBtn.dataset.status);
        return;
      }

      if (ev.target.closest("[data-action='open']")) {
        openDrawer(pncpId);
      }
    });

    el("closeDrawerBtn").addEventListener("click", closeDrawer);
    el("drawerBackdrop").addEventListener("click", closeDrawer);
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") {
        closeDrawer();
        closeSidebar();
        closeModal();
      }
    });

    el("prevPageBtn").addEventListener("click", () => {
      if (state.page > 1) {
        state.page -= 1;
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
    el("nextPageBtn").addEventListener("click", () => {
      if (state.page < state.totalPages) {
        state.page += 1;
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });

    el("exportBtn").addEventListener("click", exportCsv);
    el("exportCsvMobileBtn").addEventListener("click", exportCsv);

    el("exportBackupBtn").addEventListener("click", () => {
      const data = Storage.exportBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `radar_pncp_backup_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("Backup JSON exportado.");
    });

    el("importBackupInput").addEventListener("change", async (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        Storage.importBackup(JSON.parse(text));
        loadPresets();
        render();
        showToast("Backup restaurado com sucesso!");
      } catch {
        showToast("Arquivo de backup inválido.");
      } finally {
        ev.target.value = "";
      }
    });

    // Tema
    const applyTheme = (theme) => {
      document.body.classList.toggle("light", theme === "light");
      el("themeIcon").innerHTML = theme === "light" ? "&#9728;" : "&#9789;";
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute("content", theme === "light" ? "#ffffff" : "#0b1020");
    };
    applyTheme(Storage.getTheme());
    el("themeBtn").addEventListener("click", () => {
      const next = document.body.classList.contains("light") ? "dark" : "light";
      Storage.setTheme(next);
      applyTheme(next);
    });
  }

  async function bootstrap() {
    populateSelects();
    loadPresets();
    bindEvents();
    render();

    // Na primeira abertura (cache vazio), sincroniza automaticamente para já exibir editais
    if (!Storage.getTenders().length) {
      await runSync();
    }
  }

  bootstrap();
})();
