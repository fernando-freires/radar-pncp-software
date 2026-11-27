const state = {
  presets: [],
  ufs: [],
  modalidades: [],
  triageStatus: "all",
  page: 1,
  pageSize: 25,
  totalPages: 1,
  currentItems: [],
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
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatDateTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

let toastTimer = null;
function showToast(msg) {
  const box = el("toast");
  box.textContent = msg;
  box.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.add("hidden"), 3600);
}

function getFilterParams(includePagination = true) {
  const params = new URLSearchParams();
  const search = el("filterSearch").value.trim();
  const category = el("filterCategory").value;
  const uf = el("filterUf").value;
  const modalidade = el("filterModalidade").value;
  const esfera = el("filterEsfera").value;
  const minScore = el("filterMinScore").value;
  const minVal = el("filterMinVal").value.trim();
  const maxVal = el("filterMaxVal").value.trim();
  const includeTerms = el("filterInclude").value.trim();
  const excludeTerms = el("filterExclude").value.trim();
  const sort = el("filterSort").value;

  if (search) params.set("search", search);
  if (category) params.set("category", category);
  if (uf) params.set("uf", uf);
  if (modalidade) params.set("modalidade", modalidade);
  if (esfera) params.set("esfera", esfera);
  if (minScore) params.set("min_score", minScore);
  if (minVal) params.set("min_valor", minVal);
  if (maxVal) params.set("max_valor", maxVal);
  if (includeTerms) params.set("include_terms", includeTerms);
  if (excludeTerms) params.set("exclude_terms", excludeTerms);
  params.set("hide_off_the_shelf", String(el("filterHideOffShelf").checked));
  params.set("hide_discarded", String(el("filterHideDiscarded").checked));
  params.set("only_open", String(el("filterOnlyOpen").checked));
  params.set("triage_status", state.triageStatus);
  params.set("sort", sort);

  if (includePagination) {
    params.set("page", String(state.page));
    params.set("page_size", String(state.pageSize));
  }
  return params;
}

function updateStatsUI(stats, filteredTotal, visibleItems) {
  if (stats) {
    el("kpiCachedSub").textContent = `${stats.total_cached} no banco local`;
    el("kpiHighRel").textContent = String(stats.high_relevance);
    el("kpiTracked").textContent = String(stats.tracked_count);

    if (stats.last_sync) {
      el("lastSyncText").textContent =
        `Última sincronização: ${formatDateTime(stats.last_sync.synced_at)} · ${stats.last_sync.preset_name}`;
    } else {
      el("lastSyncText").textContent = "Nenhuma sincronização realizada ainda";
    }
  }
  if (filteredTotal !== undefined) {
    el("kpiFiltered").textContent = String(filteredTotal);
  }
  if (visibleItems) {
    const sum = visibleItems.reduce((acc, item) => acc + (Number(item.valor_estimado) || 0), 0);
    el("kpiValue").textContent = formatBRL(sum) || "R$ 0";
  }
}

function populateSelects() {
  const syncUf = el("syncUf");
  const filterUf = el("filterUf");
  syncUf.innerHTML = `<option value="">Todo o Brasil</option>`;
  filterUf.innerHTML = `<option value="">Todas</option>`;
  for (const uf of state.ufs) {
    syncUf.insertAdjacentHTML("beforeend", `<option value="${uf}">${uf}</option>`);
    filterUf.insertAdjacentHTML("beforeend", `<option value="${uf}">${uf}</option>`);
  }

  const filterMod = el("filterModalidade");
  filterMod.innerHTML = `<option value="">Todas</option>`;
  for (const m of state.modalidades) {
    filterMod.insertAdjacentHTML("beforeend", `<option value="${m.id}">${escapeHtml(m.name)}</option>`);
  }
}

function renderPresetsSelect(selectedId = null) {
  const sel = el("presetSelect");
  const current = selectedId || sel.value || (state.presets[0] && state.presets[0].id);
  sel.innerHTML = "";
  for (const p of state.presets) {
    const tag = p.builtin ? "" : " (Salvo)";
    sel.insertAdjacentHTML(
      "beforeend",
      `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}${tag}</option>`
    );
  }
  if (current) sel.value = current;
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
}

function scoreBadgeClass(score) {
  if (score >= 40) return "score-high";
  if (score >= 20) return "score-mid";
  return "score-low";
}

function deadlineBadge(daysLeft, dateStr) {
  if (!dateStr) return "";
  if (daysLeft === null || daysLeft === undefined) {
    return `<span class="badge badge-neutral">Encerra: ${formatDate(dateStr)}</span>`;
  }
  if (daysLeft < 0) {
    return `<span class="badge badge-neutral">Encerrado (${formatDate(dateStr)})</span>`;
  }
  if (daysLeft === 0) {
    return `<span class="badge badge-urgent">Encerra HOJE</span>`;
  }
  if (daysLeft <= 3) {
    return `<span class="badge badge-urgent">Encerra em ${daysLeft}d</span>`;
  }
  if (daysLeft <= 7) {
    return `<span class="badge badge-soon">Encerra em ${daysLeft}d</span>`;
  }
  return `<span class="badge badge-neutral">Encerra em ${daysLeft}d (${formatDate(dateStr)})</span>`;
}

function renderTenders(items, total) {
  const container = el("tenderList");
  const pag = el("pagination");

  if (!items.length) {
    pag.classList.add("hidden");
    const isDbEmpty = el("kpiCachedSub").textContent.startsWith("0 ");
    container.innerHTML = isDbEmpty
      ? `
        <div class="empty-state">
          <h3>Bem-vindo ao Radar PNCP Software</h3>
          <p>
            Clique abaixo para buscar licitações de desenvolvimento de software abertas agora no PNCP.
            Elas serão classificadas automaticamente por aderência e salvas no seu banco local.
          </p>
          <button class="btn btn-primary" id="firstSyncBtn">Buscar licitações de software agora</button>
        </div>
      `
      : `
        <div class="empty-state">
          <h3>Nenhuma licitação encontrada com os filtros atuais</h3>
          <p>
            Tente reduzir a relevância mínima, desmarcar algum filtro lateral ou fazer uma nova sincronização com outros termos.
          </p>
          <button class="btn btn-secondary" id="emptyResetBtn">Limpar filtros instantâneos</button>
        </div>
      `;

    const firstBtn = el("firstSyncBtn");
    if (firstBtn) firstBtn.addEventListener("click", runSync);
    const resetBtn = el("emptyResetBtn");
    if (resetBtn) resetBtn.addEventListener("click", resetFilters);
    return;
  }

  container.innerHTML = items
    .map((item) => {
      const valFormatted = item.orcamento_sigiloso
        ? "Orçamento sigiloso"
        : formatBRL(item.valor_estimado) || "Valor não informado";

      const tagsHtml = (item.matched_tags || [])
        .map((t) => `<span class="tag-chip">${escapeHtml(t)}</span>`)
        .join("");

      const loc = [item.municipio, item.uf].filter(Boolean).join(" / ") || "Brasil";
      const favActive = item.triage_status === "favorito" ? "active-fav" : "";
      const anaActive = item.triage_status === "analisando" ? "active-ana" : "";
      const descActive = item.triage_status === "descartado" ? "active-desc" : "";

      const noteHtml = item.notes
        ? `<div class="note-preview">Nota: ${escapeHtml(item.notes)}</div>`
        : "";

      const origemBtn = item.link_sistema_origem
        ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(item.link_sistema_origem)}" target="_blank" rel="noopener">Portal de Origem</a>`
        : "";

      return `
        <article class="tender-card" data-id="${escapeHtml(item.pncp_id)}">
          <div class="card-top">
            <div class="badges-row">
              <span class="badge ${scoreBadgeClass(item.relevance_score)}">Score ${item.relevance_score}</span>
              <span class="badge cat-${escapeHtml(item.category)}">${escapeHtml(item.category_label)}</span>
              <span class="badge badge-neutral">${escapeHtml(loc)}</span>
              ${item.modalidade_nome ? `<span class="badge badge-neutral">${escapeHtml(item.modalidade_nome)}</span>` : ""}
              ${deadlineBadge(item.days_left, item.data_encerramento)}
            </div>

            <div class="triage-quick">
              <button class="triage-btn ${favActive}" data-action="triage" data-status="favorito" title="Favoritar">&#9733;</button>
              <button class="triage-btn ${anaActive}" data-action="triage" data-status="analisando" title="Marcar como Analisando">Analisar</button>
              <button class="triage-btn ${descActive}" data-action="triage" data-status="descartado" title="Descartar">&times;</button>
            </div>
          </div>

          <div class="card-orgao">${escapeHtml(item.orgao_nome)}${item.esfera_nome ? ` · ${escapeHtml(item.esfera_nome)}` : ""}</div>
          <h3 class="card-title" data-action="open">${escapeHtml(item.title || item.pncp_id)}</h3>
          <p class="card-objeto">${escapeHtml(item.objeto || "Sem descrição do objeto.")}</p>

          ${tagsHtml ? `<div class="tags-row">${tagsHtml}</div>` : ""}
          ${noteHtml}

          <div class="card-footer">
            <div class="meta-inline">
              <span>Estimado: <strong>${escapeHtml(valFormatted)}</strong></span>
              <span>Publicado: <strong>${formatDate(item.data_publicacao)}</strong></span>
              ${item.srp ? `<span><strong>Registro de Preço (SRP)</strong></span>` : ""}
            </div>
            <div class="card-actions">
              <button class="btn btn-primary btn-sm" data-action="open">Ver Itens e Editais</button>
              <a class="btn btn-secondary btn-sm" href="${escapeHtml(item.link_pncp)}" target="_blank" rel="noopener">Abrir no PNCP</a>
              ${origemBtn}
            </div>
          </div>
        </article>
      `;
    })
    .join("");

  pag.classList.toggle("hidden", state.totalPages <= 1);
  el("pageInfo").textContent = `Página ${state.page} de ${state.totalPages} (${total} editais)`;
  el("prevPageBtn").disabled = state.page <= 1;
  el("nextPageBtn").disabled = state.page >= state.totalPages;
}

async function loadTenders() {
  const params = getFilterParams(true);
  try {
    const res = await fetch(`/api/tenders?${params.toString()}`);
    if (!res.ok) throw new Error("Falha ao carregar licitações");
    const data = await res.json();
    state.currentItems = data.items || [];
    state.totalPages = data.total_pages || 1;
    updateStatsUI(data.stats, data.total, state.currentItems);
    renderTenders(state.currentItems, data.total);
  } catch (err) {
    console.error(err);
    showToast("Erro ao consultar o banco local.");
  }
}

async function runSync() {
  if (state.syncing) return;
  state.syncing = true;
  el("syncBtn").disabled = true;
  el("syncSideBtn").disabled = true;
  el("syncSpinner").classList.remove("hidden");
  el("syncBtnLabel").textContent = "Sincronizando...";

  const queries = el("syncQueries")
    .value.split(/\n|,/)
    .map((q) => q.trim())
    .filter(Boolean);

  const uf = el("syncUf").value;
  const payload = {
    preset_id: el("presetSelect").value || null,
    queries,
    status: el("syncStatus").value,
    ufs: uf ? [uf] : [],
    pages_per_query: Number(el("syncPages").value) || 2,
    page_size: 50,
  };

  const banner = el("syncBanner");
  banner.textContent = `Consultando API do PNCP para ${queries.length} termo(s)... aguarde alguns segundos.`;
  banner.classList.remove("hidden");

  try {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Falha na sincronização");

    const errCount = (data.meta && data.meta.errors && data.meta.errors.length) || 0;
    const msg = `Sincronização concluída: ${data.meta.unique_fetched} editais únicos processados (${data.meta.raw_fetched} brutos)${errCount ? ` · ${errCount} aviso(s)` : ""}.`;
    banner.textContent = msg;
    showToast(msg);
    state.page = 1;
    await loadTenders();
  } catch (err) {
    console.error(err);
    banner.textContent = `Erro ao sincronizar com o PNCP: ${err.message}`;
    showToast("Erro ao conectar com a API do PNCP.");
  } finally {
    state.syncing = false;
    el("syncBtn").disabled = false;
    el("syncSideBtn").disabled = false;
    el("syncSpinner").classList.add("hidden");
    el("syncBtnLabel").textContent = "Sincronizar PNCP";
  }
}

async function quickTriage(pncpId, targetStatus) {
  const item = state.currentItems.find((x) => x.pncp_id === pncpId);
  const nextStatus = item && item.triage_status === targetStatus ? "novo" : targetStatus;
  try {
    const res = await fetch("/api/tender/triage", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pncp_id: pncpId, triage_status: nextStatus }),
    });
    if (!res.ok) throw new Error("Falha ao atualizar triagem");
    showToast(`Status atualizado para "${nextStatus}".`);
    await loadTenders();
  } catch (err) {
    showToast("Não foi possível atualizar a triagem.");
  }
}

async function openDrawer(pncpId, forceRefresh = false) {
  state.activeDrawerId = pncpId;
  const drawer = el("detailDrawer");
  const backdrop = el("drawerBackdrop");
  const body = el("drawerBody");

  drawer.classList.remove("hidden");
  backdrop.classList.remove("hidden");
  drawer.setAttribute("aria-hidden", "false");

  const localItem = state.currentItems.find((x) => x.pncp_id === pncpId);
  if (localItem) {
    el("drawerTitle").textContent = localItem.title || pncpId;
    el("drawerOrgao").textContent = `${localItem.orgao_nome} · ${localItem.municipio || ""}/${localItem.uf || ""}`;
    el("drawerBadges").innerHTML = `
      <span class="badge ${scoreBadgeClass(localItem.relevance_score)}">Score ${localItem.relevance_score}</span>
      <span class="badge cat-${escapeHtml(localItem.category)}">${escapeHtml(localItem.category_label)}</span>
    `;
  }

  body.innerHTML = `<p class="subtitle">Carregando itens e arquivos oficiais do PNCP...</p>`;

  try {
    const res = await fetch(
      `/api/tender/details?pncp_id=${encodeURIComponent(pncpId)}&force_refresh=${forceRefresh}`
    );
    if (!res.ok) throw new Error("Erro ao carregar detalhes");
    const data = await res.json();
    renderDrawerContent(data);
  } catch (err) {
    body.innerHTML = `<p class="subtitle">Não foi possível carregar os anexos/itens do PNCP: ${escapeHtml(err.message)}</p>`;
  }
}

function renderDrawerContent(data) {
  const t = data.tender;
  const arquivos = data.arquivos || [];
  const itens = data.itens || [];

  el("drawerTitle").textContent = t.title || t.pncp_id;
  el("drawerOrgao").textContent = `${t.orgao_nome} (${t.orgao_cnpj || "—"}) · ${t.municipio || ""}/${t.uf || ""}`;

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

  const arquivosHtml = arquivos.length
    ? `<div class="doc-list">${arquivos
        .map(
          (doc) => `
        <div class="doc-item">
          <div>
            <strong>${escapeHtml(doc.titulo)}</strong>
            <div class="subtitle">${escapeHtml(doc.tipo || "Arquivo")} · ${formatDate(doc.data_publicacao)}</div>
          </div>
          <a class="btn btn-primary btn-sm" href="${escapeHtml(doc.url)}" target="_blank" rel="noopener">Baixar</a>
        </div>
      `
        )
        .join("")}</div>`
    : `<p class="subtitle">Nenhum arquivo retornado pela API para esta compra.</p>`;

  const itensHtml = itens.length
    ? `
      <div style="overflow-x:auto">
        <table class="items-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Descrição</th>
              <th>Qtd</th>
              <th>Valor Total</th>
            </tr>
          </thead>
          <tbody>
            ${itens
              .map(
                (it) => `
              <tr>
                <td>${escapeHtml(it.numero ?? "")}</td>
                <td>
                  <strong>${escapeHtml(it.descricao)}</strong>
                  ${it.informacao_complementar ? `<div class="subtitle">${escapeHtml(it.informacao_complementar)}</div>` : ""}
                </td>
                <td>${escapeHtml(it.quantidade ?? "—")} ${escapeHtml(it.unidade_medida || "")}</td>
                <td>${it.orcamento_sigiloso ? "Sigiloso" : escapeHtml(formatBRL(it.valor_total) || "—")}</td>
              </tr>
            `
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `
    : `<p class="subtitle">Nenhum item detalhado retornado pela API.</p>`;

  el("drawerBody").innerHTML = `
    <div class="card-actions">
      <a class="btn btn-primary btn-sm" href="${escapeHtml(t.link_pncp)}" target="_blank" rel="noopener">Abrir página oficial no PNCP</a>
      ${t.link_sistema_origem ? `<a class="btn btn-secondary btn-sm" href="${escapeHtml(t.link_sistema_origem)}" target="_blank" rel="noopener">Ir ao Portal de Disputa</a>` : ""}
      <button class="btn btn-ghost btn-sm" id="refreshDetailsBtn">Atualizar anexos/itens</button>
    </div>

    <div class="detail-section">
      <h3>Objeto da Contratação</h3>
      <p style="margin:0;font-size:0.9rem">${escapeHtml(t.objeto || "—")}</p>
      ${t.informacao_complementar ? `<p class="subtitle" style="margin-top:8px">${escapeHtml(t.informacao_complementar)}</p>` : ""}
    </div>

    <div class="detail-section">
      <h3>Triagem & Anotações Pessoais</h3>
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
      <textarea id="drawerNotes" class="input textarea" rows="3" placeholder="Escreva anotações: requisitos técnicos, atestado de capacidade, stack exigida, margem...">${escapeHtml(t.notes || "")}</textarea>
      <div style="margin-top:8px;display:flex;justify-content:flex-end">
        <button id="saveNotesBtn" class="btn btn-primary btn-sm">Salvar anotações</button>
      </div>
    </div>

    <div class="detail-section">
      <h3>Dados Gerais</h3>
      <dl class="detail-grid">
        <div><dt>Valor estimado</dt><dd>${escapeHtml(valStr)}</dd></div>
        <div><dt>Modalidade</dt><dd>${escapeHtml(t.modalidade_nome || "—")}</dd></div>
        <div><dt>Modo de disputa</dt><dd>${escapeHtml(t.modo_disputa || "—")}</dd></div>
        <div><dt>Critério de julgamento</dt><dd>${escapeHtml(t.criterio_julgamento || "—")}</dd></div>
        <div><dt>Publicação PNCP</dt><dd>${formatDateTime(t.data_publicacao)}</dd></div>
        <div><dt>Encerramento propostas</dt><dd>${formatDateTime(t.data_encerramento)}</dd></div>
        <div><dt>Plataforma origem</dt><dd>${escapeHtml(t.usuario_nome || "—")}</dd></div>
        <div><dt>Controle PNCP</dt><dd>${escapeHtml(t.pncp_id)}</dd></div>
      </dl>
    </div>

    <div class="detail-section">
      <h3>Arquivos e Editais (${arquivos.length})</h3>
      ${arquivosHtml}
    </div>

    <div class="detail-section">
      <h3>Itens da Licitação (${itens.length})</h3>
      ${itensHtml}
    </div>
  `;

  el("refreshDetailsBtn").addEventListener("click", () => openDrawer(t.pncp_id, true));

  let selectedStatus = t.triage_status || "novo";
  el("drawerStatusPills").addEventListener("click", async (ev) => {
    const btn = ev.target.closest(".status-pill");
    if (!btn) return;
    selectedStatus = btn.dataset.val;
    document.querySelectorAll("#drawerStatusPills .status-pill").forEach((b) => {
      b.classList.toggle("selected", b.dataset.val === selectedStatus);
    });
    await saveDrawerTriage(t.pncp_id, selectedStatus, el("drawerNotes").value);
  });

  el("saveNotesBtn").addEventListener("click", async () => {
    await saveDrawerTriage(t.pncp_id, selectedStatus, el("drawerNotes").value);
  });
}

async function saveDrawerTriage(pncpId, status, notes) {
  try {
    const res = await fetch("/api/tender/triage", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pncp_id: pncpId, triage_status: status, notes }),
    });
    if (!res.ok) throw new Error("Erro ao salvar");
    showToast("Triagem e anotações salvas.");
    await loadTenders();
  } catch (err) {
    showToast("Erro ao salvar anotações.");
  }
}

function closeDrawer() {
  state.activeDrawerId = null;
  el("detailDrawer").classList.add("hidden");
  el("drawerBackdrop").classList.add("hidden");
  el("detailDrawer").setAttribute("aria-hidden", "true");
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
  loadTenders();
}

let debounceTimer = null;
function scheduleReload() {
  state.page = 1;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(loadTenders, 220);
}

function bindEvents() {
  el("syncBtn").addEventListener("click", runSync);
  el("syncSideBtn").addEventListener("click", runSync);

  el("presetSelect").addEventListener("change", (ev) => {
    applyPresetToForm(ev.target.value);
    state.page = 1;
    loadTenders();
  });

  el("deletePresetBtn").addEventListener("click", async () => {
    const id = el("presetSelect").value;
    if (!id.startsWith("custom_")) return;
    const res = await fetch(`/api/presets/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      showToast("Perfil removido.");
      await initMeta();
    }
  });

  el("savePresetBtn").addEventListener("click", () => {
    el("presetModalBackdrop").classList.remove("hidden");
    el("presetNameInput").focus();
  });

  const closeModal = () => el("presetModalBackdrop").classList.add("hidden");
  el("closeModalBtn").addEventListener("click", closeModal);
  el("cancelModalBtn").addEventListener("click", closeModal);

  el("presetForm").addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const queries = el("syncQueries")
      .value.split(/\n|,/)
      .map((q) => q.trim())
      .filter(Boolean);
    if (!queries.length) {
      showToast("Informe ao menos um termo de busca.");
      return;
    }
    const uf = el("syncUf").value;
    const res = await fetch("/api/presets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: el("presetNameInput").value.trim(),
        description: el("presetDescInput").value.trim(),
        queries,
        ufs: uf ? [uf] : [],
        hide_off_the_shelf: el("filterHideOffShelf").checked,
        min_score: Number(el("filterMinScore").value) || 20,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      el("presetForm").reset();
      closeModal();
      showToast("Perfil salvo com sucesso!");
      await initMeta(data.preset.id);
    } else {
      showToast("Erro ao salvar perfil.");
    }
  });

  // Filtros instantâneos
  [
    "filterCategory",
    "filterUf",
    "filterEsfera",
    "filterModalidade",
    "filterHideOffShelf",
    "filterOnlyOpen",
    "filterHideDiscarded",
    "filterSort",
  ].forEach((id) => el(id).addEventListener("change", () => {
    state.page = 1;
    loadTenders();
  }));

  ["filterSearch", "filterMinVal", "filterMaxVal", "filterInclude", "filterExclude"].forEach((id) =>
    el(id).addEventListener("input", scheduleReload)
  );

  el("filterMinScore").addEventListener("input", (ev) => {
    el("minScoreLabel").textContent = ev.target.value;
    scheduleReload();
  });

  el("resetFiltersBtn").addEventListener("click", resetFilters);

  // Abas de triagem
  el("triageTabs").addEventListener("click", (ev) => {
    const btn = ev.target.closest(".tab");
    if (!btn) return;
    state.triageStatus = btn.dataset.status;
    document.querySelectorAll("#triageTabs .tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    state.page = 1;
    loadTenders();
  });

  // Delegação de eventos nos cards
  el("tenderList").addEventListener("click", (ev) => {
    const card = ev.target.closest(".tender-card");
    if (!card) return;
    const pncpId = card.dataset.id;

    const triageBtn = ev.target.closest("[data-action='triage']");
    if (triageBtn) {
      quickTriage(pncpId, triageBtn.dataset.status);
      return;
    }

    const openBtn = ev.target.closest("[data-action='open']");
    if (openBtn) {
      openDrawer(pncpId);
    }
  });

  el("closeDrawerBtn").addEventListener("click", closeDrawer);
  el("drawerBackdrop").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      closeDrawer();
      closeModal();
    }
  });

  // Paginação
  el("prevPageBtn").addEventListener("click", () => {
    if (state.page > 1) {
      state.page -= 1;
      loadTenders();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });
  el("nextPageBtn").addEventListener("click", () => {
    if (state.page < state.totalPages) {
      state.page += 1;
      loadTenders();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });

  // Exportar CSV
  el("exportBtn").addEventListener("click", () => {
    const params = getFilterParams(false);
    window.location.href = `/api/export/csv?${params.toString()}`;
  });

  // Tema claro/escuro
  const savedTheme = localStorage.getItem("pncp_theme");
  if (savedTheme === "light") document.body.classList.add("light");
  el("themeBtn").addEventListener("click", () => {
    document.body.classList.toggle("light");
    localStorage.setItem("pncp_theme", document.body.classList.contains("light") ? "light" : "dark");
  });
}

async function initMeta(selectPresetId = null) {
  const res = await fetch("/api/meta");
  const meta = await res.json();
  state.presets = meta.presets || [];
  state.ufs = meta.ufs || [];
  state.modalidades = meta.modalidades || [];
  populateSelects();
  renderPresetsSelect(selectPresetId);
  updateStatsUI(meta.stats);
}

async function bootstrap() {
  bindEvents();
  await initMeta();
  await loadTenders();
}

bootstrap();
