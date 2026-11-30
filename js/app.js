import { parseRecipeText } from "./parse.js";
import {
  deleteChapter,
  deleteRecipe,
  exportLibrary,
  getMeta,
  listChapters,
  listPhotos,
  listRecipes,
  saveChapter,
  saveRecipe,
  setMeta,
  syncPhotos,
  writeLibrary,
} from "./db.js";
import {
  compressPhoto,
  prepareForReading,
  recognizeCanvas,
  setOcrStatus,
} from "./ocr.js";

const SOURCES = [
  ["", "Не указано"],
  ["instagram", "Instagram"],
  ["threads", "Threads"],
  ["photo", "Фото"],
  ["own", "Свой рецепт"],
];

const SOURCE_LINE = {
  instagram: "из Instagram",
  threads: "из Threads",
  photo: "по фото",
  own: "свой рецепт",
};

const app = document.querySelector("#app");

const state = {
  screen: "cover",
  bookTitle: "Бухня",
  chapters: [],
  recipes: [],
  query: "",
  favOnly: false,
  reading: { ids: [], index: 0 },
  photos: [],
  draft: null,
  pendingShot: null,
  dialog: null,
  busy: "",
  focusTitle: false,
  turnAnim: "",
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function norm(value) {
  return String(value || "").toLowerCase().replaceAll("ё", "е");
}

function plural(count, one, few, many) {
  const ten = count % 10;
  const hundred = count % 100;
  if (ten === 1 && hundred !== 11) return one;
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return few;
  return many;
}

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
}

function splitLines(text) {
  return String(text || "").split("\n").map((line) => line.trim()).filter(Boolean);
}

function chapterNames(ids) {
  return state.chapters
    .filter((chapter) => (ids || []).includes(chapter.id))
    .map((chapter) => chapter.name)
    .join(" · ");
}

function recipeText(recipe) {
  return [
    recipe.title,
    recipe.subtitle,
    recipe.intro,
    recipe.note,
    ...(recipe.ingredients || []),
    ...(recipe.steps || []),
  ].join("\n");
}

function matches(recipe) {
  if (state.favOnly && !recipe.favorite) return false;
  const query = norm(state.query.trim());
  if (!query) return true;
  return norm(recipeText(recipe)).includes(query);
}

function idsInChapter(chapterId) {
  return state.recipes
    .filter((recipe) => (
      chapterId
        ? (recipe.chapterIds || []).includes(chapterId)
        : (recipe.chapterIds || []).length === 0
    ))
    .map((recipe) => recipe.id);
}

function allIds() {
  const seen = new Set();
  const ids = [];
  state.chapters.forEach((chapter) => {
    idsInChapter(chapter.id).forEach((id) => {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    });
  });
  idsInChapter("").forEach((id) => {
    if (!seen.has(id)) ids.push(id);
  });
  return ids;
}

function clearReadPhotos() {
  state.photos.forEach((photo) => URL.revokeObjectURL(photo.url));
  state.photos = [];
}

function clearPending() {
  if (!state.pendingShot) return;
  URL.revokeObjectURL(state.pendingShot.url);
  state.pendingShot = null;
}

function clearDraft() {
  if (state.draft) {
    state.draft.photos.forEach((photo) => URL.revokeObjectURL(photo.url));
  }
  state.draft = null;
  clearPending();
}

function captureDraft() {
  const form = document.querySelector("#recipe-form");
  if (!form || !state.draft) return;
  const read = (name) => form.querySelector(`[name="${name}"]`)?.value ?? "";
  state.draft.title = read("title");
  state.draft.subtitle = read("subtitle");
  state.draft.intro = read("intro");
  state.draft.ingredientsText = read("ingredients");
  state.draft.stepsText = read("steps");
  state.draft.note = read("note");
  const source = document.querySelector('[name="source"]');
  if (source) state.draft.source = source.value;
}

function draftHasText() {
  const draft = state.draft;
  return [
    draft.title,
    draft.subtitle,
    draft.intro,
    draft.ingredientsText,
    draft.stepsText,
    draft.note,
  ].some((value) => String(value || "").trim());
}

function setStatus(text) {
  state.busy = text || "";
  const status = document.querySelector(".status");
  if (!status) return;
  status.textContent = state.busy;
  status.hidden = !state.busy;
}

function fitFields() {
  document.querySelectorAll("textarea").forEach((area) => {
    area.style.height = "auto";
    area.style.height = `${area.scrollHeight}px`;
  });
}

function finishDialog(value) {
  const dialog = state.dialog;
  if (!dialog) return;
  state.dialog = null;
  dialog.resolve?.(value);
  if (!state.dialog) render();
}

function ask({ kind, title, text, value, confirm, cancel, multiline }) {
  return new Promise((resolve) => {
    state.dialog = {
      kind,
      title,
      text,
      value,
      confirm,
      cancel,
      multiline,
      resolve,
    };
    render();
  });
}

function askConfirm(text) {
  return ask({ kind: "confirm", text, confirm: "Да", cancel: "Нет" });
}

function tell(text) {
  return ask({ kind: "alert", text, confirm: "Хорошо" });
}

function askText({ title, value = "", confirm = "Сохранить", multiline = false }) {
  return ask({ kind: "text", title, value, confirm, cancel: "Отмена", multiline });
}

function photoFigure(photo, title, editable) {
  return `
    <figure class="shot ${photo.kind === "dish" ? "dish" : "side"}">
      <img src="${esc(photo.url)}" alt="${esc(title || "Фото рецепта")}">
      ${editable ? `<button type="button" class="remove-photo" data-action="remove-photo" data-id="${esc(photo.id)}" aria-label="Убрать фото">×</button>` : ""}
    </figure>
  `;
}

function viewCover() {
  const count = state.recipes.length;
  const countLine = count
    ? `${count} ${plural(count, "страница", "страницы", "страниц")}`
    : "пока нет страниц";
  return `
    <div class="stage cover-stage">
      <button type="button" class="cover" data-action="open-book">
        <span class="cover-ribbon" aria-hidden="true"></span>
        <span class="cover-title">${esc(state.bookTitle)}</span>
        <span class="cover-count">${esc(countLine)}</span>
        <span class="cover-open">Открыть</span>
      </button>
    </div>
  `;
}

function recipeButton(recipe, chapterId) {
  const mark = recipe.favorite ? '<span class="mark" aria-hidden="true"></span>' : "";
  return `<li><button type="button" data-action="open" data-id="${esc(recipe.id)}" data-chapter="${esc(chapterId)}">${mark}${esc(recipe.title)}</button></li>`;
}

function viewToc() {
  const searching = Boolean(state.query.trim());
  let body = "";
  if (searching) {
    const found = state.recipes.filter(matches);
    body = found.length
      ? `<ul class="toc-list">${found.map((recipe) => recipeButton(recipe, "")).join("")}</ul>`
      : `<p class="empty-line">В книге такого нет.</p>`;
  } else {
    const parts = [];
    state.chapters.forEach((chapter) => {
      const recipes = state.recipes.filter((recipe) => (
        (recipe.chapterIds || []).includes(chapter.id) && matches(recipe)
      ));
      if (state.favOnly && !recipes.length) return;
      const items = recipes.length
        ? recipes.map((recipe) => recipeButton(recipe, chapter.id)).join("")
        : `<li><span class="quiet">В этой главе пока пусто</span></li>`;
      parts.push(`
        <section class="chapter">
          <div class="chapter-head">
            <button type="button" class="chapter-name" data-action="rename-chapter" data-id="${esc(chapter.id)}">${esc(chapter.name)}</button>
            <button type="button" class="linkish" data-action="add-recipe" data-chapter="${esc(chapter.id)}">рецепт</button>
            <button type="button" class="linkish" data-action="delete-chapter" data-id="${esc(chapter.id)}">убрать</button>
          </div>
          <ul class="toc-list">${items}</ul>
        </section>
      `);
    });
    const loose = state.recipes.filter((recipe) => !(recipe.chapterIds || []).length && matches(recipe));
    if (loose.length) {
      parts.push(`
        <section class="chapter">
          <h2 class="chapter-name">Без главы</h2>
          <ul class="toc-list">${loose.map((recipe) => recipeButton(recipe, "")).join("")}</ul>
        </section>
      `);
    }
    body = parts.join("") || `<p class="empty-line">Книга ещё пустая. Первый рецепт станет первой страницей.</p>`;
  }

  return `
    <div class="stage">
      <article class="sheet">
        <button type="button" class="book-name" data-action="rename-book">${esc(state.bookTitle)}</button>
        <div class="toc-tools">
          <input class="search" type="search" placeholder="Найти в книге" value="${esc(state.query)}" aria-label="Найти в книге">
          <button type="button" class="fav-filter" data-action="toggle-fav" aria-pressed="${state.favOnly ? "true" : "false"}">избранное</button>
        </div>
        ${body}
      </article>
    </div>
    <div class="toolbar">
      <button type="button" data-action="add-chapter">Глава</button>
      <button type="button" data-action="add-recipe">Рецепт</button>
      ${state.recipes.length ? '<button type="button" data-action="read-all">Вся книга</button>' : ""}
      <button type="button" data-action="backup">Копия</button>
      <button type="button" data-action="close-book">Закрыть</button>
    </div>
  `;
}

function viewRead() {
  const recipe = state.recipes.find((item) => item.id === state.reading.ids[state.reading.index]);
  if (!recipe) return viewToc();
  const chapters = chapterNames(recipe.chapterIds);
  const dish = state.photos.find((photo) => photo.kind === "dish");
  const sides = state.photos.filter((photo) => photo.kind !== "dish");
  const blocks = [];
  if (chapters) blocks.push(`<p class="kicker">${esc(chapters)}</p>`);
  blocks.push(`<h1 class="sheet-title">${esc(recipe.title)}</h1>`);
  if (recipe.subtitle) blocks.push(`<p class="sheet-sub">${esc(recipe.subtitle)}</p>`);
  if (recipe.intro) blocks.push(`<p class="intro">${esc(recipe.intro)}</p>`);
  if (dish) blocks.push(photoFigure(dish, recipe.title, false));
  if (recipe.ingredients?.length) {
    blocks.push(`<h2>Ингредиенты</h2><ul class="ings">${recipe.ingredients.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>`);
  }
  if (recipe.steps?.length) {
    blocks.push(`<ol class="steps">${recipe.steps.map((line) => `<li>${esc(line)}</li>`).join("")}</ol>`);
  }
  if (recipe.note) blocks.push(`<p class="note">${esc(recipe.note)}</p>`);
  if (sides.length) blocks.push(`<div class="sides">${sides.map((photo) => photoFigure(photo, recipe.title, false)).join("")}</div>`);
  const meta = [formatDate(recipe.createdAt), SOURCE_LINE[recipe.source] || ""].filter(Boolean).join(" · ");
  const pageNo = state.reading.ids.length > 1 ? `<span class="page-no">${state.reading.index + 1}</span>` : "";
  if (meta || pageNo) blocks.push(`<p class="colophon">${esc(meta)}${pageNo}</p>`);

  const atStart = state.reading.index <= 0;
  const atEnd = state.reading.index >= state.reading.ids.length - 1;
  return `
    <div class="stage">
      <button type="button" class="turn prev" data-action="turn" data-delta="-1" ${atStart ? "disabled" : ""} aria-label="Предыдущая страница">‹</button>
      <article class="sheet ${state.turnAnim ? `anim-${state.turnAnim}` : ""}">
        <button type="button" class="ribbon" data-action="toggle-favorite" aria-pressed="${recipe.favorite ? "true" : "false"}" aria-label="Избранное"></button>
        <div class="sheet-body">${blocks.join("")}</div>
      </article>
      <button type="button" class="turn next" data-action="turn" data-delta="1" ${atEnd ? "disabled" : ""} aria-label="Следующая страница">›</button>
    </div>
    <div class="toolbar">
      <button type="button" data-action="show-toc">Оглавление</button>
      <button type="button" data-action="edit">Править</button>
      <button type="button" class="danger" data-action="delete-recipe">Удалить</button>
    </div>
  `;
}

function viewEdit() {
  const draft = state.draft;
  const dish = draft.photos.find((photo) => photo.kind === "dish");
  const sides = draft.photos.filter((photo) => photo.kind !== "dish");
  const chapters = state.chapters.map((chapter) => `
    <button type="button" class="chip" data-action="toggle-chapter" data-id="${esc(chapter.id)}" aria-pressed="${draft.chapterIds.includes(chapter.id) ? "true" : "false"}">${esc(chapter.name)}</button>
  `).join("");
  const pending = state.pendingShot ? `
    <div class="pending">
      <img src="${esc(state.pendingShot.url)}" alt="Прочитанный скрин">
      <button type="button" data-action="keep-shot" data-kind="side">Приложить скрин</button>
      <button type="button" data-action="keep-shot" data-kind="dish">Как фото блюда</button>
      <button type="button" data-action="drop-shot">Не прикладывать</button>
    </div>
  ` : "";

  return `
    <div class="stage">
      <article class="sheet">
        <button type="button" class="ribbon" data-action="toggle-favorite" aria-pressed="${draft.favorite ? "true" : "false"}" aria-label="Избранное"></button>
        <div id="recipe-form" class="sheet-body">
          <textarea class="sheet-title" name="title" rows="1" maxlength="80" placeholder="Название блюда" autocapitalize="sentences">${esc(draft.title)}</textarea>
          <textarea class="sheet-sub" name="subtitle" rows="1" maxlength="80" placeholder="короткое пояснение">${esc(draft.subtitle)}</textarea>
          <textarea class="intro" name="intro" rows="2" placeholder="пару слов о блюде">${esc(draft.intro)}</textarea>
          ${dish ? photoFigure(dish, draft.title, true) : '<button type="button" class="photo-slot" data-action="add-dish">Фото блюда</button>'}
          <h2>Ингредиенты</h2>
          <textarea class="list-field" name="ingredients" rows="4" placeholder="каждый продукт с новой строки">${esc(draft.ingredientsText)}</textarea>
          <textarea class="steps-field" name="steps" rows="5" placeholder="каждый шаг с новой строки">${esc(draft.stepsText)}</textarea>
          <textarea class="note" name="note" rows="2" placeholder="заметка">${esc(draft.note)}</textarea>
          <div class="sides">
            ${sides.map((photo) => photoFigure(photo, draft.title, true)).join("")}
            ${sides.length < 4 ? '<button type="button" class="add-side" data-action="add-side">Ещё фото</button>' : ""}
          </div>
        </div>
      </article>
    </div>
    <div class="meta-row">
      ${chapters}
      <button type="button" class="chip" data-action="add-chapter">+ Глава</button>
      <label class="source-label">Откуда
        <select name="source">
          ${SOURCES.map(([value, label]) => `<option value="${esc(value)}" ${value === draft.source ? "selected" : ""}>${esc(label)}</option>`).join("")}
        </select>
      </label>
    </div>
    ${pending}
    <p class="hint">Скрин с печатным текстом заполнит страницу. Перед сохранением проверь слова.</p>
    <p class="status" ${state.busy ? "" : "hidden"}>${esc(state.busy)}</p>
    <div class="toolbar">
      <button type="button" data-action="ocr">Прочитать скрин</button>
      <button type="button" data-action="paste-text">Вставить текст</button>
      <button type="button" class="primary" data-action="save">Сохранить</button>
      <button type="button" data-action="cancel-edit">Закрыть</button>
      ${draft.isNew ? "" : '<button type="button" class="danger" data-action="delete-recipe">Удалить</button>'}
    </div>
  `;
}

function viewDialog() {
  const dialog = state.dialog;
  if (!dialog) return "";
  if (dialog.kind === "menu") {
    return `
      <div class="veil">
        <div class="card" role="dialog" aria-modal="true">
          <h3>Книга</h3>
          <div class="card-actions stack">
            <button type="button" data-action="export-copy">Сохранить копию</button>
            <button type="button" data-action="import-copy">Восстановить из копии</button>
            <button type="button" data-action="help">Как поставить на айфон</button>
            <button type="button" data-action="dialog-cancel">Закрыть</button>
          </div>
        </div>
      </div>
    `;
  }
  if (dialog.kind === "import-mode") {
    return `
      <div class="veil">
        <div class="card" role="dialog" aria-modal="true">
          <h3>${esc(dialog.title)}</h3>
          <p>${esc(dialog.text)}</p>
          <div class="card-actions stack">
            <button type="button" class="primary" data-action="import-add">Добавить к книге</button>
            <button type="button" data-action="import-replace">Заменить книгу</button>
            <button type="button" data-action="dialog-cancel">Отмена</button>
          </div>
        </div>
      </div>
    `;
  }

  const field = dialog.kind === "text"
    ? (dialog.multiline
      ? `<textarea class="dialog-input" rows="8" placeholder="Текст рецепта">${esc(dialog.value || "")}</textarea>`
      : `<input class="dialog-input" maxlength="40" value="${esc(dialog.value || "")}">`)
    : `<p>${esc(dialog.text || "")}</p>`;
  const buttons = dialog.kind === "alert"
    ? `<button type="button" class="primary" data-action="dialog-ok">${esc(dialog.confirm || "Хорошо")}</button>`
    : `<button type="button" data-action="dialog-cancel">${esc(dialog.cancel || "Отмена")}</button>
       <button type="button" class="primary" data-action="dialog-ok">${esc(dialog.confirm || "Да")}</button>`;
  return `
    <div class="veil">
      <div class="card" role="dialog" aria-modal="true">
        ${dialog.title ? `<h3>${esc(dialog.title)}</h3>` : ""}
        ${field}
        <div class="card-actions">${buttons}</div>
      </div>
    </div>
  `;
}

function render() {
  const screen = state.screen === "cover"
    ? viewCover()
    : state.screen === "edit"
      ? viewEdit()
      : state.screen === "read"
        ? viewRead()
        : viewToc();
  state.turnAnim = "";
  app.innerHTML = screen + viewDialog();
  fitFields();
  if (state.focusTitle) {
    state.focusTitle = false;
    document.querySelector('[name="title"]')?.focus();
  }
  document.querySelector(".dialog-input")?.focus();
}

async function loadLibrary() {
  state.bookTitle = (await getMeta("bookTitle")) || "Бухня";
  state.chapters = await listChapters();
  state.recipes = await listRecipes();
}

async function openRead(id, ids, anim = "") {
  clearDraft();
  clearReadPhotos();
  const recipe = state.recipes.find((item) => item.id === id);
  if (!recipe) {
    state.screen = "toc";
    render();
    return;
  }
  const photos = await listPhotos(id);
  state.photos = photos.map((photo) => ({
    id: photo.id,
    kind: photo.kind,
    url: URL.createObjectURL(photo.blob),
  }));
  state.reading = { ids, index: Math.max(0, ids.indexOf(id)) };
  state.screen = "read";
  state.turnAnim = anim;
  render();
}

function turn(delta) {
  const next = state.reading.index + delta;
  if (next < 0 || next >= state.reading.ids.length) return;
  openRead(state.reading.ids[next], state.reading.ids, delta > 0 ? "forward" : "back");
}

function emptyDraft(chapterId) {
  return {
    id: uid(),
    isNew: true,
    title: "",
    subtitle: "",
    intro: "",
    ingredientsText: "",
    stepsText: "",
    note: "",
    source: "",
    chapterIds: chapterId ? [chapterId] : [],
    favorite: false,
    photos: [],
    createdAt: new Date().toISOString(),
  };
}

function startNew(chapterId) {
  clearReadPhotos();
  clearDraft();
  state.draft = emptyDraft(chapterId);
  state.screen = "edit";
  state.focusTitle = true;
  render();
}

async function startEdit() {
  const recipe = state.recipes.find((item) => item.id === state.reading.ids[state.reading.index]);
  if (!recipe) return;
  const photos = await listPhotos(recipe.id);
  clearReadPhotos();
  clearDraft();
  state.draft = {
    id: recipe.id,
    isNew: false,
    title: recipe.title || "",
    subtitle: recipe.subtitle || "",
    intro: recipe.intro || "",
    ingredientsText: (recipe.ingredients || []).join("\n"),
    stepsText: (recipe.steps || []).join("\n"),
    note: recipe.note || "",
    source: recipe.source || "",
    chapterIds: [...(recipe.chapterIds || [])],
    favorite: Boolean(recipe.favorite),
    createdAt: recipe.createdAt,
    photos: photos.map((photo) => ({
      id: photo.id,
      kind: photo.kind,
      blob: photo.blob,
      url: URL.createObjectURL(photo.blob),
    })),
  };
  state.screen = "edit";
  render();
}

function applyParsed(parsed) {
  state.draft.title = parsed.title === "Новый рецепт" && state.draft.title
    ? state.draft.title
    : parsed.title;
  state.draft.subtitle = parsed.subtitle;
  state.draft.intro = parsed.intro;
  state.draft.ingredientsText = parsed.ingredients.join("\n");
  state.draft.stepsText = parsed.steps.join("\n");
  state.draft.note = parsed.note;
}

async function rememberChapter(name) {
  const clean = name.trim();
  if (!clean) return null;
  if (state.chapters.some((chapter) => norm(chapter.name) === norm(clean))) {
    await tell("Такая глава уже есть.");
    return null;
  }
  const chapter = {
    id: uid(),
    name: clean.slice(0, 40),
    order: state.chapters.reduce((max, item) => Math.max(max, item.order || 0), 0) + 1,
    createdAt: new Date().toISOString(),
  };
  await saveChapter(chapter);
  state.chapters.push(chapter);
  return chapter;
}

async function onAddChapter() {
  const wasEditing = state.screen === "edit";
  const name = await askText({ title: "Новая глава", confirm: "Добавить" });
  if (!name || !name.trim()) return;
  const chapter = await rememberChapter(name);
  if (chapter && wasEditing && state.draft) state.draft.chapterIds.push(chapter.id);
  render();
}

async function saveDraft() {
  captureDraft();
  const draft = state.draft;
  const ingredients = splitLines(draft.ingredientsText);
  const steps = splitLines(draft.stepsText);
  const hasContent = draft.title.trim()
    || draft.subtitle.trim()
    || draft.intro.trim()
    || draft.note.trim()
    || ingredients.length
    || steps.length
    || draft.photos.length;
  if (!hasContent) {
    await tell("Страница ещё пустая.");
    return;
  }
  const recipe = {
    id: draft.id,
    title: draft.title.trim() || "Без названия",
    subtitle: draft.subtitle.trim(),
    intro: draft.intro.trim(),
    ingredients,
    steps,
    note: draft.note.trim(),
    source: draft.source || "",
    chapterIds: [...draft.chapterIds],
    favorite: Boolean(draft.favorite),
    createdAt: draft.createdAt,
    updatedAt: new Date().toISOString(),
  };
  try {
    await saveRecipe(recipe);
    await syncPhotos(recipe.id, draft.photos);
  } catch (error) {
    console.error(error);
    await tell("Не получилось сохранить страницу. Если фото много, убери лишний снимок и попробуй ещё раз.");
    return;
  }
  const index = state.recipes.findIndex((item) => item.id === recipe.id);
  if (index >= 0) state.recipes[index] = recipe;
  else state.recipes.push(recipe);
  state.recipes.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const ids = recipe.chapterIds.length ? idsInChapter(recipe.chapterIds[0]) : allIds();
  await openRead(recipe.id, ids.includes(recipe.id) ? ids : [recipe.id]);
}

async function addPhoto(file, kind) {
  if (!state.draft) return;
  captureDraft();
  try {
    if (kind !== "dish") {
      const sides = state.draft.photos.filter((photo) => photo.kind !== "dish");
      if (sides.length >= 4) {
        await tell("На странице четыре небольших фото. Убери одно, если хочешь другое.");
        return;
      }
    }
    const blob = await compressPhoto(file);
    const photo = { id: uid(), kind, blob, url: URL.createObjectURL(blob) };
    if (kind === "dish") {
      const previous = state.draft.photos.find((item) => item.kind === "dish");
      if (previous) URL.revokeObjectURL(previous.url);
      state.draft.photos = [photo, ...state.draft.photos.filter((item) => item.kind !== "dish")];
    } else {
      state.draft.photos.push(photo);
    }
    render();
  } catch (error) {
    console.error(error);
    await tell(error.userMessage || "Это фото не открылось.");
  }
}

function holdShot(blob) {
  clearPending();
  state.pendingShot = { blob, url: URL.createObjectURL(blob) };
}

async function onOcrFile(file) {
  if (!state.draft) return;
  let prepared = null;
  setStatus("Открываю снимок");
  try {
    prepared = await prepareForReading(file);
    setStatus("Читаю скрин");
    const text = await recognizeCanvas(prepared.ocrCanvas);
    captureDraft();
    holdShot(prepared.blob);
    if (!text.trim()) {
      setStatus("");
      render();
      await tell("На скрине не удалось разобрать текст. Можно вставить его вручную или приложить сам снимок.");
      return;
    }
    if (draftHasText()) {
      setStatus("");
      const replace = await askConfirm("Заменить текст на странице текстом со скрина?");
      if (!replace) {
        render();
        return;
      }
    }
    applyParsed(parseRecipeText(text));
    setStatus("");
    render();
  } catch (error) {
    console.error(error);
    setStatus("");
    if (prepared?.blob) {
      holdShot(prepared.blob);
      render();
    }
    await tell(error.userMessage || "Не получилось прочитать скрин. Проверь, что на нём печатный текст, или вставь текст вручную.");
  } finally {
    setStatus("");
  }
}

async function pasteText() {
  captureDraft();
  let text = "";
  try {
    text = await navigator.clipboard.readText();
  } catch (error) {
    text = "";
  }
  if (!text.trim()) {
    text = await askText({
      title: "Текст рецепта",
      confirm: "Разобрать",
      multiline: true,
    });
  }
  if (!text || !text.trim()) return;
  if (draftHasText()) {
    const replace = await askConfirm("Заменить текст на странице?");
    if (!replace) return;
  }
  applyParsed(parseRecipeText(text));
  render();
}

function b64ToBlob(data, type) {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type: type || "image/jpeg" });
}

function unpack(data, remap) {
  const chapters = [];
  const recipes = [];
  const photos = [];
  const chapterIds = new Map();
  const recipeIds = new Map();
  (data.chapters || []).forEach((chapter) => {
    const id = remap ? uid() : chapter.id;
    chapterIds.set(chapter.id, id);
    chapters.push({
      id,
      name: String(chapter.name || "Глава").slice(0, 40),
      order: Number(chapter.order) || chapters.length + 1,
      createdAt: chapter.createdAt || new Date().toISOString(),
    });
  });
  (data.recipes || []).forEach((recipe) => {
    const id = remap ? uid() : recipe.id;
    recipeIds.set(recipe.id, id);
    const linked = (recipe.chapterIds || []).map((chapterId) => chapterIds.get(chapterId)).filter(Boolean);
    recipes.push({
      id,
      title: String(recipe.title || "Без названия"),
      subtitle: String(recipe.subtitle || ""),
      intro: String(recipe.intro || ""),
      ingredients: Array.isArray(recipe.ingredients) ? recipe.ingredients.map(String) : [],
      steps: Array.isArray(recipe.steps) ? recipe.steps.map(String) : [],
      note: String(recipe.note || ""),
      source: String(recipe.source || ""),
      chapterIds: linked,
      favorite: Boolean(recipe.favorite),
      createdAt: recipe.createdAt || new Date().toISOString(),
      updatedAt: recipe.updatedAt || new Date().toISOString(),
    });
  });
  (data.photos || []).forEach((photo) => {
    const recipeId = recipeIds.get(photo.recipeId);
    if (!recipeId || !photo.data) return;
    photos.push({
      id: remap ? uid() : (photo.id || uid()),
      recipeId,
      kind: photo.kind === "dish" ? "dish" : "side",
      blob: b64ToBlob(photo.data, photo.type),
    });
  });
  return { bookTitle: data.bookTitle || state.bookTitle, chapters, recipes, photos };
}

async function exportCopy() {
  setStatus("Собираю копию");
  try {
    const payload = await exportLibrary();
    const stamp = new Date().toISOString().slice(0, 10);
    const file = new File([JSON.stringify(payload)], `Бухня-${stamp}.json`, { type: "application/json" });
    setStatus("");
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Бухня" });
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    URL.revokeObjectURL(link.href);
  } catch (error) {
    setStatus("");
    if (error?.name === "AbortError") return;
    console.error(error);
    await tell("Не получилось собрать копию.");
  } finally {
    setStatus("");
  }
}

async function onBackupFile(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (error) {
    await tell("Этот файл не похож на копию книги.");
    return;
  }
  if (!data || data.app !== "bukhnya" || !Array.isArray(data.recipes)) {
    await tell("Этот файл не похож на копию книги.");
    return;
  }
  const mode = await ask({
    kind: "import-mode",
    title: "Восстановить книгу",
    text: "Добавить страницы к текущей книге или заменить её целиком?",
  });
  if (mode !== "add" && mode !== "replace") return;
  if (mode === "replace") {
    const ok = await askConfirm("Текущая книга исчезнет и заменится копией.");
    if (!ok) return;
  }
  try {
    const payload = unpack(data, mode === "add");
    await writeLibrary(payload, mode);
    await loadLibrary();
    state.screen = "toc";
    render();
    await tell(mode === "add" ? "Страницы добавлены в книгу." : "Книга восстановлена из копии.");
  } catch (error) {
    console.error(error);
    await tell("Не получилось прочитать копию.");
  }
}

function helpText() {
  const lines = [
    "Копия — это один файл со всеми страницами и фото. Сохрани его в «Файлы». Если удалить иконку с экрана «Домой», айфон может стереть книгу. Из копии её можно вернуть.",
    "Поставить на айфон: открой эту страницу в Safari, нажми «Поделиться» и выбери «На экран Домой». После этого книга открывается без интернета.",
    "Скрин с печатным текстом читается на самом телефоне. Рукопись и декоративные буквы лучше поправить руками.",
  ];
  const secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
  if (!secure) {
    lines.push("Сейчас страница открыта без защищённого адреса. Айфон запомнит её для работы без интернета только с защищённого адреса.");
  }
  return lines.join("\n\n");
}

async function toggleFavorite() {
  if (state.screen === "edit" && state.draft) {
    state.draft.favorite = !state.draft.favorite;
    document.querySelector(".ribbon")?.setAttribute("aria-pressed", String(state.draft.favorite));
    return;
  }
  const recipe = state.recipes.find((item) => item.id === state.reading.ids[state.reading.index]);
  if (!recipe) return;
  recipe.favorite = !recipe.favorite;
  recipe.updatedAt = new Date().toISOString();
  await saveRecipe(recipe);
  document.querySelector(".ribbon")?.setAttribute("aria-pressed", String(recipe.favorite));
}

async function onClick(event) {
  if (event.target.classList.contains("veil")) {
    finishDialog(state.dialog?.kind === "confirm" ? false : null);
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  if (!action.startsWith("dialog") && action !== "import-add" && action !== "import-replace") {
    captureDraft();
  }
  if (state.busy && !action.startsWith("dialog") && action !== "import-add" && action !== "import-replace") return;

  if (action === "dialog-ok") {
    const value = state.dialog?.kind === "text"
      ? document.querySelector(".dialog-input")?.value
      : true;
    finishDialog(value);
    return;
  }
  if (action === "dialog-cancel") {
    finishDialog(state.dialog?.kind === "confirm" ? false : null);
    return;
  }
  if (action === "import-add" || action === "import-replace") {
    finishDialog(action === "import-add" ? "add" : "replace");
    return;
  }
  if (action === "open-book") {
    state.screen = "toc";
    render();
    return;
  }
  if (action === "close-book") {
    state.screen = "cover";
    render();
    return;
  }
  if (action === "show-toc") {
    clearReadPhotos();
    clearDraft();
    state.screen = "toc";
    render();
    return;
  }
  if (action === "rename-book") {
    const name = await askText({ title: "Название книги", value: state.bookTitle });
    if (!name || !name.trim()) return;
    state.bookTitle = name.trim().slice(0, 40);
    await setMeta("bookTitle", state.bookTitle);
    render();
    return;
  }
  if (action === "add-chapter") {
    await onAddChapter();
    return;
  }
  if (action === "rename-chapter") {
    const chapter = state.chapters.find((item) => item.id === button.dataset.id);
    if (!chapter) return;
    const name = await askText({ title: "Название главы", value: chapter.name });
    if (!name || !name.trim()) return;
    chapter.name = name.trim().slice(0, 40);
    await saveChapter(chapter);
    render();
    return;
  }
  if (action === "delete-chapter") {
    const ok = await askConfirm("Глава исчезнет. Страницы останутся в книге.");
    if (!ok) return;
    const id = button.dataset.id;
    await deleteChapter(id);
    state.chapters = state.chapters.filter((chapter) => chapter.id !== id);
    state.recipes.forEach((recipe) => {
      recipe.chapterIds = (recipe.chapterIds || []).filter((chapterId) => chapterId !== id);
    });
    render();
    return;
  }
  if (action === "add-recipe") {
    startNew(button.dataset.chapter || "");
    return;
  }
  if (action === "open") {
    const id = button.dataset.id;
    const ids = state.query.trim()
      ? state.recipes.filter(matches).map((recipe) => recipe.id)
      : idsInChapter(button.dataset.chapter || "").filter((recipeId) => {
        const recipe = state.recipes.find((item) => item.id === recipeId);
        return recipe && matches(recipe);
      });
    await openRead(id, ids.length ? ids : [id]);
    return;
  }
  if (action === "read-all") {
    const ids = allIds();
    if (ids.length) await openRead(ids[0], ids);
    return;
  }
  if (action === "turn") {
    turn(Number(button.dataset.delta));
    return;
  }
  if (action === "edit") {
    await startEdit();
    return;
  }
  if (action === "cancel-edit") {
    const recipeId = state.draft?.id;
    const isNew = state.draft?.isNew;
    if (draftHasText() || state.draft?.photos.length) {
      const ok = await askConfirm("Закрыть страницу без сохранения?");
      if (!ok) return;
    }
    if (!isNew && recipeId) {
      const ids = state.reading.ids?.includes(recipeId) ? state.reading.ids : [recipeId];
      await openRead(recipeId, ids);
      return;
    }
    clearDraft();
    state.screen = "toc";
    render();
    return;
  }
  if (action === "save") {
    await saveDraft();
    return;
  }
  if (action === "delete-recipe") {
    const id = state.screen === "edit" ? state.draft?.id : state.reading.ids[state.reading.index];
    const ok = await askConfirm("Убрать эту страницу из книги?");
    if (!ok || !id) return;
    await deleteRecipe(id);
    state.recipes = state.recipes.filter((recipe) => recipe.id !== id);
    clearDraft();
    clearReadPhotos();
    state.screen = "toc";
    render();
    return;
  }
  if (action === "toggle-favorite") {
    await toggleFavorite();
    return;
  }
  if (action === "toggle-chapter") {
    const id = button.dataset.id;
    const list = state.draft.chapterIds;
    state.draft.chapterIds = list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
    render();
    return;
  }
  if (action === "toggle-fav") {
    state.favOnly = !state.favOnly;
    render();
    return;
  }
  if (action === "add-dish") {
    document.querySelector("#pick-dish").click();
    return;
  }
  if (action === "add-side") {
    document.querySelector("#pick-side").click();
    return;
  }
  if (action === "remove-photo") {
    const photo = state.draft.photos.find((item) => item.id === button.dataset.id);
    if (photo) URL.revokeObjectURL(photo.url);
    state.draft.photos = state.draft.photos.filter((item) => item.id !== button.dataset.id);
    render();
    return;
  }
  if (action === "ocr") {
    document.querySelector("#pick-ocr").click();
    return;
  }
  if (action === "paste-text") {
    await pasteText();
    return;
  }
  if (action === "keep-shot") {
    const shot = state.pendingShot;
    if (!shot || !state.draft) return;
    const kind = button.dataset.kind === "dish" ? "dish" : "side";
    const sides = state.draft.photos.filter((photo) => photo.kind !== "dish");
    if (kind !== "dish" && sides.length >= 4) {
      await tell("На странице четыре небольших фото. Убери одно, если хочешь другое.");
      return;
    }
    const photo = {
      id: uid(),
      kind,
      blob: shot.blob,
      url: URL.createObjectURL(shot.blob),
    };
    if (kind === "dish") {
      const previous = state.draft.photos.find((item) => item.kind === "dish");
      if (previous) URL.revokeObjectURL(previous.url);
      state.draft.photos = [photo, ...state.draft.photos.filter((item) => item.kind !== "dish")];
    } else {
      state.draft.photos.push(photo);
    }
    clearPending();
    render();
    return;
  }
  if (action === "drop-shot") {
    clearPending();
    render();
    return;
  }
  if (action === "backup") {
    state.dialog = { kind: "menu", resolve: () => {} };
    render();
    return;
  }
  if (action === "export-copy") {
    state.dialog = null;
    render();
    await exportCopy();
    return;
  }
  if (action === "import-copy") {
    state.dialog = null;
    render();
    document.querySelector("#pick-backup").click();
    return;
  }
  if (action === "help") {
    state.dialog = null;
    await tell(helpText());
  }
}

function bindFiles() {
  const bind = (id, handler) => {
    const input = document.querySelector(id);
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      input.value = "";
      if (file) await handler(file);
    });
  };
  bind("#pick-ocr", onOcrFile);
  bind("#pick-dish", (file) => addPhoto(file, "dish"));
  bind("#pick-side", (file) => addPhoto(file, "side"));
  bind("#pick-backup", onBackupFile);
}

let touch = null;

document.addEventListener("touchstart", (event) => {
  if (state.screen !== "read" || state.dialog) return;
  if (!event.target.closest(".sheet")) return;
  const point = event.changedTouches[0];
  touch = { x: point.clientX, y: point.clientY, locked: false };
}, { passive: true });

document.addEventListener("touchend", (event) => {
  if (!touch) return;
  const point = event.changedTouches[0];
  const dx = point.clientX - touch.x;
  const dy = point.clientY - touch.y;
  touch = null;
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
  turn(dx < 0 ? 1 : -1);
}, { passive: true });

app.addEventListener("click", (event) => {
  onClick(event).catch((error) => {
    console.error(error);
    tell("Что-то пошло не так. Попробуй ещё раз.");
  });
});

app.addEventListener("input", (event) => {
  const target = event.target;
  if (target.classList?.contains("search")) {
    state.query = target.value;
    const caret = target.selectionStart;
    render();
    const search = document.querySelector(".search");
    if (search) {
      search.focus();
      search.setSelectionRange(caret, caret);
    }
    return;
  }
  if (target.matches?.("textarea")) {
    target.style.height = "auto";
    target.style.height = `${target.scrollHeight}px`;
  }
  captureDraft();
});

document.addEventListener("keydown", (event) => {
  if (state.dialog) {
    if (event.key === "Escape") {
      finishDialog(state.dialog.kind === "confirm" ? false : null);
    }
    if (event.key === "Enter" && state.dialog.kind === "text" && !state.dialog.multiline) {
      event.preventDefault();
      finishDialog(document.querySelector(".dialog-input")?.value);
    }
    return;
  }
  if (state.screen !== "read") return;
  if (event.target.closest("input, textarea")) return;
  if (event.key === "ArrowRight") turn(1);
  if (event.key === "ArrowLeft") turn(-1);
});

document.addEventListener("paste", (event) => {
  if (state.screen !== "edit" || state.dialog) return;
  const item = [...(event.clipboardData?.items || [])].find((entry) => entry.type.startsWith("image/"));
  if (!item) return;
  event.preventDefault();
  const file = item.getAsFile();
  if (file) onOcrFile(file);
});

setOcrStatus(setStatus);
bindFiles();

loadLibrary()
  .then(() => {
    render();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  })
  .catch((error) => {
    console.error(error);
    app.innerHTML = `<p class="empty-line">Книга не открылась. Обнови страницу.</p>`;
  });
