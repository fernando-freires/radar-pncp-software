"""Backend FastAPI do Radar PNCP Software."""

from __future__ import annotations

import csv
import io
import re
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import database as db
from app.pncp_client import BRAZIL_UFS, MODALIDADES, PNCPClient
from app.software_filter import BUILTIN_PRESETS, analyze_tender, normalize_text

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
pncp_client = PNCPClient()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    db.init_db()
    yield


app = FastAPI(
    title="Radar PNCP Software",
    description="Busca, classificação e triagem de licitações de software no PNCP.",
    version="1.0.0",
    lifespan=lifespan,
)

if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


# ---------- Schemas ----------


class SyncRequest(BaseModel):
    preset_id: str | None = None
    queries: list[str] = Field(default_factory=list)
    status: str = "recebendo_proposta"
    ufs: list[str] = Field(default_factory=list)
    modalidades: list[str] = Field(default_factory=list)
    pages_per_query: int = Field(default=2, ge=1, le=5)
    page_size: int = Field(default=50, ge=10, le=100)


class TriageUpdate(BaseModel):
    pncp_id: str
    triage_status: str | None = None
    notes: str | None = None


class CustomPresetCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str = ""
    queries: list[str] = Field(min_length=1)
    ufs: list[str] = Field(default_factory=list)
    modalidades: list[str] = Field(default_factory=list)
    hide_off_the_shelf: bool = True
    min_score: int = Field(default=20, ge=0, le=100)


# ---------- Helpers ----------


def _parse_dt(value: str | None) -> datetime | None:
    if not value:
        return None
    cleaned = value.strip().replace("Z", "")
    for fmt in (
        "%Y-%m-%dT%H:%M:%S.%f",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%dT%H:%M",
        "%Y-%m-%d",
    ):
        try:
            return datetime.strptime(cleaned[:26], fmt)
        except ValueError:
            continue
    return None


def _days_until(date_str: str | None) -> int | None:
    dt = _parse_dt(date_str)
    if not dt:
        return None
    delta = dt.date() - datetime.now().date()
    return delta.days


def _filter_and_sort_tenders(
    search: str = "",
    category: str = "all",
    uf: str = "",
    modalidade: str = "",
    esfera: str = "",
    min_score: int = 0,
    min_valor: float | None = None,
    max_valor: float | None = None,
    hide_off_the_shelf: bool = False,
    hide_discarded: bool = True,
    only_open: bool = True,
    triage_status: str = "all",
    include_terms: str = "",
    exclude_terms: str = "",
    sort: str = "score_desc",
) -> list[dict[str, Any]]:
    tenders = db.list_all_tenders()

    norm_search = normalize_text(search)
    uf_set = {u.strip().upper() for u in uf.split(",") if u.strip()}
    mod_set = {m.strip() for m in modalidade.split(",") if m.strip()}
    esfera_norm = normalize_text(esfera)
    inc_list = [normalize_text(x) for x in include_terms.split(",") if x.strip()]
    exc_list = [normalize_text(x) for x in exclude_terms.split(",") if x.strip()]

    filtered: list[dict[str, Any]] = []
    for t in tenders:
        days_left = _days_until(t.get("data_encerramento"))
        t["days_left"] = days_left

        # Status de triagem
        if triage_status != "all":
            if t.get("triage_status") != triage_status:
                continue
        elif hide_discarded and t.get("triage_status") == "descartado":
            continue

        # Somente editais abertos (não cancelados/revogados e sem prazo vencido)
        if only_open:
            if t.get("cancelado"):
                continue
            sit_norm = normalize_text(t.get("situacao_nome"))
            if any(bad in sit_norm for bad in ("revogad", "anulad", "suspens", "cancelad")):
                continue
            if days_left is not None and days_left < 0:
                continue

        if hide_off_the_shelf and t.get("is_off_the_shelf"):
            continue

        if category != "all" and t.get("category") != category:
            continue

        if uf_set and (t.get("uf") or "").upper() not in uf_set:
            continue

        if mod_set and str(t.get("modalidade_id") or "") not in mod_set:
            continue

        if esfera_norm and normalize_text(t.get("esfera_nome")) != esfera_norm:
            continue

        val = t.get("valor_estimado")
        if min_valor is not None and (val is None or val < min_valor):
            continue
        if max_valor is not None and (val is None or val > max_valor):
            continue

        haystack = normalize_text(
            " ".join(
                [
                    t.get("title", ""),
                    t.get("objeto", ""),
                    t.get("informacao_complementar", ""),
                    t.get("orgao_nome", ""),
                    t.get("municipio", ""),
                    t.get("pncp_id", ""),
                    " ".join(t.get("matched_tags", [])),
                ]
            )
        )

        # Exclusão dinâmica pelo usuário
        if exc_list and any(term in haystack for term in exc_list):
            continue

        # Inclusão dinâmica (OR entre termos extras)
        effective_score = int(t.get("relevance_score") or 0)
        if inc_list:
            hits = [term for term in inc_list if term in haystack]
            if not hits:
                continue
            effective_score = min(100, effective_score + 15 * len(hits))
            t["relevance_score"] = effective_score

        if effective_score < min_score:
            continue

        if norm_search:
            tokens = [tok for tok in norm_search.split(" ") if tok]
            if not all(tok in haystack for tok in tokens):
                continue

        filtered.append(t)

    # Ordenação
    if sort == "publicacao_desc":
        filtered.sort(key=lambda x: x.get("data_publicacao") or "", reverse=True)
    elif sort == "encerramento_asc":
        filtered.sort(
            key=lambda x: (
                x.get("data_encerramento") == "",
                x.get("data_encerramento") or "9999-12-31",
            )
        )
    elif sort == "valor_desc":
        filtered.sort(key=lambda x: x.get("valor_estimado") or -1.0, reverse=True)
    elif sort == "valor_asc":
        filtered.sort(
            key=lambda x: (
                x.get("valor_estimado") is None or x.get("valor_estimado") == 0,
                x.get("valor_estimado") or float("inf"),
            )
        )
    else:  # score_desc (padrão)
        filtered.sort(
            key=lambda x: (
                x.get("relevance_score") or 0,
                x.get("data_publicacao") or "",
            ),
            reverse=True,
        )

    return filtered


# ---------- Routes ----------


@app.get("/")
async def root():
    index_path = STATIC_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Interface não encontrada.")
    return FileResponse(index_path)


@app.get("/api/meta")
async def get_meta():
    builtin = [
        {
            "id": p.id,
            "name": p.name,
            "description": p.description,
            "queries": p.queries,
            "ufs": [],
            "modalidades": [],
            "hide_off_the_shelf": p.hide_off_the_shelf,
            "min_score": p.min_score,
            "builtin": True,
        }
        for p in BUILTIN_PRESETS
    ]
    custom = db.list_custom_presets()
    return {
        "ufs": BRAZIL_UFS,
        "modalidades": [
            {"id": k, "name": v} for k, v in MODALIDADES.items()
        ],
        "presets": builtin + custom,
        "stats": db.get_stats(),
    }


@app.post("/api/sync")
async def sync_from_pncp(payload: SyncRequest):
    queries = list(payload.queries)
    preset_name = "Busca personalizada"

    if payload.preset_id:
        all_presets = {p.id: p for p in BUILTIN_PRESETS}
        if payload.preset_id in all_presets:
            preset = all_presets[payload.preset_id]
            preset_name = preset.name
            if not queries:
                queries = list(preset.queries)
        else:
            custom_map = {p["id"]: p for p in db.list_custom_presets()}
            if payload.preset_id in custom_map:
                preset = custom_map[payload.preset_id]
                preset_name = preset["name"]
                if not queries:
                    queries = list(preset["queries"])

    if not queries:
        queries = list(BUILTIN_PRESETS[0].queries)

    raw_items, meta = await pncp_client.search_editais(
        queries=queries,
        status=payload.status,
        ufs=payload.ufs or None,
        modalidades=payload.modalidades or None,
        pages_per_query=payload.pages_per_query,
        page_size=payload.page_size,
    )

    enriched: list[dict[str, Any]] = []
    for item in raw_items:
        analysis = analyze_tender(
            objeto=item.get("objeto", ""),
            informacao_complementar=item.get("informacao_complementar", ""),
        )
        item.update(
            {
                "relevance_score": analysis["relevance_score"],
                "category": analysis["category"],
                "category_label": analysis["category_label"],
                "matched_tags": analysis["matched_tags"],
                "is_off_the_shelf": analysis["is_off_the_shelf"],
            }
        )
        enriched.append(item)

    saved = db.upsert_tenders(enriched)
    db.record_sync(
        preset_name=preset_name,
        queries=meta["queries_executed"],
        raw_fetched=meta["raw_fetched"],
        unique_fetched=meta["unique_fetched"],
    )

    return {
        "ok": True,
        "preset_name": preset_name,
        "saved": saved,
        "meta": meta,
        "stats": db.get_stats(),
    }


@app.get("/api/tenders")
async def list_tenders(
    search: str = "",
    category: str = "all",
    uf: str = "",
    modalidade: str = "",
    esfera: str = "",
    min_score: int = Query(default=0, ge=0, le=100),
    min_valor: float | None = None,
    max_valor: float | None = None,
    hide_off_the_shelf: bool = False,
    hide_discarded: bool = True,
    only_open: bool = True,
    triage_status: str = "all",
    include_terms: str = "",
    exclude_terms: str = "",
    sort: str = "score_desc",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=5, le=100),
):
    filtered = _filter_and_sort_tenders(
        search=search,
        category=category,
        uf=uf,
        modalidade=modalidade,
        esfera=esfera,
        min_score=min_score,
        min_valor=min_valor,
        max_valor=max_valor,
        hide_off_the_shelf=hide_off_the_shelf,
        hide_discarded=hide_discarded,
        only_open=only_open,
        triage_status=triage_status,
        include_terms=include_terms,
        exclude_terms=exclude_terms,
        sort=sort,
    )

    total = len(filtered)
    start = (page - 1) * page_size
    end = start + page_size

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": max(1, (total + page_size - 1) // page_size),
        "items": filtered[start:end],
        "stats": db.get_stats(),
    }


@app.get("/api/tender/details")
async def get_tender_details(pncp_id: str, force_refresh: bool = False):
    tender = db.get_tender(pncp_id)
    if not tender:
        raise HTTPException(status_code=404, detail="Licitação não encontrada no banco local.")

    cached = None if force_refresh else db.get_cached_details(pncp_id)
    if cached:
        return {
            "tender": tender,
            "arquivos": cached["arquivos"],
            "itens": cached["itens"],
            "cached": True,
            "fetched_at": cached["fetched_at"],
        }

    cnpj = tender.get("orgao_cnpj")
    ano = tender.get("ano")
    seq = tender.get("sequencial")
    if not (cnpj and ano and seq):
        return {
            "tender": tender,
            "arquivos": [],
            "itens": [],
            "cached": False,
            "errors": ["Identificadores (CNPJ/ano/sequencial) indisponíveis para este registro."],
        }

    details = await pncp_client.fetch_purchase_details(cnpj=cnpj, ano=ano, sequencial=seq)
    if not details["errors"] or details["arquivos"] or details["itens"]:
        db.save_cached_details(pncp_id, details["arquivos"], details["itens"])

    return {
        "tender": tender,
        "arquivos": details["arquivos"],
        "itens": details["itens"],
        "cached": False,
        "errors": details["errors"],
    }


@app.patch("/api/tender/triage")
async def patch_tender_triage(payload: TriageUpdate):
    valid_statuses = {"novo", "favorito", "analisando", "proposta", "descartado"}
    if payload.triage_status is not None and payload.triage_status not in valid_statuses:
        raise HTTPException(status_code=400, detail="Status de triagem inválido.")

    updated = db.update_triage(
        pncp_id=payload.pncp_id,
        triage_status=payload.triage_status,
        notes=payload.notes,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Licitação não encontrada.")

    return {"ok": True, "tender": updated, "stats": db.get_stats()}


@app.post("/api/presets")
async def create_preset(payload: CustomPresetCreate):
    slug = re.sub(r"[^a-z0-9]+", "_", normalize_text(payload.name)).strip("_")
    preset_id = f"custom_{slug}_{int(datetime.now().timestamp())}"
    saved = db.save_custom_preset(
        {
            "id": preset_id,
            "name": payload.name.strip(),
            "description": payload.description.strip(),
            "queries": [q.strip() for q in payload.queries if q.strip()],
            "ufs": [u.strip().upper() for u in payload.ufs if u.strip()],
            "modalidades": [str(m).strip() for m in payload.modalidades if str(m).strip()],
            "hide_off_the_shelf": payload.hide_off_the_shelf,
            "min_score": payload.min_score,
        }
    )
    return {"ok": True, "preset": saved}


@app.delete("/api/presets/{preset_id}")
async def remove_preset(preset_id: str):
    if not preset_id.startswith("custom_"):
        raise HTTPException(status_code=400, detail="Perfis padrão não podem ser removidos.")
    deleted = db.delete_custom_preset(preset_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Perfil não encontrado.")
    return {"ok": True}


@app.get("/api/export/csv")
async def export_csv(
    search: str = "",
    category: str = "all",
    uf: str = "",
    modalidade: str = "",
    esfera: str = "",
    min_score: int = 0,
    min_valor: float | None = None,
    max_valor: float | None = None,
    hide_off_the_shelf: bool = False,
    hide_discarded: bool = True,
    only_open: bool = True,
    triage_status: str = "all",
    include_terms: str = "",
    exclude_terms: str = "",
    sort: str = "score_desc",
):
    filtered = _filter_and_sort_tenders(
        search=search,
        category=category,
        uf=uf,
        modalidade=modalidade,
        esfera=esfera,
        min_score=min_score,
        min_valor=min_valor,
        max_valor=max_valor,
        hide_off_the_shelf=hide_off_the_shelf,
        hide_discarded=hide_discarded,
        only_open=only_open,
        triage_status=triage_status,
        include_terms=include_terms,
        exclude_terms=exclude_terms,
        sort=sort,
    )

    buffer = io.StringIO()
    writer = csv.writer(buffer, delimiter=";")
    writer.writerow(
        [
            "Score",
            "Categoria",
            "Triagem",
            "UF",
            "Município",
            "Órgão",
            "Modalidade",
            "Título",
            "Objeto",
            "Valor Estimado (R$)",
            "Publicação",
            "Encerramento Propostas",
            "Tags",
            "Anotações",
            "Link PNCP",
            "Link Origem",
            "Número Controle PNCP",
        ]
    )
    for t in filtered:
        writer.writerow(
            [
                t.get("relevance_score", 0),
                t.get("category_label", ""),
                t.get("triage_status", "novo"),
                t.get("uf", ""),
                t.get("municipio", ""),
                t.get("orgao_nome", ""),
                t.get("modalidade_nome", ""),
                t.get("title", ""),
                t.get("objeto", ""),
                f"{t['valor_estimado']:.2f}" if t.get("valor_estimado") is not None else "",
                t.get("data_publicacao", ""),
                t.get("data_encerramento", ""),
                ", ".join(t.get("matched_tags", [])),
                t.get("notes", ""),
                t.get("link_pncp", ""),
                t.get("link_sistema_origem", ""),
                t.get("pncp_id", ""),
            ]
        )

    csv_bytes = ("\ufeff" + buffer.getvalue()).encode("utf-8")
    filename = f"licitacoes_software_pncp_{datetime.now().strftime('%Y%m%d_%H%M')}.csv"
    return StreamingResponse(
        io.BytesIO(csv_bytes),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
