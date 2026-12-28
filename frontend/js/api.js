(() => {
  const api = window.ExoHabit || (window.ExoHabit = {});

  api.fetchJSON = async (url, options = {}) => {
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
  };
})();
