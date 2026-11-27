# Radar PNCP · Licitações de Software

Ferramenta aberta e gratuita integrada à API pública do **PNCP (Portal Nacional de Contratações Públicas)** para buscar, classificar e fazer triagem de licitações de desenvolvimento de software, SaaS, sistemas web, aplicativos e projetos de dados/IA.

## Versão Online (GitHub Pages — Desktop e Mobile)

Acesse direto pelo navegador (sem precisar instalar nada, com suporte a **Adicionar à Tela de Início** no celular):

https://fernando-freires.github.io/radar-pncp-software/

A versão estática em `docs/` consome diretamente a API pública do PNCP via CORS no navegador, classifica os editais por score de aderência e guarda favoritos, anotações e perfis no dispositivo (`localStorage`), com opção de backup/restauração em JSON e exportação CSV.

## Versão Local em Python (FastAPI + SQLite)

Se preferir rodar localmente com banco SQLite (`data/pncp_radar.db`):

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python run.py
```

O servidor inicia em `http://127.0.0.1:8000`.

## Principais Recursos

- **Busca multi-termo no PNCP:** consulta vários termos de software em paralelo e remove duplicados.
- **Score de aderência (0–100) e categorias:** separa *Desenvolvimento / Fábrica*, *SaaS / Gestão* e *Dados / IA* de falsos positivos (hardware, obras, insumos) e **licenças de prateleira** (Adobe, Microsoft, Figma, antivírus etc.).
- **Interface mobile-first:** gaveta deslizante de filtros no celular, atalhos rápidos por toque, cards responsivos e suporte PWA.
- **Itens e editais (PDF) ao vivo:** carrega anexos e tabela/cards de itens direto da API do PNCP.
- **Triagem e anotações:** acompanhe oportunidades como *Favorito*, *Analisando*, *Proposta* ou *Descartado*.
