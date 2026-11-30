const DB_NAME = "bukhnya";
const DB_VERSION = 1;

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Операция прервана"));
  });
}

let dbPromise;

function database() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const open = indexedDB.open(DB_NAME, DB_VERSION);
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
        if (!db.objectStoreNames.contains("chapters")) db.createObjectStore("chapters", { keyPath: "id" });
        if (!db.objectStoreNames.contains("recipes")) db.createObjectStore("recipes", { keyPath: "id" });
        if (!db.objectStoreNames.contains("photos")) db.createObjectStore("photos", { keyPath: "id" });
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }
  return dbPromise;
}

export async function getMeta(key) {
  const db = await database();
  const row = await request(db.transaction("meta").objectStore("meta").get(key));
  return row ? row.value : null;
}

export async function setMeta(key, value) {
  const db = await database();
  const tx = db.transaction("meta", "readwrite");
  tx.objectStore("meta").put({ key, value });
  await transactionDone(tx);
}

export async function listChapters() {
  const db = await database();
  const rows = await request(db.transaction("chapters").objectStore("chapters").getAll());
  return rows.sort((a, b) => (a.order || 0) - (b.order || 0));
}

export async function saveChapter(chapter) {
  const db = await database();
  const tx = db.transaction("chapters", "readwrite");
  tx.objectStore("chapters").put(chapter);
  await transactionDone(tx);
}

export async function deleteChapter(id) {
  const db = await database();
  const recipes = await request(db.transaction("recipes").objectStore("recipes").getAll());
  const tx = db.transaction(["chapters", "recipes"], "readwrite");
  const store = tx.objectStore("recipes");
  recipes.forEach((recipe) => {
    if ((recipe.chapterIds || []).includes(id)) {
      recipe.chapterIds = recipe.chapterIds.filter((chapterId) => chapterId !== id);
      store.put(recipe);
    }
  });
  tx.objectStore("chapters").delete(id);
  await transactionDone(tx);
}

export async function listRecipes() {
  const db = await database();
  const rows = await request(db.transaction("recipes").objectStore("recipes").getAll());
  return rows.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

export async function saveRecipe(recipe) {
  const db = await database();
  const tx = db.transaction("recipes", "readwrite");
  tx.objectStore("recipes").put(recipe);
  await transactionDone(tx);
}

export async function deleteRecipe(id) {
  const db = await database();
  const photos = await request(db.transaction("photos").objectStore("photos").getAll());
  const tx = db.transaction(["recipes", "photos"], "readwrite");
  tx.objectStore("recipes").delete(id);
  photos.forEach((photo) => {
    if (photo.recipeId === id) tx.objectStore("photos").delete(photo.id);
  });
  await transactionDone(tx);
}

export async function listPhotos(recipeId) {
  const db = await database();
  const photos = await request(db.transaction("photos").objectStore("photos").getAll());
  return photos
    .filter((photo) => photo.recipeId === recipeId)
    .sort((a, b) => (a.kind === "dish" ? -1 : 1) - (b.kind === "dish" ? -1 : 1));
}

export async function syncPhotos(recipeId, photos) {
  const db = await database();
  const existing = await request(db.transaction("photos").objectStore("photos").getAll());
  const keep = new Set(photos.map((photo) => photo.id));
  const tx = db.transaction("photos", "readwrite");
  const store = tx.objectStore("photos");
  existing.forEach((photo) => {
    if (photo.recipeId === recipeId && !keep.has(photo.id)) store.delete(photo.id);
  });
  photos.forEach((photo) => {
    store.put({
      id: photo.id,
      recipeId,
      kind: photo.kind,
      blob: photo.blob,
    });
  });
  await transactionDone(tx);
}

async function allPhotos() {
  const db = await database();
  return request(db.transaction("photos").objectStore("photos").getAll());
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function exportLibrary() {
  const bookTitle = (await getMeta("bookTitle")) || "Бухня";
  const chapters = await listChapters();
  const recipes = await listRecipes();
  const photos = await allPhotos();
  const packed = [];
  for (const photo of photos) {
    packed.push({
      id: photo.id,
      recipeId: photo.recipeId,
      kind: photo.kind,
      type: photo.blob?.type || "image/jpeg",
      data: await blobToBase64(photo.blob),
    });
  }
  return {
    app: "bukhnya",
    version: 1,
    exportedAt: new Date().toISOString(),
    bookTitle,
    chapters,
    recipes,
    photos: packed,
  };
}

export async function writeLibrary(payload, mode) {
  const db = await database();
  const storeNames = mode === "replace"
    ? ["meta", "chapters", "recipes", "photos"]
    : ["chapters", "recipes", "photos"];
  const tx = db.transaction(storeNames, "readwrite");
  if (mode === "replace") {
    tx.objectStore("chapters").clear();
    tx.objectStore("recipes").clear();
    tx.objectStore("photos").clear();
    tx.objectStore("meta").put({ key: "bookTitle", value: payload.bookTitle || "Бухня" });
  }
  payload.chapters.forEach((chapter) => tx.objectStore("chapters").put(chapter));
  payload.recipes.forEach((recipe) => tx.objectStore("recipes").put(recipe));
  payload.photos.forEach((photo) => tx.objectStore("photos").put(photo));
  await transactionDone(tx);
}
