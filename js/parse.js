export function parseRecipeText(raw) {
  const lines = normalize(raw)
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const result = {
    title: "",
    subtitle: "",
    intro: "",
    ingredients: [],
    steps: [],
    note: "",
  };

  if (!lines.length) return result;

  let index = 0;
  if (!ingredientHeader(lines[0]) && !stepHeader(lines[0]) && !stepBody(lines[0])) {
    result.title = lines[0].replace(/[:]+$/g, "").trim();
    index = 1;
    if (lines[1] && /^\(.+\)$/.test(lines[1]) && lines[1].length <= 80) {
      result.subtitle = lines[1].slice(1, -1).trim();
      index = 2;
    }
  }

  const ingredientAt = lines.findIndex((line, lineIndex) => lineIndex >= index && ingredientHeader(line));
  const stepHeaderAt = lines.findIndex((line, lineIndex) => lineIndex >= index && stepHeader(line));
  const firstNumbered = lines.findIndex((line, lineIndex) => lineIndex >= index && stepBody(line));
  const stepsAt = stepHeaderAt >= 0 ? stepHeaderAt : firstNumbered;

  if (ingredientAt < 0 && stepsAt < 0) {
    result.note = lines.slice(index).join("\n");
    if (!result.title) result.title = "Новый рецепт";
    return result;
  }

  const intro = [];
  const notes = [];

  for (let lineIndex = index; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (lineIndex === ingredientAt || lineIndex === stepHeaderAt) continue;
    if (line.startsWith("#")) {
      notes.push(line);
      continue;
    }

    const inIngredients = ingredientAt >= 0
      && lineIndex > ingredientAt
      && (stepsAt < 0 || lineIndex < stepsAt);
    const inSteps = (stepsAt >= 0 && lineIndex > stepsAt)
      || (stepHeaderAt < 0 && stepsAt >= 0 && lineIndex >= stepsAt);

    if (inIngredients) {
      result.ingredients.push(line.replace(/^[-•–—*]\s+/, ""));
    } else if (inSteps) {
      const body = stepBody(line);
      if (body) result.steps.push(body);
      else if (result.steps.length) result.steps[result.steps.length - 1] += ` ${line}`;
      else result.steps.push(line);
    } else {
      intro.push(line);
    }
  }

  result.intro = intro.join("\n");
  result.note = notes.join("\n");
  if (!result.title) result.title = "Новый рецепт";
  return result;
}

function normalize(raw) {
  let text = String(raw || "").replace(/\u00ad/g, "").replace(/\r/g, "");
  const nonempty = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (nonempty.length >= 4) return text;
  text = text.replace(/\s+(ингредиенты\s*:)/gi, "\n$1\n");
  text = text.replace(/\s+(состав\s*:)/gi, "\n$1\n");
  text = text.replace(/\s+(приготовление\s*:)/gi, "\n$1\n");
  text = text.replace(/\s+(способ приготовления\s*:)/gi, "\n$1\n");
  text = text.replace(/\s+(\d{1,2}[.)]\s+)/g, "\n$1");
  return text;
}

function cleanHeader(line) {
  return line.toLowerCase().replace(/[:.\s]+$/g, "");
}

function ingredientHeader(line) {
  return ["ингредиенты", "состав", "продукты"].includes(cleanHeader(line));
}

function stepHeader(line) {
  return [
    "приготовление",
    "способ приготовления",
    "шаги",
    "как готовить",
    "метод",
  ].includes(cleanHeader(line));
}

function stepBody(line) {
  const match = line.match(/^(?:шаг\s*)?(\d{1,2})[.)]\s+(.+)$/i);
  return match ? match[2].trim() : "";
}
