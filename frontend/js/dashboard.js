(() => {
  const { fetchJSON, toast } = window.ExoHabit;
  const palette = ["#68ead5", "#ba9aff", "#ffca7a", "#ff829c", "#8db4ff"];
  const axes = {
    x: {
      ticks: { color: "#bac5e0" },
      grid: { color: "rgba(165,184,255,.12)" },
      border: { color: "rgba(165,184,255,.2)" },
    },
    y: {
      ticks: { color: "#bac5e0" },
      grid: { color: "rgba(165,184,255,.12)" },
      border: { color: "rgba(165,184,255,.2)" },
    },
  };
  const baseOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { labels: { color: "#dce4fb", usePointStyle: true, boxWidth: 9 } },
      tooltip: { backgroundColor: "#111a35", titleColor: "#fff", bodyColor: "#e5ebff" },
    },
  };

  function chart(id, config) {
    const canvas = document.querySelector(`#${id}`);
    if (canvas && window.Chart) new Chart(canvas, config);
  }

  async function load() {
    try {
      const data = await fetchJSON("/api/dashboard-data");
      chart("score-histogram", {
        type: "bar",
        data: { labels: data.score_histogram.labels, datasets: [{ label: "Planets", data: data.score_histogram.counts, backgroundColor: "rgba(104,234,213,.62)", borderColor: "#68ead5", borderWidth: 1, borderRadius: 4 }] },
        options: { ...baseOptions, scales: axes },
      });
      chart("tier-counts", {
        type: "doughnut",
        data: { labels: ["Tier 0", "Tier 1", "Tier 2"], datasets: [{ data: [data.tier_counts["0"], data.tier_counts["1"], data.tier_counts["2"]], backgroundColor: ["#db8b78", "#ffca7a", "#ba9aff"], borderColor: "#11172e", borderWidth: 3 }] },
        options: { ...baseOptions, cutout: "66%" },
      });
      chart("source-scores", {
        type: "bar",
        data: { labels: data.score_by_source.map((item) => item.source), datasets: [{ label: "Mean score", data: data.score_by_source.map((item) => item.mean_score), backgroundColor: [palette[0], palette[1]], borderRadius: 6 }] },
        options: { ...baseOptions, scales: { ...axes, y: { ...axes.y, min: 0, max: 1 } } },
      });
      chart("feature-importance", {
        type: "bar",
        data: { labels: data.feature_importance.map((item) => item.feature), datasets: [{ label: "Model importance (not causal)", data: data.feature_importance.map((item) => item.importance), backgroundColor: "rgba(186,154,255,.68)", borderColor: "#ba9aff", borderWidth: 1, borderRadius: 4 }] },
        options: { ...baseOptions, indexAxis: "y", scales: axes },
      });
      const tiers = [0, 1, 2];
      chart("orbital-scatter", {
        type: "scatter",
        data: {
          datasets: tiers.map((tier, index) => ({
            label: `Tier ${tier}`,
            data: data.orbital_scatter.filter((item) => item.tier === tier).map((item) => ({ x: item.distance_au, y: item.st_teff, name: item.pl_name })),
            backgroundColor: palette[index + 1],
            pointRadius: 3,
          })),
        },
        options: {
          ...baseOptions,
          scales: {
            x: { ...axes.x, type: "logarithmic", title: { display: true, text: "Orbital distance (AU)", color: "#bac5e0" } },
            y: { ...axes.y, title: { display: true, text: "Host-star temperature (K)", color: "#bac5e0" } },
          },
          plugins: {
            ...baseOptions.plugins,
            tooltip: { ...baseOptions.plugins.tooltip, callbacks: { label: (context) => `${context.raw.name}: ${context.raw.x} AU, ${context.raw.y} K` } },
          },
        },
      });
    } catch (error) {
      toast(error.message, "error");
    }
  }

  const count = document.querySelector("#export-count");
  function updateExportLinks() {
    const n = Math.max(1, Math.min(200, Number(count.value) || 50));
    count.value = String(n);
    document.querySelector("#export-xlsx").href = `/export/top?n=${n}&format=xlsx`;
    document.querySelector("#export-pdf").href = `/export/top?n=${n}&format=pdf`;
  }
  count.addEventListener("input", updateExportLinks);
  count.addEventListener("change", updateExportLinks);
  updateExportLinks();
  load();
})();
