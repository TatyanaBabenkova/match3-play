"use strict";

const SIZE = 6;
const TRAIN_MS = 1080;
const HINT_IDLE_MS = 7000;
const HINT_SHOW_MS = 2400;
const STORAGE_KEY = "match3.five-levels.v1";
const LEGACY_KEY = "rail-match.level-1.v1";
const regular = ["umbrella", "suitcase", "phones", "camera", "tea"];
const names = {
  umbrella: "Зонт", suitcase: "Чемодан", phones: "Наушники", camera: "Фотоаппарат",
  tea: "Чай", horizontal: "Горизонтальные рельсы", vertical: "Вертикальные рельсы", ticket: "Билет",
  parcel: "Закрытая посылка", gap: "Пустое место"
};
const symbols = { u:"umbrella", s:"suitcase", p:"phones", c:"camera", t:"tea",
  "#":"gap", b:"parcel", h:"horizontal", v:"vertical", k:"ticket" };
const levels = [
  { moves:10, layout:["uusctp","ctuspt","spctuc","tcspcs","pstcup","ctpusu"] },
  { moves:12, layout:["uusctp","ctuspt","spbtuc","tcspbs","pstcup","ctpusu"] },
  { moves:14, layout:["#usut#","cuuspt","sbctbc","tcspcs","pstbup","#tpus#"] },
  { moves:16, layout:["uusctp","cbusbt","#phbu#","#cspc#","psbtup","ctpusu"] },
  { moves:18, layout:["##ubt#","#buspt","spctbc","btspcs","psbku#","#tpu##"] }
].map((level,i) => {
  const pieces = level.layout.join("").split("").map(char => symbols[char]);
  return { pieces, moves:level.moves, target:i === 0 ? 6 : pieces.filter(item => item === "parcel").length,
    goal:i === 0 ? "umbrella" : "parcel" };
});
const board = document.querySelector("#board");
const modal = document.querySelector("#dialog");
const pause = document.querySelector("#pause");
const message = document.querySelector("#message");
const cells = [];
const randomPiece = () => regular[Math.floor(Math.random() * regular.length)];
const isRail = item => item === "horizontal" || item === "vertical";
const isBonus = item => isRail(item) || item === "ticket";
const isFixed = item => item === "gap" || item === "parcel";
const row = i => Math.floor(i / SIZE);
const col = i => i % SIZE;
const neighbors = (a,b) => Math.abs(row(a) - row(b)) + Math.abs(col(a) - col(b)) === 1;
const delay = ms => new Promise(resolve => setTimeout(resolve, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms));
const initialMessage = "Меняй соседние фишки местами, чтобы собрать три в ряд.";
let state = restore();
let selected = null;
let busy = false;
let gesture = null;
let dialogMode = "";
let hintTimer;

function levelInfo() { return levels[state.level - 1]; }
function freshState(number = 1) {
  const level = levels[number-1];
  return { level:number, pieces:level.pieces.slice(), moves:level.moves, collected:0 };
}
function restore() {
  try {
    let saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) {
      saved = JSON.parse(localStorage.getItem(LEGACY_KEY));
      if (saved) saved.level = 1;
    }
    const level = saved && Number.isInteger(saved.level) && levels[saved.level-1];
    if (level && Array.isArray(saved.pieces) && saved.pieces.length === SIZE * SIZE &&
        saved.pieces.every(p => Object.hasOwn(names, p)) &&
        saved.pieces.every((p,i) => (p === "gap") === (level.pieces[i] === "gap") &&
          (p !== "parcel" || level.pieces[i] === "parcel")) &&
        Number.isInteger(saved.moves) && saved.moves >= 0 && saved.moves <= level.moves &&
        Number.isInteger(saved.collected) && saved.collected >= 0 && saved.collected <= level.target &&
        (level.goal !== "parcel" || saved.pieces.filter(p => p === "parcel").length + saved.collected === level.target) &&
        findRuns(saved.pieces).length === 0) return saved;
  } catch { /* Local files may run without browser storage. */ }
  return freshState();
}
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
}
function switchPieces(pieces, a, b) {
  [pieces[a], pieces[b]] = [pieces[b], pieces[a]];
}
function findRuns(pieces) {
  const runs = [];
  for (const direction of ["horizontal", "vertical"]) {
    for (let line = 0; line < SIZE; line++) {
      let group = [];
      for (let offset = 0; offset <= SIZE; offset++) {
        const index = direction === "horizontal" ? line * SIZE + offset : offset * SIZE + line;
        const kind = offset < SIZE ? pieces[index] : null;
        if (group.length && kind !== pieces[group[0]]) {
          if (group.length >= 3) runs.push({ cells: group, direction });
          group = [];
        }
        if (regular.includes(kind)) group.push(index);
      }
    }
  }
  return runs;
}
function canSwap(pieces, a, b) {
  if (!neighbors(a, b) || isFixed(pieces[a]) || isFixed(pieces[b])) return false;
  if (isBonus(pieces[a]) || isBonus(pieces[b])) return true;
  if (pieces[a] === pieces[b]) return false;
  const trial = pieces.slice();
  switchPieces(trial, a, b);
  return findRuns(trial).some(run => run.cells.includes(a) || run.cells.includes(b));
}
function boxesToOpen(pieces, hits, directOnly = false) {
  const opened = new Set();
  for (const index of hits) {
    if (directOnly || isFixed(pieces[index])) continue;
    for (const other of [index-1, index+1, index-SIZE, index+SIZE]) {
      if (pieces[other] === "parcel" && neighbors(index,other)) opened.add(other);
    }
  }
  for (const index of hits) if (pieces[index] === "parcel") opened.add(index);
  return opened;
}
function moveEffect(pieces, a, b) {
  return isBonus(pieces[a]) || isBonus(pieces[b])
    ? powerEffect(a,b,pieces) : matchesToEffect(findRuns(pieces),[b,a]);
}
function findMove(pieces, from = null) {
  let best = null, bestScore = -1;
  for (let a = 0; a < pieces.length; a++) {
    if (from !== null && from !== a) continue;
    const candidates = from === null ? [a+1,a+SIZE] : [a-1,a+1,a-SIZE,a+SIZE];
    if (isRail(pieces[a])) candidates.unshift(a);
    for (const b of candidates) {
      if (b < 0 || b >= pieces.length || (a !== b && !canSwap(pieces,a,b))) continue;
      const trial = pieces.slice();
      switchPieces(trial, a, b);
      const effect = moveEffect(trial,a,b);
      const gain = levelInfo().goal === "parcel" ? boxesToOpen(trial,effect.hits,effect.directOnly).size :
        [...effect.hits].filter(i => trial[i] === "umbrella").length;
      const score = gain*100 + effect.created.size*5 + effect.hits.size;
      if (score > bestScore) { bestScore = score; best = [a,b]; }
    }
  }
  return best;
}
function ensureMove() {
  if (findMove(state.pieces)) return;
  const shuffled = state.pieces.slice();
  const mobile = shuffled.map((p,i) => isFixed(p) ? -1 : i).filter(i => i >= 0);
  for (let attempt = 0; attempt < 160; attempt++) {
    for (let i = mobile.length - 1; i > 0; i--) {
      switchPieces(shuffled, mobile[i], mobile[Math.floor(Math.random() * (i + 1))]);
    }
    if (!findRuns(shuffled).length && findMove(shuffled)) {
      state.pieces = shuffled;
      message.textContent = "Фишки перемешались. На поле появился ход.";
      return;
    }
  }
  const original = levelInfo().pieces.slice();
  for (const i of mobile) {
    if (original[i] === "parcel") {
      for (const item of regular) {
        original[i] = item;
        if (!findRuns(original).length) break;
      }
    }
  }
  state.pieces = original;
  message.textContent = "Поле обновилось. Ходы сохранены.";
}
function render() {
  cells.forEach((button, i) => {
    const kind = state.pieces[i];
    button.classList.toggle("gap", kind === "gap");
    button.disabled = isFixed(kind);
    button.classList.toggle("special", isBonus(kind));
    button.classList.toggle("selected", i === selected);
    button.setAttribute("aria-pressed", String(i === selected));
    button.setAttribute("aria-label", names[kind] + ", ряд " + (row(i)+1) + ", столбец " + (col(i)+1));
    const image = button.firstElementChild;
    if (kind !== "gap" && image.dataset.kind !== kind) {
      image.dataset.kind = kind;
      image.src = "assets/" + kind + ".webp";
    }
  });
  const level = levelInfo();
  const title = "Уровень " + state.level;
  document.querySelector("#level-title").textContent = title;
  document.title = "Три в ряд · " + title;
  document.querySelector("#goal-icon").src = "assets/" + level.goal + ".webp";
  const objective = level.goal === "parcel" ? "Распакуй посылки" : "Собери зонты";
  document.querySelector("#goal-title").textContent = objective;
  document.querySelector("#moves").textContent = state.moves;
  document.querySelector("#goal-count").textContent = state.collected + " из " + level.target;
  const bar = document.querySelector("#goal-bar");
  bar.setAttribute("aria-label",objective);
  bar.max = level.target; bar.value = state.collected;
  pause.disabled = busy;
}
function clearHints() {
  clearTimeout(hintTimer);
  for (const cell of board.querySelectorAll(".hint-action, .hint-result")) {
    cell.classList.remove("hint-action", "hint-result");
    cell.style.removeProperty("--hint-x");
    cell.style.removeProperty("--hint-y");
    cell.style.removeProperty("--hint-scale");
    cell.removeAttribute("aria-description");
  }
}
function canShowHint() {
  return !busy && !gesture && !modal.open && !document.hidden &&
    state.moves > 0 && state.collected < levelInfo().target;
}
function restartHintTimer() {
  clearHints();
  if (canShowHint()) hintTimer = setTimeout(showIdleHint, HINT_IDLE_MS);
}
function showIdleHint() {
  if (!canShowHint()) return;
  const pair = (selected !== null && findMove(state.pieces, selected)) || findMove(state.pieces);
  if (!pair) return;
  const [a,b] = pair;
  const trial = state.pieces.slice();
  switchPieces(trial,a,b);
  const effect = moveEffect(trial,a,b);
  // The field still shows the pieces at their positions before the swap.
  for (const i of effect.hits) {
    if (effect.created.has(i) || isFixed(trial[i])) continue;
    const origin = i === a ? b : i === b ? a : i;
    cells[origin].classList.add("hint-result");
  }
  for (const i of new Set(pair)) {
    const other = i === a ? b : a;
    const cell = cells[i];
    cell.style.setProperty("--hint-x", (col(other) - col(i)) * 13 + "%");
    cell.style.setProperty("--hint-y", (row(other) - row(i)) * 13 + "%");
    if (a === b) cell.style.setProperty("--hint-scale", "1.09");
    cell.setAttribute("aria-description", a === b ? "Нажми, чтобы запустить поезд." :
      "Поменяй с фишкой в ряду " + (row(other)+1) + ", столбце " + (col(other)+1) + ".");
    cell.classList.add("hint-action");
  }
  hintTimer = setTimeout(restartHintTimer, HINT_SHOW_MS);
}
function setSelected(index) {
  selected = index;
  restartHintTimer();
  render();
}
function matchesToEffect(runs, preferred) {
  const hits = new Set(runs.flatMap(run => run.cells));
  const created = new Map();
  const used = new Set();
  // One bonus per intersecting match, prioritising the longest straight line.
  for (const run of runs.slice().sort((a,b) => b.cells.length - a.cells.length)) {
    if (run.cells.length < 4 || run.cells.some(i => used.has(i))) continue;
    const index = preferred.find(i => run.cells.includes(i)) ?? run.cells[Math.floor(run.cells.length / 2)];
    created.set(index, run.cells.length >= 5 ? "ticket" : run.direction);
    run.cells.forEach(i => used.add(i));
  }
  return { hits, created };
}
function animateRail(index, direction, arrival) {
  const horizontal = direction === "horizontal";
  const vehicle = document.createElement("span");
  vehicle.className = "rail-run " + (horizontal ? "h" : "v");
  vehicle.setAttribute("aria-hidden", "true");
  vehicle.style.width = vehicle.style.height = 100 / SIZE + "%";
  vehicle.style.left = (horizontal ? 0 : col(index) * 100 / SIZE) + "%";
  vehicle.style.top = (horizontal ? row(index) * 100 / SIZE : 0) + "%";
  vehicle.style.setProperty("--train-time", TRAIN_MS + "ms");
  const img = document.createElement("img");
  img.src = "assets/train-" + (horizontal ? "side" : "front") + ".webp";
  img.alt = "";
  vehicle.append(img);
  board.append(vehicle);
  vehicle.addEventListener("animationend", () => vehicle.remove(), { once:true });
  for (let step = 0; step < SIZE; step++) {
    const target = horizontal ? row(index) * SIZE + step : step * SIZE + col(index);
    const time = Math.round(TRAIN_MS * (step + .2) / (SIZE - .7));
    arrival.set(target, Math.min(time, arrival.get(target) ?? Infinity));
  }
}
function powerEffect(a, b, pieces) {
  const hits = new Set([a,b]);
  const trains = [];
  const activated = new Set();
  const first = pieces[a], second = pieces[b];
  const addLine = (index, direction) => {
    trains.push([index,direction]);
    for (let n = 0; n < SIZE; n++) hits.add(direction === "horizontal" ? row(index)*SIZE+n : n*SIZE+col(index));
  };
  if (a !== b && isRail(first) && isRail(second)) {
    activated.add(a); activated.add(b);
    addLine(b, "horizontal"); addLine(b, "vertical");
  }
  if (first === "ticket" || second === "ticket") {
    const other = first === "ticket" ? second : first;
    const target = regular.includes(other) ? other : "umbrella";
    pieces.forEach((kind,i) => { if (kind !== "gap" && (kind === target || a !== b && first === "ticket" && second === "ticket")) hits.add(i); });
  }
  // Set iteration includes rails discovered by an earlier rail in the same activation.
  for (const i of hits) {
    if (isRail(pieces[i]) && !activated.has(i)) {
      activated.add(i); addLine(i, pieces[i]);
    }
  }
  return { hits, created: new Map(), trains, directOnly:first !== "ticket" && second !== "ticket" };
}
function refill(hits, created, opened) {
  const falling = [];
  for (let column = 0; column < SIZE; column++) {
    let dest = SIZE - 1;
    for (let source = SIZE - 1; source >= -1; source--) {
      const index = source * SIZE + column;
      if (source < 0 || isFixed(state.pieces[index]) || opened.has(index)) {
        while (dest > source) {
          const target = dest-- * SIZE + column;
          state.pieces[target] = randomPiece();
          falling.push(target);
        }
        dest = source-1;
        continue;
      }
      if (hits.has(index) && !created.has(index)) continue;
      const target = dest-- * SIZE + column;
      state.pieces[target] = created.get(index) ?? state.pieces[index];
      if (target !== index) falling.push(target);
    }
  }
  return falling;
}
async function settle(effect) {
  let cascade = 0;
  while (effect.hits.size) {
    const { hits, created } = effect;
    const level = levelInfo();
    const opened = boxesToOpen(state.pieces,hits,effect.directOnly);
    const arrival = new Map();
    for (const [i,direction] of effect.trains || []) animateRail(i,direction,arrival);
    if (arrival.size) {
      const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? .25 : TRAIN_MS / 1000;
      feedback.play("train", cascade, duration);
    } else {
      feedback.play("match", cascade);
    }
    let umbrellas = 0;
    for (const i of hits) {
      if (state.pieces[i] === "umbrella") umbrellas++;
      if (!isFixed(state.pieces[i])) {
        cells[i].style.setProperty("--hit-delay", (arrival.get(i) || 0) + "ms");
        cells[i].classList.add("clearing");
      }
    }
    if (level.goal === "umbrella" && umbrellas) {
      state.collected = Math.min(level.target, state.collected + umbrellas);
      message.textContent = "Собрано зонтов: " + state.collected + " из " + level.target + ".";
    }
    if (created.size) message.textContent = [...created.values()].includes("ticket")
      ? "Билет! Передвинь его к предмету, чтобы собрать все такие фишки."
      : "Рельсы! Нажми на них, чтобы пустить поезд.";
    render();
    let parcelHeard = false;
    const reveals = [...opened].map(async i => {
      await delay(arrival.get(i) || 0);
      if (!parcelHeard) { parcelHeard = true; feedback.play("parcel"); }
      cells[i].classList.add("untying");
      await delay(240);
      state.pieces[i] = randomPiece();
      cells[i].classList.remove("untying");
      cells[i].classList.add("opened");
      if (level.goal === "parcel") {
        state.collected++;
        if (!created.size) message.textContent = "Открыто посылок: " + state.collected + " из " + level.target + ".";
      }
      render();
    });
    await Promise.all([delay(240 + Math.max(0, ...arrival.values())), ...reveals]);
    const falling = refill(hits, created, opened);
    for (const i of hits) {
      cells[i].classList.remove("clearing");
      cells[i].style.removeProperty("--hit-delay");
    }
    for (const i of falling) cells[i].classList.add("falling");
    render();
    await delay(opened.size ? 480 : 240);
    for (const i of opened) cells[i].classList.remove("opened");
    for (const i of falling) cells[i].classList.remove("falling");
    effect = matchesToEffect(findRuns(state.pieces), []);
    cascade++;
  }
}
async function move(a, b, tapRail = false) {
  if (busy || modal.open) return;
  if (!tapRail && !canSwap(state.pieces, a, b)) {
    setSelected(null); message.textContent = "Здесь ряд не складывается. Попробуй другую пару."; return;
  }
  busy = true; setSelected(null); state.moves--;
  if (a !== b) switchPieces(state.pieces, a, b);
  message.textContent = "Ищи следующий ряд из трёх.";
  render();
  await delay(115);
  await settle(moveEffect(state.pieces,a,b));
  if (state.collected < levelInfo().target && state.moves > 0) ensureMove();
  busy = false; render(); save();
  if (state.collected >= levelInfo().target) showDialog("win");
  else if (state.moves === 0) showDialog("lose");
  else restartHintTimer();
}
function choose(i) {
  if (busy || modal.open || isFixed(state.pieces[i])) return;
  if (selected !== null && neighbors(selected, i)) { move(selected, i); return; }
  if (isRail(state.pieces[i])) { move(i, i, true); return; }
  setSelected(selected === i ? null : i);
  if (state.pieces[i] === "ticket") message.textContent = "Выбери соседнюю фишку для билета.";
}
function showDialog(mode) {
  clearHints();
  dialogMode = mode;
  const level = levelInfo();
  const last = state.level === levels.length;
  const goal = level.goal === "parcel" ? "Открой все посылки. Собери тройку рядом с коробкой или направь на неё поезд." :
    "Собери шесть зонтов за десять ходов. Смахни фишку или нажми на две соседние.";
  const copy = {
    pause: ["Пауза", goal, "Продолжить"],
    win: [last ? "Все 5 уровней пройдены!" : "Уровень " + state.level + " пройден!",
      level.goal === "parcel" ? "Все посылки распакованы." : "Все шесть зонтов собраны.",
      last ? "Сыграть с первого уровня" : "Уровень " + (state.level+1)],
    lose: ["Ходы закончились", (level.goal === "parcel" ? "Открыто посылок: " : "Собрано зонтов: ") +
      state.collected + " из " + level.target + ".", "Попробовать ещё раз"]
  }[mode];
  document.querySelector("#dialog-icon").src = "assets/" + level.goal + ".webp";
  document.querySelector("#dialog-title").textContent = copy[0];
  document.querySelector("#dialog-text").textContent = copy[1];
  document.querySelector("#primary").textContent = copy[2];
  document.querySelector("#secondary").hidden = mode !== "pause";
  document.querySelector("#feedback-options").hidden = mode !== "pause";
  modal.setAttribute("aria-labelledby","dialog-title");
  modal.showModal();
}
function levelMessage() {
  if (state.level === 4) return "Рельсы запускают поезд. Нажми на них, чтобы открыть посылку на пути.";
  if (state.level === 5) return "Сдвинь билет к обычной фишке, чтобы собрать все предметы этого вида.";
  return levelInfo().goal === "parcel" ? "Собери тройку вплотную к коробке, чтобы распаковать её." : initialMessage;
}
function startLevel(number) {
  state = freshState(number); modal.close(); setSelected(null);
  message.textContent = levelMessage(); save();
}
function resumeGame() {
  modal.close();
  restartHintTimer();
}
for (let i = 0; i < SIZE * SIZE; i++) {
  const button = document.createElement("button");
  button.type = "button"; button.className = "piece"; button.dataset.i = i;
  const image = document.createElement("img"); image.alt = ""; image.draggable = false;
  button.append(image); cells.push(button); board.append(button);
  button.addEventListener("click", event => { if (event.detail === 0) choose(i); });
  button.addEventListener("keydown", event => {
    const step = { ArrowRight:1, ArrowLeft:-1, ArrowUp:-SIZE, ArrowDown:SIZE }[event.key];
    if (!step) return;
    event.preventDefault();
    let next = i + step;
    while (cells[next] && (Math.abs(step) === SIZE || row(next) === row(i))) {
      if (!cells[next].disabled) { cells[next].focus(); break; }
      next += step;
    }
  });
}
board.addEventListener("pointerdown", event => {
  const cell = event.target.closest(".piece");
  if (!cell || cell.disabled || busy || gesture || !event.isPrimary || event.button !== 0) return;
  gesture = { i: Number(cell.dataset.i), x: event.clientX, y: event.clientY, id: event.pointerId };
  board.setPointerCapture(event.pointerId);
});
board.addEventListener("pointercancel", () => { gesture = null; });
board.addEventListener("lostpointercapture", () => {
  if (gesture) { gesture = null; restartHintTimer(); }
});
board.addEventListener("pointerup", event => {
  if (!gesture || gesture.id !== event.pointerId) return;
  const { i, x, y } = gesture; gesture = null;
  const dx = event.clientX - x, dy = event.clientY - y;
  if (Math.max(Math.abs(dx),Math.abs(dy)) < cells[i].clientWidth * .28) { choose(i); return; }
  const step = Math.abs(dx) > Math.abs(dy) ? Math.sign(dx) : Math.sign(dy) * SIZE;
  if (cells[i+step] && neighbors(i,i+step)) move(i,i+step);
});
document.addEventListener("pointerdown", clearHints, true);
document.addEventListener("pointerup", restartHintTimer);
document.addEventListener("pointercancel", restartHintTimer);
document.addEventListener("keydown", restartHintTimer);
document.addEventListener("visibilitychange", restartHintTimer);
window.addEventListener("pagehide", clearHints);
window.addEventListener("pageshow", restartHintTimer);
pause.addEventListener("click", () => { if (!busy) showDialog("pause"); });
document.querySelector("#primary").addEventListener("click", () => {
  if (dialogMode === "pause") { resumeGame(); return; }
  startLevel(dialogMode === "win" ? state.level % levels.length + 1 : state.level);
});
document.querySelector("#secondary").addEventListener("click", () => startLevel(state.level));
modal.addEventListener("cancel", event => {
  event.preventDefault();
  if (dialogMode === "pause") resumeGame();
});
render();
message.textContent = levelMessage();
if (state.collected >= levelInfo().target) showDialog("win");
else if (state.moves === 0) showDialog("lose");
else restartHintTimer();
