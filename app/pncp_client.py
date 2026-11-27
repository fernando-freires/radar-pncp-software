"""Cliente assíncrono para a API pública do PNCP."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

import httpx

PNCP_SEARCH_URL = "https://pncp.gov.br/api/search/"
PNCP_API_BASE = "https://pncp.gov.br/api/pncp/v1"
PNCP_PUBLIC_EDITAL_BASE = "https://pncp.gov.br/app/editais"

DEFAULT_HEADERS = {
    "Accept": "application/json, text/plain, */*",
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Referer": "https://pncp.gov.br/app/editais?pagina=1",
}

BRAZIL_UFS = [
    "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO",
    "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
    "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
]

MODALIDADES = {
    "6": "Pregão - Eletrônico",
    "8": "Dispensa",
    "4": "Concorrência - Eletrônica",
    "9": "Inexigibilidade",
    "7": "Pregão - Presencial",
    "5": "Concorrência - Presencial",
    "12": "Credenciamento",
    "13": "Leilão - Presencial",
    "1": "Leilão - Eletrônico",
    "2": "Diálogo Competitivo",
    "3": "Concurso",
}


def _safe_float(value: Any) -> float | None:
    if value is None or value == "":
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _safe_str(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, list):
        return ", ".join(str(v) for v in value if v is not None)
    return str(value).strip()


def _parse_item_url(item: dict[str, Any]) -> tuple[str, str, str]:
    """Extrai (cnpj, ano, sequencial) de um registro da busca PNCP."""
    cnpj = _safe_str(item.get("orgao_cnpj"))
    ano = _safe_str(item.get("ano"))
    seq = _safe_str(item.get("numero_sequencial"))
    if cnpj and ano and seq:
        return cnpj, ano, seq

    item_url = _safe_str(item.get("item_url"))
    # Formato esperado: /compras/{cnpj}/{ano}/{sequencial}
    parts = [p for p in item_url.split("/") if p]
    if len(parts) >= 4 and parts[0] == "compras":
        return parts[1], parts[2], parts[3]
    return cnpj, ano, seq


def normalize_search_item(raw: dict[str, Any], matched_query: str) -> dict[str, Any]:
    """Normaliza um registro retornado por /api/search/ para nosso modelo interno."""
    cnpj, ano, seq = _parse_item_url(raw)
    pncp_id = _safe_str(raw.get("numero_controle_pncp")) or _safe_str(raw.get("id"))
    if not pncp_id and cnpj and ano and seq:
        pncp_id = f"{cnpj}-1-{seq.zfill(6)}/{ano}"

    pncp_url = (
        f"{PNCP_PUBLIC_EDITAL_BASE}/{cnpj}/{ano}/{seq}"
        if (cnpj and ano and seq)
        else "https://pncp.gov.br/app/editais?pagina=1"
    )

    data_fim = (
        _safe_str(raw.get("data_fim_recebimento_propostas"))
        or _safe_str(raw.get("data_fim_vigencia"))
    )
    data_inicio = (
        _safe_str(raw.get("data_inicio_recebimento_propostas"))
        or _safe_str(raw.get("data_inicio_vigencia"))
    )

    return {
        "pncp_id": pncp_id,
        "title": _safe_str(raw.get("title")),
        "objeto": _safe_str(raw.get("description")),
        "informacao_complementar": _safe_str(raw.get("informacao_complementar")),
        "orgao_cnpj": cnpj,
        "orgao_nome": _safe_str(raw.get("orgao_nome")),
        "unidade_nome": _safe_str(raw.get("unidade_nome")),
        "esfera_nome": _safe_str(raw.get("esfera_nome")),
        "poder_nome": _safe_str(raw.get("poder_nome")),
        "uf": _safe_str(raw.get("uf")).upper(),
        "municipio": _safe_str(raw.get("municipio_nome")),
        "ano": ano,
        "sequencial": seq,
        "numero": _safe_str(raw.get("numero")),
        "modalidade_id": _safe_str(raw.get("modalidade_licitacao_id")),
        "modalidade_nome": _safe_str(raw.get("modalidade_licitacao_nome")),
        "modo_disputa": _safe_str(raw.get("modo_disputa_nome")),
        "situacao_nome": _safe_str(raw.get("situacao_nome")),
        "cancelado": bool(raw.get("cancelado")),
        "srp": bool(raw.get("srp")),
        "orcamento_sigiloso": bool(raw.get("indicador_orcamento_sigiloso")),
        "valor_estimado": _safe_float(raw.get("valor_total_estimado")),
        "criterio_julgamento": _safe_str(raw.get("criterio_julgamento_nome")),
        "data_publicacao": _safe_str(raw.get("data_publicacao_pncp")),
        "data_atualizacao": _safe_str(raw.get("data_atualizacao_pncp")),
        "data_abertura": data_inicio,
        "data_encerramento": data_fim,
        "usuario_nome": _safe_str(raw.get("usuario_nome")),
        "link_pncp": pncp_url,
        "link_sistema_origem": _safe_str(raw.get("link_sistema_origem")),
        "link_processo_eletronico": _safe_str(raw.get("link_processo_eletronico")),
        "matched_queries": [matched_query],
        "synced_at": datetime.now(timezone.utc).isoformat(),
    }


class PNCPClient:
    """Cliente assíncrono com controle de concorrência e retry para o PNCP."""

    def __init__(self, timeout: float = 25.0, max_concurrency: int = 3) -> None:
        self.timeout = timeout
        self._semaphore = asyncio.Semaphore(max_concurrency)

    async def _get_json(
        self,
        client: httpx.AsyncClient,
        url: str,
        params: dict[str, Any] | None = None,
        retries: int = 2,
    ) -> Any:
        last_exc: Exception | None = None
        for attempt in range(retries + 1):
            try:
                async with self._semaphore:
                    resp = await client.get(url, params=params, headers=DEFAULT_HEADERS)
                if resp.status_code == 204:
                    return []
                if resp.status_code == 429 and attempt < retries:
                    await asyncio.sleep(1.5 * (attempt + 1))
                    continue
                resp.raise_for_status()
                return resp.json()
            except (httpx.HTTPError, ValueError) as exc:
                last_exc = exc
                if attempt < retries:
                    await asyncio.sleep(0.8 * (attempt + 1))
                else:
                    raise
        if last_exc:
            raise last_exc
        return {}

    async def search_editais(
        self,
        queries: list[str],
        status: str = "recebendo_proposta",
        ufs: list[str] | None = None,
        modalidades: list[str] | None = None,
        pages_per_query: int = 2,
        page_size: int = 50,
    ) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        """Executa múltiplas consultas em paralelo na busca do PNCP e deduplica."""
        clean_queries = [q.strip() for q in queries if q and q.strip()]
        if not clean_queries:
            clean_queries = ["desenvolvimento de software"]

        pages_per_query = max(1, min(pages_per_query, 5))
        page_size = max(10, min(page_size, 100))

        dedup: dict[str, dict[str, Any]] = {}
        errors: list[str] = []
        raw_total = 0

        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=True) as client:

            async def fetch_query(q: str) -> None:
                nonlocal raw_total
                for page in range(1, pages_per_query + 1):
                    params: dict[str, Any] = {
                        "tipos_documento": "edital",
                        "ordenacao": "-data",
                        "pagina": page,
                        "tam_pagina": page_size,
                        "status": status,
                        "q": q,
                    }
                    if ufs:
                        params["ufs"] = "|".join(u.upper() for u in ufs if u)
                    if modalidades:
                        params["modalidades"] = "|".join(str(m) for m in modalidades if m)

                    try:
                        payload = await self._get_json(client, PNCP_SEARCH_URL, params=params)
                    except Exception as exc:  # noqa: BLE001
                        errors.append(f"Erro na busca '{q}' (pág. {page}): {exc}")
                        break

                    items = payload.get("items") if isinstance(payload, dict) else []
                    if not items:
                        break

                    raw_total += len(items)
                    for raw in items:
                        normalized = normalize_search_item(raw, matched_query=q)
                        # Filtro defensivo de UF no cliente caso o PNCP retorne outro estado
                        if ufs and normalized["uf"] and normalized["uf"] not in {u.upper() for u in ufs}:
                            continue
                        pid = normalized["pncp_id"]
                        if pid in dedup:
                            existing_qs = dedup[pid]["matched_queries"]
                            if q not in existing_qs:
                                existing_qs.append(q)
                        else:
                            dedup[pid] = normalized

                    total_for_q = payload.get("total", 0) if isinstance(payload, dict) else 0
                    if page * page_size >= total_for_q:
                        break

            await asyncio.gather(*(fetch_query(q) for q in clean_queries))

        meta = {
            "queries_executed": clean_queries,
            "raw_fetched": raw_total,
            "unique_fetched": len(dedup),
            "errors": errors,
        }
        return list(dedup.values()), meta

    async def fetch_purchase_details(
        self, cnpj: str, ano: str, sequencial: str
    ) -> dict[str, Any]:
        """Busca arquivos (editais/TR/ETP) e itens de uma compra diretamente no PNCP."""
        arquivos_url = f"{PNCP_API_BASE}/orgaos/{cnpj}/compras/{ano}/{sequencial}/arquivos"
        itens_url = f"{PNCP_API_BASE}/orgaos/{cnpj}/compras/{ano}/{sequencial}/itens"

        async with httpx.AsyncClient(timeout=self.timeout, follow_redirects=True) as client:
            arquivos_task = self._get_json(client, arquivos_url)
            itens_task = self._get_json(
                client, itens_url, params={"pagina": 1, "tamanhoPagina": 100}
            )
            results = await asyncio.gather(arquivos_task, itens_task, return_exceptions=True)

        arquivos_raw = results[0] if not isinstance(results[0], Exception) else []
        itens_raw = results[1] if not isinstance(results[1], Exception) else []

        arquivos = []
        if isinstance(arquivos_raw, list):
            for doc in arquivos_raw:
                if not isinstance(doc, dict):
                    continue
                if doc.get("statusAtivo") is False:
                    continue
                arquivos.append(
                    {
                        "titulo": _safe_str(doc.get("titulo")) or "Documento",
                        "tipo": _safe_str(doc.get("tipoDocumentoNome") or doc.get("tipoDocumentoDescricao")),
                        "url": _safe_str(doc.get("url") or doc.get("uri")),
                        "data_publicacao": _safe_str(doc.get("dataPublicacaoPncp")),
                    }
                )

        itens = []
        if isinstance(itens_raw, list):
            for it in itens_raw:
                if not isinstance(it, dict):
                    continue
                itens.append(
                    {
                        "numero": it.get("numeroItem"),
                        "descricao": _safe_str(it.get("descricao")),
                        "informacao_complementar": _safe_str(it.get("informacaoComplementar")),
                        "tipo": _safe_str(it.get("materialOuServicoNome")),
                        "quantidade": _safe_float(it.get("quantidade")),
                        "unidade_medida": _safe_str(it.get("unidadeMedida")),
                        "valor_unitario": _safe_float(it.get("valorUnitarioEstimado")),
                        "valor_total": _safe_float(it.get("valorTotal")),
                        "orcamento_sigiloso": bool(it.get("orcamentoSigiloso")),
                        "criterio_julgamento": _safe_str(it.get("criterioJulgamentoNome")),
                        "situacao": _safe_str(it.get("situacaoCompraItemNome")),
                    }
                )

        return {
            "arquivos": arquivos,
            "itens": itens,
            "errors": [
                str(r) for r in results if isinstance(r, Exception)
            ],
        }
