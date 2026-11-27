"""Camada de persistência local em SQLite para cache, triagem e perfis salvos."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DB_DIR = Path(__file__).resolve().parent.parent / "data"
DB_PATH = DB_DIR / "pncp_radar.db"


def get_connection() -> sqlite3.Connection:
    DB_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL;")
    return conn


def init_db() -> None:
    with get_connection() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS tenders (
                pncp_id TEXT PRIMARY KEY,
                title TEXT,
                objeto TEXT,
                informacao_complementar TEXT,
                orgao_cnpj TEXT,
                orgao_nome TEXT,
                unidade_nome TEXT,
                esfera_nome TEXT,
                poder_nome TEXT,
                uf TEXT,
                municipio TEXT,
                ano TEXT,
                sequencial TEXT,
                numero TEXT,
                modalidade_id TEXT,
                modalidade_nome TEXT,
                modo_disputa TEXT,
                situacao_nome TEXT,
                cancelado INTEGER DEFAULT 0,
                srp INTEGER DEFAULT 0,
                orcamento_sigiloso INTEGER DEFAULT 0,
                valor_estimado REAL,
                criterio_julgamento TEXT,
                data_publicacao TEXT,
                data_atualizacao TEXT,
                data_abertura TEXT,
                data_encerramento TEXT,
                usuario_nome TEXT,
                link_pncp TEXT,
                link_sistema_origem TEXT,
                link_processo_eletronico TEXT,
                matched_queries_json TEXT DEFAULT '[]',
                relevance_score INTEGER DEFAULT 0,
                category TEXT DEFAULT 'outro',
                category_label TEXT DEFAULT 'Baixa aderência',
                matched_tags_json TEXT DEFAULT '[]',
                is_off_the_shelf INTEGER DEFAULT 0,
                triage_status TEXT DEFAULT 'novo',
                notes TEXT DEFAULT '',
                synced_at TEXT,
                updated_triage_at TEXT
            );

            CREATE TABLE IF NOT EXISTS tender_details_cache (
                pncp_id TEXT PRIMARY KEY,
                arquivos_json TEXT DEFAULT '[]',
                itens_json TEXT DEFAULT '[]',
                fetched_at TEXT
            );

            CREATE TABLE IF NOT EXISTS custom_presets (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT DEFAULT '',
                queries_json TEXT NOT NULL,
                ufs_json TEXT DEFAULT '[]',
                modalidades_json TEXT DEFAULT '[]',
                hide_off_the_shelf INTEGER DEFAULT 1,
                min_score INTEGER DEFAULT 20,
                created_at TEXT
            );

            CREATE TABLE IF NOT EXISTS sync_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                preset_name TEXT,
                queries_json TEXT,
                raw_fetched INTEGER DEFAULT 0,
                unique_fetched INTEGER DEFAULT 0,
                synced_at TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_tenders_score ON tenders(relevance_score DESC);
            CREATE INDEX IF NOT EXISTS idx_tenders_uf ON tenders(uf);
            CREATE INDEX IF NOT EXISTS idx_tenders_category ON tenders(category);
            CREATE INDEX IF NOT EXISTS idx_tenders_triage ON tenders(triage_status);
            CREATE INDEX IF NOT EXISTS idx_tenders_pub ON tenders(data_publicacao DESC);
            """
        )


def _row_to_tender(row: sqlite3.Row) -> dict[str, Any]:
    data = dict(row)
    data["cancelado"] = bool(data.get("cancelado"))
    data["srp"] = bool(data.get("srp"))
    data["orcamento_sigiloso"] = bool(data.get("orcamento_sigiloso"))
    data["is_off_the_shelf"] = bool(data.get("is_off_the_shelf"))
    data["matched_queries"] = json.loads(data.pop("matched_queries_json", "[]") or "[]")
    data["matched_tags"] = json.loads(data.pop("matched_tags_json", "[]") or "[]")
    return data


def upsert_tenders(tenders: list[dict[str, Any]]) -> int:
    """Insere ou atualiza licitações preservando triagem e anotações do usuário."""
    if not tenders:
        return 0

    sql = """
        INSERT INTO tenders (
            pncp_id, title, objeto, informacao_complementar,
            orgao_cnpj, orgao_nome, unidade_nome, esfera_nome, poder_nome,
            uf, municipio, ano, sequencial, numero,
            modalidade_id, modalidade_nome, modo_disputa, situacao_nome,
            cancelado, srp, orcamento_sigiloso, valor_estimado, criterio_julgamento,
            data_publicacao, data_atualizacao, data_abertura, data_encerramento,
            usuario_nome, link_pncp, link_sistema_origem, link_processo_eletronico,
            matched_queries_json, relevance_score, category, category_label,
            matched_tags_json, is_off_the_shelf, synced_at
        ) VALUES (
            :pncp_id, :title, :objeto, :informacao_complementar,
            :orgao_cnpj, :orgao_nome, :unidade_nome, :esfera_nome, :poder_nome,
            :uf, :municipio, :ano, :sequencial, :numero,
            :modalidade_id, :modalidade_nome, :modo_disputa, :situacao_nome,
            :cancelado, :srp, :orcamento_sigiloso, :valor_estimado, :criterio_julgamento,
            :data_publicacao, :data_atualizacao, :data_abertura, :data_encerramento,
            :usuario_nome, :link_pncp, :link_sistema_origem, :link_processo_eletronico,
            :matched_queries_json, :relevance_score, :category, :category_label,
            :matched_tags_json, :is_off_the_shelf, :synced_at
        )
        ON CONFLICT(pncp_id) DO UPDATE SET
            title = excluded.title,
            objeto = excluded.objeto,
            informacao_complementar = excluded.informacao_complementar,
            orgao_nome = excluded.orgao_nome,
            unidade_nome = excluded.unidade_nome,
            esfera_nome = excluded.esfera_nome,
            poder_nome = excluded.poder_nome,
            uf = excluded.uf,
            municipio = excluded.municipio,
            modalidade_id = excluded.modalidade_id,
            modalidade_nome = excluded.modalidade_nome,
            modo_disputa = excluded.modo_disputa,
            situacao_nome = excluded.situacao_nome,
            cancelado = excluded.cancelado,
            srp = excluded.srp,
            orcamento_sigiloso = excluded.orcamento_sigiloso,
            valor_estimado = excluded.valor_estimado,
            criterio_julgamento = excluded.criterio_julgamento,
            data_publicacao = excluded.data_publicacao,
            data_atualizacao = excluded.data_atualizacao,
            data_abertura = excluded.data_abertura,
            data_encerramento = excluded.data_encerramento,
            usuario_nome = excluded.usuario_nome,
            link_pncp = excluded.link_pncp,
            link_sistema_origem = excluded.link_sistema_origem,
            link_processo_eletronico = excluded.link_processo_eletronico,
            matched_queries_json = excluded.matched_queries_json,
            relevance_score = excluded.relevance_score,
            category = excluded.category,
            category_label = excluded.category_label,
            matched_tags_json = excluded.matched_tags_json,
            is_off_the_shelf = excluded.is_off_the_shelf,
            synced_at = excluded.synced_at
    """

    rows = []
    for t in tenders:
        rows.append(
            {
                **t,
                "cancelado": int(bool(t.get("cancelado"))),
                "srp": int(bool(t.get("srp"))),
                "orcamento_sigiloso": int(bool(t.get("orcamento_sigiloso"))),
                "is_off_the_shelf": int(bool(t.get("is_off_the_shelf"))),
                "matched_queries_json": json.dumps(t.get("matched_queries", []), ensure_ascii=False),
                "matched_tags_json": json.dumps(t.get("matched_tags", []), ensure_ascii=False),
            }
        )

    with get_connection() as conn:
        conn.executemany(sql, rows)
    return len(rows)


def record_sync(preset_name: str, queries: list[str], raw_fetched: int, unique_fetched: int) -> None:
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO sync_log (preset_name, queries_json, raw_fetched, unique_fetched, synced_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                preset_name,
                json.dumps(queries, ensure_ascii=False),
                raw_fetched,
                unique_fetched,
                datetime.now(timezone.utc).isoformat(),
            ),
        )


def list_all_tenders() -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM tenders").fetchall()
    return [_row_to_tender(r) for r in rows]


def get_tender(pncp_id: str) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM tenders WHERE pncp_id = ?", (pncp_id,)).fetchone()
    return _row_to_tender(row) if row else None


def update_triage(pncp_id: str, triage_status: str | None = None, notes: str | None = None) -> dict[str, Any] | None:
    now = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        existing = conn.execute("SELECT * FROM tenders WHERE pncp_id = ?", (pncp_id,)).fetchone()
        if not existing:
            return None
        new_status = triage_status if triage_status is not None else existing["triage_status"]
        new_notes = notes if notes is not None else existing["notes"]
        conn.execute(
            """
            UPDATE tenders
            SET triage_status = ?, notes = ?, updated_triage_at = ?
            WHERE pncp_id = ?
            """,
            (new_status, new_notes, now, pncp_id),
        )
        updated = conn.execute("SELECT * FROM tenders WHERE pncp_id = ?", (pncp_id,)).fetchone()
    return _row_to_tender(updated) if updated else None


def get_cached_details(pncp_id: str) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM tender_details_cache WHERE pncp_id = ?", (pncp_id,)
        ).fetchone()
    if not row:
        return None
    return {
        "arquivos": json.loads(row["arquivos_json"] or "[]"),
        "itens": json.loads(row["itens_json"] or "[]"),
        "fetched_at": row["fetched_at"],
    }


def save_cached_details(pncp_id: str, arquivos: list[dict[str, Any]], itens: list[dict[str, Any]]) -> None:
    now = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO tender_details_cache (pncp_id, arquivos_json, itens_json, fetched_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(pncp_id) DO UPDATE SET
                arquivos_json = excluded.arquivos_json,
                itens_json = excluded.itens_json,
                fetched_at = excluded.fetched_at
            """,
            (
                pncp_id,
                json.dumps(arquivos, ensure_ascii=False),
                json.dumps(itens, ensure_ascii=False),
                now,
            ),
        )


def list_custom_presets() -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM custom_presets ORDER BY created_at DESC").fetchall()
    result = []
    for r in rows:
        result.append(
            {
                "id": r["id"],
                "name": r["name"],
                "description": r["description"],
                "queries": json.loads(r["queries_json"] or "[]"),
                "ufs": json.loads(r["ufs_json"] or "[]"),
                "modalidades": json.loads(r["modalidades_json"] or "[]"),
                "hide_off_the_shelf": bool(r["hide_off_the_shelf"]),
                "min_score": r["min_score"],
                "builtin": False,
            }
        )
    return result


def save_custom_preset(preset: dict[str, Any]) -> dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO custom_presets (
                id, name, description, queries_json, ufs_json,
                modalidades_json, hide_off_the_shelf, min_score, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                queries_json = excluded.queries_json,
                ufs_json = excluded.ufs_json,
                modalidades_json = excluded.modalidades_json,
                hide_off_the_shelf = excluded.hide_off_the_shelf,
                min_score = excluded.min_score
            """,
            (
                preset["id"],
                preset["name"],
                preset.get("description", ""),
                json.dumps(preset.get("queries", []), ensure_ascii=False),
                json.dumps(preset.get("ufs", []), ensure_ascii=False),
                json.dumps(preset.get("modalidades", []), ensure_ascii=False),
                int(bool(preset.get("hide_off_the_shelf", True))),
                int(preset.get("min_score", 20)),
                now,
            ),
        )
    return {**preset, "builtin": False}


def delete_custom_preset(preset_id: str) -> bool:
    with get_connection() as conn:
        cur = conn.execute("DELETE FROM custom_presets WHERE id = ?", (preset_id,))
    return cur.rowcount > 0


def get_stats() -> dict[str, Any]:
    with get_connection() as conn:
        total = conn.execute("SELECT COUNT(*) FROM tenders").fetchone()[0]
        high_rel = conn.execute(
            "SELECT COUNT(*) FROM tenders WHERE relevance_score >= 30 AND is_off_the_shelf = 0 AND triage_status != 'descartado'"
        ).fetchone()[0]
        dev_count = conn.execute(
            "SELECT COUNT(*) FROM tenders WHERE category = 'dev' AND triage_status != 'descartado'"
        ).fetchone()[0]
        favorites = conn.execute(
            "SELECT COUNT(*) FROM tenders WHERE triage_status IN ('favorito', 'analisando', 'proposta')"
        ).fetchone()[0]
        total_val = conn.execute(
            "SELECT COALESCE(SUM(valor_estimado), 0) FROM tenders WHERE relevance_score >= 25 AND is_off_the_shelf = 0 AND triage_status != 'descartado' AND valor_estimado IS NOT NULL"
        ).fetchone()[0]
        last_sync_row = conn.execute(
            "SELECT synced_at, preset_name, unique_fetched FROM sync_log ORDER BY id DESC LIMIT 1"
        ).fetchone()

    return {
        "total_cached": total,
        "high_relevance": high_rel,
        "dev_count": dev_count,
        "tracked_count": favorites,
        "estimated_pipeline_value": total_val,
        "last_sync": dict(last_sync_row) if last_sync_row else None,
    }
