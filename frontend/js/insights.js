(() => {
  const api = window.ExoHabit;
  const errorBox = document.querySelector("#insights-error");
  const palettes = ["#63d7c6", "#b7a0e8", "#d0a967", "#78879d", "#bb8b9b"];
  const chartInstances = {};
  let catalogData = null;
  let modelData = null;
  let modelFeatureImportance = [];
  let catalogLoaded = false;
  let modelLoaded = false;

  function showError(text) {
    errorBox.textContent = text;
    errorBox.hidden = !text;
  }

  function metricValue(value) {
    return `${Number(value.mean).toFixed(4)} ± ${Number(value.std).toFixed(4)}`;
  }

  function makeChart(id, config) {
    if (!window.Chart) throw new Error("Charts could not load.");
    if (chartInstances[id]) chartInstances[id].destroy();
    const canvas = document.querySelector(`#${id}`);
    chartInstances[id] = new Chart(canvas, {
      ...config,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: {
            labels: { color: "#d5deeb", usePointStyle: true, boxWidth: 9 },
          },
          tooltip: {
            backgroundColor: "#111b2c",
            titleColor: "#f1f5fb",
            bodyColor: "#d5deeb",
          },
          ...config.options.plugins,
        },
        scales: {
          x: {
            ticks: { color: "#b9c5d5", maxRotation: 45, minRotation: 0 },
            grid: { color: "rgba(185,197,213,.10)" },
            ...config.options.scales.x,
          },
          y: {
            beginAtZero: true,
            ticks: { color: "#b9c5d5" },
            grid: { color: "rgba(185,197,213,.10)" },
            ...config.options.scales.y,
          },
        },
      },
    });
  }

  function histogram(id, distribution, color, label) {
    makeChart(id, {
      type: "bar",
      data: {
        labels: distribution.labels,
        datasets: [{
          label,
          data: distribution.counts,
          backgroundColor: `${color}99`,
          borderColor: color,
          borderWidth: 1,
          borderRadius: 3,
        }],
      },
      options: { plugins: {}, scales: { x: {}, y: {} } },
    });
  }

  function renderTopCandidates(items) {
    const root = document.querySelector("#insights-top-candidates");
    root.replaceChildren();
    for (const item of items) {
      const link = document.createElement("a");
      link.className = "top-candidate-row";
      link.href = api.planetURL(item.pl_name);
      const name = document.createElement("strong");
      name.textContent = item.pl_name;
      const tier = document.createElement("span");
      tier.className = `tier-tag tier-${item.tier}`;
      tier.textContent = `Tier ${item.tier}`;
      const status = document.createElement("span");
      status.className = "muted";
      status.textContent = item.label_status;
      const rank = document.createElement("span");
      rank.textContent = `Global rank #${item.rank}`;
      const index = document.createElement("strong");
      index.className = "screening-index";
      api.setScreeningIndex(index, item.screening_score);
      link.append(name, tier, status, rank, index);
      root.append(link);
    }
  }

  async function loadCatalog() {
    if (catalogLoaded) return;
    try {
      catalogData = await api.fetchJSON("/api/dashboard-summary");
      const data = catalogData;
      document.querySelector("#catalog-planets").textContent =
        data.summary.planets.toLocaleString();
      document.querySelector("#catalog-host-stars").textContent =
        data.summary.host_stars.toLocaleString();
      document.querySelector("#catalog-features").textContent =
        data.summary.available_features.toLocaleString();
      document.querySelector("#catalog-missing").textContent =
        `${data.summary.missing_value_percent.toFixed(1)}%`;
      histogram("radius-distribution", data.distributions.pl_rade, palettes[0], "Planets");
      histogram("mass-distribution", data.distributions.pl_bmasse, palettes[1], "Planets");
      histogram("period-distribution", data.distributions.pl_orbper, palettes[2], "Planets");
      histogram(
        "temperature-distribution",
        data.distributions.equilibrium_temperature_k,
        palettes[3],
        "Planets"
      );
      histogram("index-distribution", data.score_histogram, palettes[0], "Planets");
      const labels = Object.keys(data.label_status_counts);
      makeChart("label-status-counts", {
        type: "bar",
        data: {
          labels,
          datasets: [{
            label: "Catalog planets",
            data: labels.map((label) => data.label_status_counts[label]),
            backgroundColor: labels.map((_, index) => `${palettes[index]}99`),
            borderColor: labels.map((_, index) => palettes[index]),
            borderWidth: 1,
            borderRadius: 3,
          }],
        },
        options: { plugins: {}, scales: { x: {}, y: {} } },
      });
      const top = await api.fetchJSON("/api/explorer-planets?tier=top&n=6");
      renderTopCandidates(top.rows);
      catalogLoaded = true;
    } catch (error) {
      showError(error.message);
    }
  }

  function renderMetrics() {
    const body = document.querySelector("#metrics-rows");
    body.replaceChildren();
    for (const model of modelData.metrics) {
      const row = document.createElement("tr");
      const name = document.createElement("th");
      name.scope = "row";
      name.textContent = model.model;
      row.append(name);
      for (const key of ["accuracy", "precision", "recall", "f1", "roc_auc", "pr_auc"]) {
        const cell = document.createElement("td");
        cell.textContent = metricValue(model[key]);
        row.append(cell);
      }
      body.append(row);
    }
  }

  function renderConfusionMatrix(matrix) {
    const root = document.querySelector("#confusion-matrix");
    const values = [
      ["", "Predicted 0", "Predicted 1"],
      ["Actual 0", matrix.tn.toLocaleString(), matrix.fp.toLocaleString()],
      ["Actual 1", matrix.fn.toLocaleString(), matrix.tp.toLocaleString()],
    ];
    const table = document.createElement("table");
    table.className = "confusion-table";
    for (const [rowIndex, rowValues] of values.entries()) {
      const row = document.createElement("tr");
      for (const value of rowValues) {
        const cell = document.createElement(rowIndex === 0 ? "th" : "td");
        cell.textContent = value;
        row.append(cell);
      }
      table.append(row);
    }
    root.replaceChildren(table);
  }

  function renderModel() {
    const metrics = modelData;
    renderMetrics();
    document.querySelector("#base-rate-label").textContent =
      `Positive-label base-rate PR-AUC: ${Number(metrics.base_rate_pr_auc).toFixed(6)}.`;
    const primary = metrics.metrics.filter((item) => item.model.startsWith("Primary:"));
    const leakage = metrics.metrics.find(
      (item) => item.model === "Leakage comparison: XGBoost"
    );
    const comparison = leakage ? [...primary, leakage] : primary;
    makeChart("pr-auc-chart", {
      type: "bar",
      data: {
        labels: comparison.map((item) => item.model.replace("Primary: ", "")),
        datasets: [
          {
            label: "Mean PR-AUC",
            data: comparison.map((item) => item.pr_auc.mean),
            backgroundColor: comparison.map((item, index) =>
              index === comparison.length - 1 ? "#d0a96799" : "#63d7c699"
            ),
            borderColor: comparison.map((item, index) =>
              index === comparison.length - 1 ? "#d0a967" : "#63d7c6"
            ),
            borderWidth: 1,
            borderRadius: 3,
          },
          {
            type: "line",
            label: "Positive base rate",
            data: comparison.map(() => metrics.base_rate_pr_auc),
            borderColor: "#bb8b9b",
            borderDash: [5, 4],
            pointRadius: 0,
          },
        ],
      },
      options: {
        indexAxis: "y",
        plugins: {},
        scales: { x: { min: 0, max: 1 }, y: {} },
      },
    });
    makeChart("ablation-chart", {
      type: "bar",
      data: {
        labels: metrics.ablations.map((item) => item.name),
        datasets: [{
          label: "Mean PR-AUC",
          data: metrics.ablations.map((item) => item.pr_auc.mean),
          backgroundColor: ["#d0a96799", "#b7a0e899", "#bb8b9b99"],
          borderColor: ["#d0a967", "#b7a0e8", "#bb8b9b"],
          borderWidth: 1,
          borderRadius: 3,
        }],
      },
      options: {
        indexAxis: "y",
        plugins: {},
        scales: { x: { min: 0, max: 0.5 }, y: {} },
      },
    });
    const matrix = metrics.pooled_oof_confusion_matrices.find(
      (item) => item.model === "Primary: XGBoost"
    );
    if (matrix) renderConfusionMatrix(matrix);
    makeChart("model-importance", {
      type: "bar",
      data: {
        labels: modelFeatureImportance.slice(0, 12).map((item) => item.feature),
        datasets: [{
          label: "Split importance (not causal)",
          data: modelFeatureImportance.slice(0, 12).map((item) => item.importance),
          backgroundColor: "#b7a0e899",
          borderColor: "#b7a0e8",
          borderWidth: 1,
          borderRadius: 3,
        }],
      },
      options: {
        indexAxis: "y",
        plugins: {},
        scales: { x: {}, y: {} },
      },
    });
    modelLoaded = true;
  }

  function setTab(name, updateHash = true) {
    const activeTab = name === "model" ? "model" : "catalog";
    for (const tab of ["catalog", "model"]) {
      const isActive = tab === activeTab;
      document.querySelector(`#${tab}-tab`).setAttribute("aria-selected", String(isActive));
      document.querySelector(`#${tab}-panel`).hidden = !isActive;
    }
    if (updateHash) history.replaceState(null, "", `#${activeTab}`);
    showError("");
    const load = activeTab === "catalog" ? loadCatalog() : loadModel();
    load.then(() => {
      for (const chart of Object.values(chartInstances)) chart.resize();
    }).catch((error) => showError(error.message));
  }

  async function loadModel() {
    if (modelLoaded) return;
    try {
      const [catalog, dashboard, metrics] = await Promise.all([
        catalogData ? Promise.resolve(catalogData) : api.fetchJSON("/api/dashboard-summary"),
        api.fetchJSON("/api/dashboard-data"),
        api.fetchJSON("/api/model-metrics"),
      ]);
      catalogData = catalog;
      modelFeatureImportance = dashboard.feature_importance;
      modelData = metrics;
      renderModel();
    } catch (error) {
      showError(error.message);
    }
  }

  document.querySelectorAll("[data-insights-tab]").forEach((button) => {
    button.addEventListener("click", () => setTab(button.dataset.insightsTab));
  });
  window.addEventListener("hashchange", () => {
    if (["#catalog", "#model"].includes(window.location.hash)) {
      setTab(window.location.hash.slice(1), false);
    }
  });

  setTab(window.location.hash === "#model" ? "model" : "catalog", false);
})();
