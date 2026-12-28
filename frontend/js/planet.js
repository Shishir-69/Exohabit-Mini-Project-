(() => {
  const root = document.querySelector("#planet-detail");
  const name = root.dataset.planetName;
  const api = window.ExoHabit;

  function numberOrNull(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function valueText(value, decimals, unit = "") {
    const number = numberOrNull(value);
    return number === null ? "n/a" : `${number.toFixed(decimals)}${unit ? ` ${unit}` : ""}`;
  }

  function addValue(list, label, value, decimals = 2, unit = "", derived = false) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.append(document.createTextNode(valueText(value, decimals, unit)));
    if (derived && numberOrNull(value) !== null) {
      const marker = document.createElement("small");
      marker.textContent = "derived";
      description.append(marker);
    }
    row.append(term, description);
    list.append(row);
  }

  function addTextValue(list, label, value) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = value === null || value === undefined || value === ""
      ? "n/a"
      : String(value);
    row.append(term, description);
    list.append(row);
  }

  function tierLabel(tier) {
    if (tier === 2) return "Tier 2 · conservative band";
    if (tier === 1) return "Tier 1 · optimistic band only";
    return "Tier 0";
  }

  function setRadiusComparison(radius) {
    const value = numberOrNull(radius);
    const meter = document.querySelector(".radius-track");
    const marker = document.querySelector("#radius-marker");
    if (value === null || value < 0) {
      document.querySelector("#radius-value").textContent = "n/a";
      meter.setAttribute("aria-valuetext", "Radius unavailable");
      marker.hidden = true;
      return;
    }
    document.querySelector("#radius-value").textContent = value.toFixed(2);
    meter.setAttribute("aria-valuenow", String(Math.min(value, 4)));
    meter.setAttribute("aria-valuetext", `${value.toFixed(2)} Earth radii; Earth reference is 1`);
    marker.style.left = `${Math.min(100, (value / 4) * 100)}%`;
  }

  function setInsolationPosition(value) {
    const number = numberOrNull(value);
    const marker = document.querySelector("#insolation-marker");
    const track = document.querySelector(".insolation-track");
    const status = document.querySelector("#insolation-status");
    if (number === null || number <= 0) {
      status.textContent = "Insolation unavailable in the catalog.";
      marker.hidden = true;
      track.setAttribute("aria-label", "Insolation unavailable");
      return;
    }
    const lower = 0.05;
    const upper = 10;
    const percent = ((Math.log10(number) - Math.log10(lower)) /
      (Math.log10(upper) - Math.log10(lower))) * 100;
    marker.style.left = `${Math.max(0, Math.min(100, percent))}%`;
    track.setAttribute("aria-label", `Insolation ${number.toFixed(2)} Earth flux`);
    if (number < 0.2) {
      status.textContent = `${number.toFixed(2)} Earth flux · below the heuristic label band.`;
    } else if (number > 1.8) {
      status.textContent = `${number.toFixed(2)} Earth flux · above the heuristic label band.`;
    } else {
      status.textContent = `${number.toFixed(2)} Earth flux · inside the heuristic label band.`;
    }
  }

  async function load() {
    try {
      const response = await api.fetchJSON(`/planet-data/${encodeURIComponent(name)}`);
      const planet = response.data;
      document.querySelector("#detail-name").textContent = planet.pl_name;
      document.querySelector("#detail-host").textContent = planet.hostname
        ? `Host star · ${planet.hostname}`
        : "Host star n/a";
      document.querySelector("#detail-rank").textContent = `#${planet.rank}`;
      api.setScreeningIndex(
        document.querySelector("#detail-score"),
        planet.screening_score
      );
      const tier = document.querySelector("#detail-tier");
      tier.textContent = tierLabel(planet.tier);
      tier.className = `tier-tag tier-${planet.tier}`;
      const status = document.querySelector("#detail-status");
      status.textContent = planet.label_status;
      status.className = `label-status ${
        planet.label_status === "Unlabeled (missing data)"
          ? "unlabeled"
          : planet.label_status === "Not in range"
            ? "not-in-range"
            : "labeled"
      }`;

      const radius = planet.pl_rade_for_label ?? planet.pl_rade ?? planet.planet_radius_earth;
      const insolation = planet.insol_for_label ?? planet.pl_insol_derived_earth_flux ?? planet.pl_insol;
      const equilibriumTemperature =
        planet.eqt_for_label ?? planet.equilibrium_temperature_k ?? planet.pl_eqt;
      setRadiusComparison(radius);
      setInsolationPosition(insolation);
      document.querySelector("#radius-derived-note").textContent =
        planet.pl_rade_is_derived ? "Radius value is derived from a catalog property." : "";
      document.querySelector("#insolation-derived-note").textContent =
        planet.pl_insol_is_derived ? "Insolation value is derived from catalog stellar/orbital values." : "";

      const compareLink = document.querySelector("#compare-link");
      compareLink.href = `/explore?compare=${encodeURIComponent(planet.pl_name)}#compare-tray`;
      const planetValues = document.querySelector("#planet-values");
      addValue(planetValues, "Radius", radius, 2, "Earth radii", Boolean(planet.pl_rade_is_derived));
      addValue(planetValues, "Mass", planet.pl_bmasse, 2, "Earth masses");
      addValue(planetValues, "Orbital period", planet.pl_orbper, 2, "days");
      addValue(
        planetValues,
        "Semi-major axis",
        planet.pl_orbsmax_used_au ?? planet.pl_orbsmax,
        3,
        "AU"
      );
      addValue(planetValues, "Eccentricity", planet.pl_orbeccen, 3);
      addValue(planetValues, "Insolation", insolation, 2, "Earth flux", Boolean(planet.pl_insol_is_derived));
      addValue(
        planetValues,
        "Equilibrium temperature",
        equilibriumTemperature,
        0,
        "K",
        Boolean(planet.pl_eqt_is_derived)
      );
      addTextValue(planetValues, "Discovery method", planet.discoverymethod);
      addValue(planetValues, "Discovery year", planet.disc_year, 0);

      const starValues = document.querySelector("#star-values");
      addTextValue(starValues, "Spectral type", planet.st_spectype);
      addValue(starValues, "Effective temperature", planet.st_teff, 0, "K");
      addValue(starValues, "Radius", planet.st_rad, 2, "solar radii");
      addValue(starValues, "Mass", planet.st_mass, 2, "solar masses");
      addValue(starValues, "Metallicity", planet.st_met, 2, "dex");
      addValue(starValues, "Surface gravity", planet.st_logg, 2, "log g");
      addValue(starValues, "Planets in system", planet.sy_pnum, 0);

      const extraValues = document.querySelector("#extra-values");
      addTextValue(extraValues, "Discovery facility", planet.disc_facility);
      addValue(extraValues, "System distance", planet.sy_dist, 2, "parsecs");
      addTextValue(extraValues, "Mass provenance", planet.pl_bmassprov);
      addTextValue(extraValues, "Planet solution", planet.soltype);
      addTextValue(extraValues, "Score source", planet.score_source);
    } catch (error) {
      api.toast(error.message, "error");
      document.querySelector("#detail-host").textContent = error.message;
    }
  }

  load();
})();
