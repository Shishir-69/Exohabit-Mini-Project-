(() => {
  const navItems = [
    { href: "/", label: "Home", page: "home" },
    { href: "/predictor", label: "Predictor", page: "predictor" },
    { href: "/rankings", label: "Rankings", page: "rankings" },
    { href: "/dashboard", label: "Dashboard", page: "dashboard" },
    { href: "/compare", label: "Compare", page: "compare" },
    { href: "/about", label: "About", page: "about" },
  ];

  const header = document.querySelector("#site-header");
  header.className = "site-nav";
  header.innerHTML = `
    <nav class="nav-inner" aria-label="Main navigation">
      <a class="brand" href="/" aria-label="ExoHabitAI home"><span class="brand-orbit">✦</span><span>ExoHabit<span class="gradient-text">AI</span></span></a>
      <button class="nav-toggle" type="button" aria-label="Open navigation menu" aria-expanded="false" aria-controls="primary-links"><span></span><span></span><span></span></button>
      <div id="primary-links" class="nav-links"></div>
    </nav>`;
  const links = header.querySelector("#primary-links");
  const currentPage = document.body.dataset.page;
  for (const item of navItems) {
    const link = document.createElement("a");
    link.href = item.href;
    link.textContent = item.label;
    if (item.page === currentPage || (currentPage === "planet" && item.page === "rankings")) {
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
  document.querySelector("#site-footer").className = "site-footer";
  document.querySelector("#site-footer").innerHTML =
    '<p><strong>Screening only:</strong> Scores are uncalibrated outputs from heuristic labels and are not verified habitability. Use them for exploration, not as a scientific verdict.</p>';

  window.ExoHabit = {
    async fetchJSON(url, options = {}) {
      let response;
      try {
        response = await fetch(url, options);
      } catch {
        throw new Error("Could not reach the ExoHabitAI server.");
      }
      let body;
      try {
        body = await response.json();
      } catch {
        throw new Error(`The server returned an unreadable response (${response.status}).`);
      }
      if (!response.ok || body.status === "error") {
        throw new Error(body.message || `Request failed (${response.status}).`);
      }
      return body;
    },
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
    makeSphere(tier) {
      const sphere = document.createElement("span");
      sphere.className = `planet-sphere tier-${tier ?? 0}`;
      sphere.setAttribute("aria-hidden", "true");
      return sphere;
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
  };

  const canvas = document.querySelector("#starfield");
  const context = canvas.getContext("2d", { alpha: true });
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let stars = [];
  let shootingStar = null;
  let lastShot = 0;
  let animationFrame = 0;
  let pointerX = 0;
  let pointerY = 0;
  let width = 0;
  let height = 0;

  function resizeCanvas() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const count = Math.min(180, Math.round((width * height) / 8500));
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: Math.random() * 1.15 + 0.25,
      alpha: Math.random() * 0.48 + 0.22,
      speed: Math.random() * 0.08 + 0.015,
      phase: Math.random() * Math.PI * 2,
    }));
    drawStars(performance.now(), true);
  }

  function drawStars(now, staticFrame = false) {
    context.clearRect(0, 0, width, height);
    const shiftX = reduceMotion ? 0 : pointerX * 8;
    const shiftY = reduceMotion ? 0 : pointerY * 7;
    for (const star of stars) {
      const shimmer = reduceMotion || staticFrame ? 1 : 0.78 + Math.sin(now * 0.0007 + star.phase) * 0.22;
      const x = (star.x + shiftX * star.speed + width) % width;
      const y = (star.y + shiftY * star.speed + height) % height;
      context.beginPath();
      context.arc(x, y, star.radius, 0, Math.PI * 2);
      context.fillStyle = `rgba(218,229,255,${star.alpha * shimmer})`;
      context.fill();
    }
    if (!reduceMotion && !staticFrame) {
      if (!shootingStar && now - lastShot > 6500 + Math.random() * 8000) {
        shootingStar = { x: width + 60, y: Math.random() * height * 0.55, start: now };
      }
      if (shootingStar) {
        const elapsed = now - shootingStar.start;
        if (elapsed < 850) {
          const x = shootingStar.x - elapsed * 0.48;
          const y = shootingStar.y + elapsed * 0.27;
          const trail = context.createLinearGradient(x, y, x + 90, y - 52);
          trail.addColorStop(0, "rgba(186,154,255,0)");
          trail.addColorStop(1, "rgba(210,238,255,.82)");
          context.strokeStyle = trail;
          context.lineWidth = 1.5;
          context.beginPath();
          context.moveTo(x, y);
          context.lineTo(x + 90, y - 52);
          context.stroke();
        } else {
          shootingStar = null;
          lastShot = now;
        }
      }
    }
  }

  function animate(now) {
    if (document.hidden) {
      animationFrame = 0;
      return;
    }
    drawStars(now);
    animationFrame = requestAnimationFrame(animate);
  }

  function startAnimation() {
    if (!reduceMotion && !document.hidden && !animationFrame) {
      animationFrame = requestAnimationFrame(animate);
    }
  }

  window.addEventListener("resize", resizeCanvas, { passive: true });
  if (!reduceMotion) {
    window.addEventListener("pointermove", (event) => {
      pointerX = event.clientX / Math.max(width, 1) - 0.5;
      pointerY = event.clientY / Math.max(height, 1) - 0.5;
    }, { passive: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (animationFrame) cancelAnimationFrame(animationFrame);
      animationFrame = 0;
    } else {
      startAnimation();
    }
  });
  resizeCanvas();
  startAnimation();
})();
