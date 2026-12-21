(() => {
  const root = document.querySelector("#planet-detail");
  const name = root.dataset.planetName;
  const { fetchJSON, toast } = window.ExoHabit;
  const display = (value, suffix = "") =>
    value === null || value === undefined || value === "" ? "—" : `${value}${suffix}`;

  function addValue(list, label, value, suffix = "") {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = display(value, suffix);
    row.append(term, description);
    list.append(row);
  }

  async function load() {
    try {
      const response = await fetchJSON(`/planet-data/${encodeURIComponent(name)}`);
      const planet = response.data;
      document.querySelector("#detail-name").textContent = planet.pl_name;
      document.querySelector("#detail-host").textContent = planet.hostname
        ? `Host star · ${planet.hostname}`
        : "Host star information unavailable";
      document.querySelector("#detail-rank").textContent = `#${planet.rank}`;
      document.querySelector("#detail-score").textContent =
        `${(Number(planet.screening_score) * 100).toFixed(1)}%`;
      const tier = document.querySelector("#detail-tier");
      tier.textContent = `Tier ${planet.tier}`;
      tier.className = `tier-pill tier-${planet.tier}`;
      document.querySelector("#detail-source").textContent = planet.score_source;
      document.querySelector("#detail-visual").classList.add(`tier-${planet.tier}`);

      const orbitalValues = document.querySelector("#planet-values");
      [
        ["Radius", planet.pl_rade, " Earth radii"],
        ["Orbital period", planet.pl_orbper, " days"],
        ["Semi-major axis", planet.pl_orbsmax_used_au ?? planet.pl_orbsmax, " AU"],
        ["Eccentricity", planet.pl_orbeccen],
        ["Insolation", planet.pl_insol ?? planet.insol_for_label, " Earth flux"],
        ["Equilibrium temperature", planet.pl_eqt ?? planet.equilibrium_temperature_k, " K"],
        ["Discovery method", planet.discoverymethod],
        ["Discovery year", planet.disc_year],
      ].forEach(([label, value, suffix]) => addValue(orbitalValues, label, value, suffix));
      const starValues = document.querySelector("#star-values");
      [
        ["Spectral type", planet.st_spectype],
        ["Effective temperature", planet.st_teff, " K"],
        ["Radius", planet.st_rad, " solar radii"],
        ["Mass", planet.st_mass, " solar masses"],
        ["Metallicity", planet.st_met, " dex"],
        ["Surface gravity", planet.st_logg, " log g"],
        ["Stars in system", planet.sy_snum],
        ["Planets in system", planet.sy_pnum],
      ].forEach(([label, value, suffix]) => addValue(starValues, label, value, suffix));

      const score = Math.max(0, Math.min(1, Number(planet.screening_score)));
      document.querySelector("#distribution-marker").style.left = `${score * 100}%`;
      document.querySelector("#distribution-note").textContent =
        `This planet is ranked #${planet.rank} with a screening score of ${(score * 100).toFixed(1)}%.`;
      document.querySelector("#compare-link").href =
        `/compare?a=${encodeURIComponent(planet.pl_name)}`;
    } catch (error) {
      toast(error.message, "error");
      document.querySelector("#detail-host").textContent = error.message;
    }
  }

  load();
})();
