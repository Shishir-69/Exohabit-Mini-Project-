(() => {
  const api = window.ExoHabit;
  const numberFormat = new Intl.NumberFormat("en-US");
  const formatMetricValue = (value) => (value + Number.EPSILON).toFixed(3);
  const number = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };
  let scatterChart;
  let chartObserver;
  let searchResults = [];
  let activeSuggestion = -1;
  let searchSequence = 0;
  let searchTimer;

  function showError(id, error) {
    const root = document.querySelector(`#${id}`);
    root.querySelector("p").textContent = error.message || "The data could not be loaded.";
    root.hidden = false;
  }

  function clearError(id) {
    const root = document.querySelector(`#${id}`);
    root.querySelector("p").textContent = "";
    root.hidden = true;
  }

  function requireCount(data, key) {
    if (data[key] === null || data[key] === undefined || data[key] === "") {
      throw new Error("The catalog summary is missing a valid count.");
    }
    const value = Number(data[key]);
    if (!Number.isInteger(value) || value < 0) {
      throw new Error("The catalog summary is missing a valid count.");
    }
    return value;
  }

  async function loadChart() {
    if (chartObserver) {
      chartObserver.disconnect();
      chartObserver = null;
    }
    const loading = document.querySelector("#home-chart-loading");
    const canvas = document.querySelector("#home-catalog-scatter");
    loading.hidden = false;
    clearError("home-chart-error");
    try {
      const data = await api.fetchJSON("/api/catalog-scatter");
      if (!Array.isArray(data.points) || !data.points.length || !data.label_band || !data.earth) {
        throw new Error("The catalog scatter data is incomplete.");
      }
      if (!window.Chart) {
        throw new Error("The catalog chart library did not load.");
      }

      const colors = {
        "Tier 2": "#6eb4a7",
        "Tier 1": "#aa98ca",
        "Not in range": "#9ca8b7",
        "Unlabeled (missing data)": "#66768a",
      };
      const groups = Object.keys(colors);
      const datasets = groups.map((status) => ({
        label: status,
        data: data.points
          .filter((point) => point.label_status === status)
          .map((point) => ({
            x: point.insolation_earth,
            y: point.radius_earth,
            name: point.name,
            rank: point.rank,
            tier: point.tier,
            label_status: point.label_status,
            screening_index: point.screening_index,
            radius_is_derived: point.radius_is_derived,
            insolation_is_derived: point.insolation_is_derived,
          })),
        backgroundColor: colors[status],
        pointRadius: 2,
        pointHoverRadius: 5,
      }));

      const band = data.label_band;
      const logTickLabel = (tick) => {
        const value = Number(tick);
        if (!(value > 0) || !Number.isFinite(value)) return "";
        const exponent = Math.floor(Math.log10(value));
        const mantissa = value / (10 ** exponent);
        const niceMantissa = [1, 2, 5].find((candidate) =>
          Math.abs(mantissa - candidate) < 1e-8
        );
        if (!niceMantissa) return "";
        if (value >= 0.01 && value < 1000) return Number(value.toPrecision(2)).toString();
        return `${niceMantissa}e${exponent}`;
      };
      const labelBand = {
        id: "home-label-band",
        beforeDatasetsDraw(chart) {
          const { ctx, scales } = chart;
          const left = scales.x.getPixelForValue(band.insolation_min_earth);
          const right = scales.x.getPixelForValue(band.insolation_max_earth);
          const top = scales.y.getPixelForValue(band.radius_max_earth);
          const bottom = scales.y.getPixelForValue(band.radius_min_earth);
          ctx.save();
          ctx.beginPath();
          ctx.rect(
            chart.chartArea.left,
            chart.chartArea.top,
            chart.chartArea.right - chart.chartArea.left,
            chart.chartArea.bottom - chart.chartArea.top
          );
          ctx.clip();
          ctx.fillStyle = "rgba(110, 180, 167, 0.10)";
          ctx.strokeStyle = "rgba(110, 180, 167, 0.6)";
          ctx.lineWidth = 1;
          ctx.fillRect(left, top, right - left, bottom - top);
          ctx.strokeRect(left, top, right - left, bottom - top);
          ctx.fillStyle = "#b9d8d1";
          ctx.font = "11px system-ui, sans-serif";
          ctx.fillText("Heuristic label band", left + 6, top + 14);
          ctx.restore();
        },
        afterDatasetsDraw(chart) {
          const { ctx, scales } = chart;
          const x = scales.x.getPixelForValue(data.earth.insolation_earth);
          const y = scales.y.getPixelForValue(data.earth.radius_earth);
          ctx.save();
          ctx.strokeStyle = "#edf2f8";
          ctx.fillStyle = "#edf2f8";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x - 6, y);
          ctx.lineTo(x + 6, y);
          ctx.moveTo(x, y - 6);
          ctx.lineTo(x, y + 6);
          ctx.stroke();
          ctx.font = "11px system-ui, sans-serif";
          ctx.fillText("Earth", x + 8, y - 7);
          ctx.restore();
        },
      };

      if (scatterChart) scatterChart.destroy();
      scatterChart = new Chart(canvas, {
        type: "scatter",
        data: { datasets },
        plugins: [labelBand],
        options: {
          responsive: true,
          maintainAspectRatio: false,
          parsing: false,
          animation: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? false
            : { duration: 650 },
          onClick(event, elements, chart) {
            if (!elements.length) return;
            const element = elements[0];
            const planet = chart.data.datasets[element.datasetIndex].data[element.index];
            if (planet && planet.name) window.location.assign(api.planetURL(planet.name));
          },
          onHover(event, elements, chart) {
            chart.canvas.style.cursor = elements.length ? "pointer" : "default";
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: "#101a2a",
              titleColor: "#edf2f8",
              bodyColor: "#d5deeb",
              callbacks: {
                title: (items) => items[0]?.raw?.name || "Catalog planet",
                label(context) {
                  const point = context.raw;
                  const radius = Number(point.y).toFixed(2);
                  const insolation = Number(point.x).toFixed(2);
                  const derivedRadius = point.radius_is_derived ? " · derived" : "";
                  const derivedInsolation = point.insolation_is_derived ? " · derived" : "";
                  return [
                    `Radius: ${radius} Earth radii${derivedRadius}`,
                    `Insolation: ${insolation} Earth flux${derivedInsolation}`,
                    `Tier ${point.tier} · ${point.label_status}`,
                    `Screening index ${Number(point.screening_index).toFixed(2)}`,
                  ];
                },
                afterBody: () => api.screeningIndexTooltip,
              },
            },
          },
          font: { family: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
          scales: {
            x: {
              type: "logarithmic",
              title: { display: true, text: "Insolation (Earth flux)", color: "#c5cfdb" },
              ticks: {
                color: "#c5cfdb",
                callback: logTickLabel,
                maxTicksLimit: 7,
                maxRotation: 0,
                minRotation: 0,
              },
              grid: { color: "rgba(185,197,213,.10)" },
            },
            y: {
              type: "logarithmic",
              title: { display: true, text: "Planet radius (Earth radii)", color: "#c5cfdb" },
              ticks: {
                color: "#c5cfdb",
                callback: logTickLabel,
                maxTicksLimit: 7,
              },
              grid: { color: "rgba(185,197,213,.10)" },
            },
          },
        },
      });

      const plotted = Number(data.plotted_planets);
      const total = Number(data.total_planets);
      if (
        !Number.isInteger(plotted)
        || !Number.isInteger(total)
        || plotted !== data.points.length
        || plotted > total
      ) {
        throw new Error("The catalog scatter counts are inconsistent.");
      }
      document.querySelector("#home-chart-caption").textContent =
        `Each point is a catalog planet. Planets missing radius or insolation are not plotted (${numberFormat.format(total - plotted)} of ${numberFormat.format(total)}).`;
      document.querySelector("#home-chart-summary").textContent =
        `Log-log scatter plot of ${numberFormat.format(plotted)} catalog planets. Horizontal axis: insolation in Earth flux. Vertical axis: radius in Earth radii. The shaded box marks the heuristic label range: insolation ${band.insolation_min_earth} to ${band.insolation_max_earth}, radius ${band.radius_min_earth} to ${band.radius_max_earth}. Earth is marked at 1 Earth flux and 1 Earth radius.`;
      loading.hidden = true;
    } catch (error) {
      loading.hidden = true;
      showError("home-chart-error", error);
    }
  }

  function loadChartWhenVisible() {
    const section = document.querySelector("#home-chart");
    if (!("IntersectionObserver" in window)) {
      loadChart();
      return;
    }
    chartObserver = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      chartObserver.disconnect();
      chartObserver = null;
      loadChart();
    }, { rootMargin: "0px", threshold: 0.05 });
    chartObserver.observe(section);
  }

  async function loadFunnel() {
    const loading = document.querySelector("#home-funnel-loading");
    const content = document.querySelector("#home-funnel-content");
    loading.hidden = false;
    clearError("home-funnel-error");
    try {
      const data = await api.fetchJSON("/api/home-summary");
      const catalog = requireCount(data, "catalog_planets");
      const labeled = requireCount(data, "labeled_planets");
      const positives = requireCount(data, "positive_labels");
      const tier2 = requireCount(data, "tier_2_candidates");
      const tier1 = requireCount(data, "tier_1_candidates");
      const unlabeled = requireCount(data, "unlabeled_missing_data");
      if (positives !== tier1 + tier2) {
        throw new Error("The positive-label and tier counts do not agree.");
      }
      const funnelSteps = document.querySelectorAll(".home-funnel-step");
      funnelSteps[0].style.setProperty("--funnel-ratio", "1");
      funnelSteps[1].style.setProperty(
        "--funnel-ratio",
        String(catalog ? Math.min(1, labeled / catalog) : 0)
      );
      funnelSteps[2].style.setProperty(
        "--funnel-ratio",
        String(catalog ? Math.min(1, positives / catalog) : 0)
      );

      api.animateCount(document.querySelector("#home-funnel-catalog"), catalog);
      api.animateCount(document.querySelector("#home-funnel-labeled"), labeled);
      api.animateCount(document.querySelector("#home-funnel-positive"), positives);
      api.animateCount(document.querySelector("#home-funnel-tier-2"), tier2);
      api.animateCount(document.querySelector("#home-funnel-tier-1"), tier1);
      api.animateCount(document.querySelector("#home-funnel-unlabeled"), unlabeled);
      api.animateCount(document.querySelector("#home-hero-catalog"), catalog);
      api.animateCount(document.querySelector("#home-hero-labeled"), labeled);
      api.animateCount(document.querySelector("#home-hero-candidates"), positives);
      content.hidden = false;
      document.querySelector("#home-hero-data").hidden = false;
      const date = data.archive_export_date || "date unavailable";
      const filename = data.archive_export_filename
        ? ` (${data.archive_export_filename})`
        : "";
      document.querySelector("#home-provenance-text").textContent =
        `NASA Exoplanet Archive export dated ${date}${filename}; default parameter set; ${numberFormat.format(catalog)} planets.`;
      loading.hidden = true;
    } catch (error) {
      loading.hidden = true;
      content.hidden = true;
      document.querySelector("#home-hero-data").hidden = true;
      showError("home-funnel-error", error);
    }
  }

  function formatHeroMeasurement(value, digits, unit, derived = false) {
    const parsed = number(value);
    if (parsed === null) return "n/a";
    return `${parsed.toFixed(digits)} ${unit}${derived ? " · derived" : ""}`;
  }

  function populateHeroTarget(ranked, detail) {
    const target = document.querySelector("#home-hero-target");
    const name = document.querySelector("#home-hero-target-name");
    name.textContent = ranked.pl_name;
    name.href = api.planetURL(ranked.pl_name);
    document.querySelector("#home-hero-target-rank").textContent =
      Number.isFinite(Number(ranked.rank)) ? `#${ranked.rank}` : "n/a";
    document.querySelector("#home-hero-target-radius").textContent =
      formatHeroMeasurement(detail.radius_earth, 2, "R⊕", detail.radius_is_derived);
    document.querySelector("#home-hero-target-insolation").textContent =
      formatHeroMeasurement(detail.insolation_earth, 2, "S⊕", detail.insolation_is_derived);
    api.setScreeningIndex(
      document.querySelector("#home-hero-target-index"),
      ranked.screening_score
    );
    target.hidden = false;
  }

  function measurementCell(value, digits, unit, derived = false) {
    const cell = document.createElement("td");
    const parsed = number(value);
    if (parsed === null) {
      cell.textContent = "n/a";
      return cell;
    }
    cell.append(document.createTextNode(`${parsed.toFixed(digits)} ${unit}`));
    if (derived) {
      const marker = document.createElement("small");
      marker.className = "home-derived";
      marker.textContent = "derived";
      cell.append(marker);
    }
    return cell;
  }

  function buildShortlistRow(ranked, detail) {
    const row = document.createElement("tr");
    row.tabIndex = 0;
    row.setAttribute("aria-label", `Open planet profile for ${ranked.pl_name}`);
    row.addEventListener("click", (event) => {
      if (event.target.closest("a, button")) return;
      window.location.assign(api.planetURL(ranked.pl_name));
    });
    row.addEventListener("keydown", (event) => {
      if (event.target === row && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        window.location.assign(api.planetURL(ranked.pl_name));
      }
    });

    const rank = document.createElement("td");
    rank.className = "home-number";
    rank.textContent = `#${ranked.rank}`;
    row.append(rank);

    const nameCell = document.createElement("td");
    const nameLink = document.createElement("a");
    nameLink.className = "home-planet-name";
    nameLink.href = api.planetURL(ranked.pl_name);
    nameLink.textContent = ranked.pl_name;
    nameCell.append(nameLink);
    row.append(nameCell);

    const tierCell = document.createElement("td");
    const tier = document.createElement("span");
    tier.className = `home-tier-tag tier-${ranked.tier}`;
    tier.textContent = `Tier ${ranked.tier}`;
    tier.title = "Rule-based tier from insolation and radius ranges.";
    tierCell.append(tier);
    row.append(tierCell);

    const indexCell = document.createElement("td");
    const index = document.createElement("span");
    index.className = "home-index";
    api.setScreeningIndex(index, ranked.screening_score);
    indexCell.append(index);
    row.append(indexCell);

    row.append(
      measurementCell(detail.radius_earth, 2, "R⊕", detail.radius_is_derived),
      measurementCell(detail.insolation_earth, 2, "S⊕", detail.insolation_is_derived),
      measurementCell(detail.st_teff, 0, "K")
    );
    return row;
  }

  async function loadShortlist() {
    const loadingRow = document.querySelector(".home-loading-row");
    const tbody = document.querySelector("#home-shortlist-rows");
    if (!loadingRow.isConnected) tbody.replaceChildren(loadingRow);
    loadingRow.hidden = false;
    clearError("home-shortlist-error");
    try {
      const [tier1, tier2, catalog] = await Promise.all([
        api.fetchJSON("/rank?tier=1&n=200"),
        api.fetchJSON("/rank?tier=2&n=200"),
        api.fetchJSON("/api/explorer-planets?tier=top&n=200"),
      ]);
      const ranked = [...tier1.data.rankings, ...tier2.data.rankings]
        .sort((left, right) => left.rank - right.rank);
      const details = new Map(catalog.rows.map((row) => [row.pl_name, row]));
      if (ranked.length) populateHeroTarget(ranked[0], details.get(ranked[0].pl_name));
      const rows = ranked.map((item) => {
        const detail = details.get(item.pl_name);
        if (!detail) throw new Error(`Catalog measurements are unavailable for ${item.pl_name}.`);
        return buildShortlistRow(item, detail);
      });
      tbody.replaceChildren();
      if (!rows.length) {
        const emptyRow = document.createElement("tr");
        const emptyCell = document.createElement("td");
        emptyCell.colSpan = 7;
        emptyCell.className = "home-empty-state";
        emptyCell.textContent = "No Tier 1–2 candidates are available in the ranking file.";
        emptyRow.append(emptyCell);
        tbody.append(emptyRow);
      } else {
        tbody.append(...rows);
      }
    } catch (error) {
      showError("home-shortlist-error", error);
      const emptyRow = document.createElement("tr");
      const emptyCell = document.createElement("td");
      emptyCell.colSpan = 7;
      emptyCell.className = "home-empty-state";
      emptyCell.textContent = "The candidate shortlist could not be loaded.";
      emptyRow.append(emptyCell);
      tbody.replaceChildren(emptyRow);
    } finally {
      loadingRow.hidden = true;
    }
  }

  async function loadModelMetrics() {
    const panel = document.querySelector("#home-model-panel");
    try {
      const metrics = await api.fetchJSON("/api/model-metrics");
      const primary = metrics.metrics?.find((item) => item.model === "Primary: XGBoost");
      const ablation = metrics.ablations?.find(
        (item) => item.name === "Without orbital distance and period"
      );
      const rawValues = [
        primary?.pr_auc?.mean,
        primary?.pr_auc?.std,
        ablation?.pr_auc?.mean,
        ablation?.pr_auc?.std,
        metrics.base_rate_pr_auc,
      ];
      const values = rawValues.map((value) =>
        value === null || value === undefined || value === "" ? NaN : Number(value)
      );
      if (
        !values.every((value) => Number.isFinite(value) && value >= 0)
        || Math.max(values[0], values[2], values[4]) <= 0
        || !window.Chart
      ) {
        return;
      }

      const labels = [
        "Primary XGBoost · all features",
        "Without orbital distance and period",
        "Positive-label base rate",
      ];
      const means = [values[0], values[2], values[4]];
      const deviations = [values[1], values[3], 0];
      const summary = labels
        .map((label, index) => `${label}: PR-AUC ${formatMetricValue(means[index])}${deviations[index] ? ` ± ${formatMetricValue(deviations[index])}` : ""}`)
        .join(". ");
      document.querySelector("#home-pr-auc-summary").textContent =
        `${summary}. The base-rate PR-AUC is from the saved model metrics.`;
      const valueList = document.querySelector("#home-pr-auc-values");
      valueList.replaceChildren();
      labels.forEach((label, index) => {
        const row = document.createElement("div");
        const term = document.createElement("dt");
        const value = document.createElement("dd");
        term.textContent = label;
        value.textContent = `${formatMetricValue(means[index])}${deviations[index] ? ` ± ${formatMetricValue(deviations[index])}` : ""}`;
        row.append(term, value);
        valueList.append(row);
      });

      const max = Math.max(...means) * 1.2;
      const canvas = document.querySelector("#home-pr-auc-chart");
      new Chart(canvas, {
        type: "bar",
        data: {
          labels,
          datasets: [{
            data: means,
            backgroundColor: ["#6eb4a7", "#aa98ca", "#8794a5"],
            borderWidth: 0,
            prAucStd: deviations,
          }],
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          animation: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? false
            : { duration: 650 },
          font: { family: 'system-ui, -apple-system, "Segoe UI", sans-serif' },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label(context) {
                  const std = deviations[context.dataIndex];
                  return `PR-AUC: ${formatMetricValue(means[context.dataIndex])}${std ? ` ± ${formatMetricValue(std)}` : ""}`;
                },
              },
            },
          },
          scales: {
            x: {
              beginAtZero: true,
              max,
              title: { display: true, text: "PR-AUC", color: "#c5cfdb" },
              ticks: { color: "#c5cfdb" },
              grid: { color: "rgba(185,197,213,.10)" },
            },
            y: {
              ticks: { color: "#c5cfdb" },
              grid: { display: false },
            },
          },
        },
      });
      panel.hidden = false;
    } catch {
      panel.hidden = true;
    }
  }

  function closeSuggestions() {
    const list = document.querySelector("#home-search-options");
    list.hidden = true;
    list.replaceChildren();
    document.querySelector("#home-search").setAttribute("aria-expanded", "false");
    document.querySelector("#home-search").removeAttribute("aria-activedescendant");
    searchResults = [];
    activeSuggestion = -1;
  }

  function openPlanet(name) {
    window.location.assign(api.planetURL(name));
  }

  function setActiveSuggestion(index) {
    if (!searchResults.length) return;
    activeSuggestion = (index + searchResults.length) % searchResults.length;
    const options = document.querySelectorAll("#home-search-options [role=option]");
    options.forEach((option, optionIndex) => {
      const active = optionIndex === activeSuggestion;
      option.setAttribute("aria-selected", String(active));
      if (active) {
        document.querySelector("#home-search").setAttribute("aria-activedescendant", option.id);
      }
    });
  }

  function renderSuggestions(rows) {
    const list = document.querySelector("#home-search-options");
    const input = document.querySelector("#home-search");
    searchResults = rows;
    activeSuggestion = -1;
    list.replaceChildren();
    if (!rows.length) {
      closeSuggestions();
      document.querySelector("#home-search-status").textContent = "No matching planets found.";
      return;
    }
    rows.forEach((planet, index) => {
      const option = document.createElement("li");
      option.id = `home-search-option-${index}`;
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.tabIndex = -1;
      const name = document.createElement("strong");
      name.textContent = planet.pl_name;
      const meta = document.createElement("span");
      meta.textContent = `Global rank #${planet.rank} · Tier ${planet.tier}`;
      option.append(name, meta);
      option.addEventListener("mousedown", (event) => event.preventDefault());
      option.addEventListener("click", () => openPlanet(planet.pl_name));
      list.append(option);
    });
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    document.querySelector("#home-search-status").textContent =
      `${rows.length} matching planets. Use arrow keys to select, then Enter to open.`;
  }

  async function searchPlanets(query, sequence, openFirst = false) {
    try {
      const params = new URLSearchParams({ q: query, n: "8" });
      const response = await api.fetchJSON(`/rank?${params}`);
      if (sequence !== searchSequence) return;
      if (openFirst) {
        const first = response.data.rankings[0];
        if (first) openPlanet(first.pl_name);
        else document.querySelector("#home-search-status").textContent = "No matching planets found.";
        return;
      }
      renderSuggestions(response.data.rankings);
    } catch (error) {
      if (sequence !== searchSequence) return;
      closeSuggestions();
      document.querySelector("#home-search-status").textContent = error.message;
    }
  }

  function setupSearch() {
    const form = document.querySelector("#home-search-form");
    const input = document.querySelector("#home-search");
    const status = document.querySelector("#home-search-status");
    input.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      const query = input.value.trim();
      const sequence = ++searchSequence;
      closeSuggestions();
      if (query.length < 2) {
        status.textContent = "";
        return;
      }
      status.textContent = "Searching the ranking catalog…";
      searchTimer = window.setTimeout(() => searchPlanets(query, sequence), 220);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" && searchResults.length) {
        event.preventDefault();
        setActiveSuggestion(activeSuggestion + 1);
      } else if (event.key === "ArrowUp" && searchResults.length) {
        event.preventDefault();
        setActiveSuggestion(activeSuggestion < 0 ? searchResults.length - 1 : activeSuggestion - 1);
      } else if (event.key === "Escape") {
        closeSuggestions();
        status.textContent = "";
      } else if (event.key === "Enter" && searchResults.length) {
        event.preventDefault();
        const selected = searchResults[activeSuggestion < 0 ? 0 : activeSuggestion];
        openPlanet(selected.pl_name);
      }
    });
    input.addEventListener("blur", () => {
      window.setTimeout(closeSuggestions, 120);
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const query = input.value.trim();
      if (!query) {
        status.textContent = "Enter a planet name to search.";
        input.focus();
        return;
      }
      if (searchResults.length) {
        openPlanet(searchResults[activeSuggestion < 0 ? 0 : activeSuggestion].pl_name);
        return;
      }
      window.clearTimeout(searchTimer);
      status.textContent = "Searching the ranking catalog…";
      searchPlanets(query, ++searchSequence, true);
    });
  }

  document.querySelectorAll("[data-retry]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.retry === "chart") loadChart();
      if (button.dataset.retry === "funnel") loadFunnel();
      if (button.dataset.retry === "shortlist") loadShortlist();
    });
  });

  setupSearch();
  loadChartWhenVisible();
  loadFunnel();
  loadShortlist();
  loadModelMetrics();
})();
