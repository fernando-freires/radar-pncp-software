/* Persistência local no navegador (localStorage) para cache, triagem, notas e perfis */

window.RadarStorage = (() => {
  const KEYS = {
    TENDERS: "pncp_radar_tenders_v1",
    TRIAGE: "pncp_radar_triage_v1",
    PRESETS: "pncp_radar_presets_v1",
    LAST_SYNC: "pncp_radar_last_sync_v1",
    THEME: "pncp_radar_theme_v1",
  };

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function getTriageMap() {
    return readJson(KEYS.TRIAGE, {});
  }

  function setTriage(pncpId, { status, notes }) {
    const map = getTriageMap();
    const prev = map[pncpId] || { status: "novo", notes: "" };
    map[pncpId] = {
      status: status !== undefined ? status : prev.status,
      notes: notes !== undefined ? notes : prev.notes,
      updated_at: new Date().toISOString(),
    };
    writeJson(KEYS.TRIAGE, map);
    return map[pncpId];
  }

  function getTenders() {
    const list = readJson(KEYS.TENDERS, []);
    const triage = getTriageMap();
    return list.map((item) => {
      const tr = triage[item.pncp_id];
      return {
        ...item,
        triage_status: (tr && tr.status) || "novo",
        notes: (tr && tr.notes) || "",
      };
    });
  }

  function mergeTenders(incoming) {
    const existing = readJson(KEYS.TENDERS, []);
    const triage = getTriageMap();
    const byId = new Map();

    for (const item of existing) {
      byId.set(item.pncp_id, item);
    }
    for (const item of incoming) {
      byId.set(item.pncp_id, item);
    }

    // Mantém os itens com triagem + até 500 itens mais relevantes/recentes para respeitar quota
    let merged = Array.from(byId.values());
    if (merged.length > 550) {
      merged.sort((a, b) => {
        const aTracked = triage[a.pncp_id] && triage[a.pncp_id].status !== "novo" ? 1 : 0;
        const bTracked = triage[b.pncp_id] && triage[b.pncp_id].status !== "novo" ? 1 : 0;
        if (aTracked !== bTracked) return bTracked - aTracked;
        return (b.relevance_score || 0) - (a.relevance_score || 0);
      });
      merged = merged.slice(0, 550);
    }

    if (!writeJson(KEYS.TENDERS, merged)) {
      // Fallback caso o armazenamento esteja quase cheio
      writeJson(KEYS.TENDERS, merged.slice(0, 250));
    }
    return merged.length;
  }

  function getCustomPresets() {
    return readJson(KEYS.PRESETS, []);
  }

  function saveCustomPreset(preset) {
    const list = getCustomPresets();
    list.unshift({ ...preset, builtin: false });
    writeJson(KEYS.PRESETS, list);
    return list;
  }

  function deleteCustomPreset(id) {
    const list = getCustomPresets().filter((p) => p.id !== id);
    writeJson(KEYS.PRESETS, list);
    return list;
  }

  function getLastSync() {
    return readJson(KEYS.LAST_SYNC, null);
  }

  function setLastSync(info) {
    writeJson(KEYS.LAST_SYNC, info);
  }

  function exportBackup() {
    return {
      version: 1,
      exported_at: new Date().toISOString(),
      triage: getTriageMap(),
      presets: getCustomPresets(),
    };
  }

  function importBackup(data) {
    if (!data || typeof data !== "object") throw new Error("Arquivo inválido");
    if (data.triage && typeof data.triage === "object") {
      const merged = { ...getTriageMap(), ...data.triage };
      writeJson(KEYS.TRIAGE, merged);
    }
    if (Array.isArray(data.presets)) {
      const existingIds = new Set(getCustomPresets().map((p) => p.id));
      const mergedPresets = [
        ...data.presets.filter((p) => p && p.id && !existingIds.has(p.id)),
        ...getCustomPresets(),
      ];
      writeJson(KEYS.PRESETS, mergedPresets);
    }
  }

  function getTheme() {
    return localStorage.getItem(KEYS.THEME) || "dark";
  }

  function setTheme(theme) {
    localStorage.setItem(KEYS.THEME, theme);
  }

  return {
    getTenders,
    mergeTenders,
    setTriage,
    getCustomPresets,
    saveCustomPreset,
    deleteCustomPreset,
    getLastSync,
    setLastSync,
    exportBackup,
    importBackup,
    getTheme,
    setTheme,
  };
})();
