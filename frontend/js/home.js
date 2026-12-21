(() => {
  const { fetchJSON, makeSphere, animateCount, toast, planetURL } = window.ExoHabit;
  const root = document.querySelector("#featured-carousel");

  function candidateCard(item) {
    const link = document.createElement("a");
    link.className = `glass-panel candidate-card tier-${item.tier}`;
    link.href = planetURL(item.pl_name);
    link.append(makeSphere(item.tier));
    const copy = document.createElement("span");
    copy.className = "candidate-copy";
    const name = document.createElement("h3");
    name.textContent = item.pl_name;
    const tier = document.createElement("p");
    tier.textContent = `Tier ${item.tier} · Rank ${item.rank}`;
    copy.append(name, tier);
    const score = document.createElement("span");
    score.className = "candidate-score";
    score.textContent = `${(Number(item.screening_score) * 100).toFixed(1)}%`;
    const label = document.createElement("small");
    label.textContent = "screening score";
    score.append(label);
    link.append(copy, score);
    return link;
  }

  async function loadHome() {
    try {
      const dashboard = await fetchJSON("/api/dashboard-data");
      for (const [key, value] of Object.entries(dashboard.stats)) {
        const counter = document.querySelector(`[data-count="${key}"]`);
        if (counter) animateCount(counter, value);
      }
      document.querySelector("#top-planet-name").textContent =
        dashboard.stats.top_ranked_planet.pl_name;
      document.querySelector("#top-planet-score").textContent =
        `Screening score ${(dashboard.stats.top_ranked_planet.screening_score * 100).toFixed(1)}%`;

      const [tierOne, tierTwo] = await Promise.all([
        fetchJSON("/rank?n=200&tier=1"),
        fetchJSON("/rank?n=200&tier=2"),
      ]);
      const featured = [...tierOne.data.rankings, ...tierTwo.data.rankings]
        .sort((a, b) => Number(a.rank) - Number(b.rank))
        .slice(0, 6);
      root.replaceChildren(...featured.map(candidateCard));
      if (!featured.length) root.textContent = "No tier 1–2 candidates are available.";
    } catch (error) {
      root.replaceChildren();
      const message = document.createElement("p");
      message.className = "inline-alert";
      message.textContent = error.message;
      root.append(message);
      toast(error.message, "error");
    }
  }

  loadHome();
})();
