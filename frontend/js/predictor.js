(() => {
  const form = document.querySelector("#predict-form");
  const alertBox = document.querySelector("#predict-alert");
  const resultPanel = document.querySelector("#prediction-result");
  const submitButton = document.querySelector("#predict-submit");
  const spinner = document.querySelector("#predict-spinner");
  const copyButton = document.querySelector("#copy-result");
  const examplesRoot = document.querySelector("#examples-root");
  const quickExamplesList = document.querySelector("#quick-examples-list");
  const resultPlanetLabel = document.querySelector("#result-planet-label");
  const QUICK_EXAMPLE_NAMES = [
    "Kepler-186 f",
    "TRAPPIST-1 e",
    "Kepler-442 b",
    "K2-18 b",
    "Proxima Cen b",
    "HD 209458 b",
  ];
  const quickButtons = new Map();
  let activeExampleName = "";
  let lastResult = null;

  const limits = {
    st_teff: [2000, 50000, "Stellar temperature"],
    st_rad: [0, 10000, "Stellar radius"],
    st_mass: [0, 10000, "Stellar mass"],
    pl_orbper: [0, 1000000000, "Orbital period"],
    pl_orbsmax: [0, 100000000, "Semi-major axis"],
    st_met: [-20, 20, "Metallicity"],
    st_logg: [-10, 10, "Surface gravity"],
    sy_snum: [0, 1000, "Stars in system"],
    sy_pnum: [0, 1000, "Planets in system"],
  };

  function showError(message) {
    alertBox.textContent = message;
    alertBox.hidden = !message;
  }

  function validate(data) {
    for (const [field, [minimum, maximum, label]] of Object.entries(limits)) {
      const raw = data.get(field);
      if (!raw) continue;
      const value = Number(raw);
      if (!Number.isFinite(value)) return `${label} must be numeric.`;
      if (field === "st_teff") {
        if (value < minimum || value > maximum) return `${label} must be between 2000 and 50000 K.`;
      } else if (["st_rad", "st_mass", "pl_orbper", "pl_orbsmax"].includes(field) && value <= 0) {
        return `${label} must be greater than zero.`;
      } else if (value < minimum || value > maximum) {
        return `${label} is outside the allowed range.`;
      }
      if (["sy_snum", "sy_pnum"].includes(field) && !Number.isInteger(value)) {
        return `${label} must be a whole number.`;
      }
    }
    const eccentricity = data.get("pl_orbeccen");
    if (eccentricity) {
      const value = Number(eccentricity);
      if (!Number.isFinite(value) || value < 0 || value >= 1) return "Eccentricity must be in the range [0, 1).";
    }
    if (!data.get("st_teff")) return "Enter stellar temperature to continue.";
    if (!data.get("pl_orbper") && !data.get("pl_orbsmax")) return "Enter an orbital period or semi-major axis.";
    return "";
  }

  function clearFormInputs() {
    for (const element of form.elements) {
      if (element.name) element.value = "";
    }
  }

  function setActiveQuickExample(name) {
    activeExampleName = name || "";
    for (const [planetName, button] of quickButtons.entries()) {
      const isActive = planetName === activeExampleName;
      button.classList.toggle("active", isActive);
      button.setAttribute("aria-pressed", String(isActive));
    }
  }

  async function fillExample(example, { autoPredict = false } = {}) {
    clearFormInputs();
    for (const [name, value] of Object.entries(example.inputs)) {
      const input = form.elements.namedItem(name);
      if (input) input.value = String(value);
    }
    setActiveQuickExample(example.name);
    showError("");
    if (autoPredict) {
      await runPrediction();
      return;
    }
    resultPanel.hidden = true;
    resultPlanetLabel.hidden = true;
    copyButton.disabled = true;
    window.ExoHabit.toast(`${example.name} inputs loaded.`);
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function getRealRank(name) {
    const params = new URLSearchParams({ q: name, n: "200" });
    const response = await window.ExoHabit.fetchJSON(`/rank?${params}`);
    const match = response.data.rankings.find((item) =>
      item.pl_name.toLocaleLowerCase() === name.toLocaleLowerCase()
    );
    return match
      ? `Global rank #${match.rank} · screening index ${window.ExoHabit.formatScreeningIndex(match.screening_score)} · Tier ${match.tier}`
      : "Not in ranked catalog";
  }

  function renderQuickExamples() {
    if (!quickExamplesList) return;
    const examples = window.EXOHABIT_EXAMPLES || [];
    const byName = new Map(examples.map((item) => [item.name, item]));
    const selected = QUICK_EXAMPLE_NAMES.map((name) => byName.get(name)).filter(Boolean);
    for (const item of examples) {
      if (selected.length >= 6) break;
      if (!selected.includes(item)) selected.push(item);
    }
    quickExamplesList.replaceChildren();
    quickButtons.clear();
    for (const example of selected) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quick-example-btn";
      button.setAttribute("aria-pressed", "false");
      button.setAttribute("aria-label", `Fill ${example.name} inputs and run screening`);

      const info = document.createElement("span");
      info.className = "quick-example-info";
      const name = document.createElement("strong");
      name.textContent = example.name;
      const tag = document.createElement("small");
      tag.textContent = example.tag;
      info.append(name, tag);

      const action = document.createElement("span");
      action.className = "quick-example-action";
      action.textContent = "Fill & check";

      button.append(info, action);
      button.addEventListener("click", () => {
        fillExample(example, { autoPredict: true });
      });
      quickButtons.set(example.name, button);
      quickExamplesList.append(button);
    }
  }

  function renderExamples() {
    const examples = window.EXOHABIT_EXAMPLES || [];
    const groups = [...new Set(examples.map((example) => example.group))];
    examplesRoot.replaceChildren();
    for (const groupName of groups) {
      const section = document.createElement("section");
      section.className = "example-group";
      const heading = document.createElement("h3");
      heading.textContent = groupName;
      section.append(heading);
      const grid = document.createElement("div");
      grid.className = "example-grid";
      for (const example of examples.filter((item) => item.group === groupName)) {
        const card = document.createElement("article");
        card.className = "glass-panel example-card";
        const copy = document.createElement("div");
        copy.className = "example-copy";
        const name = document.createElement("strong");
        name.textContent = example.name;
        const tag = document.createElement("small");
        tag.textContent = example.tag;
        const rank = document.createElement("small");
        rank.textContent = "Checking real catalog rank…";
        getRealRank(example.name).then((value) => { rank.textContent = value; }).catch(() => {
          rank.textContent = "Catalog rank unavailable";
        });
        copy.append(name, tag, document.createElement("br"), rank);
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-small btn-secondary";
        button.textContent = "Load";
        button.setAttribute("aria-label", `Load ${example.name} inputs`);
        button.addEventListener("click", () => fillExample(example));
        card.append(copy, button);
        grid.append(card);
      }
      section.append(grid);
      examplesRoot.append(section);
    }
  }

  async function runPrediction() {
    showError("");
    resultPanel.hidden = true;
    const formData = new FormData(form);
    const error = validate(formData);
    if (error) {
      showError(error);
      return;
    }
    const payload = {};
    for (const [name, value] of formData.entries()) {
      if (value.trim()) payload[name] = name === "st_spectype" ? value.trim() : Number(value);
    }
    submitButton.disabled = true;
    spinner.hidden = false;
    try {
      const body = await window.ExoHabit.fetchJSON("/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      lastResult = activeExampleName
        ? { planet: activeExampleName, inputs: payload, ...body.data }
        : { inputs: payload, ...body.data };
      if (activeExampleName) {
        resultPlanetLabel.textContent = activeExampleName;
        resultPlanetLabel.hidden = false;
      } else {
        resultPlanetLabel.textContent = "";
        resultPlanetLabel.hidden = true;
      }
      const score = Number(body.data.habitability_score);
      const badge = document.querySelector("#result-badge");
      badge.textContent = `Model class ${body.data.predicted_class}`;
      badge.classList.toggle("negative", body.data.predicted_class === 0);
      window.ExoHabit.setScreeningIndex(
        document.querySelector("#result-score"),
        score
      );
      const scoreBar = document.querySelector("#score-bar");
      scoreBar.style.width = `${Math.max(0, Math.min(100, score * 100))}%`;
      document.querySelector("#result-disclaimer").textContent = body.data.disclaimer;
      resultPanel.hidden = false;
      copyButton.disabled = false;
      resultPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
    } catch (error) {
      showError(error.message);
    } finally {
      submitButton.disabled = false;
      spinner.hidden = true;
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    await runPrediction();
  });

  form.addEventListener("input", () => {
    if (activeExampleName) setActiveQuickExample("");
  });

  form.addEventListener("reset", () => {
    window.setTimeout(() => {
      showError("");
      setActiveQuickExample("");
      resultPlanetLabel.textContent = "";
      resultPlanetLabel.hidden = true;
      resultPanel.hidden = true;
      lastResult = null;
      copyButton.disabled = true;
    }, 0);
  });

  copyButton.addEventListener("click", async () => {
    if (!lastResult) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(lastResult, null, 2));
      window.ExoHabit.toast("Result JSON copied.");
    } catch {
      window.ExoHabit.toast("Clipboard access is unavailable in this browser.", "error");
    }
  });

  renderQuickExamples();
  renderExamples();
})();
