import "./style.css";

type Producer = {
  id: string;
  name: string;
  power: number; // per-second power per producer
  cost: number;
  count: number;
  costMult: number;
};

class Game {
  private count = 0; // internal float; UI shows Math.floor(count)
  private readonly CLICK_POWER = 1;

  private producers: Producer[] = [
    {
      id: "p0",
      name: "Autoclicker",
      power: 1,
      cost: 10,
      count: 0,
      costMult: 1.15,
    },
    { id: "p1", name: "Auto II", power: 2, cost: 25, count: 0, costMult: 1.18 },
    {
      id: "p2",
      name: "Auto III",
      power: 10,
      cost: 100,
      count: 0,
      costMult: 1.2,
    },
    {
      id: "p3",
      name: "Auto IV",
      power: 50,
      cost: 1000,
      count: 0,
      costMult: 1.22,
    },
  ];

  private autoRunning = false;
  private lastTimestamp: number | null = null;

  // DOM elements
  private countEl!: HTMLElement;
  private incrementBtn!: HTMLButtonElement;
  private autoToggleBtn!: HTMLButtonElement;
  private totalRateEl!: HTMLElement;
  private producersContainer!: HTMLElement;

  // per-producer cached DOM refs
  private buyButtons = new Map<string, HTMLButtonElement>();
  private producerCountEls = new Map<string, HTMLElement>();

  constructor(private root = document.body) {
    this.mountUI();
    this.wireEvents();
    this.updateDisplay(); // initial render
    requestAnimationFrame((ts) => this.gameLoop(ts));
  }

  private mountUI() {
    // Create the main tile/card for the game
    const tile = document.createElement("section");
    tile.className = "game-tile";

    // Header with logo, title, subtitle
    const header = document.createElement("div");
    header.className = "game-header";

    header.innerHTML = `
      <div class="logo-wrap" aria-hidden="true">
        <!-- simple paperclip SVG as decorative logo -->
        <svg class="logo" width="44" height="44" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M7 13.5L14.5 6a3.5 3.5 0 0 1 4.95 4.95L12.5 18.9a5 5 0 1 1-7.07-7.07L10 7.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </div>
      <div class="title-wrap">
        <h1 class="game-title">Paperclip Foundry</h1>
        <div class="game-subtitle">Forge autoclickers, expand the foundry — production measured per second</div>
      </div>
    `;

    tile.appendChild(header);

    // container for counters + producers (keeps previous layout inside the tile)
    const container = document.createElement("div");
    container.id = "counter-container";
    container.className = "tile-content";

    // header row: count, increment, toggle, rate
    const headerRow = document.createElement("div");
    headerRow.className = "header-row";
    headerRow.innerHTML = `
      <span id="count" aria-live="polite">Count: 0</span>
      <button id="increment" type="button">Increment (+1)</button>
      <button id="autoclick-toggle" type="button" aria-pressed="false" disabled>Start Auto</button>
      <span id="total-rate" aria-live="polite">Rate: 0.0/s</span>
    `;
    container.appendChild(headerRow);

    // producers container (will be populated below)
    const producersDiv = document.createElement("div");
    producersDiv.id = "producers";
    producersDiv.className = "producers";
    container.appendChild(producersDiv);

    tile.appendChild(container);

    // attach the tile to the page
    // replace body content with the tile (keeps a clean single game view)
    this.root.innerHTML = "";
    this.root.appendChild(tile);

    // now create producer UI entries and cache DOM refs
    this.countEl = document.getElementById("count") as HTMLElement;
    this.incrementBtn = document.getElementById(
      "increment",
    ) as HTMLButtonElement;
    this.autoToggleBtn = document.getElementById(
      "autoclick-toggle",
    ) as HTMLButtonElement;
    this.totalRateEl = document.getElementById("total-rate") as HTMLElement;
    this.producersContainer = producersDiv;

    for (const pInfo of this.producers) {
      const wrapper = document.createElement("div");
      wrapper.className = "producer";

      const buyBtn = document.createElement("button");
      buyBtn.type = "button";
      buyBtn.id = `buy-${pInfo.id}`;
      buyBtn.dataset.id = pInfo.id;
      buyBtn.className = "buy-btn";
      buyBtn.textContent = `Buy ${pInfo.name} (${pInfo.cost})`;

      const countSpan = document.createElement("span");
      countSpan.id = `${pInfo.id}-count`;
      countSpan.className = "prod-count";
      countSpan.textContent = `x${pInfo.count}`;

      const powerSpan = document.createElement("span");
      powerSpan.className = "prod-power";
      powerSpan.textContent = `(${pInfo.power}/s each)`;

      wrapper.appendChild(buyBtn);
      wrapper.appendChild(countSpan);
      wrapper.appendChild(powerSpan);

      this.producersContainer.appendChild(wrapper);
      this.buyButtons.set(pInfo.id, buyBtn);
      this.producerCountEls.set(pInfo.id, countSpan);
    }
  }

  private wireEvents() {
    // manual click
    this.incrementBtn.addEventListener("click", () => {
      this.count += this.CLICK_POWER;
      this.updateDisplay();
      this.flashCount();
    });

    // buy buttons
    for (const pInfo of this.producers) {
      const btn = this.buyButtons.get(pInfo.id);
      if (!btn) continue;
      btn.addEventListener("click", () => this.buyProducer(pInfo.id));
    }

    // toggle auto
    this.autoToggleBtn.addEventListener("click", () => {
      if (this.autoRunning) this.stopAuto();
      else {
        const totalOwned = this.producers.reduce((s, p) => s + p.count, 0);
        if (totalOwned > 0) this.startAuto();
      }
      this.updateDisplay();
    });
  }

  private buyProducer(id: string) {
    const p = this.producers.find((x) => x.id === id);
    if (!p) return;
    const available = Math.floor(this.count);
    if (available < p.cost) {
      this.splashMessage("Not enough resources", "warn");
      return;
    }
    // purchase
    this.count -= p.cost;
    p.count += 1;
    p.cost = Math.ceil(p.cost * p.costMult);
    this.updateDisplay();
    this.splashMessage(`Bought ${p.name}`, "info");
    // auto-start if first purchase across all producers
    const totalOwned = this.producers.reduce((s, pr) => s + pr.count, 0);
    if (totalOwned === 1) this.startAuto();
  }

  private startAuto() {
    this.autoRunning = true;
    this.updateDisplay();
  }

  private stopAuto() {
    this.autoRunning = false;
    this.updateDisplay();
  }

  private computeTotalPps(): number {
    return this.producers.reduce((s, p) => s + p.count * p.power, 0);
  }

  private updateDisplay() {
    const displayed = Math.floor(this.count);
    this.countEl.textContent = `Count: ${displayed}`;

    const totalPps = this.computeTotalPps();
    this.totalRateEl.textContent = `Rate: ${totalPps.toFixed(1)}/s`;

    // update producer buttons + counts
    for (const p of this.producers) {
      const btn = this.buyButtons.get(p.id);
      const cEl = this.producerCountEls.get(p.id);
      if (btn) {
        btn.disabled = displayed < p.cost;
        btn.textContent = `Buy ${p.name} (${p.cost})`;
      }
      if (cEl) cEl.textContent = `x${p.count}`;
    }

    // toggle availability and label
    const totalOwned = this.producers.reduce((s, p) => s + p.count, 0);
    this.autoToggleBtn.disabled = totalOwned === 0;
    this.autoToggleBtn.textContent = this.autoRunning
      ? "Stop Auto"
      : "Start Auto";
    this.autoToggleBtn.setAttribute("aria-pressed", String(this.autoRunning));
    // increment label stays fixed
    this.incrementBtn.textContent = `Increment (+${this.CLICK_POWER})`;
  }

  // small visual flash when clicking
  private flashCount() {
    if (!this.countEl) return;
    this.countEl.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.06)" },
        { transform: "scale(1)" },
      ],
      { duration: 220, easing: "ease-out" },
    );
  }

  // small ephemeral message (in tile) for user feedback
  private splashMessage(text: string, kind: "info" | "warn" = "info") {
    const msg = document.createElement("div");
    msg.className = `splash ${kind}`;
    msg.textContent = text;
    // position it near the title
    const tile = this.root.querySelector(".game-tile");
    if (!tile) return;
    tile.appendChild(msg);
    setTimeout(() => {
      msg.classList.add("fade");
      setTimeout(() => msg.remove(), 350);
    }, 900);
  }

  private gameLoop(ts: number) {
    if (this.lastTimestamp == null) this.lastTimestamp = ts;
    const dtMs = ts - this.lastTimestamp;
    this.lastTimestamp = ts;

    if (this.autoRunning) {
      const dtSeconds = dtMs / 1000;
      const totalPps = this.computeTotalPps();
      // add fractional amount so totals match per-second targets
      this.count += totalPps * dtSeconds;
      this.updateDisplay();
    }

    requestAnimationFrame((t) => this.gameLoop(t));
  }
}

/* Initialize the game */
new Game();
