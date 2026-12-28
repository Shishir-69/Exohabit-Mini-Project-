(() => {
  const api = window.ExoHabit;
  const form = document.querySelector("#explorer-filters");
  const tableBody = document.querySelector("#catalog-rows");
  const cardsRoot = document.querySelector("#catalog-card-view");
  const tableRoot = document.querySelector("#catalog-table-view");
  const tray = document.querySelector("#compare-tray");
  const selectionRoot = document.querySelector("#compare-selections");
  const comparisonRoot = document.querySelector("#comparison-output");
  const message = document.querySelector("#explorer-error");
  const pageSize = document.querySelector("#page-size");
  const selectedStorageKey = "exohabit-compare-selection";
  let page = 0;
  let total = 0;
  let sort = "screening_score";
  let direction = "desc";
  let view = "table";
  let rows = [];
  let requestSequence = 0;
  let selected = readSelection();

  const formatValue = (value, decimals, unit, derived = false) => {
    const number = Number(value);
    if (value === null || value === undefined || !Number.isFinite(number)) return "n/a";
    return `${number.toFixed(decimals)} ${unit}${derived ? " · derived" : ""}`;
  };
  const tierLabels = {
    0: "Tier 0",
    1: "Tier 1 · optimistic band only",
    2: "Tier 2 · conservative band",
  };

  function readSelection() {
    try {
      const value = JSON.parse(sessionStorage.getItem(selectedStorageKey) || "[]");
      return Array.isArray(value)
        ? value.filter((planet) => planet && typeof planet.pl_name === "string").slice(0, 2)
        : [];
    } catch {
      return [];
    }
  }

  function saveSelection() {
    sessionStorage.setItem(selectedStorageKey, JSON.stringify(selected));
  }

  function showError(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  function filterParams() {
    const params = new URLSearchParams();
    const query = document.querySelector("#catalog-query").value.trim();
    const status = document.querySelector("#catalog-label-status").value;
    const method = document.querySelector("#catalog-method").value;
    const size = document.querySelector("#catalog-size").value;
    const source = document.querySelector("#catalog-source").value;
    const minTemperature = document.querySelector("#catalog-temp-min").value;
    const maxTemperature = document.querySelector("#catalog-temp-max").value;
    if (query) params.set("q", query);
    if (status === "top") params.set("tier", "top");
    else if (status) params.set("label_status", status);
    if (method) params.set("discovery_method", method);
    if (size) params.set("size_class", size);
    if (source) params.set("score_source", source);
    if (minTemperature) params.set("temperature_min", minTemperature);
    if (maxTemperature) params.set("temperature_max", maxTemperature);
    return params;
  }

  function renderStatus(item) {
    const status = document.createElement("span");
    status.className = `label-status ${
      item.label_status === "Unlabeled (missing data)"
        ? "unlabeled"
        : item.label_status === "Not in range"
          ? "not-in-range"
          : "labeled"
    }`;
    status.textContent = item.label_status;
    return status;
  }

  function compareButton(item) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-small btn-secondary compare-button";
    const alreadySelected = selected.some((planet) => planet.pl_name === item.pl_name);
    button.textContent = alreadySelected ? "Remove compare" : "Compare";
    button.setAttribute("aria-pressed", String(alreadySelected));
    button.setAttribute(
      "aria-label",
      `${alreadySelected ? "Remove" : "Add"} ${item.pl_name} ${alreadySelected ? "from" : "to"} comparison`
    );
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleCompare(item);
    });
    return button;
  }

  function candidateCard(item) {
    const card = document.createElement("article");
    card.className = "candidate-card";
    const link = document.createElement("a");
    link.className = "candidate-card-link";
    link.href = api.planetURL(item.pl_name);
    const heading = document.createElement("div");
    heading.className = "candidate-topline";
    const nameHost = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = item.pl_name;
    const host = document.createElement("small");
    host.textContent = item.hostname || "Host star n/a";
    nameHost.append(name, host);
    const tier = document.createElement("span");
    tier.className = `tier-tag tier-${item.tier}`;
    tier.textContent = tierLabels[item.tier] || `Tier ${item.tier}`;
    heading.append(nameHost, tier);

    const details = document.createElement("div");
    details.className = "candidate-card-meta";
    const rank = document.createElement("span");
    rank.textContent = `Global rank #${item.rank}`;
    const index = document.createElement("span");
    index.className = "candidate-index";
    api.setScreeningIndex(index, item.screening_score);
    const status = renderStatus(item);
    details.append(rank, index, status);
    const measurements = document.createElement("dl");
    measurements.className = "candidate-properties";
    const values = [
      ["Radius", formatValue(item.radius_earth, 2, "R⊕", item.radius_is_derived)],
      ["Period", formatValue(item.pl_orbper, 2, "days")],
      ["Insolation", formatValue(item.insolation_earth, 2, "S⊕", item.insolation_is_derived)],
      ["Equilibrium temp.", formatValue(item.equilibrium_temperature_k, 0, "K", item.temperature_is_derived)],
      ["Host-star temp.", formatValue(item.st_teff, 0, "K")],
    ];
    for (const [label, value] of values) {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const description = document.createElement("dd");
      term.textContent = label;
      if (value.includes("· derived")) {
        description.append(document.createTextNode(`${value.split(" · derived")[0]} `));
        const derived = document.createElement("small");
        derived.textContent = "derived";
        description.append(derived);
      } else {
        description.textContent = value;
      }
      row.append(term, description);
      measurements.append(row);
    }
    link.append(heading, details, measurements);
    card.append(link, compareButton(item));
    return card;
  }

  function tableRow(item) {
    const row = document.createElement("tr");
    const rank = document.createElement("td");
    rank.textContent = `#${item.rank}`;
    const planetCell = document.createElement("td");
    const detailLink = document.createElement("a");
    detailLink.href = api.planetURL(item.pl_name);
    detailLink.textContent = item.pl_name;
    const host = document.createElement("small");
    host.className = "table-host";
    host.textContent = item.hostname || "Host star n/a";
    planetCell.append(detailLink, host);
    const indexCell = document.createElement("td");
    indexCell.className = "screening-index";
    api.setScreeningIndex(indexCell, item.screening_score);
    const tierCell = document.createElement("td");
    const tier = document.createElement("span");
    tier.className = `tier-tag tier-${item.tier}`;
    tier.textContent = `Tier ${item.tier}`;
    tierCell.append(tier);
    const statusCell = document.createElement("td");
    statusCell.append(renderStatus(item));
    const measurements = document.createElement("td");
    measurements.className = "table-measurements";
    measurements.textContent =
      `R ${formatValue(item.radius_earth, 2, "R⊕", item.radius_is_derived)} · ` +
      `P ${formatValue(item.pl_orbper, 2, "d")} · ` +
      `S ${formatValue(item.insolation_earth, 2, "S⊕", item.insolation_is_derived)}`;
    const actions = document.createElement("td");
    actions.append(compareButton(item));
    row.append(rank, planetCell, indexCell, tierCell, statusCell, measurements, actions);
    return row;
  }

  function render() {
    tableBody.replaceChildren();
    cardsRoot.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 7;
      cell.className = "empty-state";
      cell.textContent = "No catalog planets match those filters.";
      empty.append(cell);
      tableBody.append(empty);
      const emptyCard = document.createElement("p");
      emptyCard.className = "empty-state";
      emptyCard.textContent = "No catalog planets match those filters.";
      cardsRoot.append(emptyCard);
    } else {
      for (const item of rows) {
        tableBody.append(tableRow(item));
        cardsRoot.append(candidateCard(item));
      }
    }
    tableRoot.hidden = view !== "table";
    cardsRoot.hidden = view !== "cards";
    document.querySelector("#table-view").classList.toggle("active", view === "table");
    document.querySelector("#card-view").classList.toggle("active", view === "cards");
    document.querySelector("#table-view").setAttribute("aria-pressed", String(view === "table"));
    document.querySelector("#card-view").setAttribute("aria-pressed", String(view === "cards"));
    const pages = Math.max(1, Math.ceil(total / Number(pageSize.value)));
    document.querySelector("#results-count").textContent = `${total.toLocaleString()} planets`;
    document.querySelector("#page-label").textContent = `Page ${page + 1} of ${pages}`;
    document.querySelector("#page-prev").disabled = page <= 0;
    document.querySelector("#page-next").disabled = page + 1 >= pages;
    renderTray();
  }

  async function loadRows() {
    const sequence = ++requestSequence;
    showError("");
    document.querySelector("#results-count").textContent = "Loading catalog…";
    tableBody.innerHTML = '<tr><td colspan="7"><div class="skeleton-row"></div></td></tr>';
    const params = filterParams();
    params.set("n", pageSize.value);
    params.set("offset", String(page * Number(pageSize.value)));
    params.set("sort", sort);
    params.set("direction", direction);
    try {
      const result = await api.fetchJSON(`/api/explorer-planets?${params}`);
      if (sequence !== requestSequence) return;
      rows = result.rows;
      total = result.total;
      render();
    } catch (error) {
      if (sequence !== requestSequence) return;
      rows = [];
      total = 0;
      render();
      showError(error.message);
    }
  }

  async function loadAllForCSV() {
    const baseParams = filterParams();
    baseParams.set("sort", sort);
    baseParams.set("direction", direction);
    baseParams.set("n", "200");
    baseParams.set("offset", "0");
    const first = await api.fetchJSON(`/api/explorer-planets?${baseParams}`);
    const result = first.rows.slice();
    const offsets = [];
    for (let offset = 200; offset < first.total; offset += 200) offsets.push(offset);
    const pages = await Promise.all(offsets.map(async (offset) => {
      const params = new URLSearchParams(baseParams);
      params.set("offset", String(offset));
      const response = await api.fetchJSON(`/api/explorer-planets?${params}`);
      return response.rows;
    }));
    result.push(...pages.flat());
    return result;
  }

  function downloadCSV(allRows) {
    const fields = [
      ["global_rank", "rank"],
      ["pl_name", "pl_name"],
      ["hostname", "hostname"],
      ["screening_index", "screening_score"],
      ["tier", "tier"],
      ["label_status", "label_status"],
      ["score_source", "score_source"],
      ["radius_earth", "radius_earth"],
      ["orbital_period_days", "pl_orbper"],
      ["insolation_earth_flux", "insolation_earth"],
      ["equilibrium_temperature_k", "equilibrium_temperature_k"],
      ["host_star_temperature_k", "st_teff"],
    ];
    const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [
      fields.map(([header]) => header).join(","),
      ...allRows.map((item) => fields.map(([, field]) => quote(item[field])).join(",")),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "exohabit-filtered-catalog.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function toggleCompare(item) {
    const index = selected.findIndex((planet) => planet.pl_name === item.pl_name);
    if (index >= 0) {
      selected.splice(index, 1);
    } else if (selected.length >= 2) {
      api.toast("The compare tray holds two planets. Remove one first.", "error");
      return;
    } else {
      selected.push(item);
    }
    saveSelection();
    render();
  }

  function comparisonRows(first, second) {
    const values = [
      ["Global rank", (item) => `#${item.rank}`],
      ["Tier", (item) => `Tier ${item.tier}`],
      ["Label status", (item) => item.label_status],
      ["Screening index", (item) => api.formatScreeningIndex(item.screening_score)],
      ["Radius", (item) => formatValue(item.radius_earth, 2, "R⊕", item.radius_is_derived)],
      ["Orbital period", (item) => formatValue(item.pl_orbper, 2, "days")],
      ["Insolation", (item) => formatValue(item.insolation_earth, 2, "S⊕", item.insolation_is_derived)],
      ["Equilibrium temperature", (item) => formatValue(item.equilibrium_temperature_k, 0, "K", item.temperature_is_derived)],
      ["Host-star temperature", (item) => formatValue(item.st_teff, 0, "K")],
    ];
    const table = document.createElement("table");
    table.className = "comparison-table";
    const header = document.createElement("tr");
    for (const title of ["Property", first.pl_name, second.pl_name]) {
      const cell = document.createElement("th");
      cell.textContent = title;
      header.append(cell);
    }
    table.append(header);
    for (const [label, getValue] of values) {
      const row = document.createElement("tr");
      const heading = document.createElement("th");
      heading.textContent = label;
      const firstValue = document.createElement("td");
      const secondValue = document.createElement("td");
      firstValue.textContent = getValue(first);
      secondValue.textContent = getValue(second);
      if (label === "Screening index") {
        firstValue.title = api.screeningIndexTooltip;
        secondValue.title = api.screeningIndexTooltip;
      }
      row.append(heading, firstValue, secondValue);
      table.append(row);
    }
    return table;
  }

  function renderTray() {
    tray.hidden = selected.length === 0;
    document.querySelector("#compare-count").textContent = `(${selected.length}/2)`;
    selectionRoot.replaceChildren();
    comparisonRoot.replaceChildren();
    for (const planet of selected) {
      const chip = document.createElement("div");
      chip.className = "compare-selection";
      const link = document.createElement("a");
      link.href = api.planetURL(planet.pl_name);
      link.textContent = planet.pl_name;
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "btn btn-small btn-secondary";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => toggleCompare(planet));
      chip.append(link, remove);
      selectionRoot.append(chip);
    }
    if (selected.length === 1) {
      comparisonRoot.textContent = "Choose one more planet to compare catalog properties.";
    } else if (selected.length === 2) {
      comparisonRoot.append(comparisonRows(selected[0], selected[1]));
    }
  }

  async function preselectFromURL() {
    const params = new URLSearchParams(window.location.search);
    const names = [params.get("compare"), params.get("a"), params.get("b")].filter(Boolean);
    if (names.length) selected = [];
    for (const name of names) {
      if (selected.some((planet) => planet.pl_name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
        continue;
      }
      if (selected.length >= 2) break;
      const query = new URLSearchParams({ q: name, n: "200" });
      const result = await api.fetchJSON(`/api/explorer-planets?${query}`);
      const match = result.rows.find(
        (planet) => planet.pl_name.toLocaleLowerCase() === name.toLocaleLowerCase()
      );
      if (match) selected.push(match);
    }
    saveSelection();
  }

  async function loadFilterOptions() {
    const result = await api.fetchJSON("/api/dashboard-summary");
    const methodSelect = document.querySelector("#catalog-method");
    for (const method of result.filters.discovery_methods) {
      const option = document.createElement("option");
      option.value = method;
      option.textContent = method;
      methodSelect.append(option);
    }
    const sizeSelect = document.querySelector("#catalog-size");
    for (const size of result.filters.size_classes) {
      const option = document.createElement("option");
      option.value = size;
      option.textContent = size;
      sizeSelect.append(option);
    }
    document.querySelector("#catalog-temp-min").min =
      String(result.filters.temperature_bounds.minimum);
    document.querySelector("#catalog-temp-max").max =
      String(result.filters.temperature_bounds.maximum);
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    page = 0;
    loadRows();
  });
  for (const control of form.querySelectorAll("select, input[type=number]")) {
    control.addEventListener("change", () => {
      page = 0;
      loadRows();
    });
  }
  pageSize.addEventListener("change", () => {
    page = 0;
    loadRows();
  });
  document.querySelectorAll("[data-explorer-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      const field = button.dataset.explorerSort;
      if (sort === field) {
        direction = direction === "asc" ? "desc" : "asc";
      } else {
        sort = field;
        direction = field === "pl_name" || field === "hostname" ? "asc" : "desc";
        if (field === "rank") direction = "asc";
      }
      page = 0;
      loadRows();
    });
  });
  document.querySelector("#page-prev").addEventListener("click", () => {
    page -= 1;
    loadRows();
  });
  document.querySelector("#page-next").addEventListener("click", () => {
    page += 1;
    loadRows();
  });
  document.querySelector("#table-view").addEventListener("click", () => {
    view = "table";
    render();
  });
  document.querySelector("#card-view").addEventListener("click", () => {
    view = "cards";
    render();
  });
  document.querySelector("#clear-compare").addEventListener("click", () => {
    selected = [];
    saveSelection();
    renderTray();
  });
  document.querySelector("#download-csv").addEventListener("click", async () => {
    try {
      const allRows = await loadAllForCSV();
      if (!allRows.length) {
        api.toast("There are no filtered catalog rows to download.", "error");
        return;
      }
      downloadCSV(allRows);
    } catch (error) {
      showError(error.message);
    }
  });

  async function initialize() {
    try {
      await Promise.all([loadFilterOptions(), preselectFromURL()]);
      const params = new URLSearchParams(window.location.search);
      document.querySelector("#catalog-query").value = params.get("q") || "";
      const status = params.get("label_status") || "";
      const legacyTier = params.get("tier") || "";
      document.querySelector("#catalog-label-status").value =
        status === "top" || legacyTier === "top" ? "top" : status;
      document.querySelector("#catalog-method").value = params.get("discovery_method") || "";
      document.querySelector("#catalog-size").value = params.get("size_class") || "";
      document.querySelector("#catalog-source").value = params.get("score_source") || "";
      document.querySelector("#catalog-temp-min").value = params.get("temperature_min") || "";
      document.querySelector("#catalog-temp-max").value = params.get("temperature_max") || "";
      const tier = params.get("tier");
      if (tier && tier !== "top") {
        document.querySelector("#catalog-label-status").value =
          tier === "0" ? "Not in range" : `Tier ${tier}`;
      }
      renderTray();
      loadRows();
      if (window.location.hash === "#compare-tray") {
        window.setTimeout(() => tray.scrollIntoView({ block: "start" }), 0);
      }
    } catch (error) {
      showError(error.message);
    }
  }

  initialize();
})();
