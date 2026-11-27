"""Classificador e filtro inteligente de licitações de software."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any


def normalize_text(text: str | None) -> str:
    """Remove acentos e normaliza espaços para comparação robusta."""
    if not text:
        return ""
    decomposed = unicodedata.normalize("NFKD", text)
    ascii_text = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", ascii_text).strip().lower()


# Termos fortes de desenvolvimento sob medida / fábrica de software
DEV_STRONG_TERMS: list[tuple[str, int, str]] = [
    ("desenvolvimento de software", 36, "Desenvolvimento de software"),
    ("fabrica de software", 40, "Fábrica de software"),
    ("desenvolvimento de sistema", 34, "Desenvolvimento de sistemas"),
    ("desenvolvimento de aplicativo", 34, "Aplicativo"),
    ("aplicativo movel", 30, "App mobile"),
    ("aplicativo mobile", 30, "App mobile"),
    ("sistema web", 28, "Sistema web"),
    ("solucao web", 28, "Solução web"),
    ("plataforma web", 26, "Plataforma web"),
    ("plataforma digital", 22, "Plataforma digital"),
    ("desenvolvimento web", 30, "Desenvolvimento web"),
    ("sustentacao de sistemas", 30, "Sustentação"),
    ("manutencao evolutiva", 30, "Manutenção evolutiva"),
    ("manutencao adaptativa", 28, "Manutenção adaptativa"),
    ("manutencao corretiva de sistema", 28, "Manutenção de sistema"),
    ("evolucao de software", 30, "Evolução de software"),
    ("engenharia de software", 32, "Engenharia de software"),
    ("codigo-fonte", 26, "Código-fonte"),
    ("codigo fonte", 26, "Código-fonte"),
    ("pontos de funcao", 28, "Pontos de função"),
    ("ponto de funcao", 28, "Pontos de função"),
    ("metodologia agil", 24, "Metodologia ágil"),
    ("scrum", 22, "Scrum"),
    ("squad", 24, "Squad"),
    ("integracao de sistemas", 24, "Integração de sistemas"),
    ("migracao de dados", 22, "Migração de dados"),
    ("migracao de sistema", 24, "Migração de sistema"),
    ("modernizacao de sistema", 26, "Modernização"),
    ("portal institucional", 22, "Portal"),
    ("portal web", 24, "Portal web"),
    ("website", 20, "Website"),
    ("sitio eletronico", 20, "Sítio eletrônico"),
    ("api rest", 24, "API"),
    ("microsservicos", 24, "Microsserviços"),
    ("devops", 22, "DevOps"),
    ("teste de software", 24, "QA / Testes"),
    ("qualidade de software", 24, "QA / Qualidade"),
    ("ux/ui", 22, "UX/UI"),
    ("prototipacao", 18, "Prototipação"),
    ("arquitetura de software", 28, "Arquitetura"),
    ("customizacao de sistema", 26, "Customização"),
    ("implantacao de sistema", 20, "Implantação"),
    ("software sob medida", 38, "Sob medida"),
    ("software sob encomenda", 38, "Sob encomenda"),
    ("desenvolvimento e manutencao", 28, "Dev & Manutenção"),
    ("desenvolvimento de portal", 28, "Portal"),
    ("desenvolvimento de plataforma", 30, "Plataforma"),
    ("desenvolvimento de solucao", 26, "Solução"),
    ("desenvolvimento e implantacao", 28, "Dev & Implantação"),
    ("desenvolvimento e migracao", 28, "Dev & Migração"),
    ("desenvolvimento de app", 32, "App mobile"),
    ("criacao de aplicativo", 30, "App mobile"),
    ("criacao de site", 24, "Website"),
    ("criacao de portal", 24, "Portal"),
    ("solucao de software", 26, "Solução de software"),
    ("sistema de informacao", 22, "Sistema de informação"),
    ("sistemas de informacao", 22, "Sistemas de informação"),
    ("migracao de base", 24, "Migração de dados"),
    ("migracao de bases", 24, "Migração de dados"),
    ("transferencia de tecnologia", 14, "Transferência de tec."),
    ("unidade de servico tecnico", 24, "UST"),
    ("ust", 18, "UST"),
]

# Termos de SaaS / sistemas prontos / locação
SAAS_TERMS: list[tuple[str, int, str]] = [
    ("locacao de software", 24, "Locação de software"),
    ("cessao de direito de uso", 22, "Cessão de uso"),
    ("software como servico", 26, "SaaS"),
    ("saas", 26, "SaaS"),
    ("sistema informatizado", 22, "Sistema informatizado"),
    ("sistema integrado de gestao", 24, "Sistema de gestão"),
    ("sistema de gestao", 22, "Sistema de gestão"),
    ("sistema eletronico", 18, "Sistema eletrônico"),
    ("erp", 22, "ERP"),
    ("crm", 20, "CRM"),
    ("ged", 18, "GED"),
    ("software de gestao", 24, "Software de gestão"),
    ("sistema em nuvem", 22, "Nuvem"),
    ("hospedagem e manutencao", 18, "Hospedagem"),
    ("suporte tecnico de sistema", 18, "Suporte de sistema"),
]

# Termos de Dados, BI e Inteligência Artificial
DATA_AI_TERMS: list[tuple[str, int, str]] = [
    ("inteligencia artificial", 30, "IA"),
    ("machine learning", 30, "Machine Learning"),
    ("aprendizado de maquina", 28, "Machine Learning"),
    ("business intelligence", 28, "BI"),
    ("ciencia de dados", 28, "Ciência de Dados"),
    ("engenharia de dados", 28, "Engenharia de Dados"),
    ("analytics", 22, "Analytics"),
    ("painel gerencial", 20, "Dashboard / BI"),
    ("automacao de processos", 24, "Automação / RPA"),
    ("rpa", 22, "RPA"),
    ("chatbot", 24, "Chatbot"),
    ("assistente virtual", 22, "Assistente virtual"),
    ("big data", 24, "Big Data"),
    ("banco de dados", 16, "Banco de dados"),
    ("geoprocessamento", 20, "Geoprocessamento"),
]

# Termos genéricos de software (apoio)
GENERAL_SOFTWARE_TERMS: list[tuple[str, int, str]] = [
    ("software", 14, "Software"),
    ("tecnologia da informacao", 10, "TI"),
    ("solucao tecnologica", 14, "Solução tecnológica"),
    ("aplicacao web", 20, "Aplicação web"),
    ("aplicacoes", 10, "Aplicações"),
    ("sistema", 6, "Sistema"),
]

# Licenças de prateleira / revenda (normalmente NÃO é para desenvolver software)
OFF_THE_SHELF_TERMS: list[str] = [
    "adobe",
    "creative cloud",
    "photoshop",
    "illustrator",
    "acrobat",
    "microsoft 365",
    "office 365",
    "microsoft office",
    "windows server",
    "windows 11",
    "microsoft azure",
    "enterprise agreement",
    "coreldraw",
    "corel draw",
    "autocad",
    "autodesk",
    "revit",
    "sketchup",
    "solidworks",
    "antivirus",
    "kaspersky",
    "eset",
    "bitdefender",
    "sophos",
    "fortinet",
    "fortigate",
    "vmware",
    "veeam",
    "google workspace",
    "capcut",
    "streamyard",
    "canva pro",
    "zoom",
    "teamviewer",
    "anydesk",
    "power bi pro",
    "figma",
    "jira",
    "confluence",
    "atlassian",
    "jetbrains",
    "postman",
    "miro",
    "arcgis",
    "salesforce",
    "zendesk",
    "sap ",
    "licenciamento de produtos microsoft",
    "licencas de software de prateleira",
    "licencas de uso da ferramenta",
    "licenca de uso da ferramenta",
    "renovacao de licencas",
    "aquisicao de licencas",
    "fornecimento de licencas",
    "subscricao de licencas",
    "subscricoes de licencas",
    "licencas para software audiovisual",
]

# Falsos positivos clássicos (hardware, obras, insumos, saúde, etc.)
NOISE_TERMS: list[str] = [
    "aquisicao de computadores",
    "aquisicao de notebooks",
    "aquisicao de impressoras",
    "toner",
    "cartucho",
    "mobiliario",
    "cadeira",
    "veiculo",
    "onibus",
    "caminhao",
    "combustivel",
    "medicamento",
    "hospitalar",
    "material medico",
    "material de expediente",
    "material de limpeza",
    "generos alimenticios",
    "merenda escolar",
    "ar condicionado",
    "pavimentacao",
    "obra de engenharia",
    "reforma predial",
    "construcao civil",
    "uniforme",
    "fardamento",
    "pneus",
    "pecas automotivas",
    "cftv",
    "camera de seguranca",
    "nobreak",
    "switch",
    "cabeamento estruturado",
    "fibra optica",
    "link de internet",
    "telefonia movel",
    "outsourcing de impressao",
]


@dataclass
class FilterPreset:
    id: str
    name: str
    description: str
    queries: list[str]
    hide_off_the_shelf: bool = True
    min_score: int = 25
    categories: list[str] = field(default_factory=list)


BUILTIN_PRESETS: list[FilterPreset] = [
    FilterPreset(
        id="dev_sob_medida",
        name="Desenvolvimento & Fábrica de Software",
        description="Foco em criar, evoluir ou sustentar sistemas web, apps, portais e integrações.",
        queries=[
            "desenvolvimento de software",
            "fábrica de software",
            "desenvolvimento de sistema",
            "sistema web",
            "aplicativo mobile",
            "sustentação de sistemas",
        ],
        hide_off_the_shelf=True,
        min_score=25,
        categories=["dev", "dados_ia"],
    ),
    FilterPreset(
        id="saas_gestao",
        name="SaaS & Sistemas de Gestão",
        description="Locação de software, ERP, portais, sistemas em nuvem e implantação.",
        queries=[
            "locação de software",
            "sistema de gestão",
            "software como serviço",
            "sistema informatizado",
            "implantação de sistema",
        ],
        hide_off_the_shelf=True,
        min_score=20,
        categories=["saas", "dev"],
    ),
    FilterPreset(
        id="dados_ia",
        name="Dados, BI & Inteligência Artificial",
        description="Projetos de IA, Business Intelligence, automação (RPA), dashboards e migração de dados.",
        queries=[
            "inteligência artificial",
            "business intelligence",
            "automação de processos",
            "migração de dados",
            "chatbot",
        ],
        hide_off_the_shelf=True,
        min_score=20,
        categories=["dados_ia", "dev"],
    ),
    FilterPreset(
        id="todos_software",
        name="Panorama Completo de Software",
        description="Varredura ampla combinando desenvolvimento, SaaS, dados/IA e licenciamento.",
        queries=[
            "desenvolvimento de software",
            "sistema de gestão",
            "fábrica de software",
            "locação de software",
            "inteligência artificial",
            "software",
        ],
        hide_off_the_shelf=False,
        min_score=15,
        categories=[],
    ),
]


def _term_in_text(term: str, normalized_text: str) -> bool:
    """Match phrase with word boundaries to avoid accidental substring hits."""
    if len(term) <= 3:
        return bool(re.search(rf"\b{re.escape(term)}\b", normalized_text))
    return term in normalized_text


def analyze_tender(
    objeto: str,
    informacao_complementar: str | None = None,
    extra_include: list[str] | None = None,
    extra_exclude: list[str] | None = None,
) -> dict[str, Any]:
    """Calcula relevância (0-100), categoria, tags e flags para uma licitação."""
    norm_obj = normalize_text(objeto)
    norm_comp = normalize_text(informacao_complementar)
    full_text = f"{norm_obj} {norm_comp}".strip()

    score = 0
    dev_hits = 0
    saas_hits = 0
    ai_hits = 0
    matched_tags: list[str] = []
    seen_tags: set[str] = set()

    def add_tag(label: str) -> None:
        if label not in seen_tags:
            seen_tags.add(label)
            matched_tags.append(label)

    # 1. Sinais positivos (peso maior quando aparece no objeto principal)
    for term, weight, label in DEV_STRONG_TERMS:
        if _term_in_text(term, norm_obj):
            score += weight
            dev_hits += 1
            add_tag(label)
        elif _term_in_text(term, norm_comp):
            score += max(6, weight // 2)
            dev_hits += 1
            add_tag(label)

    for term, weight, label in DATA_AI_TERMS:
        if _term_in_text(term, norm_obj):
            score += weight
            ai_hits += 1
            add_tag(label)
        elif _term_in_text(term, norm_comp):
            score += max(6, weight // 2)
            ai_hits += 1
            add_tag(label)

    for term, weight, label in SAAS_TERMS:
        if _term_in_text(term, norm_obj):
            score += weight
            saas_hits += 1
            add_tag(label)
        elif _term_in_text(term, norm_comp):
            score += max(5, weight // 2)
            saas_hits += 1
            add_tag(label)

    for term, weight, label in GENERAL_SOFTWARE_TERMS:
        if _term_in_text(term, norm_obj):
            score += weight
            add_tag(label)

    # Termos extras definidos pelo usuário
    if extra_include:
        for raw_kw in extra_include:
            kw = normalize_text(raw_kw)
            if kw and _term_in_text(kw, full_text):
                score += 22
                add_tag(raw_kw.strip())

    # 2. Detecção de licença de prateleira / revenda
    off_the_shelf_obj = [t for t in OFF_THE_SHELF_TERMS if _term_in_text(t, norm_obj)]
    off_the_shelf_comp = [t for t in OFF_THE_SHELF_TERMS if _term_in_text(t, norm_comp)]
    has_explicit_dev_service = any(
        _term_in_text(t, norm_obj)
        for t in (
            "fabrica de software",
            "servicos de desenvolvimento",
            "servico de desenvolvimento",
            "desenvolvimento e manutencao",
            "software sob medida",
            "software sob encomenda",
            "sustentacao de sistemas",
            "pontos de funcao",
            "ponto de funcao",
        )
    )
    is_off_the_shelf = (
        (len(off_the_shelf_obj) > 0 and not has_explicit_dev_service)
        or (len(off_the_shelf_comp) > 0 and dev_hits == 0)
    )

    if is_off_the_shelf:
        score = min(score, 32)
        score -= 18
        add_tag("Licença de prateleira")

    # 3. Penalização para ruído / hardware / itens não-software
    noise_matches = [t for t in NOISE_TERMS if _term_in_text(t, norm_obj)]
    if noise_matches:
        if dev_hits == 0 and ai_hits == 0 and saas_hits == 0:
            score -= 35
        else:
            score -= 12

    # Exclusões personalizadas
    excluded_by_custom = False
    if extra_exclude:
        for raw_kw in extra_exclude:
            kw = normalize_text(raw_kw)
            if kw and _term_in_text(kw, full_text):
                excluded_by_custom = True
                score = 0
                break

    # 4. Determinação da categoria principal
    is_rental_saas = saas_hits > 0 and any(
        _term_in_text(t, norm_obj)
        for t in ("cessao de direito de uso", "locacao de software", "locacao de solucao", "software como servico", "saas")
    )

    if is_off_the_shelf:
        category = "licenca"
        category_label = "Licença / Revenda"
    elif is_rental_saas and not has_explicit_dev_service:
        category = "saas"
        category_label = "SaaS / Sistema Pronto"
    elif dev_hits > 0 and dev_hits >= ai_hits:
        category = "dev"
        category_label = "Desenvolvimento / Fábrica"
    elif ai_hits > 0:
        category = "dados_ia"
        category_label = "Dados / IA / Automação"
    elif saas_hits > 0:
        category = "saas"
        category_label = "SaaS / Sistema Pronto"
    elif score >= 14 and not noise_matches:
        category = "ti_geral"
        category_label = "Software / TI Geral"
    else:
        category = "outro"
        category_label = "Baixa aderência"

    final_score = max(0, min(100, score))

    return {
        "relevance_score": final_score,
        "category": category,
        "category_label": category_label,
        "matched_tags": matched_tags[:8],
        "is_off_the_shelf": is_off_the_shelf,
        "excluded_by_custom": excluded_by_custom,
    }
