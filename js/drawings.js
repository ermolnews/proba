export const DRAWING_SETS = [
  { id: "first", name: "Первое" },
  { id: "second", name: "Второе" },
  { id: "salad", name: "Салаты" },
  { id: "bake", name: "Выпечка" },
  { id: "jar", name: "Заготовки" },
];

export const DRAWINGS = [
  { id: "first-1", set: "first", name: "Холодник", file: "drawings/first-1.jpg" },
  { id: "first-2", set: "first", name: "Борщ", file: "drawings/first-2.jpg" },
  { id: "first-3", set: "first", name: "Грибной суп", file: "drawings/first-3.jpg" },
  { id: "first-4", set: "first", name: "Куриный суп", file: "drawings/first-4.jpg" },
  { id: "first-5", set: "first", name: "Тыквенный суп", file: "drawings/first-5.jpg" },
  { id: "first-6", set: "first", name: "Уха", file: "drawings/first-6.jpg" },
  { id: "second-1", set: "second", name: "Пельмени", file: "drawings/second-1.jpg" },
  { id: "second-2", set: "second", name: "Котлеты", file: "drawings/second-2.jpg" },
  { id: "second-3", set: "second", name: "Голубцы", file: "drawings/second-3.jpg" },
  { id: "second-4", set: "second", name: "Гречка", file: "drawings/second-4.jpg" },
  { id: "second-5", set: "second", name: "Рыба", file: "drawings/second-5.jpg" },
  { id: "second-6", set: "second", name: "Плов", file: "drawings/second-6.jpg" },
  { id: "salad-1", set: "salad", name: "Помидоры и огурцы", file: "drawings/salad-1.jpg" },
  { id: "salad-2", set: "salad", name: "Свёкла", file: "drawings/salad-2.jpg" },
  { id: "salad-3", set: "salad", name: "Оливье", file: "drawings/salad-3.jpg" },
  { id: "salad-4", set: "salad", name: "Капуста", file: "drawings/salad-4.jpg" },
  { id: "salad-5", set: "salad", name: "Зелёный салат", file: "drawings/salad-5.jpg" },
  { id: "salad-6", set: "salad", name: "Винегрет", file: "drawings/salad-6.jpg" },
  { id: "bake-1", set: "bake", name: "Ягодный пирог", file: "drawings/bake-1.jpg" },
  { id: "bake-2", set: "bake", name: "Булочки", file: "drawings/bake-2.jpg" },
  { id: "bake-3", set: "bake", name: "Яблочный пирог", file: "drawings/bake-3.jpg" },
  { id: "bake-4", set: "bake", name: "Хлеб", file: "drawings/bake-4.jpg" },
  { id: "bake-5", set: "bake", name: "Сырники", file: "drawings/bake-5.jpg" },
  { id: "bake-6", set: "bake", name: "Печенье", file: "drawings/bake-6.jpg" },
  { id: "jar-1", set: "jar", name: "Варенье", file: "drawings/jar-1.jpg" },
  { id: "jar-2", set: "jar", name: "Огурцы", file: "drawings/jar-2.jpg" },
  { id: "jar-3", set: "jar", name: "Томаты", file: "drawings/jar-3.jpg" },
  { id: "jar-4", set: "jar", name: "Грибы", file: "drawings/jar-4.jpg" },
  { id: "jar-5", set: "jar", name: "Компот", file: "drawings/jar-5.jpg" },
  { id: "jar-6", set: "jar", name: "Лечо", file: "drawings/jar-6.jpg" },
  { id: "calm", set: "calm", name: "Ложка", file: "drawings/calm.jpg" },
];

export function drawingById(id) {
  return DRAWINGS.find((item) => item.id === id) || null;
}

export function drawingsInSet(setId) {
  return DRAWINGS.filter((item) => item.set === setId);
}

const DEFAULT_ID = "calm";

function fold(value) {
  return String(value || "")
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^a-zа-я0-9]+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasStem(text, stem) {
  return new RegExp(`(?:^|\\s)${stem}`, "i").test(text);
}

function matches(text, rule) {
  const any = rule.any || [];
  const all = rule.all || [];
  if (any.length && !any.some((stem) => hasStem(text, stem))) return false;
  if (all.length && !all.every((stem) => hasStem(text, stem))) return false;
  return any.length > 0 || all.length > 0;
}

const RULES = [
  { id: "first-1", any: ["холодник", "свекольник", "окрошк"] },
  { id: "first-2", any: ["борщ"] },
  { id: "first-6", any: ["уха"] },
  { id: "second-1", any: ["пельмен", "вареник"] },
  { id: "second-2", any: ["котлет", "биточ", "тефтел"] },
  { id: "second-3", any: ["голубц"] },
  { id: "second-6", any: ["плов"] },
  { id: "salad-3", any: ["оливье"] },
  { id: "salad-6", any: ["винегрет"] },
  { id: "bake-5", any: ["сырник"] },
  { id: "bake-6", any: ["печенье", "печеньк", "песочн"] },
  { id: "bake-4", any: ["хлеб", "батон", "багет"] },
  { id: "bake-2", any: ["булоч", "пирожк", "плюшк", "ватруш"] },
  { id: "bake-3", all: ["яблоч", "пирог"] },
  { id: "bake-3", any: ["шарлот"] },
  { id: "bake-1", all: ["ягод", "пирог"] },
  { id: "bake-1", all: ["чернич", "пирог"] },
  { id: "bake-1", all: ["вишн", "пирог"] },
  { id: "bake-1", any: ["пирог", "галет"] },
  { id: "first-3", all: ["гриб", "суп"] },
  { id: "first-3", all: ["гриб", "похлеб"] },
  { id: "first-4", all: ["курин", "суп"] },
  { id: "first-4", all: ["куриц", "суп"] },
  { id: "first-4", all: ["курин", "бульон"] },
  { id: "first-4", all: ["куриц", "бульон"] },
  { id: "first-4", all: ["курин", "лапш"] },
  { id: "first-5", all: ["тыкв", "суп"] },
  { id: "first-6", all: ["рыб", "суп"] },
  { id: "second-4", any: ["греч"] },
  { id: "second-5", any: ["рыба", "рыбн", "лосос", "форел", "треск", "скумбр", "минтай", "судак", "семг", "горбуш"] },
  { id: "salad-2", any: ["свекл"] },
  { id: "salad-1", all: ["помидор", "огурец"] },
  { id: "salad-1", all: ["томат", "огурец"] },
  { id: "salad-4", all: ["капуст", "салат"] },
  { id: "salad-4", any: ["квашен"] },
  { id: "salad-5", any: ["салат"] },
  { id: "jar-6", any: ["лечо"] },
  { id: "jar-1", any: ["варень", "джем", "конфитюр", "повидл"] },
  { id: "jar-5", any: ["компот"] },
  { id: "jar-2", all: ["огурц", "солен"] },
  { id: "jar-2", all: ["огурц", "марин"] },
  { id: "jar-2", all: ["огурц", "заготов"] },
  { id: "jar-3", all: ["томат", "солен"] },
  { id: "jar-3", all: ["томат", "марин"] },
  { id: "jar-3", all: ["помидор", "марин"] },
  { id: "jar-3", all: ["помидор", "заготов"] },
  { id: "jar-4", all: ["гриб", "солен"] },
  { id: "jar-4", all: ["гриб", "марин"] },
  { id: "jar-4", all: ["гриб", "заготов"] },
];

export function drawingForText(title) {
  const text = fold(title);
  if (!text || text === "без названия" || text === "новый рецепт") return drawingById(DEFAULT_ID);
  const rule = RULES.find((item) => matches(text, item));
  return drawingById(rule?.id || DEFAULT_ID) || drawingById(DEFAULT_ID);
}
