"use strict";

const svgNamespace = "http://www.w3.org/2000/svg";
const { turn, players, battle: battleData } = turnPreviewData;
const ownerPatterns = { "player-a": "arbogast", "player-b": "stilicho" };
const stateNames = { intact: "Неразорённая", ravaged: "Разорённая", "barbarian-held": "Захваченная варварами" };
const fateNames = {
  survived: "Выжил", killed: "Погиб", "captured-executed": "Попал в плен и казнён", fled: "Бежал с поля боя",
};
const provinceId = (number) => `province-${String(number).padStart(2, "0")}`;

// Illustrative SVG placement for turn 1. The source record supplies the affected province numbers.
const battlePosition = [1370, 1038];
const invasionRoutes = {
  12: "M1455 466 C1515 655 1646 1001 1750 1061",
  13: "M1295 430 C1410 622 1060 895 1280 1059 C1301 1075 1416 1061 1366 1198",
};

const provinces = turnPreviewMap.provinces.map((province) => {
  const { owner, state } = turnPreviewData.provinces[province.id];
  return { ...province, owner: owner ?? "neutral", state };
});

function ownerName(owner) {
  if (owner === "neutral") return "Нейтральная";
  const side = owner === "player-a" ? "a" : "b";
  return players[owner] ? `${battleData.sides[side].character.name} · ${players[owner]}`
    : battleData.sides[side].character.name;
}

const provincesById = new Map(provinces.map((province) => [province.id, province]));
const view = document.querySelector("#turn-view");
const map = document.querySelector("#map");
const canvas = document.querySelector("#map-canvas");
const tooltip = document.querySelector("#province-tooltip");
const tabs = [...document.querySelectorAll("[data-tab]")];
const languages = [...document.querySelectorAll("button[data-language]")];
let activeProvince = null;

function svgElement(tag, attributes = {}) {
  const element = document.createElementNS(svgNamespace, tag);
  for (const [attribute, value] of Object.entries(attributes)) element.setAttribute(attribute, value);
  return element;
}

function addDetail(list, name, value) {
  const row = document.createElement("div");
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  term.textContent = name;
  detail.textContent = value;
  row.append(term, detail);
  list.append(row);
}

function renderBattlePanel() {
  const template = document.querySelector("#battle-side-template");
  const panel = document.querySelector("[data-battle-sides]");
  const lossPanel = document.querySelector("[data-losses]");
  const numberFormat = new Intl.NumberFormat("ru");
  const winner = battleData.winner;
  document.querySelector("[data-winner]").textContent =
    winner ? `Победитель — ${battleData.sides[winner].character.name}` : "Победитель не указан";

  for (const [id, { character, forces, otherCommanders = [], losses = [] }] of
    Object.entries(battleData.sides).sort(([a], [b]) => Number(b === winner) - Number(a === winner))) {
    const side = template.content.firstElementChild.cloneNode(true);
    side.classList.add(ownerPatterns[`player-${id}`]);
    const won = id === winner;
    const died = ["killed", "captured-executed"].includes(character.fate);
    const heading = side.querySelector("h3");
    for (const icon of [...(won ? ["laurel"] : []), ...(died ? ["skull"] : [])]) {
      const marker = svgElement("svg", {
        "aria-hidden": "true", viewBox: "0 0 24 24", class: icon === "laurel" ? "outcome-icon victor" : "outcome-icon",
      });
      marker.append(svgElement("use", { href: `#preview-${icon}` }));
      heading.append(marker);
    }
    heading.append(character.name);
    side.querySelector("[data-fate]").textContent =
      won && character.fate === "survived" ? "Победил и выжил"
        : won && character.fate === "killed" ? "Победил и погиб"
          : fateNames[character.fate] ?? "Судьба не указана";

    const forceList = side.querySelector("[data-forces]");
    for (const { name, thousands } of forces) addDetail(forceList, name, numberFormat.format(thousands));
    const commanderList = side.querySelector("[data-commanders]");
    side.querySelector("[data-commanders-group]").hidden = otherCommanders.length === 0;
    for (const { name, fate } of otherCommanders) addDetail(commanderList, name, fate === "survived" ? "Жив" : fateNames[fate]);
    panel.append(side);

    const lossGroup = document.createElement("div");
    const lossTitle = document.createElement("p");
    lossTitle.className = "column-label";
    lossTitle.textContent = character.name;
    lossGroup.append(lossTitle);
    if (losses.length) {
      const lossList = document.createElement("dl");
      lossList.className = "battle-data";
      for (const { label, amount, unit } of losses) addDetail(lossList, label, `${numberFormat.format(amount)} ${unit}`);
      lossGroup.append(lossList);
    } else {
      const empty = document.createElement("p");
      empty.className = "losses-empty";
      empty.textContent = "Нет сведений";
      lossGroup.append(empty);
    }
    lossPanel.append(lossGroup);
  }
}

for (const label of document.querySelectorAll("[data-turn-label]")) label.textContent = `Ход ${turn}`;
for (const label of document.querySelectorAll("[data-character]")) label.textContent = battleData.sides[label.dataset.character].character.name;
for (const label of document.querySelectorAll("[data-player]")) label.textContent = players[label.dataset.player] || "Имя игрока не указано";
renderBattlePanel();

canvas.innerHTML = turnPreviewMap.svg;
const svg = canvas.querySelector("svg");
const labels = svg.querySelector('[data-layer="labels"]');
const statuses = svg.querySelector('[data-layer="statuses"]');
const ownership = svg.querySelector('[data-layer="ownership"]');
const statusMarkers = new Map([...statuses.children].map((marker) => [marker.dataset.statusFor, marker]));
svg.querySelector("desc").textContent = "Карта 27 игровых провинций. Заливка показывает принадлежность.";

for (const province of provinces) {
  const territoryId = "#territory-" + province.id.slice(-2);
  const fill = ownership.querySelector(`[href="${territoryId}"]`);
  const ravaged = province.state === "ravaged";
  const color = province.owner === "neutral" ? (ravaged ? "#a79068" : "#dec08a")
    : `url(#${ownerPatterns[province.owner]}${ravaged ? "-ravaged" : ""})`;
  fill.setAttribute("fill", color);
  fill.removeAttribute("fill-opacity");
  fill.dataset.owner = province.owner;
  fill.dataset.state = province.state;

  const reference = `#status-${province.state}`;
  const approved = statusMarkers.get(province.id);
  if (!["intact", "ravaged"].includes(province.state)) {
    approved?.remove();
    continue;
  }
  if (approved) {
    approved.dataset.owner = province.owner;
    approved.querySelector("use").setAttribute("href", reference);
    continue;
  }

  const [x, y] = province.anchor;
  const size = turnPreviewMap.statusDiameter;
  const marker = svgElement("g", {
    transform: `translate(${x} ${y})`,
    "data-status-for": province.id,
    "data-owner": province.owner,
  });
  marker.append(svgElement("use", {
    class: "status-symbol", href: reference,
    x: -size / 2, y: -size / 2, width: size, height: size,
  }));
  statuses.append(marker);
}

const definitions = svg.querySelector("defs");
for (const part of ["outline", "ink"]) {
  const arrowhead = svgElement("marker", {
    id: `invasion-tip-${part}`, markerWidth: 72, markerHeight: 62, refX: 39, refY: 31,
    orient: "auto", markerUnits: "userSpaceOnUse", overflow: "visible",
  });
  arrowhead.append(svgElement("path", { class: `arrow-tip-${part}`, d: "M6 7L63 31L6 55L18 31Z" }));
  definitions.append(arrowhead);
}

const battle = svgElement("g", { "data-layer": "battle", role: "group", "aria-label": "Сражение и разорение в этом ходу" });
const arrows = svgElement("g", { class: "arrows" });
for (const number of battleData.ravagedProvinces) {
  const province = provinceId(number);
  const route = invasionRoutes[number];
  const label = svgElement("title");
  label.textContent = `Разорение в этом ходу · ${provincesById.get(province).name.ru}`;
  const arrow = svgElement("g", { "data-arrow-for": province });
  arrow.append(label, svgElement("path", {
    class: "arrow-halo", d: route, "marker-end": "url(#invasion-tip-outline)",
  }));
  arrow.append(svgElement("path", {
    class: "arrow-shaft", d: route, "marker-end": "url(#invasion-tip-ink)",
  }));
  arrows.append(arrow);
}
const [battleX, battleY] = battlePosition;
const site = svgElement("g", {
  class: "map-swords", "data-battle-site": provinceId(battleData.province),
  transform: `translate(${battleX} ${battleY})`,
});
site.append(svgElement("circle", { r: 45, fill: "#fff1d2", stroke: "#783e2d", "stroke-width": 5 }));
site.append(svgElement("use", { href: "#preview-swords", x: -38, y: -38, width: 76, height: 76 }));
battle.append(arrows, site);
svg.insertBefore(battle, labels);

function updateHoldings(language) {
  for (const group of document.querySelectorAll("[data-holdings]")) {
    const holdings = provinces.filter(({ owner }) => owner === group.dataset.holdings);
    const intact = holdings.filter(({ state }) => state === "intact").length;
    const ravaged = holdings.filter(({ state }) => state === "ravaged").length;
    const section = group.closest(".holdings-group");
    section.querySelector("[data-holdings-summary]").textContent =
      `Всего ${holdings.length} · Неразорённых ${intact} · Разорённых ${ravaged}`;
    section.querySelector(".holdings-empty").hidden = holdings.length > 0;
    group.hidden = holdings.length === 0;

    group.replaceChildren(...holdings.map(({ name, state }) => {
      const item = document.createElement("li");
      item.dataset.state = state;
      const provinceName = document.createElement("span");
      provinceName.className = "holdings-name";
      provinceName.textContent = name[language];
      const status = document.createElement("span");
      status.className = "holdings-status";
      status.textContent = state === "barbarian-held" ? "Захваченная варварами" : stateNames[state];

      if (state === "intact" || state === "ravaged") {
        const intactMarker = state === "intact";
        const origin = intactMarker ? -32 : 0;
        const size = intactMarker ? 64 : 24;
        const marker = svgElement("svg", {
          class: "holdings-marker", viewBox: `${origin} ${origin} ${size} ${size}`, "aria-hidden": "true",
        });
        marker.append(svgElement("use", {
          href: intactMarker ? "#status-intact" : "#preview-holdings-fire",
          x: origin, y: origin, width: size, height: size,
        }));
        item.append(marker);
        status.classList.add("visually-hidden");
      }

      item.append(provinceName, status);
      return item;
    }));
    document.querySelector(`[data-total="${group.dataset.holdings}"]`).textContent = holdings.length + " пров.";
  }
}

function hideTooltip() {
  tooltip.hidden = true;
  activeProvince = null;
}

function showTooltip(province, clientX, clientY) {
  activeProvince = province;
  tooltip.querySelector("#tooltip-title").textContent = province.name[map.dataset.language];
  tooltip.querySelector("#tooltip-owner").textContent = ownerName(province.owner);
  tooltip.querySelector("#tooltip-state").textContent = stateNames[province.state];
  tooltip.hidden = false;
  const bounds = map.getBoundingClientRect();
  const x = Math.max(6, Math.min(clientX - bounds.left + 12, bounds.width - tooltip.offsetWidth - 6));
  const y = Math.max(6, Math.min(clientY - bounds.top + 10, bounds.height - tooltip.offsetHeight - 6));
  Object.assign(tooltip.style, { left: `${x}px`, top: `${y}px` });
}

function provinceFromTarget(target) {
  return provincesById.get(target.closest("[data-province-id]")?.dataset.provinceId);
}

canvas.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch" || view.dataset.mode !== "start") return;
  const province = provinceFromTarget(event.target);
  if (province) showTooltip(province, event.clientX, event.clientY);
  else hideTooltip();
});
canvas.addEventListener("pointerleave", (event) => {
  if (event.pointerType !== "touch") hideTooltip();
});
canvas.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "touch" || view.dataset.mode !== "start") return;
  const province = provinceFromTarget(event.target);
  if (province && province !== activeProvince) showTooltip(province, event.clientX, event.clientY);
  else hideTooltip();
});

function selectLanguage(language) {
  map.dataset.language = language;
  for (const button of languages) button.setAttribute("aria-pressed", String(button.dataset.language === language));
  document.querySelector("[data-battle-province]").textContent = provincesById.get(provinceId(battleData.province)).name[language];
  updateHoldings(language);
  hideTooltip();
}

function selectTab(mode) {
  view.dataset.mode = mode;
  view.setAttribute("aria-labelledby", `tab-${mode}`);
  for (const tab of tabs) {
    const selected = tab.dataset.tab === mode;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const panel of view.querySelectorAll("[data-view]")) panel.hidden = panel.dataset.view !== mode;
  statuses.setAttribute("display", mode === "start" ? "inline" : "none");
  battle.setAttribute("display", mode === "battle" ? "inline" : "none");
  hideTooltip();
}

for (const button of languages) button.addEventListener("click", () => selectLanguage(button.dataset.language));
for (const [index, tab] of tabs.entries()) {
  tab.addEventListener("click", () => selectTab(tab.dataset.tab));
  tab.addEventListener("keydown", (event) => {
    const next = {
      ArrowLeft: (index + tabs.length - 1) % tabs.length,
      ArrowRight: (index + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabs[next].dataset.tab);
    tabs[next].focus();
  });
}

selectLanguage("ru");
selectTab(location.hash === "#battle" ? "battle" : "start");
