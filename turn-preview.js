"use strict";

const svgNamespace = "http://www.w3.org/2000/svg";
const { results, campaignCompleted } = turnPreviewData;
const initialSnapshot = {
  turn: turnPreviewData.turn, players: turnPreviewData.players, provinces: turnPreviewData.provinces,
  battle: turnPreviewData.battle, activeCharacters: [],
};
const turns = [...(turnPreviewData.turns ?? [initialSnapshot])].sort((a, b) => a.turn - b.turn);
const turnsByNumber = new Map(turns.map((snapshot) => [snapshot.turn, snapshot]));
const characterResults = results?.characters ?? [];
const barbarianResults = results?.barbarianLeaders ?? [];
const ownerColors = ["arbogast", "stilicho"];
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

function battlePlayer(snapshot, sideId, side) {
  if (side.kind === "barbarian") return null;
  if (side.playerId) return side.playerId;
  // The original first battle used side a for player-a and side b for player-b.
  if (snapshot.turn === 1 && snapshot.activeCharacters.length === 0) {
    const legacyPlayer = `player-${sideId}`;
    if (Object.hasOwn(snapshot.players, legacyPlayer)) return legacyPlayer;
  }
  return null;
}

function participantsFor(snapshot) {
  const active = snapshot.activeCharacters.map((character) => ({
    ...character,
    playerName: character.playerName || snapshot.players[character.playerId] || "",
  }));
  const participants = new Map(active.filter(({ playerId }) => playerId)
    .map((character) => [character.playerId, character]));
  const owners = new Set(Object.values(snapshot.provinces).map(({ owner }) => owner));
  // Older snapshots had no active-character rows. Include their declared players.
  if (active.length === 0) for (const id of Object.keys(snapshot.players)) owners.add(id);
  for (const owner of owners) {
    if (!owner || owner === "neutral" || participants.has(owner)) continue;
    const battleSide = Object.entries(snapshot.battle?.sides ?? {})
      .find(([sideId, side]) => battlePlayer(snapshot, sideId, side) === owner);
    participants.set(owner, {
      playerId: owner,
      playerName: snapshot.players[owner] ?? "",
      name: battleSide?.[1].character.name ?? "",
    });
  }
  return [...participants.values(), ...active.filter(({ playerId }) => !playerId)];
}

const participantKey = (character) => character.playerId ?? character.id;
const participantsByTurn = new Map(turns.map((snapshot) => [snapshot.turn, participantsFor(snapshot)]));

// Keep each continuing player in the same color across adjacent snapshots.
const colorByTurn = new Map();
let previousColors = new Map();
for (const snapshot of turns) {
  const participants = participantsByTurn.get(snapshot.turn);
  const keys = participants.map(participantKey);
  const colors = new Map();
  for (const key of keys) {
    if (previousColors.has(key)) colors.set(key, previousColors.get(key));
  }
  for (const key of keys) {
    if (colors.has(key)) continue;
    const available = ownerColors.find((color) => ![...colors.values()].includes(color));
    if (available) colors.set(key, available);
  }
  colorByTurn.set(snapshot.turn, colors);
  previousColors = colors;
}

let snapshot;
let battleData;
let participants = [];
let provinces = [];
let provincesById = new Map();
let ownerPatterns = new Map();

function ownerName(owner) {
  if (owner === "neutral") return "Нейтральная";
  const character = participants.find(({ playerId }) => playerId === owner);
  if (!character?.name) return character?.playerName || `Имя игрока не указано (${owner})`;
  return character.playerName ? `${character.name} · ${character.playerName}` : character.name;
}

const view = document.querySelector("#turn-view");
const map = document.querySelector("#map");
const canvas = document.querySelector("#map-canvas");
const tooltip = document.querySelector("#province-tooltip");
const sectionLinks = [...document.querySelectorAll(".campaign-nav a")];
const historyLink = document.querySelector('[data-section="history"]');
const endLink = document.querySelector('[data-section="end"]');
const turnNavigation = document.querySelector("#turn-navigation");
const turnTabs = document.querySelector("#turn-tabs");
const resultsView = document.querySelector("#character-results");
const endView = document.querySelector("#campaign-end");
const tabs = [...document.querySelectorAll("[data-tab]")];
const languages = [...document.querySelectorAll("button[data-language]")];
let activeProvince = null;
const ownerRegions = [...document.querySelectorAll("[data-owner-slot]")];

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
  panel.replaceChildren();
  lossPanel.replaceChildren();
  if (!battleData) return;

  const numberFormat = new Intl.NumberFormat("ru", { maximumFractionDigits: 0 });
  const formatPeople = (thousands) => `${numberFormat.format(thousands * 1000)} чел.`;
  const winner = battleData.winner;
  document.querySelector("[data-winner]").textContent =
    winner ? `Победитель — ${battleData.sides[winner].character.name}` : "Победитель не указан";

  for (const [id, { character, forces, otherCommanders = [], losses = [] }] of
    Object.entries(battleData.sides).sort(([a], [b]) => Number(b === winner) - Number(a === winner))) {
    const side = template.content.firstElementChild.cloneNode(true);
    const participant = battlePlayer(snapshot, id, battleData.sides[id]);
    side.classList.add(ownerPatterns.get(participant) ?? "neutral");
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
    for (const { name, thousands } of forces) addDetail(forceList, name, formatPeople(thousands));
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
      for (const { label, amount } of losses) addDetail(lossList, label, formatPeople(amount));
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

const statusNames = {
  active: "Активен",
  killed: "Погиб",
  retired: "Отошёл от дел",
  "not-entered": "Ещё не вступил в кампанию",
};

const characterBattleOutcomes = {
  "won-survived": { icon: "laurel", label: "Победа, персонаж выжил" },
  "lost-survived": { icon: "broken-sword", label: "Поражение, персонаж выжил" },
  "lost-killed": { icon: "skull", label: "Поражение, персонаж погиб" },
  "won-killed": { icon: "laurel-cross", label: "Победа, персонаж погиб" },
  pending: { icon: "battle-pending", label: "Битва ещё не сыграна" },
  unavailable: { icon: "battle-unavailable", label: "Битва не состоится из-за гибели персонажа" },
};
const characterBattleFateNames = {
  survived: "Выжил",
  killed: "Погиб",
  fled: "Выжил (бежал с поля боя)",
  "captured-executed": "Погиб (казнён после пленения)",
};
const provinceNames = new Map(turnPreviewMap.provinces.map(({ id, name }) => [id, name]));
const characterBattleTooltip = document.querySelector("#character-battle-tooltip");
let activeCharacterBattle = null;

function characterBattleOutcome(character, battle) {
  if (!battle) return character.status === "killed" ? "unavailable" : "pending";
  const died = ["killed", "captured-executed"].includes(battle.fate);
  return `${battle.won ? "won" : "lost"}-${died ? "killed" : "survived"}`;
}

function characterBattleIcon(outcome) {
  const icon = svgElement("svg", {
    class: `character-battle-icon ${outcome}`, viewBox: "0 0 24 24", "aria-hidden": "true",
  });
  icon.append(svgElement("use", { href: `#preview-${characterBattleOutcomes[outcome].icon}` }));
  return icon;
}

function renderCharacterBattleLegend() {
  const legend = document.querySelector("[data-battle-legend]");
  for (const [outcome, { label }] of Object.entries(characterBattleOutcomes)) {
    const item = document.createElement("li");
    item.append(characterBattleIcon(outcome), label);
    legend.append(item);
  }
}

function hideCharacterBattleTooltip() {
  if (!activeCharacterBattle) return;
  activeCharacterBattle.button.removeAttribute("aria-describedby");
  activeCharacterBattle = null;
  characterBattleTooltip.hidden = true;
}

function positionCharacterBattleTooltip() {
  const anchor = activeCharacterBattle.button.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const width = characterBattleTooltip.offsetWidth;
  const height = characterBattleTooltip.offsetHeight;
  const margin = 8;
  const x = Math.max(margin, Math.min(anchor.left + (anchor.width - width) / 2, viewportWidth - width - margin));
  const below = anchor.bottom + margin;
  const above = anchor.top - height - margin;
  const y = Math.max(margin, Math.min(below + height <= viewportHeight - margin ? below : above,
    viewportHeight - height - margin));
  Object.assign(characterBattleTooltip.style, { left: `${x}px`, top: `${y}px` });
}

function showCharacterBattleTooltip(entry) {
  if (activeCharacterBattle?.button !== entry.button) hideCharacterBattleTooltip();
  activeCharacterBattle = entry;
  const { button, battle, personalBattle, outcome } = entry;
  const title = characterBattleTooltip.querySelector("[data-battle-tooltip-title]");
  const details = characterBattleTooltip.querySelector("[data-battle-tooltip-details]");
  details.replaceChildren();
  title.textContent = battle ? `Битва ${personalBattle} · Ход ${battle.turn}` : characterBattleOutcomes[outcome].label;
  if (battle) {
    const language = map.dataset.language;
    const opponent = battle.opponentPeople ? `${battle.opponentName} (${battle.opponentPeople})` : battle.opponentName;
    addDetail(details, "Дата", battle.date ? battle.date.split("-").reverse().join(".") : "Дата игры неизвестна");
    addDetail(details, "Противник", opponent);
    addDetail(details, "Провинция", provinceNames.get(provinceId(battle.province))[language]);
    addDetail(details, "Результат", battle.won ? "Победа" : "Поражение");
    addDetail(details, "Судьба", characterBattleFateNames[battle.fate]);
  }
  characterBattleTooltip.hidden = false;
  positionCharacterBattleTooltip();
  button.setAttribute("aria-describedby", characterBattleTooltip.id);
}

function createCharacterBattleButton(character, battle, personalBattle) {
  const outcome = characterBattleOutcome(character, battle);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "character-battle";
  button.dataset.battleOutcome = outcome;
  button.dataset.personalBattle = personalBattle;
  if (battle) button.dataset.battleTurn = battle.turn;
  button.setAttribute("aria-label", `Битва ${personalBattle}. ${characterBattleOutcomes[outcome].label}`);
  button.append(characterBattleIcon(outcome));

  const entry = { button, battle, personalBattle, outcome };
  let pressedWithTouch = false;
  const show = () => showCharacterBattleTooltip(entry);
  const hide = () => {
    if (activeCharacterBattle?.button === button) hideCharacterBattleTooltip();
  };
  button.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "touch") show();
  });
  button.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "touch") hide();
  });
  button.addEventListener("pointerdown", (event) => {
    pressedWithTouch = event.pointerType === "touch";
  });
  button.addEventListener("pointercancel", () => { pressedWithTouch = false; });
  button.addEventListener("focus", () => {
    if (!pressedWithTouch) show();
  });
  button.addEventListener("blur", hide);
  button.addEventListener("click", (event) => {
    const touched = pressedWithTouch || event.pointerType === "touch";
    pressedWithTouch = false;
    if (touched && activeCharacterBattle?.button === button) hide();
    else show();
  });
  return button;
}

function addCharacterBattlesCell(row, character) {
  const cell = document.createElement("td");
  const buttons = document.createElement("div");
  buttons.className = "character-battles";
  for (let index = 0; index < 3; index += 1) {
    buttons.append(createCharacterBattleButton(character, character.battleHistory?.[index], index + 1));
  }
  cell.append(buttons);
  row.append(cell);
}

document.addEventListener("pointerdown", (event) => {
  if (activeCharacterBattle && !activeCharacterBattle.button.contains(event.target) &&
      !characterBattleTooltip.contains(event.target)) hideCharacterBattleTooltip();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && activeCharacterBattle) hideCharacterBattleTooltip();
});
function updateCharacterBattleTooltipPosition() {
  if (!activeCharacterBattle) return;
  const { button } = activeCharacterBattle;
  const anchor = button.getBoundingClientRect();
  const table = button.closest(".results-table-scroll").getBoundingClientRect();
  const rowHeading = button.closest("tr").querySelector("th[scope=row]");
  const visibleLeft = getComputedStyle(rowHeading).position === "sticky"
    ? Math.max(table.left, rowHeading.getBoundingClientRect().right) : table.left;
  if (anchor.right <= visibleLeft || anchor.left >= table.right ||
      anchor.bottom <= 0 || anchor.top >= document.documentElement.clientHeight) {
    hideCharacterBattleTooltip();
  } else {
    positionCharacterBattleTooltip();
  }
}
document.addEventListener("scroll", updateCharacterBattleTooltipPosition, true);
window.addEventListener("resize", updateCharacterBattleTooltipPosition);

function playerName({ playerId, playerName }) {
  return playerId ? playerName || "Имя игрока не указано" : "Не назначен";
}

function addTableCell(row, value, rowHeading = false) {
  const cell = document.createElement(rowHeading ? "th" : "td");
  if (rowHeading) cell.scope = "row";
  cell.textContent = value;
  row.append(cell);
}

function renderCharacterResults() {
  const characterTable = document.querySelector("[data-character-results]");
  for (const character of [...characterResults].sort((a, b) => a.order - b.order)) {
    const row = document.createElement("tr");
    row.dataset.characterId = character.id;
    row.dataset.status = character.status;
    addTableCell(row, character.order);
    addTableCell(row, character.name, true);
    addTableCell(row, playerName(character));
    addTableCell(row, statusNames[character.status]);
    addCharacterBattlesCell(row, character);
    for (const field of ["points", "bonusPoints", "totalPoints"]) {
      addTableCell(row, character[field]);
    }
    characterTable.append(row);
  }
  document.querySelector("[data-characters-empty]").hidden = characterResults.length > 0;

  const barbarianTable = document.querySelector("[data-barbarian-results]");
  for (const leader of barbarianResults) {
    const row = document.createElement("tr");
    row.dataset.turn = leader.turn;
    addTableCell(row, leader.name, true);
    addTableCell(row, leader.people);
    addTableCell(row, playerName(leader));
    addTableCell(row, leader.result === "won" ? "Победа" : "Поражение");
    addTableCell(row, leader.bonusPoints);
    barbarianTable.append(row);
  }
  document.querySelector("[data-barbarians-empty]").hidden = barbarianResults.length > 0;
}

renderCharacterResults();
renderCharacterBattleLegend();

function participantLabel(character) {
  if (character.name) return character.name;
  if (character.playerName) return character.playerName;
  return character.playerId ? `Персонаж не указан (${character.playerId})` : "Персонаж не указан";
}

function updateOwnerRegion(region, character) {
  region.hidden = !character;
  region.querySelector("[data-character]").textContent = character ? participantLabel(character) : "";
  const player = region.querySelector("[data-player]");
  if (player) {
    player.dataset.player = character?.playerId ?? "";
    player.textContent = character ? playerName(character) : "";
  }
  const holdings = region.querySelector("[data-holdings]");
  if (holdings) holdings.dataset.holdings = character?.playerId ?? "";
  const total = region.querySelector("[data-total]");
  if (total) total.dataset.total = character?.playerId ?? "";
}

function renderParticipants() {
  const participantsByColor = new Map(participants.map((character) =>
    [ownerPatterns.get(participantKey(character)), character]));
  for (const region of ownerRegions) {
    if (region.dataset.ownerSlot === "neutral") continue;
    updateOwnerRegion(region, participantsByColor.get(region.dataset.ownerSlot));
  }

  // Unusual source records can have more owners than approved map colors.
  // Show their own lists and names, using the neutral swatch if no color is assigned.
  for (const region of document.querySelectorAll("[data-extra-owner]")) region.remove();
  const extra = participants.filter((character) => !ownerPatterns.has(participantKey(character)));
  for (const [index, character] of extra.entries()) {
    for (const region of ownerRegions.filter((region) => region.dataset.ownerSlot === "arbogast")) {
      const copy = region.cloneNode(true);
      copy.dataset.ownerSlot = `extra-${index}`;
      copy.dataset.extraOwner = "";
      copy.classList.remove("arbogast");
      copy.querySelector(".swatch").classList.remove("arbogast");
      updateOwnerRegion(copy, character);
      region.parentNode.querySelector('[data-owner-slot="neutral"]').before(copy);
    }
  }

  document.querySelector(".holdings-grid").dataset.participantCount = participants.length;
  document.querySelector("[data-start-label]").textContent = `Ход ${snapshot.turn}`;
}

function renderMatchup(mode) {
  const names = mode === "battle"
    ? Object.values(battleData.sides).map(({ character }) => character.name)
    : (snapshot.activeCharacters.length ? snapshot.activeCharacters : participants)
      .map(participantLabel);
  const matchup = document.querySelector(".matchup");
  matchup.replaceChildren();
  if (names.length > 1) {
    const swords = svgElement("svg", { "aria-hidden": "true", viewBox: "-35 -35 70 70" });
    swords.append(svgElement("use", { href: "#preview-swords", x: -35, y: -35, width: 70, height: 70 }));
    matchup.append(swords);
  }
  for (const [index, name] of names.entries()) {
    if (index > 0) {
      const separator = document.createElement("span");
      separator.textContent = "и";
      matchup.append(separator);
    }
    const character = document.createElement("strong");
    character.textContent = name;
    matchup.append(character);
  }
}

canvas.innerHTML = turnPreviewMap.svg;
const svg = canvas.querySelector("svg");
const labels = svg.querySelector('[data-layer="labels"]');
const statuses = svg.querySelector('[data-layer="statuses"]');
const ownership = svg.querySelector('[data-layer="ownership"]');
const statusMarkers = new Map([...statuses.children].map((marker) => [marker.dataset.statusFor, marker]));
svg.querySelector("desc").textContent = "Карта 27 игровых провинций. Заливка показывает принадлежность.";

function renderMap() {
  for (const province of provinces) {
    const territoryId = "#territory-" + province.id.slice(-2);
    const fill = ownership.querySelector(`[href="${territoryId}"]`);
    const ravaged = province.state === "ravaged";
    const pattern = ownerPatterns.get(province.owner);
    const color = pattern ? `url(#${pattern}${ravaged ? "-ravaged" : ""})`
      : ravaged ? "#a79068" : "#dec08a";
    fill.setAttribute("fill", color);
    fill.removeAttribute("fill-opacity");
    fill.dataset.owner = province.owner;
    fill.dataset.state = province.state;

    let marker = statusMarkers.get(province.id);
    if (!["intact", "ravaged"].includes(province.state)) {
      marker?.remove();
      continue;
    }

    if (!marker) {
      const [x, y] = province.anchor;
      const size = turnPreviewMap.statusDiameter;
      marker = svgElement("g", {
        transform: `translate(${x} ${y})`,
        "data-status-for": province.id,
      });
      marker.append(svgElement("use", {
        class: "status-symbol",
        x: -size / 2, y: -size / 2, width: size, height: size,
      }));
      statusMarkers.set(province.id, marker);
    }
    marker.dataset.owner = province.owner;
    marker.querySelector("use").setAttribute("href", `#status-${province.state}`);
    if (marker.parentNode !== statuses) statuses.append(marker);
  }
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
svg.insertBefore(battle, labels);

// Routes for additional battles are schematic arrows from outside the game map.
function schematicRoute([x, y]) {
  const { x: left, y: top, width, height } = svg.viewBox.baseVal;
  const right = left + width;
  const bottom = top + height;
  const starts = [[left + 20, y], [right - 20, y], [x, top + 20], [x, bottom - 20]];
  const [startX, startY] = starts.sort(([ax, ay], [bx, by]) =>
    Math.hypot(ax - x, ay - y) - Math.hypot(bx - x, by - y))[0];
  return `M${startX} ${startY} L${x} ${y}`;
}

function renderBattle() {
  battle.replaceChildren();
  if (!battleData) return;
  const arrows = svgElement("g", { class: "arrows" });
  for (const number of battleData.ravagedProvinces) {
    const province = provinceId(number);
    const route = snapshot.turn === 1 && invasionRoutes[number]
      ? invasionRoutes[number] : schematicRoute(provincesById.get(province).anchor);
    const label = svgElement("title");
    label.textContent = `Разорение в этом ходу · ${provincesById.get(province).name[map.dataset.language]}`;
    const arrow = svgElement("g", { "data-arrow-for": province });
    arrow.append(label, svgElement("path", {
      class: "arrow-halo", d: route, "marker-end": "url(#invasion-tip-outline)",
    }));
    arrow.append(svgElement("path", {
      class: "arrow-shaft", d: route, "marker-end": "url(#invasion-tip-ink)",
    }));
    arrows.append(arrow);
  }
  const battleProvince = provincesById.get(provinceId(battleData.province));
  const [battleX, battleY] = snapshot.turn === 1 && battleData.province === 6
    ? battlePosition : battleProvince.anchor;
  const site = svgElement("g", {
    class: "map-swords", "data-battle-site": provinceId(battleData.province),
    transform: `translate(${battleX} ${battleY})`,
  });
  site.append(svgElement("circle", { r: 45, fill: "#fff1d2", stroke: "#783e2d", "stroke-width": 5 }));
  site.append(svgElement("use", { href: "#preview-swords", x: -38, y: -38, width: 76, height: 76 }));
  battle.append(arrows, site);
}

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
    const total = document.querySelector(`.position[data-owner-slot="${section.dataset.ownerSlot}"] [data-total]`);
    total.textContent = section.hidden ? "" : holdings.length + " пров.";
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
  if (battleData) {
    document.querySelector("[data-battle-province]").textContent = provincesById.get(provinceId(battleData.province)).name[language];
    for (const arrow of battle.querySelectorAll("[data-arrow-for]")) {
      arrow.querySelector("title").textContent =
        `Разорение в этом ходу · ${provincesById.get(arrow.dataset.arrowFor).name[language]}`;
    }
  }
  updateHoldings(language);
  hideTooltip();
  if (activeCharacterBattle) showCharacterBattleTooltip(activeCharacterBattle);
}

function selectSnapshot(nextSnapshot) {
  snapshot = nextSnapshot;
  battleData = snapshot.battle;
  ownerPatterns = colorByTurn.get(snapshot.turn);
  participants = participantsByTurn.get(snapshot.turn);
  provinces = turnPreviewMap.provinces.map((province) => {
    const { owner, state } = snapshot.provinces[province.id];
    return { ...province, owner: owner || "neutral", state };
  });
  provincesById = new Map(provinces.map((province) => [province.id, province]));

  renderParticipants();
  renderMap();
  renderBattle();
  renderBattlePanel();
  selectLanguage(map.dataset.language);
}

const turnLinks = turns.map(({ turn }) => {
  const link = document.createElement("a");
  link.href = `#turn-${turn}`;
  link.textContent = `Ход ${turn}`;
  turnNavigation.append(link);
  return link;
});

function turnHash({ turn }, mode = "start") {
  return `#turn-${turn}${mode === "battle" ? "-battle" : ""}`;
}

const latestTurn = turns[turns.length - 1];
const latestMode = latestTurn.battle ? "battle" : "start";
const latestHistory = { section: "history", snapshot: latestTurn, mode: latestMode };
const defaultRoute = campaignCompleted ? { section: "end" } : latestHistory;

historyLink.href = turnHash(latestTurn, latestMode);
document.querySelector("[data-end-history]").href = historyLink.hash;
endLink.hidden = !campaignCompleted;

function resolveRoute() {
  let hash = location.hash;
  if (hash === "#campaign-start") hash = "#turn-1";
  if (hash === "#battle") hash = "#turn-1-battle";
  if (hash === "#results") return { section: "results" };
  if (hash === "#campaign-end" && campaignCompleted) return { section: "end" };
  const match = /^#turn-(\d+)(-battle)?$/.exec(hash);
  const targetSnapshot = match && turnsByNumber.get(Number(match[1]));
  if (targetSnapshot) {
    const mode = match[2] && targetSnapshot.battle ? "battle" : "start";
    return { section: "history", snapshot: targetSnapshot, mode };
  }
  return defaultRoute;
}

function showScreen() {
  hideCharacterBattleTooltip();
  const route = resolveRoute();
  const isHistory = route.section === "history";
  const { mode } = route;
  const pageTitle = isHistory ? `Ход ${route.snapshot.turn}`
    : route.section === "results" ? "Результаты персонажей" : "Завершение кампании";
  document.querySelector("#page-title").textContent = pageTitle;
  document.title = `${pageTitle}${mode === "battle" ? " · Результат битвы" : ""} · Распад Римской империи`;
  const focusedTab = tabs.includes(document.activeElement);
  turnNavigation.hidden = !isHistory;
  turnTabs.hidden = !isHistory;
  document.querySelector(".matchup").hidden = !isHistory;
  document.querySelector(".page-heading .overline").hidden = !isHistory;
  view.hidden = !isHistory;
  resultsView.hidden = route.section !== "results";
  endView.hidden = route.section !== "end";

  for (const link of sectionLinks) {
    if (link.dataset.section === route.section) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }

  if (!isHistory) {
    if (focusedTab) sectionLinks.find((link) => link.dataset.section === route.section).focus();
    hideTooltip();
    return;
  }

  if (snapshot !== route.snapshot) selectSnapshot(route.snapshot);
  historyLink.href = turnHash(snapshot, mode);
  for (const link of turnLinks) {
    if (link.hash === turnHash(snapshot)) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  renderMatchup(mode);

  view.dataset.mode = mode;
  view.setAttribute("aria-labelledby", `tab-${mode}`);
  for (const tab of tabs) {
    const selected = tab.dataset.tab === mode;
    tab.hidden = tab.dataset.tab === "battle" && !battleData;
    tab.href = turnHash(snapshot, tab.dataset.tab);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  for (const panel of view.querySelectorAll("[data-view]")) panel.hidden = panel.dataset.view !== mode;
  statuses.setAttribute("display", mode === "start" ? "inline" : "none");
  battle.setAttribute("display", mode === "battle" ? "inline" : "none");
  hideTooltip();

  if (focusedTab) tabs.find((tab) => tab.dataset.tab === mode).focus();
}

for (const button of languages) button.addEventListener("click", () => selectLanguage(button.dataset.language));
for (const tab of tabs) {
  tab.addEventListener("keydown", (event) => {
    const available = tabs.filter((tab) => !tab.hidden);
    const index = available.indexOf(tab);
    const next = {
      ArrowLeft: (index + available.length - 1) % available.length,
      ArrowRight: (index + 1) % available.length,
      Home: 0,
      End: available.length - 1,
      " ": index,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    available[next].focus();
    available[next].click();
  });
}

showScreen();
window.addEventListener("hashchange", showScreen);
