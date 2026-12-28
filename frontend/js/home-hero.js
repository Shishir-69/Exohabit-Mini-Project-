(() => {
  const body = document.body;
  const hero = document.querySelector(".home-hero");
  const scene = document.querySelector("#home-hero-scene");
  const canvas = document.querySelector("#home-hero-canvas");
  if (!hero || !scene || !canvas) return;

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const finePointer = window.matchMedia("(pointer: fine)");
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  let program;
  let buffer;
  let frame = 0;
  let startTime = 0;
  let visible = true;
  let pageVisible = !document.hidden;
  let shaderReady = false;
  let pointerX = 0;
  let pointerY = 0;
  let easedX = 0;
  let easedY = 0;
  let scrollShift = 0;
  let heroHeight = 0;
  let headerFrame = 0;
  let positionAttribute = -1;
  let resolutionLocation;
  let shiftLocation;
  let timeLocation;
  let introLocation;

  const vertexSource = `
    attribute vec2 aPosition;
    void main() {
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }
  `;
  const fragmentSource = `
    precision highp float;
    uniform vec2 uResolution;
    uniform vec2 uShift;
    uniform float uTime;
    uniform float uIntro;

    float hash(vec3 p) {
      p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }
    float noise(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
            mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
        mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
            mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
        f.z
      );
    }
    float terrain(vec3 p) {
      return noise(p * 3.2) * 0.56 + noise(p * 7.1) * 0.29 + noise(p * 15.0) * 0.15;
    }
    void main() {
      float mobile = step(uResolution.x, 760.0);
      vec2 center = mix(
        vec2(uResolution.x * 0.73, uResolution.y * 0.48),
        vec2(uResolution.x * 0.78, uResolution.y * 0.27),
        mobile
      );
      center += uShift * uResolution.y;
      float radius = mix(uResolution.y * 0.62, uResolution.y * 0.40, mobile);
      vec2 p = (gl_FragCoord.xy - center) / radius;
      float distanceToCenter = length(p);
      if (distanceToCenter > 1.09) discard;

      float depth = sqrt(max(0.0, 1.0 - dot(p, p)));
      vec3 normal = normalize(vec3(p, depth));
      float angle = uTime * 0.035;
      normal.xz = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * normal.xz;

      float surface = terrain(normal * 4.1);
      float bands = sin(normal.y * 18.0 + surface * 5.0) * 0.018;
      float land = smoothstep(0.51, 0.66, surface + bands);
      float light = dot(normal, normalize(vec3(-0.74, 0.32, 0.61)));
      float day = smoothstep(-0.34, 0.32, light);
      vec3 ocean = mix(vec3(0.012, 0.032, 0.067), vec3(0.045, 0.145, 0.235), day);
      vec3 continent = mix(vec3(0.018, 0.043, 0.071), vec3(0.105, 0.205, 0.255), day);
      vec3 color = mix(ocean, continent, land * 0.58);
      color += vec3(0.025, 0.075, 0.11) * (surface - 0.5) * day;

      float rim = pow(1.0 - clamp(depth, 0.0, 1.0), 2.5);
      float atmosphere = rim * mix(0.08, 0.35, uIntro);
      color += vec3(0.12, 0.39, 0.62) * atmosphere;
      float edge = exp(-abs(distanceToCenter - 1.0) * 34.0);
      color += vec3(0.16, 0.52, 0.78) * edge * 0.24 * uIntro;

      float alpha = distanceToCenter < 0.996
        ? 1.0
        : (1.0 - smoothstep(0.996, 1.09, distanceToCenter)) * 0.92;
      float entrance = smoothstep(0.0, 0.92, uIntro);
      gl_FragColor = vec4(color * entrance, alpha * entrance);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(message || "Hero shader compilation failed.");
    }
    return shader;
  }

  function createProgram() {
    const vertex = compileShader(gl.VERTEX_SHADER, vertexSource);
    const fragment = compileShader(gl.FRAGMENT_SHADER, fragmentSource);
    const nextProgram = gl.createProgram();
    gl.attachShader(nextProgram, vertex);
    gl.attachShader(nextProgram, fragment);
    gl.linkProgram(nextProgram);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(nextProgram, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(nextProgram);
      gl.deleteProgram(nextProgram);
      throw new Error(message || "Hero shader linking failed.");
    }
    return nextProgram;
  }

  function resize() {
    heroHeight = hero.clientHeight;
    if (!gl) return;
    const mobile = window.innerWidth <= 760;
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * (mobile ? 0.78 : 1);
    const width = Math.max(1, Math.round(hero.clientWidth * scale));
    const height = Math.max(1, Math.round(hero.clientHeight * scale));
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
  }

  function draw(now) {
    if (!gl || !program || !buffer) return;
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(positionAttribute);
    gl.vertexAttribPointer(positionAttribute, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(resolutionLocation, canvas.width, canvas.height);
    gl.uniform2f(
      shiftLocation,
      easedX * 0.012,
      -easedY * 0.012 - scrollShift / Math.max(1, heroHeight)
    );
    const elapsed = reducedMotion.matches ? 0 : (now - startTime) / 1000;
    gl.uniform1f(timeLocation, elapsed);
    gl.uniform1f(introLocation, reducedMotion.matches ? 1 : Math.min(1, elapsed / 1.05));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!shaderReady) {
      shaderReady = true;
      scene.classList.add("home-shader-ready");
    }
  }

  function animate(now) {
    frame = 0;
    if (!visible || !pageVisible || reducedMotion.matches) return;
    easedX += (pointerX - easedX) * 0.055;
    easedY += (pointerY - easedY) * 0.055;
    scene.style.setProperty("--parallax-x", `${easedX * 8}px`);
    scene.style.setProperty("--parallax-y", `${easedY * 6 - scrollShift}px`);
    draw(now);
    frame = window.requestAnimationFrame(animate);
  }

  function start() {
    if (!gl || !program || !buffer || !visible || !pageVisible || reducedMotion.matches || frame) return;
    startTime = performance.now() - (shaderReady ? 1050 : 0);
    frame = window.requestAnimationFrame(animate);
  }

  function stop() {
    if (!frame) return;
    window.cancelAnimationFrame(frame);
    frame = 0;
  }

  function updateHeader() {
    if (headerFrame) return;
    headerFrame = window.requestAnimationFrame(() => {
      headerFrame = 0;
      const currentScroll = window.scrollY;
      body.classList.toggle("home-nav-scrolled", currentScroll > 40);
      body.classList.toggle("home-has-scrolled", currentScroll > 24);
      scrollShift = Math.min(currentScroll, heroHeight) * 0.018;
      if (reducedMotion.matches) scene.style.setProperty("--parallax-y", `${-scrollShift}px`);
    });
  }

  function updatePointer(event) {
    if (!finePointer.matches || reducedMotion.matches) return;
    pointerX = Math.max(-1, Math.min(1, (event.clientX / window.innerWidth - 0.5) * 2));
    pointerY = Math.max(-1, Math.min(1, (event.clientY / window.innerHeight - 0.5) * 2));
    start();
  }

  function setupReveals() {
    const sections = document.querySelectorAll(".home-section");
    if (reducedMotion.matches || !("IntersectionObserver" in window)) {
      sections.forEach((section) => section.classList.add("home-revealed"));
      return;
    }
    body.classList.add("home-reveals-enabled");
    const observer = new IntersectionObserver((entries, currentObserver) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("home-revealed");
        currentObserver.unobserve(entry.target);
      });
    }, { threshold: 0.12 });
    sections.forEach((section) => observer.observe(section));
  }

  if (gl) {
    try {
      program = createProgram();
      buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
      );
      positionAttribute = gl.getAttribLocation(program, "aPosition");
      resolutionLocation = gl.getUniformLocation(program, "uResolution");
      shiftLocation = gl.getUniformLocation(program, "uShift");
      timeLocation = gl.getUniformLocation(program, "uTime");
      introLocation = gl.getUniformLocation(program, "uIntro");
      gl.clearColor(0, 0, 0, 0);
      resize();
      if (!reducedMotion.matches) {
        startTime = performance.now() - 1050;
        draw(performance.now());
        if (!pageVisible) scene.classList.remove("home-shader-ready");
        start();
      }
    } catch (error) {
      console.error("Home planet renderer unavailable; using the CSS fallback.", error);
    }
  }

  setupReveals();
  updateHeader();
  window.addEventListener("scroll", updateHeader, { passive: true });
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("pointermove", updatePointer, { passive: true });
  document.addEventListener("visibilitychange", () => {
    pageVisible = !document.hidden;
    if (pageVisible) start();
    else {
      stop();
      scene.classList.remove("home-shader-ready");
    }
  });
  reducedMotion.addEventListener("change", () => {
    stop();
    if (reducedMotion.matches) {
      easedX = 0;
      easedY = 0;
      scene.classList.remove("home-shader-ready");
      return;
    }
    start();
  });
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) start();
      else stop();
    });
    observer.observe(hero);
  }
  requestAnimationFrame(() => hero.classList.add("home-hero-entered"));
})();
