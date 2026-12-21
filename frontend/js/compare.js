(() => {
  const { fetchJSON, makeSphere, toast } = window.ExoHabit;
  const selections = { a: null, b: null };
  const timers = {};

  async function suggestions(side, query) {
    const target = document.querySelector(`#suggestions-${side}`);
    target.replaceChildren();
    if (query.trim().length < 2) return;
    try {
      const params = new URLSearchParams({ q: query.trim(), n: "8" });
      const result = await fetchJSON(`/rank?${params}`);
      for (const planet of result.data.rankings) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "suggestion";
        button.setAttribute("role", "option");
        const name = document.createElement("span");
        name.textContent = planet.pl_name;
        const rank = document.createElement("small");
        rank.textContent = `#${planet.rank} · Tier ${planet.tier}`;
        button.append(name, rank);
        button.addEventListener("click", () => {
          selections[side] = planet.pl_name;
          document.querySelector(`#compare-search-${side}`).value = planet.pl_name;
          target.replaceChildren();
          renderComparison();
        });
        target.append(button);
      }
    } catch (error) {
      toast(error.message, "error");
    }
  }

  function makeCompareCard(planet) {
    const card = document.createElement("article");
    card.className = "glass-panel compare-card";
    card.classList.add(`tier-${planet.tier}`);
    const heading = document.createElement("div");
    heading.className = "compare-visual";
    heading.append(makeSphere(planet.tier));
    const labels = document.createElement("div");
    const name = document.createElement("h2");
    name.textContent = planet.pl_name;
    const meta = document.createElement("p");
    meta.className = "muted";
    meta.textContent = `${planet.hostname || "Host unknown"} · Tier ${planet.tier} · Rank #${planet.rank}`;
    labels.append(name, meta);
    heading.append(labels);
    const score = document.createElement("p");
    score.className = "compare-score";
    score.textContent = `${(Number(planet.screening_score) * 100).toFixed(1)}%`;
    const caption = document.createElement("span");
    caption.className = "muted";
    caption.textContent = "screening score";
    card.append(heading, score, caption);
    return card;
  }

  function renderBars(first, second, container) {
    const fields = [
      ["Radius (Earth)", "pl_rade", 5],
      ["Period (days)", "pl_orbper", 365],
      ["Distance (AU)", "pl_orbsmax_used_au", 1],
      ["Star temp (K)", "st_teff", 6000],
    ];
    const grid = document.createElement("div");
    grid.className = "compare-bars";
    for (const [label, key, scale] of fields) {
      const row = document.createElement("div");
      row.className = "compare-bar-row";
      const name = document.createElement("span");
      name.textContent = label;
      const value1 = first[key] === null || first[key] === undefined ? NaN : Number(first[key]);
      const value2 = second[key] === null || second[key] === undefined ? NaN : Number(second[key]);
      const bars = document.createElement("div");
      bars.className = "compare-bar-pair";
      for (const [planet, value, className] of [
        [first.pl_name, value1, "compare-fill-a"],
        [second.pl_name, value2, "compare-fill-b"],
      ]) {
        const bar = document.createElement("div");
        bar.className = "compare-bar";
        bar.setAttribute("aria-label", `${planet}: ${Number.isFinite(value) ? value : "not available"}`);
        const span = document.createElement("span");
        span.className = className;
        span.style.width = `${Number.isFinite(value) ? Math.max(0, Math.min(100, (value / scale) * 100)) : 0}%`;
        bar.append(span);
        bars.append(bar);
      }
      const value = document.createElement("strong");
      value.textContent = `${Number.isFinite(value1) ? value1.toPrecision(3) : "—"} / ${Number.isFinite(value2) ? value2.toPrecision(3) : "—"}`;
      value.title = `${first.pl_name} / ${second.pl_name}`;
      row.append(name, bars, value);
      grid.append(row);
    }
    container.append(grid);
  }

  async function renderComparison() {
    if (!selections.a || !selections.b) return;
    try {
      const [first, second] = await Promise.all([
        fetchJSON(`/planet-data/${encodeURIComponent(selections.a)}`),
        fetchJSON(`/planet-data/${encodeURIComponent(selections.b)}`),
      ]);
      const container = document.querySelector("#compare-results");
      container.replaceChildren();
      container.hidden = false;
      container.append(makeCompareCard(first.data), makeCompareCard(second.data));
      renderBars(first.data, second.data, container);
    } catch (error) {
      const alert = document.querySelector("#compare-error");
      alert.textContent = error.message;
      alert.hidden = false;
    }
  }

  for (const side of ["a", "b"]) {
    const input = document.querySelector(`#compare-search-${side}`);
    input.addEventListener("input", () => {
      window.clearTimeout(timers[side]);
      timers[side] = window.setTimeout(() => suggestions(side, input.value), 220);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") document.querySelector(`#suggestions-${side}`).replaceChildren();
    });
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get("a")) {
    selections.a = params.get("a");
    document.querySelector("#compare-search-a").value = selections.a;
  }
  if (params.get("b")) {
    selections.b = params.get("b");
    document.querySelector("#compare-search-b").value = selections.b;
  }
  renderComparison();
})();
