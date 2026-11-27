/* Classificador e filtro inteligente de licitações de software (versão browser) */

window.SoftwareFilter = (() => {
  function normalizeText(text) {
    if (!text) return "";
    return String(text)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  const DEV_STRONG_TERMS = [
    ["desenvolvimento de software", 36, "Desenvolvimento de software"],
    ["fabrica de software", 40, "Fábrica de software"],
    ["desenvolvimento de sistema", 34, "Desenvolvimento de sistemas"],
    ["desenvolvimento de aplicativo", 34, "Aplicativo"],
    ["aplicativo movel", 30, "App mobile"],
    ["aplicativo mobile", 30, "App mobile"],
    ["sistema web", 28, "Sistema web"],
    ["solucao web", 28, "Solução web"],
    ["plataforma web", 26, "Plataforma web"],
    ["plataforma digital", 22, "Plataforma digital"],
    ["desenvolvimento web", 30, "Desenvolvimento web"],
    ["sustentacao de sistemas", 30, "Sustentação"],
    ["manutencao evolutiva", 30, "Manutenção evolutiva"],
    ["manutencao adaptativa", 28, "Manutenção adaptativa"],
    ["manutencao corretiva de sistema", 28, "Manutenção de sistema"],
    ["evolucao de software", 30, "Evolução de software"],
    ["engenharia de software", 32, "Engenharia de software"],
    ["codigo-fonte", 26, "Código-fonte"],
    ["codigo fonte", 26, "Código-fonte"],
    ["pontos de funcao", 28, "Pontos de função"],
    ["ponto de funcao", 28, "Pontos de função"],
    ["metodologia agil", 24, "Metodologia ágil"],
    ["scrum", 22, "Scrum"],
    ["squad", 24, "Squad"],
    ["integracao de sistemas", 24, "Integração de sistemas"],
    ["migracao de dados", 22, "Migração de dados"],
    ["migracao de sistema", 24, "Migração de sistema"],
    ["modernizacao de sistema", 26, "Modernização"],
    ["portal institucional", 22, "Portal"],
    ["portal web", 24, "Portal web"],
    ["website", 20, "Website"],
    ["sitio eletronico", 20, "Sítio eletrônico"],
    ["api rest", 24, "API"],
    ["microsservicos", 24, "Microsserviços"],
    ["devops", 22, "DevOps"],
    ["teste de software", 24, "QA / Testes"],
    ["qualidade de software", 24, "QA / Qualidade"],
    ["ux/ui", 22, "UX/UI"],
    ["prototipacao", 18, "Prototipação"],
    ["arquitetura de software", 28, "Arquitetura"],
    ["customizacao de sistema", 26, "Customização"],
    ["implantacao de sistema", 20, "Implantação"],
    ["software sob medida", 38, "Sob medida"],
    ["software sob encomenda", 38, "Sob encomenda"],
    ["desenvolvimento e manutencao", 28, "Dev & Manutenção"],
    ["desenvolvimento de portal", 28, "Portal"],
    ["desenvolvimento de plataforma", 30, "Plataforma"],
    ["desenvolvimento de solucao", 26, "Solução"],
    ["desenvolvimento e implantacao", 28, "Dev & Implantação"],
    ["desenvolvimento e migracao", 28, "Dev & Migração"],
    ["desenvolvimento de app", 32, "App mobile"],
    ["criacao de aplicativo", 30, "App mobile"],
    ["criacao de site", 24, "Website"],
    ["criacao de portal", 24, "Portal"],
    ["solucao de software", 26, "Solução de software"],
    ["sistema de informacao", 22, "Sistema de informação"],
    ["sistemas de informacao", 22, "Sistemas de informação"],
    ["migracao de base", 24, "Migração de dados"],
    ["migracao de bases", 24, "Migração de dados"],
    ["transferencia de tecnologia", 14, "Transferência de tec."],
    ["unidade de servico tecnico", 24, "UST"],
    ["ust", 18, "UST"],
  ];

  const SAAS_TERMS = [
    ["locacao de software", 24, "Locação de software"],
    ["cessao de direito de uso", 22, "Cessão de uso"],
    ["software como servico", 26, "SaaS"],
    ["saas", 26, "SaaS"],
    ["sistema informatizado", 22, "Sistema informatizado"],
    ["sistema integrado de gestao", 24, "Sistema de gestão"],
    ["sistema de gestao", 22, "Sistema de gestão"],
    ["sistema eletronico", 18, "Sistema eletrônico"],
    ["erp", 22, "ERP"],
    ["crm", 20, "CRM"],
    ["ged", 18, "GED"],
    ["software de gestao", 24, "Software de gestão"],
    ["sistema em nuvem", 22, "Nuvem"],
    ["hospedagem e manutencao", 18, "Hospedagem"],
    ["suporte tecnico de sistema", 18, "Suporte de sistema"],
  ];

  const DATA_AI_TERMS = [
    ["inteligencia artificial", 30, "IA"],
    ["machine learning", 30, "Machine Learning"],
    ["aprendizado de maquina", 28, "Machine Learning"],
    ["business intelligence", 28, "BI"],
    ["ciencia de dados", 28, "Ciência de Dados"],
    ["engenharia de dados", 28, "Engenharia de Dados"],
    ["analytics", 22, "Analytics"],
    ["painel gerencial", 20, "Dashboard / BI"],
    ["automacao de processos", 24, "Automação / RPA"],
    ["rpa", 22, "RPA"],
    ["chatbot", 24, "Chatbot"],
    ["assistente virtual", 22, "Assistente virtual"],
    ["big data", 24, "Big Data"],
    ["banco de dados", 16, "Banco de dados"],
    ["geoprocessamento", 20, "Geoprocessamento"],
  ];

  const GENERAL_SOFTWARE_TERMS = [
    ["software", 14, "Software"],
    ["tecnologia da informacao", 10, "TI"],
    ["solucao tecnologica", 14, "Solução tecnológica"],
    ["aplicacao web", 20, "Aplicação web"],
    ["aplicacoes", 10, "Aplicações"],
    ["sistema", 6, "Sistema"],
  ];

  const OFF_THE_SHELF_TERMS = [
    "adobe", "creative cloud", "photoshop", "illustrator", "acrobat",
    "microsoft 365", "office 365", "microsoft office", "windows server",
    "windows 11", "microsoft azure", "enterprise agreement",
    "coreldraw", "corel draw", "autocad", "autodesk", "revit", "sketchup",
    "solidworks", "antivirus", "kaspersky", "eset", "bitdefender", "sophos",
    "fortinet", "fortigate", "vmware", "veeam", "google workspace", "capcut",
    "streamyard", "canva pro", "zoom", "teamviewer", "anydesk", "power bi pro",
    "figma", "jira", "confluence", "atlassian", "jetbrains", "postman",
    "miro", "arcgis", "salesforce", "zendesk", "sap ",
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
  ];

  const NOISE_TERMS = [
    "aquisicao de computadores", "aquisicao de notebooks", "aquisicao de impressoras",
    "toner", "cartucho", "mobiliario", "cadeira", "veiculo", "onibus", "caminhao",
    "combustivel", "medicamento", "hospitalar", "material medico",
    "material de expediente", "material de limpeza", "generos alimenticios",
    "merenda escolar", "ar condicionado", "pavimentacao", "obra de engenharia",
    "reforma predial", "construcao civil", "uniforme", "fardamento", "pneus",
    "pecas automotivas", "cftv", "camera de seguranca", "nobreak", "switch",
    "cabeamento estruturado", "fibra optica", "link de internet",
    "telefonia movel", "outsourcing de impressao",
  ];

  const BUILTIN_PRESETS = [
    {
      id: "dev_sob_medida",
      name: "Desenvolvimento & Fábrica de Software",
      description: "Foco em criar, evoluir ou sustentar sistemas web, apps, portais e integrações.",
      queries: [
        "desenvolvimento de software",
        "fábrica de software",
        "desenvolvimento de sistema",
        "sistema web",
        "aplicativo mobile",
        "sustentação de sistemas",
      ],
      ufs: [],
      hide_off_the_shelf: true,
      min_score: 25,
      builtin: true,
    },
    {
      id: "saas_gestao",
      name: "SaaS & Sistemas de Gestão",
      description: "Locação de software, ERP, portais, sistemas em nuvem e implantação.",
      queries: [
        "locação de software",
        "sistema de gestão",
        "software como serviço",
        "sistema informatizado",
        "implantação de sistema",
      ],
      ufs: [],
      hide_off_the_shelf: true,
      min_score: 20,
      builtin: true,
    },
    {
      id: "dados_ia",
      name: "Dados, BI & Inteligência Artificial",
      description: "Projetos de IA, Business Intelligence, automação (RPA), dashboards e migração.",
      queries: [
        "inteligência artificial",
        "business intelligence",
        "automação de processos",
        "migração de dados",
        "chatbot",
      ],
      ufs: [],
      hide_off_the_shelf: true,
      min_score: 20,
      builtin: true,
    },
    {
      id: "todos_software",
      name: "Panorama Completo de Software",
      description: "Varredura ampla combinando desenvolvimento, SaaS, dados/IA e licenciamento.",
      queries: [
        "desenvolvimento de software",
        "sistema de gestão",
        "fábrica de software",
        "locação de software",
        "inteligência artificial",
        "software",
      ],
      ufs: [],
      hide_off_the_shelf: false,
      min_score: 15,
      builtin: true,
    },
  ];

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function termInText(term, normalizedText) {
    if (!term || !normalizedText) return false;
    if (term.length <= 3) {
      return new RegExp(`\\b${escapeRegex(term)}\\b`).test(normalizedText);
    }
    return normalizedText.includes(term);
  }

  function analyzeTender(objeto, informacaoComplementar = "") {
    const normObj = normalizeText(objeto);
    const normComp = normalizeText(informacaoComplementar);

    let score = 0;
    let devHits = 0;
    let saasHits = 0;
    let aiHits = 0;
    const matchedTags = [];
    const seenTags = new Set();

    function addTag(label) {
      if (!seenTags.has(label)) {
        seenTags.add(label);
        matchedTags.push(label);
      }
    }

    for (const [term, weight, label] of DEV_STRONG_TERMS) {
      if (termInText(term, normObj)) {
        score += weight;
        devHits += 1;
        addTag(label);
      } else if (termInText(term, normComp)) {
        score += Math.max(6, Math.floor(weight / 2));
        devHits += 1;
        addTag(label);
      }
    }

    for (const [term, weight, label] of DATA_AI_TERMS) {
      if (termInText(term, normObj)) {
        score += weight;
        aiHits += 1;
        addTag(label);
      } else if (termInText(term, normComp)) {
        score += Math.max(6, Math.floor(weight / 2));
        aiHits += 1;
        addTag(label);
      }
    }

    for (const [term, weight, label] of SAAS_TERMS) {
      if (termInText(term, normObj)) {
        score += weight;
        saasHits += 1;
        addTag(label);
      } else if (termInText(term, normComp)) {
        score += Math.max(5, Math.floor(weight / 2));
        saasHits += 1;
        addTag(label);
      }
    }

    for (const [term, weight, label] of GENERAL_SOFTWARE_TERMS) {
      if (termInText(term, normObj)) {
        score += weight;
        addTag(label);
      }
    }

    const offObj = OFF_THE_SHELF_TERMS.filter((t) => termInText(t, normObj));
    const offComp = OFF_THE_SHELF_TERMS.filter((t) => termInText(t, normComp));
    const hasExplicitDevService = [
      "fabrica de software",
      "servicos de desenvolvimento",
      "servico de desenvolvimento",
      "desenvolvimento e manutencao",
      "software sob medida",
      "software sob encomenda",
      "sustentacao de sistemas",
      "pontos de funcao",
      "ponto de funcao",
    ].some((t) => termInText(t, normObj));

    const isOffTheShelf =
      (offObj.length > 0 && !hasExplicitDevService) ||
      (offComp.length > 0 && devHits === 0);

    if (isOffTheShelf) {
      score = Math.min(score, 32) - 18;
      addTag("Licença de prateleira");
    }

    const noiseMatches = NOISE_TERMS.filter((t) => termInText(t, normObj));
    if (noiseMatches.length > 0) {
      if (devHits === 0 && aiHits === 0 && saasHits === 0) {
        score -= 35;
      } else {
        score -= 12;
      }
    }

    const isRentalSaas =
      saasHits > 0 &&
      [
        "cessao de direito de uso",
        "locacao de software",
        "locacao de solucao",
        "software como servico",
        "saas",
      ].some((t) => termInText(t, normObj));

    let category = "outro";
    let categoryLabel = "Baixa aderência";

    if (isOffTheShelf) {
      category = "licenca";
      categoryLabel = "Licença / Revenda";
    } else if (isRentalSaas && !hasExplicitDevService) {
      category = "saas";
      categoryLabel = "SaaS / Sistema Pronto";
    } else if (devHits > 0 && devHits >= aiHits) {
      category = "dev";
      categoryLabel = "Desenvolvimento / Fábrica";
    } else if (aiHits > 0) {
      category = "dados_ia";
      categoryLabel = "Dados / IA / Automação";
    } else if (saasHits > 0) {
      category = "saas";
      categoryLabel = "SaaS / Sistema Pronto";
    } else if (score >= 14 && noiseMatches.length === 0) {
      category = "ti_geral";
      categoryLabel = "Software / TI Geral";
    }

    return {
      relevance_score: Math.max(0, Math.min(100, score)),
      category,
      category_label: categoryLabel,
      matched_tags: matchedTags.slice(0, 8),
      is_off_the_shelf: isOffTheShelf,
    };
  }

  return {
    normalizeText,
    analyzeTender,
    BUILTIN_PRESETS,
  };
})();
