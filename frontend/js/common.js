(() => {
  const navItems = [
    { href: "/", label: "Home", page: "home" },
    { href: "/explore", label: "Explore", page: "explore" },
    { href: "/predictor", label: "Predictor", page: "predictor" },
    { href: "/insights#catalog", label: "Insights", page: "insights" },
    { href: "/about", label: "About", page: "about" },
  ];

  const header = document.querySelector("#site-header");
  header.className = "site-nav";
  header.innerHTML = `
    <nav class="nav-inner" aria-label="Main navigation">
      <a class="brand" href="/" aria-label="ExoHabitAI home"><span class="brand-mark" aria-hidden="true">E</span><span>ExoHabitAI</span></a>
      <button class="nav-toggle" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="primary-links"><span></span><span></span><span></span></button>
      <div id="primary-links" class="nav-links"></div>
    </nav>`;
  const links = header.querySelector("#primary-links");
  const currentPage = document.body.dataset.page;
  for (const item of navItems) {
    const link = document.createElement("a");
    link.href = item.href;
    link.textContent = item.label;
    if (item.page === currentPage || (currentPage === "planet" && item.page === "explore")) {
      link.setAttribute("aria-current", "page");
    }
    links.append(link);
  }
  const menuButton = header.querySelector(".nav-toggle");
  menuButton.addEventListener("click", () => {
    const expanded = menuButton.getAttribute("aria-expanded") === "true";
    menuButton.setAttribute("aria-expanded", String(!expanded));
    menuButton.setAttribute("aria-label", expanded ? "Open navigation menu" : "Close navigation menu");
    links.classList.toggle("open", !expanded);
  });
  links.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      links.classList.remove("open");
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.setAttribute("aria-label", "Open navigation menu");
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && links.classList.contains("open")) {
      links.classList.remove("open");
      menuButton.setAttribute("aria-expanded", "false");
      menuButton.focus();
    }
  });
  const footer = document.querySelector("#site-footer");
  footer.className = "site-footer";
  footer.innerHTML = currentPage === "home"
    ? '<div class="home-footer-provenance"><strong>Data provenance</strong><p id="home-provenance-text" role="status">Loading source details…</p></div><p>Uncalibrated screening scores from heuristic labels; not verified habitability.</p>'
    : "<p>Uncalibrated screening scores from heuristic labels; not verified habitability.</p>";

  const api = window.ExoHabit || (window.ExoHabit = {});
  const indexTooltip =
    "Uncalibrated model output trained on heuristic labels. A higher index does not mean a planet is habitable.";
  Object.assign(api, {
    toast(message, kind = "success") {
      const root = document.querySelector("#toast-root");
      const toast = document.createElement("div");
      toast.className = `app-toast${kind === "error" ? " error" : ""}`;
      toast.setAttribute("role", kind === "error" ? "alert" : "status");
      toast.textContent = message;
      root.append(toast);
      window.setTimeout(() => toast.remove(), 4200);
    },
    planetURL(name) {
      return `/planet/${encodeURIComponent(name)}`;
    },
    screeningIndexTooltip: indexTooltip,
    formatScreeningIndex(value) {
      const score = Number(value);
      return Number.isFinite(score) ? score.toFixed(2) : "n/a";
    },
    setScreeningIndex(element, value) {
      element.textContent = api.formatScreeningIndex(value);
      element.title = indexTooltip;
      element.setAttribute(
        "aria-label",
        `Screening index ${element.textContent}. ${indexTooltip}`
      );
    },
    animateCount(element, value) {
      const finalValue = Number(value) || 0;
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduceMotion) {
        element.textContent = finalValue.toLocaleString();
        return;
      }
      const started = performance.now();
      const duration = 850;
      const tick = (now) => {
        const progress = Math.min(1, (now - started) / duration);
        const eased = 1 - (1 - progress) ** 3;
        element.textContent = Math.round(finalValue * eased).toLocaleString();
        if (progress < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
  });
})();
