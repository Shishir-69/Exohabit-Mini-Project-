(() => {
  const api = window.ExoHabit;
  const filters = document.querySelector("#ranking-filters");
  const queryInput = document.querySelector("#ranking-query");
  const tierInput = document.querySelector("#ranking-tier");
  const sourceInput = document.querySelector("#ranking-source");
  const sizeInput = document.querySelector("#page-size");
  const rowsRoot = document.querySelector("#ranking-rows");
  const cardsRoot = document.querySelector("#ranking-card-view");
  const tableView = document.querySelector("#ranking-table-view");
  const countLabel = document.querySelector("#ranking-count");
  const pageLabel = document.querySelector("#page-label");
  const errorBox = document.querySelector("#ranking-error");
  let allRows = [];
  let page = 0;
  let sortField = "rank";
  let sortDirection = 1;
  let view = "table";
  let requestSequence = 0;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }

  async function fetchFilteredPages(tier, query, source) {
    if (tier === "top") {
      const [tierOne, tierTwo] = await Promise.all([
        fetchFilteredPages("1", query, ""),
        fetchFilteredPages("2", query, ""),
      ]);
      let candidates = [...tierOne, ...tierTwo]
        .sort((left, right) => Number(left.rank) - Number(right.rank));
      if (source) candidates = candidates.filter((item) => item.score_source === source);
      return candidates;
    }

    const firstParams = new URLSearchParams({ n: "200", offset: "0" });
    if (tier !== "") firstParams.set("tier", tier);
    if (query) firstParams.set("q", query);
    const first = await api.fetchJSON(`/rank?${firstParams}`);
    let rows = first.data.rankings.slice();
    const total = first.data.total;
    const offsets = [];
    for (let offset = 200; offset < total; offset += 200) offsets.push(offset);
    const pages = await Promise.all(offsets.map(async (offset) => {
      const params = new URLSearchParams({ n: "200", offset: String(offset) });
      if (tier !== "" && tier !== "top") params.set("tier", tier);
      if (query) params.set("q", query);
      const response = await api.fetchJSON(`/rank?${params}`);
      return response.data.rankings;
    }));
    rows.push(...pages.flat());
    if (source) rows = rows.filter((item) => item.score_source === source);
    return rows;
  }

  function sortedRows() {
    const multiplier = sortDirection;
    return allRows.slice().sort((left, right) => {
      const a = left[sortField];
      const b = right[sortField];
      if (typeof a === "number" && typeof b === "number") return (a - b) * multiplier;
      return String(a ?? "").localeCompare(String(b ?? ""), undefined, {
        numeric: true,
        sensitivity: "base",
      }) * multiplier;
    });
  }

  function candidateCard(item) {
    const link = document.createElement("a");
    link.className = `glass-panel candidate-card tier-${item.tier}`;
    link.href = api.planetURL(item.pl_name);
    link.append(api.makeSphere(item.tier));
    const copy = document.createElement("span");
    copy.className = "candidate-copy";
    const name = document.createElement("h3");
    name.textContent = item.pl_name;
    const meta = document.createElement("p");
    meta.textContent = `Rank ${item.rank} · Tier ${item.tier}`;
    copy.append(name, meta);
    const score = document.createElement("span");
    score.className = "candidate-score";
    score.textContent = `${(Number(item.screening_score) * 100).toFixed(1)}%`;
    const source = document.createElement("small");
    source.textContent = item.score_source;
    score.append(source);
    link.append(copy, score);
    return link;
  }

  function render() {
    const sorted = sortedRows();
    const pageSize = Number(sizeInput.value);
    const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
    page = Math.min(page, pageCount - 1);
    const pageRows = sorted.slice(page * pageSize, (page + 1) * pageSize);
    countLabel.textContent = `${allRows.length.toLocaleString()} planets match`;
    pageLabel.textContent = `${page + 1} / ${pageCount}`;
    document.querySelector("#page-prev").disabled = page <= 0;
    document.querySelector("#page-next").disabled = page + 1 >= pageCount;
    rowsRoot.replaceChildren();
    cardsRoot.replaceChildren();
    if (!pageRows.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.className = "muted";
      cell.textContent = "No planets match the current filters.";
      row.append(cell);
      rowsRoot.append(row);
    }
    for (const item of pageRows) {
      const row = document.createElement("tr");
      row.tabIndex = 0;
      row.setAttribute("aria-label", `Open details for ${item.pl_name}`);
      row.addEventListener("click", () => { window.location.href = api.planetURL(item.pl_name); });
      row.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          window.location.href = api.planetURL(item.pl_name);
        }
      });
      const values = [item.rank, item.pl_name, `${(Number(item.screening_score) * 100).toFixed(1)}%`, item.tier, item.score_source];
      values.forEach((value, index) => {
        const cell = document.createElement("td");
        cell.textContent = String(value ?? "—");
        if (index === 2) cell.className = "score-text";
        if (index === 3) {
          const tag = document.createElement("span");
          tag.className = `tier-tag tier-${item.tier}`;
          tag.textContent = `Tier ${item.tier}`;
          cell.replaceChildren(tag);
        }
        row.append(cell);
      });
      rowsRoot.append(row);
      cardsRoot.append(candidateCard(item));
    }
    tableView.hidden = view !== "table";
    cardsRoot.hidden = view !== "cards";
    document.querySelector("#table-view").classList.toggle("active", view === "table");
    document.querySelector("#card-view").classList.toggle("active", view === "cards");
    document.querySelector("#table-view").setAttribute("aria-pressed", String(view === "table"));
    document.querySelector("#card-view").setAttribute("aria-pressed", String(view === "cards"));
  }

  async function loadRows() {
    const sequence = ++requestSequence;
    page = 0;
    showError("");
    countLabel.textContent = "Loading matching planets…";
    rowsRoot.innerHTML = '<tr><td colspan="5"><div class="skeleton-row"></div></td></tr>';
    try {
      const rows = await fetchFilteredPages(
        tierInput.value,
        queryInput.value.trim(),
        sourceInput.value
      );
      if (sequence !== requestSequence) return;
      allRows = rows;
      render();
    } catch (error) {
      if (sequence !== requestSequence) return;
      allRows = [];
      render();
      showError(error.message);
      api.toast(error.message, "error");
    }
  }

  filters.addEventListener("submit", (event) => {
    event.preventDefault();
    loadRows();
  });
  for (const control of [tierInput, sourceInput, sizeInput]) {
    control.addEventListener("change", loadRows);
  }
  document.querySelectorAll("[data-sort]").forEach((button) => {
    button.addEventListener("click", () => {
      const field = button.dataset.sort;
      if (sortField === field) sortDirection *= -1;
      else { sortField = field; sortDirection = field === "pl_name" || field === "score_source" ? 1 : -1; }
      render();
    });
  });
  document.querySelector("#page-prev").addEventListener("click", () => { page -= 1; render(); });
  document.querySelector("#page-next").addEventListener("click", () => { page += 1; render(); });
  document.querySelector("#table-view").addEventListener("click", () => { view = "table"; render(); });
  document.querySelector("#card-view").addEventListener("click", () => { view = "cards"; render(); });

  document.querySelector("#download-csv").addEventListener("click", () => {
    if (!allRows.length) {
      api.toast("There are no filtered rows to download.", "error");
      return;
    }
    const fields = ["rank", "pl_name", "screening_score", "tier", "score_source"];
    const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const csv = [fields.join(","), ...sortedRows().map((row) => fields.map((field) => quote(row[field])).join(","))].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "exohabit-filtered-rankings.csv";
    link.click();
    URL.revokeObjectURL(url);
    api.toast("Filtered ranking CSV downloaded.");
  });

  const initial = new URLSearchParams(window.location.search);
  queryInput.value = initial.get("q") || "";
  tierInput.value = initial.get("tier") || "";
  loadRows();
})();
